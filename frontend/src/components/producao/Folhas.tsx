"use client";

import { toBlob, toCanvas } from "html-to-image";
import { Check, Clipboard, Copy, Download, Send, Share2 } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";

import { ajustarArte, carregarFontes } from "@/components/producao/ArteComum";
import { LoteTelegram } from "@/lib/briefing";
import { hhmm } from "@/lib/producaoMet";
import { copiarImagemParaAreaDeTransferencia, copiarParaAreaDeTransferencia, ehDispositivoMovel } from "@/lib/shareExport";

export type Folha = { nome: string; corpo: ReactNode };
/** Envio das artes ao grupo do Telegram. `antes` confere e salva o que for preciso; false = a pessoa desistiu. */
export type EnvioTelegram = {
  bloqueio?: string; enviado: { em: string; por: string } | null; antes: () => Promise<boolean>; enviar: (l: LoteTelegram) => Promise<unknown>;
};

const POR_LOTE = 10; // máximo do álbum do Telegram e do compartilhamento do celular
/** Lotes de tamanho parecido, para nenhum ficar com uma arte só (o álbum exige pelo menos 2): 16 → 8 + 8. */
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
  folhas: Folha[]; largura: number; altura: number; escala: number; prefixo: string; texto: string; telegram?: EnvioTelegram;
}) {
  const alvo = useRef<HTMLDivElement>(null);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [coube, setCoube] = useState(true);
  const [comoArquivo, setComoArquivo] = useState(false);
  // Lotes do Telegram que faltam depois de uma falha no meio, e fotos prontas para o compartilhamento do celular. Valem só para estas artes.
  const [falta, setFalta] = useState<{ folhas: Folha[]; lotes: Blob[][]; proximo: number; reenviar: boolean; comoArquivo: boolean } | null>(null);
  const [prontas, setProntas] = useState<{ folhas: Folha[]; lotes: File[][] } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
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
    setAviso(null);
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
  const resta = falta?.folhas === folhas ? falta : null;
  const enviarTelegram = () => telegram && executar(async () => {
    let lotes = resta?.lotes ?? [], proximo = resta?.proximo ?? 0;
    const reenviar = resta?.reenviar ?? !!telegram.enviado, arquivo = resta?.comoArquivo ?? comoArquivo;
    if (!resta) {
      if (telegram.enviado && !window.confirm(`${varias ? "Estas artes já foram enviadas" : "Esta arte já foi enviada"} às ${hhmm(telegram.enviado.em)} por ${telegram.enviado.por}. Enviar de novo?`)) return;
      if (!(await telegram.antes())) return;
      lotes = emLotes(await gerar("jpeg"));
    }
    const total = lotes.reduce((s, l) => s + l.length, 0);
    for (; proximo < lotes.length; proximo++) {
      const { inicio, fim } = faixaDe(lotes, proximo);
      setAndamento(`Enviando ${inicio} a ${fim} de ${total}…`);
      try {
        await telegram.enviar({ imagens: lotes[proximo], lote: proximo + 1, lotes: lotes.length, inicio, total, comoArquivo: arquivo, reenviar });
      } catch (e) {
        if (proximo > 0) setFalta({ folhas, lotes, proximo, reenviar, comoArquivo: arquivo });
        throw new Error(`${proximo > 0 ? `As artes 1 a ${inicio - 1} já chegaram ao grupo; faltam da ${inicio} à ${total}. ` : ""}${(e instanceof Error ? e.message : "Falha ao enviar.").replace(proximo > 0 ? " Nada foi enviado." : "\0", "")}`);
      }
    }
    setFalta(null);
    setAviso(total > 1 ? `${total} artes enviadas ao grupo do Telegram.` : "Arte enviada ao grupo do Telegram.");
  });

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
        {telegram && (
          <button type="button" onClick={enviarTelegram} disabled={parado || !!telegram.bloqueio} title={telegram.bloqueio} className={`${botao} bg-blue-600 text-white hover:bg-blue-700`}>
            <Send size={14} /> {resta ? "Enviar as que faltam" : telegram.enviado ? "Reenviar ao Telegram" : "Enviar ao Telegram"}
          </button>
        )}
        {ehDispositivoMovel() && (fotos ? fotos.map((l, k) => (
          <button key={k} type="button" onClick={() => compartilhar(l)} disabled={parado} className={`${botao} bg-emerald-600 text-white hover:bg-emerald-700`}>
            <Share2 size={14} /> Compartilhar {fotos.length > 1 ? `${faixaDe(fotos, k).inicio} a ${faixaDe(fotos, k).fim}` : "agora"}
          </button>
        )) : (
          <button type="button" onClick={preparar} disabled={parado} className={`${botao} border border-blue-600 text-blue-700 hover:bg-blue-50`}><Share2 size={14} /> Compartilhar do celular</button>
        ))}
        <button type="button" onClick={() => baixar()} disabled={parado} className={`${botao} ${telegram ? "border border-blue-600 text-blue-700 hover:bg-blue-50" : "bg-blue-600 text-white hover:bg-blue-700"}`}>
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
        {andamento && <span className="text-xs text-gray-600" role="status">{andamento}</span>}
      </div>
      {telegram && !resta && (
        <label className="flex items-center gap-1.5 text-xs text-gray-700">
          <input type="checkbox" checked={comoArquivo} onChange={(e) => setComoArquivo(e.target.checked)} /> Enviar ao Telegram como arquivo (qualidade original; como foto, o Telegram comprime)
        </label>
      )}
      {telegram?.bloqueio && <p className="text-xs text-amber-800">{telegram.bloqueio}</p>}
      {telegram?.enviado && <p className="text-xs text-gray-600">{varias ? "Artes enviadas" : "Arte enviada"} ao Telegram às {hhmm(telegram.enviado.em)} por {telegram.enviado.por}. Depois de publicar no Instagram, use “Marcar como enviado”.</p>}
      {aviso && <p className="text-xs font-semibold text-emerald-700" role="status">{aviso}</p>}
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
