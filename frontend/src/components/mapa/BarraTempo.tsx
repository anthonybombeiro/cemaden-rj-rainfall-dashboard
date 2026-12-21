"use client";

import L from "leaflet";
import { Pause, Play, RefreshCw, Settings2, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type LegendaEscala = { rotulo: string; valores: string[]; cores: string[] };

const fmtHora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const fmtData = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
function haQuanto(ms: number, agora: number): string {
  const min = Math.round((agora - ms) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `há ${h} h ${r} min` : `há ${h} h`;
}

/** Barra do tempo do radar/satélite no rodapé do mapa (21/12/2026): fina, da largura do mapa, com a hora do quadro em
 * destaque e a escala de cores numa linha. Não cobre a área central: as estações e a imagem ficam visíveis enquanto anima. */
export default function BarraTempo({
  instantes,
  atual,
  tocando,
  onTocar,
  onQuadro,
  rotuloFonte,
  onAbrirOpcoes,
  onAtualizar,
  atualizando,
  legenda,
  extra,
}: {
  /** Horário (ms UTC) de cada quadro, do mais antigo ao mais novo. */
  instantes: number[];
  atual: number;
  tocando: boolean;
  onTocar: (v: boolean) => void;
  onQuadro: (i: number) => void;
  rotuloFonte: string;
  onAbrirOpcoes: () => void;
  onAtualizar: () => void;
  atualizando: boolean;
  legenda: LegendaEscala | null;
  /** Linha opcional logo acima dos controles (ex.: "estações no horário do quadro"). */
  extra?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    L.DomEvent.disableScrollPropagation(ref.current);
    L.DomEvent.disableClickPropagation(ref.current);
  }, []);
  const n = instantes.length;
  const t = n ? instantes[Math.min(atual, n - 1)] : null;
  const ir = (i: number) => {
    onTocar(false);
    onQuadro(Math.max(0, Math.min(n - 1, i)));
  };
  const botao = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-700 hover:bg-gray-100 disabled:opacity-40";

  return (
    <div ref={ref} className="pointer-events-none absolute inset-x-0 bottom-0 z-[1001] flex flex-col items-center">
      {t !== null && (
        <div className="pointer-events-auto mb-1 rounded-full bg-gray-900/85 px-3 py-1 text-sm font-semibold tabular-nums text-white shadow">
          {fmtHora(t)} <span className="font-normal text-gray-300">· {haQuanto(t, agora)}</span>
          {fmtData(t) !== fmtData(agora) && <span className="ml-1 text-xs font-normal text-gray-300">({fmtData(t)})</span>}
        </div>
      )}
      {extra && <div className="pointer-events-auto mb-1 max-w-[calc(100%-1rem)]">{extra}</div>}
      <div className="pointer-events-auto w-full border-t border-gray-200 bg-white/95 shadow-[0_-2px_6px_rgba(0,0,0,0.08)] backdrop-blur-sm">
        <div className="flex items-center gap-1 px-1.5 py-1 sm:gap-2 sm:px-3">
          <button type="button" className={botao} onClick={() => ir(atual - 1)} disabled={atual <= 0 || n < 2} aria-label="Quadro anterior" title="Quadro anterior">
            <SkipBack size={16} />
          </button>
          <button
            type="button"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
            onClick={() => onTocar(!tocando)}
            disabled={n < 2}
            aria-label={tocando ? "Pausar" : "Animar"}
            title={tocando ? "Pausar" : "Animar"}
          >
            {tocando ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
          </button>
          <button type="button" className={botao} onClick={() => ir(atual + 1)} disabled={atual >= n - 1 || n < 2} aria-label="Próximo quadro" title="Próximo quadro">
            <SkipForward size={16} />
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, n - 1)}
            step={1}
            value={Math.min(atual, Math.max(0, n - 1))}
            onChange={(e) => ir(Number(e.target.value))}
            disabled={n < 2}
            className="mx-1 h-2 min-w-0 flex-1 accent-blue-600"
            aria-label="Escolher o quadro do histórico"
          />
          <span className="hidden whitespace-nowrap text-[11px] tabular-nums text-gray-500 sm:inline">
            {n ? `${Math.min(atual, n - 1) + 1}/${n}` : "—"}
          </span>
          <button
            type="button"
            onClick={onAbrirOpcoes}
            className="flex max-w-[8.5rem] shrink-0 items-center gap-1 truncate rounded-full border border-gray-300 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 sm:max-w-[16rem]"
            title="Trocar o radar/satélite, o produto e a opacidade"
          >
            <Settings2 size={13} className="shrink-0" />
            <span className="truncate">{rotuloFonte}</span>
          </button>
          <button type="button" className={botao} onClick={onAtualizar} disabled={atualizando} aria-label="Atualizar imagens agora" title="Atualizar imagens agora">
            <RefreshCw size={15} className={atualizando ? "animate-spin" : ""} />
          </button>
        </div>
        {legenda && (
          <div className="flex items-center gap-1.5 px-2 pb-1 sm:px-3" title={legenda.rotulo}>
            <span className="shrink-0 text-[9px] font-semibold text-gray-600">{legenda.rotulo.match(/\(([^;)]+)/)?.[1] ?? legenda.rotulo}</span>
            <div className="flex min-w-0 flex-1">
              {legenda.cores.map((cor, i) => (
                <div key={i} className="min-w-0 flex-1 text-center">
                  <div className="h-1.5" style={{ background: cor }} />
                  <span className="block truncate text-[8px] leading-tight text-gray-500">{legenda.valores[i]}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
