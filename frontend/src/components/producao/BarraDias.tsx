"use client";

import { ChevronLeft, ChevronRight, History, Undo2 } from "lucide-react";
import type { ReactNode } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { somarDias } from "@/lib/briefing";
import { diaPorExtenso } from "@/lib/historicoProducao";

const SETA = "flex h-9 w-9 shrink-0 items-center justify-center rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-40 sm:h-8 sm:w-8";

type Props = {
  /** O que a data quer dizer. */
  rotulo: "Plantão de" | "Dia"; dia: string; hoje: string; max?: string; detalhe?: ReactNode;
  /** `undefined` = voltar para o atual. */
  onIr: (dia: string | undefined) => void;
  historico: boolean; onHistorico: (aberto: boolean) => void; children?: ReactNode;
};

/** Barra de datas igual em todas as abas de Produção: dia anterior, data, próximo dia, Hoje e Histórico. Fora do dia atual, uma faixa avisa. */
export default function BarraDias({ rotulo, dia, hoje, max = hoje, detalhe, onIr, historico, onHistorico, children }: Props) {
  const fora = dia !== hoje;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <BarraDeslizante linha="gap-2 text-xs">
          <div className={`flex items-center gap-1.5 ${historico ? "opacity-60" : ""}`}>
            <span className="hidden shrink-0 font-semibold text-gray-700 sm:inline">{rotulo}</span>
            <SeletorDia dia={dia} max={max} rotulo={rotulo} onIr={onIr} />
            <button type="button" disabled={!fora && !historico} onClick={() => onIr(undefined)} className="h-9 rounded border border-gray-300 bg-white px-3 font-semibold hover:bg-gray-50 disabled:opacity-40 sm:h-8">Hoje</button>
          </div>
          <BotaoHistorico aberto={historico} onMudar={onHistorico} />
        </BarraDeslizante>
        {/* escolha própria da aba (noite ou manhã, hora): no celular fica na linha de baixo, sempre à vista */}
        {!historico && children && <BarraDeslizante linha="gap-2 text-xs">{children}</BarraDeslizante>}
      </div>
      {!historico && detalhe && <p className="text-xs text-gray-600">{detalhe}</p>}
      {!historico && fora && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          <span>Você está vendo {rotulo === "Dia" ? "" : "o plantão de "}<b>{diaPorExtenso(dia)}</b>, e não o atual.</span>
          <button type="button" onClick={() => onIr(undefined)} className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2 py-1 font-semibold hover:bg-amber-100"><Undo2 size={13} /> Voltar para hoje</button>
        </div>
      )}
    </div>
  );
}

/** ◀ data ▶. Com `ativo`, a data fica destacada quando é ela que está valendo como filtro. */
export function SeletorDia({ dia, max, rotulo = "Dia", ativo, onIr }: { dia: string; max: string; rotulo?: string; ativo?: boolean; onIr: (dia: string) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label="Dia anterior" title="Dia anterior" onClick={() => onIr(somarDias(dia, -1))} className={SETA}><ChevronLeft size={16} /></button>
      <input
        type="date" aria-label={rotulo} value={dia} max={max} onChange={(e) => e.target.value && e.target.value <= max && onIr(e.target.value)}
        className={`h-9 w-36 rounded border bg-white px-2 text-sm sm:h-8 ${ativo ? "border-gray-800 font-semibold ring-1 ring-gray-800" : "border-gray-300"}`}
      />
      <button type="button" aria-label="Próximo dia" title="Próximo dia" disabled={dia >= max} onClick={() => onIr(somarDias(dia, 1))} className={SETA}><ChevronRight size={16} /></button>
    </div>
  );
}

export function BotaoHistorico({ aberto, onMudar }: { aberto: boolean; onMudar: (aberto: boolean) => void }) {
  return (
    <button
      type="button" aria-pressed={aberto} onClick={() => onMudar(!aberto)}
      className={`inline-flex h-9 items-center gap-1.5 rounded border px-3 text-xs font-semibold sm:h-8 ${aberto ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}
    >
      <History size={14} /> {aberto ? "Fechar o histórico" : "Histórico"}
    </button>
  );
}
