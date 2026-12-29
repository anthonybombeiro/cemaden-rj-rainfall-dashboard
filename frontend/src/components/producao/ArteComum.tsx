"use client";

import { toPng } from "html-to-image";
import { Download } from "lucide-react";
import { Poppins } from "next/font/google";
import EnvioTelegram from "@/components/EnvioTelegram";
import type { TipoTelegram } from "@/lib/telegram";
import { Fragment, ReactNode, useEffect, useRef, useState } from "react";

/** Partes comuns das artes da Meteorologia (modelo aprovado em 24/12/2026): tamanho, cores, fonte, cabeçalho, rodapé com os símbolos, o ajuste
 * automático do texto e a pré-visualização com o botão que baixa o PNG. */
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], preload: false });

export const LARGURA = 1080;
export const ALTURA = 1350;
export const COR = { marinho: "#152f60", texto: "#1b4377", laranja: "#fa5300", laranjaTexto: "#d64500", claro: "#e8f0f9", linha: "#d9e3ef" };

/** "a, b e c" */
export const juntar = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

export function Negrito({ texto }: { texto: string }) {
  return (
    <>
      {texto.split("**").map((p, i) => (i % 2 ? <b key={i} style={{ fontWeight: 700 }}>{p}</b> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** Folha da arte (1080×1350, 4:5, ou outra altura): empilha cabeçalho, corpo e rodapé. */
export function Folha({ altura = ALTURA, children }: { altura?: number; children: ReactNode }) {
  return (
    <div style={{ position: "relative", width: LARGURA, height: altura, overflow: "hidden", display: "flex", flexDirection: "column", background: "#fff", color: COR.texto, fontFamily: poppins.style.fontFamily, fontVariantNumeric: "tabular-nums", lineHeight: 1.4 }}>
      {children}
    </div>
  );
}

export function Cabecalho({ altura, children }: { altura: number; children: ReactNode }) {
  return (
    <div style={{ flex: "none", height: altura, background: COR.marinho, color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 52px" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-cemadenrj.png" alt="" style={{ width: 400, height: 100 }} />
      <div style={{ textAlign: "right" }}>{children}</div>
    </div>
  );
}

/** Rodapé com os símbolos do Corpo de Bombeiros, da Defesa Civil e do Governo do Estado. */
/** Perfis citados em todas as artes: o CEMADEN-RJ, que faz o produto, e a Defesa Civil Estadual. */
export const PERFIS = ["@cemadenrj", "@defesacivil_rj"];

export function Rodape({ altura, fonte, children }: { altura: number; fonte?: boolean; children: ReactNode }) {
  return (
    <div style={{ flex: "none", height: altura, background: COR.marinho, color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 52px" }}>
      <div>{children}</div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/arte/orgaos.png" alt="" style={{ width: 370, height: 118 }} />
        {fonte && <div style={{ fontSize: 15, letterSpacing: 0.8, lineHeight: "20px" }}>Fonte: SEDEC-RJ/CEMADEN-RJ</div>}
      </div>
    </div>
  );
}

const faixa = (v: string | undefined) => (v ?? "").split(",").map(Number) as [number, number];

/** Ajusta o tamanho das letras até o texto caber. Marcas nos elementos ("máximo,mínimo" em px):
 * `data-linha`: uma linha só, na largura; `data-celula`: até duas linhas, na altura da linha da tabela; `data-ajuste`: bloco inteiro, na altura
 * livre. Devolve true se tudo coube; false = passou do mínimo e a arte NÃO pode ser baixada (nunca se corta texto). */
export function ajustarArte(raiz: HTMLElement): boolean {
  let coube = true;
  const reduzir = (seletor: string, chave: string, estoura: (e: HTMLElement) => boolean) =>
    raiz.querySelectorAll<HTMLElement>(seletor).forEach((e) => {
      const [max, min] = faixa(e.dataset[chave]);
      let t = max;
      e.style.fontSize = `${t}px`;
      while (t > min && estoura(e)) {
        t -= 0.5;
        e.style.fontSize = `${t}px`;
      }
      if (estoura(e)) coube = false;
    });
  reduzir("[data-linha]", "linha", (e) => e.scrollWidth > e.clientWidth);
  reduzir("[data-celula]", "celula", (e) => e.scrollWidth > e.clientWidth || e.offsetHeight > parseFloat(getComputedStyle(e).fontSize) * 2.4);
  reduzir("[data-ajuste]", "ajuste", (e) => {
    const filhos = [...e.children] as HTMLElement[];
    return e.scrollHeight > e.clientHeight || filhos.reduce((s, f) => s + f.offsetHeight, 0) + (filhos.length - 1) * 10 > e.clientHeight;
  });
  return coube;
}

// Só a Poppins: a fonte reserva do Next ("Poppins Fallback") depende da Arial instalada e falha em quem não a tem (Linux, Android).
const FAMILIA = poppins.style.fontFamily.split(",")[0];
export const carregarFontes = () => Promise.allSettled([400, 500, 600, 700, 800].map((p) => document.fonts.load(`${p} 20px ${FAMILIA}`)));

/** Pré-visualização reduzida da arte e botão que baixa o PNG em tamanho cheio (2×). `bloqueio`: motivo para não deixar baixar (ex.: falta o texto).
 * `aoBaixar` roda no clique, antes de gerar a imagem (ex.: copiar a legenda). */
export function QuadroArte({ arquivo, rotulo = "Baixar PNG", bloqueio, aoBaixar, avisoEstouro, telegram, children }: {
  arquivo: string; rotulo?: string; bloqueio?: string | null; aoBaixar?: () => Promise<void>; avisoEstouro: string; telegram?: { tipo: TipoTelegram; titulo: string; legenda?: string }; children: ReactNode;
}) {
  const alvo = useRef<HTMLDivElement>(null);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [coube, setCoube] = useState(true);
  const escala = 0.45;

  // reajusta a cada mudança do conteúdo e de novo quando as fontes chegam (a largura das letras muda)
  useEffect(() => {
    let vivo = true;
    const ajustar = () => vivo && alvo.current && setCoube(ajustarArte(alvo.current));
    ajustar();
    carregarFontes().then(ajustar);
    return () => {
      vivo = false;
    };
  }, [children]);

  const gerar = async (): Promise<string> => {
    if (!alvo.current) throw new Error("A imagem ainda não está pronta.");
    await carregarFontes();
    if (!ajustarArte(alvo.current)) throw new Error(avisoEstouro);
    return toPng(alvo.current, { width: LARGURA, height: ALTURA, pixelRatio: 2, cacheBust: true, style: { transform: "none", margin: "0" } });
  };
  const baixar = async () => {
    setGerando(true);
    setErro(null);
    try {
      await aoBaixar?.();
      const url = await gerar();
      const a = document.createElement("a");
      a.href = url;
      a.download = arquivo;
      a.click();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar a imagem.");
    } finally {
      setGerando(false);
    }
  };
  const motivo = bloqueio ?? (coube ? null : avisoEstouro);

  return (
    <div className="space-y-2" style={{ width: LARGURA * escala, maxWidth: "100%" }}>
      <div className="flex flex-wrap gap-2">
      <button type="button" onClick={baixar} disabled={gerando || !!motivo} className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
        <Download size={14} /> {gerando ? "Gerando…" : rotulo}
      </button>
      {telegram && <EnvioTelegram {...telegram} impedido={motivo ?? (gerando ? "Aguarde a imagem" : null)} gerar={async () => [await (await fetch(await gerar())).blob()]} />}
      </div>
      {motivo && <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">{motivo}</p>}
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      <div className="overflow-x-auto">
        <div style={{ width: LARGURA * escala, height: ALTURA * escala }} className="overflow-hidden rounded border border-gray-300">
          <div ref={alvo} style={{ width: LARGURA, height: ALTURA, transform: `scale(${escala})`, transformOrigin: "top left" }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
