"use client";

import { toPng } from "html-to-image";
import { Download } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";

import { ajustarArte, carregarFontes } from "@/components/producao/ArteComum";

export type Folha = { nome: string; corpo: ReactNode };

/** Pré-visualização reduzida de uma ou mais artes do mesmo tamanho e botão que baixa cada uma em PNG no tamanho cheio. A letra se ajusta ao texto;
 * se nem no menor tamanho couber, a arte não pode ser baixada (nunca se corta texto). */
export default function Folhas({ folhas, largura, altura, escala, prefixo }: { folhas: Folha[]; largura: number; altura: number; escala: number; prefixo: string }) {
  const alvo = useRef<HTMLDivElement>(null);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [coube, setCoube] = useState(true);
  useEffect(() => {
    let vivo = true;
    const ajustar = () => vivo && alvo.current && setCoube(ajustarArte(alvo.current));
    ajustar();
    carregarFontes().then(ajustar); // a largura das letras muda quando a fonte chega
    return () => {
      vivo = false;
    };
  }, [folhas]);

  const baixar = async () => {
    if (!alvo.current) return;
    setGerando(true);
    setErro(null);
    try {
      await carregarFontes();
      if (!ajustarArte(alvo.current)) throw new Error("Há texto que não cabe na arte. Encurte para poder baixar.");
      const nos = Array.from(alvo.current.querySelectorAll<HTMLElement>("[data-folha]"));
      for (const [i, no] of nos.entries()) {
        const a = document.createElement("a");
        a.href = await toPng(no, { width: largura, height: altura, pixelRatio: 2, style: { transform: "none", margin: "0" } });
        a.download = `${prefixo}${nos.length > 1 ? `-${i + 1}-${no.dataset.folha}` : ""}.png`;
        a.click();
        await new Promise((ok) => setTimeout(ok, 250)); // o navegador descarta downloads disparados juntos
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar a imagem.");
    } finally {
      setGerando(false);
    }
  };
  return (
    <div className="space-y-2">
      <button type="button" onClick={baixar} disabled={gerando || !coube} className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
        <Download size={14} /> {gerando ? "Gerando…" : folhas.length > 1 ? `Baixar as ${folhas.length} artes (PNG)` : "Baixar arte (PNG)"}
      </button>
      {!coube && <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">Há texto que não cabe na arte. Encurte para poder baixar.</p>}
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      <div ref={alvo} className="flex flex-wrap gap-2">
        {folhas.map((f) => (
          <div key={f.nome} style={{ width: largura * escala, height: altura * escala }} className="overflow-hidden rounded border border-gray-300">
            <div data-folha={f.nome} style={{ width: largura, height: altura, transform: `scale(${escala})`, transformOrigin: "top left" }}>{f.corpo}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
