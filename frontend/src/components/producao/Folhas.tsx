"use client";

import { toBlob, toCanvas } from "html-to-image";
import { Check, Clipboard, Copy, Download, Share2 } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import { ajustarArte, carregarFontes } from "@/components/producao/ArteComum";
import { copiarImagemParaAreaDeTransferencia, copiarParaAreaDeTransferencia, ehDispositivoMovel } from "@/lib/shareExport";
import { TipoTelegram } from "@/lib/telegram";

export type Folha = { nome: string; corpo: ReactNode };
/** Envio das artes pelo Telegram (componente comum a todas as telas). `antes` grava o que ainda não foi salvo. */
export type TelegramDaArte = { tipo: TipoTelegram; titulo: string; legenda: string; impedido?: string; aviso?: string; antes: () => Promise<void> };

const POR_LOTE = 10; // alguns celulares recusam compartilhar mais do que isso de uma vez
/** Lotes de tamanho parecido: 16 → 8 + 8. */
function emLotes<T>(xs: T[]): T[][] {
  const n = Math.ceil(xs.length / POR_LOTE), tam = Math.ceil(xs.length / n);
  return Array.from({ length: n }, (_, k) => xs.slice(k * tam, (k + 1) * tam));
}
const faixaDe = (lotes: unknown[][], k: number) => {
  const inicio = lotes.slice(0, k).reduce((s, l) => s + l.length, 1);
  return { inicio, fim: inicio + lotes[k].length - 1 };
};

/** Pré-visualização reduzida de uma ou mais artes do mesmo tamanho, com os mesmos botões da tela Compartilhar (baixar em PNG no tamanho cheio, copiar a
 * imagem e o texto, enviar ao Telegram e, no celular, compartilhar). Com várias artes, copiar e baixar uma só ficam em cada arte. A letra se ajusta ao texto; se nem no menor tamanho couber, a arte não sai (nunca se corta texto). */
