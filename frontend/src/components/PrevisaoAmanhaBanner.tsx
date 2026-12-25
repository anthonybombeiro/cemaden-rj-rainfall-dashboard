"use client";

import { useEffect, useState } from "react";

import { CoberturaPrevisao, fetchCoberturaPrevisao, registrarAdiamentoPrevisao } from "@/lib/api";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

// Aviso diário (28/10/2026): a partir das 16 h (Brasília), enquanto a previsão de AMANHÃ não estiver completa — as 11 REDECs e o texto
// geral do estado — aparece esta faixa com o que falta e um botão para abrir o cadastro já no dia seguinte. Some quando fica completo;
// "Lembrar em 30 min" esconde a faixa por meia hora neste navegador e registra o
// adiamento no servidor, para o robô da previsão (backend/core/pontualidade_previsao.py) saber que o atraso foi pedido.

const TZ = "America/Sao_Paulo";
const HORA_AVISO = 16 * 60;
const ADIAR_MS = 30 * 60_000;
const CHAVE_ADIAR = "previsao-amanha-adiado-ate";
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function agoraSP(): { minutos: number; hoje: string } {
  const agora = new Date();
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(agora).map((p) => [p.type, p.value]));
  return { minutos: Number(partes.hour) * 60 + Number(partes.minute), hoje: new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(agora) };
}
const somaDias = (iso: string, n: number) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};
const rotuloDia = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return `${SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};
const lerAdiado = (): number => {
  try {
    return Number(localStorage.getItem(CHAVE_ADIAR) ?? 0) || 0;
  } catch {
    return 0;
  }
};

/** Texto da faixa para o que falta no dia (exportado para teste visual). */
export function mensagemPendencia(c: CoberturaPrevisao): string {
  const dia = rotuloDia(c.data);
  if (c.lancadas === 0) return `A previsão de amanhã (${dia}) ainda não foi cadastrada: faltam as ${c.total} REDECs e o texto geral do estado.`;
  const partes: string[] = [];
  if (c.faltam.length) partes.push(c.faltam.length === 1 ? `1 REDEC (${c.faltam[0]})` : `${c.faltam.length} REDECs`);
  if (!c.texto_geral) partes.push("o texto geral do estado");
  return `A previsão de amanhã (${dia}) está incompleta: falta${partes.length > 1 ? "m" : ""} ${partes.join(" e ")}.`;
}

export default function PrevisaoAmanhaBanner({ onCadastrar, onPendente }: { onCadastrar: (dataIso: string) => void; onPendente?: (pendente: boolean) => void }) {
  const [cob, setCob] = useState<CoberturaPrevisao | null>(null);
  const [adiado, setAdiado] = useState(false);

  useEffect(() => {
    let cancelado = false;
    const consultar = () => {
      if (!cancelado) setAdiado(Date.now() < lerAdiado()); // reavalia a cada consulta: o adiamento de 30 min termina sozinho
      const { minutos, hoje } = agoraSP();
      if (minutos < HORA_AVISO) {
        if (!cancelado) setCob(null); // antes das 16 h não avisa
        return;
      }
      fetchCoberturaPrevisao([somaDias(hoje, 1)])
        .then((r) => {
          if (!cancelado) setCob(r[0] ?? null);
        })
        .catch(() => {});
    };
    consultar();
    const parar = intervaloVisivel(consultar, 120_000);
    return () => {
      cancelado = true;
      parar();
    };
  }, []);

  const pendente = !!cob && !cob.completo;
  useEffect(() => {
    onPendente?.(pendente);
  }, [pendente, onPendente]);

  if (!cob || cob.completo || adiado) return null;
  const adiar = () => {
    const ate = Date.now() + ADIAR_MS;
    try {
      localStorage.setItem(CHAVE_ADIAR, String(ate));
    } catch {
      /* sem armazenamento: adia só nesta sessão */
    }
    setAdiado(true);
    registrarAdiamentoPrevisao(cob.data).catch(() => {}); // sem rede: a faixa some do mesmo jeito
  };
  return (
    // 02/12/2026: UMA linha em qualquer tela (antes eram 3 no celular): texto curto no celular, completo no título.
    <div className="flex items-center gap-2 bg-amber-500 px-3 py-1 text-[11px] font-bold leading-tight text-black sm:gap-3 sm:px-4 sm:text-sm" role="status" title={mensagemPendencia(cob)}>
      <span className="min-w-0 flex-1 truncate">
        ⏰ <span className="sm:hidden">Previsão de amanhã pendente</span>
        <span className="hidden sm:inline">{mensagemPendencia(cob)}</span>
      </span>
      <span className="flex shrink-0 gap-1.5 sm:gap-2">
        <button type="button" onClick={() => onCadastrar(cob.data)} className="rounded bg-black px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-gray-800 sm:px-2.5 sm:text-xs">
          Cadastrar<span className="hidden sm:inline"> agora</span>
        </button>
        <button type="button" onClick={adiar} className="rounded border border-black/40 px-2 py-0.5 text-[11px] font-semibold hover:bg-black/10 sm:px-2.5 sm:text-xs" title="Lembrar em 30 min">
          <span className="sm:hidden">30 min</span>
          <span className="hidden sm:inline">Lembrar em 30 min</span>
        </button>
      </span>
    </div>
  );
}
