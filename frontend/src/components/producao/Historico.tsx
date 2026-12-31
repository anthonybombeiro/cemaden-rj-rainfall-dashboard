"use client";

import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useState } from "react";

import { fetchHistorico, ItemHistorico, mesDe, mesPorExtenso, RespostaHistorico, somarMeses, TipoHistorico } from "@/lib/historicoProducao";
import { fmtDataHora } from "@/lib/nivelMonitoramento";

const COR: Record<ItemHistorico["cor"], string> = { ok: "bg-emerald-100 text-emerald-900", pendente: "bg-amber-100 text-amber-900", neutro: "bg-gray-200 text-gray-700" };
const SETA = "flex h-9 w-10 shrink-0 items-center justify-center rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-40 sm:h-8 sm:w-8";
const semana = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

/** Lista do que já foi feito em uma aba de Produção, por mês ou por busca (últimos 12 meses, ou desde o começo nos tipos com registros antigos). Uma linha no computador, um cartão no celular. */
export default function Historico({ tipo, dica, onAbrir }: { tipo: TipoHistorico; dica?: string; onAbrir: (i: ItemHistorico) => void }) {
  const atual = mesDe(new Date());
  const [mes, setMes] = useState(atual);
  const [digitado, setDigitado] = useState("");
  const [busca, setBusca] = useState("");
  const [r, setR] = useState<RespostaHistorico | null>(null);
  const [anoBusca, setAnoBusca] = useState(""); // vazio = todos os anos
  const [primeiro, setPrimeiro] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setBusca(digitado.trim()), 500); // uma consulta só, depois que a pessoa para de digitar
    return () => clearTimeout(t);
  }, [digitado]);
  useEffect(() => {
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setR(null);
    setErro(null);
    fetchHistorico(tipo, mes, busca, anoBusca).then((x) => { if (vivo) { setR(x); setPrimeiro(x.primeiro ?? null); } }).catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar o histórico."));
    return () => {
      vivo = false;
    };
  }, [tipo, mes, busca, anoBusca, vez]);
  const anoAtual = Number(atual.slice(0, 4));
  const anoInicial = primeiro ? Number(primeiro.slice(0, 4)) : anoAtual;
  const irAoAno = (ano: string) => {
    const alvo = `${ano}-${mes.slice(5)}`;
    setMes(alvo > atual ? atual : primeiro && alvo < primeiro ? primeiro : alvo);
  };
  return (
    <section className="space-y-3" aria-label="Histórico">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <button type="button" aria-label="Mês anterior" disabled={!!busca || (!!primeiro && mes <= primeiro)} onClick={() => setMes(somarMeses(mes, -1))} className={SETA}><ChevronLeft size={16} /></button>
          <b className={`flex-1 text-center text-sm sm:w-40 sm:flex-none ${busca ? "opacity-50" : ""}`}>{mesPorExtenso(mes)}</b>
          <button type="button" aria-label="Próximo mês" disabled={!!busca || mes >= atual} onClick={() => setMes(somarMeses(mes, 1))} className={SETA}><ChevronRight size={16} /></button>
          {anoInicial < anoAtual && (
            <select value={busca ? anoBusca : mes.slice(0, 4)} aria-label="Ano" onChange={(e) => (busca ? setAnoBusca(e.target.value) : irAoAno(e.target.value))} className="h-9 rounded border border-gray-300 bg-white px-2 text-sm sm:h-8">
              {busca && <option value="">Todos os anos</option>}
              {Array.from({ length: anoAtual - anoInicial + 1 }, (_, i) => anoAtual - i).map((a) => <option key={a}>{a}</option>)}
            </select>
          )}
        </div>
        <label className="relative flex w-full items-center sm:w-80">
          <Search size={15} className="pointer-events-none absolute left-2 text-gray-500" />
          <input value={digitado} onChange={(e) => setDigitado(e.target.value)} placeholder="Buscar por número ou palavra" aria-label="Buscar no histórico" className="h-9 w-full rounded border border-gray-300 px-8 text-sm sm:h-8" />
          {digitado && <button type="button" aria-label="Limpar a busca" onClick={() => { setDigitado(""); setBusca(""); }} className="absolute right-1 rounded p-1.5 text-gray-500 hover:bg-gray-100"><X size={14} /></button>}
        </label>
        {r && <span className="text-gray-600">{r.total === 1 ? "1 registro" : `${r.total} registros`}{!busca ? "" : anoBusca ? ` em ${anoBusca}` : r.primeiro ? ` desde ${mesPorExtenso(r.primeiro)}` : " nos últimos 12 meses"}{r.total > r.itens.length ? ` · mostrando os ${r.itens.length} mais recentes` : ""}</span>}
      </div>
      {dica && <p className="text-xs text-gray-600">{dica}</p>}
      {erro && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}
          <button type="button" onClick={() => setVez((n) => n + 1)} className="rounded border border-red-300 bg-white px-2 py-1 font-semibold">Tentar de novo</button>
        </p>
      )}
      {!r && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
      {r && !r.itens.length && <p className="rounded bg-gray-50 p-3 text-sm text-gray-600">{busca ? "Nada encontrado com essa busca." : `Nenhum registro em ${mesPorExtenso(mes)}.`}</p>}
      {!!r?.itens.length && (
        <ul className="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white">
          {r.itens.map((i) => (
            <li key={i.chave}>
              <button type="button" onClick={() => onAbrir(i)} className="grid w-full grid-cols-[3.25rem_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-2.5 text-left hover:bg-blue-50 focus-visible:bg-blue-50">
                <span className="text-center leading-tight">
                  <b className="block text-sm tabular-nums">{i.dia.slice(8)}/{i.dia.slice(5, 7)}</b>
                  <span className="block text-[11px] text-gray-500">{busca && i.dia.slice(0, 4) !== atual.slice(0, 4) ? i.dia.slice(0, 4) : semana(i.dia)}</span>
                </span>
                <span className="min-w-0 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><b className="text-sm">{i.titulo}</b><span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${COR[i.cor]}`}>{i.situacao}</span></span>
                  {i.trecho && <span className="line-clamp-2 text-xs text-gray-700">{i.trecho}</span>}
                  {(i.por || i.em) && <span className="block text-[11px] text-gray-500">{[i.por, i.em && fmtDataHora(i.em)].filter(Boolean).join(" · ")}</span>}
                </span>
                <ChevronRight size={18} className="mt-1 text-gray-400" aria-label="Abrir" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