export default function Folhas({ folhas, largura, altura, escala, prefixo, texto, telegram }: {
  folhas: Folha[]; largura: number; altura: number; escala: number; prefixo: string; texto: string; telegram?: TelegramDaArte;
}) {
  const alvo = useRef<HTMLDivElement>(null);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [coube, setCoube] = useState(true);
  // Fotos prontas para o compartilhamento do celular. Valem só para estas artes.
  const [prontas, setProntas] = useState<{ folhas: Folha[]; lotes: File[][] } | null>(null);
  const [copiado, setCopiado] = useState<number | "texto" | null>(null);
  useEffect(() => {
    let vivo = true;
    const ajustar = () => vivo && alvo.current && setCoube(ajustarArte(alvo.current));
    ajustar();
    carregarFontes().then(ajustar); // a largura das letras muda quando a fonte chega
    return () => {
      vivo = false;
    };
  }, [folhas]);

  const nomeDe = (i: number, ext: string) => `${prefixo}${folhas.length > 1 ? `-${i + 1}-${folhas[i].nome}` : ""}.${ext}`;
  /** Gera as artes uma a uma. JPEG para o celular e o Telegram (metade do tamanho do PNG, sem diferença visível). */
  const gerar = async (tipo: "png" | "jpeg", cada?: (b: Blob, i: number) => Promise<void>, so?: number): Promise<Blob[]> => {
    if (!alvo.current) return [];
    await carregarFontes();
    if (!ajustarArte(alvo.current)) throw new Error("Há texto que não cabe na arte. Encurte para poder baixar.");
    const nos = Array.from(alvo.current.querySelectorAll<HTMLElement>("[data-folha]"));
    const saida: Blob[] = [];
    for (const [i, no] of nos.entries()) {
      if (so !== undefined && i !== so) continue;
      setAndamento(so === undefined && nos.length > 1 ? `Gerando ${i + 1} de ${nos.length}…` : "Gerando…");
      const op = { width: largura, height: altura, pixelRatio: 2, style: { transform: "none", margin: "0" } };
      const b = tipo === "png" ? await toBlob(no, op) : await toCanvas(no, op).then((c) => new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.93)));
      if (!b) throw new Error("Não foi possível gerar a imagem.");
      saida.push(b);
      await cada?.(b, i);
    }
    return saida;
  };
  const executar = async (f: () => Promise<void>) => {
    setErro(null);
    setAndamento("Gerando…");
    try {
      await f();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar a imagem.");
    } finally {
      setAndamento(null);
    }
  };

  const baixar = (so?: number) => executar(async () => {
    await gerar("png", async (b, i) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = nomeDe(i, "png");
      a.click();
      await new Promise((ok) => setTimeout(ok, 250)); // o navegador descarta downloads disparados juntos
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    }, so);
  });
  const marcarCopiado = (x: number | "texto") => {
    setCopiado(x);
    setTimeout(() => setCopiado(null), 2500);
  };
  const copiarImagem = (i: number) => executar(async () => {
    const [b] = await gerar("png", undefined, i); // a área de transferência só aceita PNG, uma imagem por vez
    if (await copiarImagemParaAreaDeTransferencia(b)) marcarCopiado(i);
    else throw new Error("Este navegador não copia imagens. Use o botão de baixar.");
  });
  const copiarTexto = async () => {
    setErro(null);
    if (await copiarParaAreaDeTransferencia(texto)) marcarCopiado("texto");
    else setErro("Não foi possível copiar o texto. Selecione e copie à mão.");
  };

  const varias = folhas.length > 1;
  const gerarParaTelegram = async () => {
    try {
      await telegram?.antes();
      return await gerar("jpeg");
    } finally {
      setAndamento(null);
    }
  };

  // Em dois toques: o celular só abre a folha de compartilhamento logo depois de um toque, e gerar as artes demora mais do que isso.
  const fotos = prontas?.folhas === folhas ? prontas.lotes : null;
  const preparar = () => executar(async () => {
    const bs = await gerar("jpeg");
    setProntas({ folhas, lotes: emLotes(bs.map((b, i) => new File([b], nomeDe(i, "jpg"), { type: "image/jpeg" }))) });
  });
  const compartilhar = async (files: File[]) => {
    setErro(null);
    try {
      if (navigator.canShare?.({ files })) await navigator.share({ files });
      else setErro("Este navegador não compartilha várias imagens. Use o botão de baixar.");
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setErro(e.message); // AbortError: a pessoa fechou sem compartilhar
    }
  };

  const parado = !!andamento || !coube;
  const botao = "inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold disabled:opacity-60";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {ehDispositivoMovel() && (fotos ? fotos.map((l, k) => (
          <button key={k} type="button" onClick={() => compartilhar(l)} disabled={parado} className={`${botao} bg-emerald-600 text-white hover:bg-emerald-700`}>
            <Share2 size={14} /> Compartilhar {fotos.length > 1 ? `${faixaDe(fotos, k).inicio} a ${faixaDe(fotos, k).fim}` : "agora"}
          </button>
        )) : (
          <button type="button" onClick={preparar} disabled={parado} className={`${botao} border border-blue-600 text-blue-700 hover:bg-blue-50`}><Share2 size={14} /> Compartilhar do celular</button>
        ))}
        <button type="button" onClick={() => baixar()} disabled={parado} className={`${botao} bg-blue-600 text-white hover:bg-blue-700`}>
          <Download size={14} /> {varias ? `Baixar as ${folhas.length} artes` : "Baixar imagem"}
        </button>
        {!varias && (
          <button type="button" onClick={() => copiarImagem(0)} disabled={parado} className={`${botao} border border-blue-600 text-blue-700 hover:bg-blue-50`}>
            {copiado === 0 ? <><Check size={14} /> Imagem copiada!</> : <><Copy size={14} /> Copiar imagem</>}
          </button>
        )}
        <button type="button" onClick={copiarTexto} className={`${botao} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
          {copiado === "texto" ? <><Check size={14} /> Copiado!</> : <><Clipboard size={14} /> Copiar texto</>}
        </button>
        {telegram && (
          <EnvioTelegram
            tipo={telegram.tipo} titulo={telegram.titulo} legenda={telegram.legenda} aviso={telegram.aviso} impedido={telegram.impedido ?? (parado ? "Aguarde a imagem" : null)}
            ofereceArquivo gerar={gerarParaTelegram}
          />
        )}
        {andamento && <span className="text-xs text-gray-600" role="status">{andamento}</span>}
      </div>
      {!coube && <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">Há texto que não cabe na arte. Encurte para poder baixar.</p>}
      {erro && <p className="text-xs text-red-600" role="alert">{erro}</p>}
      <div ref={alvo} className="flex flex-wrap gap-2">
        {folhas.map((f, i) => (
          <div key={f.nome}>
            <div style={{ width: largura * escala, height: altura * escala }} className="overflow-hidden rounded border border-gray-300">
              <div data-folha={f.nome} style={{ width: largura, height: altura, transform: `scale(${escala})`, transformOrigin: "top left" }}>{f.corpo}</div>
            </div>
            {varias && (
              <div className="mt-1 flex gap-1.5 text-xs">
                <button type="button" onClick={() => copiarImagem(i)} disabled={parado} aria-label={`Copiar a arte ${i + 1}`} className="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                  {copiado === i ? <><Check size={12} /> Copiada!</> : <><Copy size={12} /> Copiar</>}
                </button>
                <button type="button" onClick={() => baixar(i)} disabled={parado} aria-label={`Baixar a arte ${i + 1}`} className="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                  <Download size={12} /> Baixar
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
