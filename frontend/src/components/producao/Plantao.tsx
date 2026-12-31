"use client";

import { Check, Circle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import BarraDias from "@/components/producao/BarraDias";
import FaixaLimiares from "@/components/producao/FaixaLimiares";
import Historico from "@/components/producao/Historico";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { Checklist, dataCurta, fetchChecklist, hhmm, marcarItem, completarItem, plantaoAtual } from "@/lib/producaoMet";
import { usePode } from "@/lib/permissoes";

export type SubMet = "plantao" | "informativo" | "panorama" | "briefing" | "tendencia" | "boletim" | "acumulados" | "resumo" | "aviso" | "livro" | "suporte";
/** Turno e item do checklist de onde a tela foi aberta. */
export type OrigemChecklist = { data: string; codigo: string };

/** Checklist do plantão (07 h → 07 h) do Protocolo de Meteorologia: horários, item atual em destaque, "feito" com quem e quando (compartilhado entre
 * os técnicos) e as pendências que o turno anterior deixou. Os alertas de limiar ficam no topo. */
export default function Plantao({ onAbrir }: { onAbrir?: (sub: SubMet, origem?: OrigemChecklist) => void }) {
  const edita = usePode("meteorologia");
  const [dados, setDados] = useState<Checklist | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [turno, setTurno] = useState<string | undefined>(undefined);
  const [historico, setHistorico] = useState(false);

  const pedido = useRef(0);
  const carregar = useCallback(async () => {
    const n = ++pedido.current; // trocando de dia rápido, só vale a resposta do último
    try {
      const d = await fetchChecklist(turno);
      if (n !== pedido.current) return;
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar o checklist.");
    }
  }, [turno]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
    return intervaloVisivel(carregar, 60_000);
  }, [carregar]);

  const alternar = async (codigo: string, feito: boolean) => {
    if (!dados) return;
    setSalvando(codigo);
    try {
      await marcarItem(dados.data, codigo, feito);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao marcar.");
    } finally {
      setSalvando(null);
    }
  };
  const completar = async (codigo: string, nome: "numero" | "instagram_hora", campo: HTMLInputElement, atual: string) => {
    if (!dados || campo.value.trim() === atual) return;
    try {
      await completarItem(dados.data, codigo, { [nome]: campo.value.trim() });
      await carregar();
    } catch (e) {
      campo.value = atual;
      setErro(e instanceof Error ? e.message : "Falha ao gravar.");
    }
  };
  const atalho: Record<string, SubMet> = { acumulados_criar: "acumulados", acumulados_enviar: "acumulados", briefing_noite: "briefing", briefing_dia: "briefing", tendencia: "tendencia", resumo_plantao: "resumo", passagem: "livro" };
  const feitos = dados?.itens.filter((i) => i.feito).length ?? 0;
  const atual = plantaoAtual();
  const irPara = (dia: string | undefined) => {
    setHistorico(false);
    setTurno(dia === atual ? undefined : dia);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <BarraDias rotulo="Plantão de" dia={turno ?? atual} hoje={atual} onIr={irPara} historico={historico} onHistorico={setHistorico} />
      {historico && <Historico tipo="plantao" dica="Plantões com alguma marca no checklist." onAbrir={(i) => irPara(i.ref.data)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
      <FaixaLimiares />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold">
          Plantão {dados ? `de ${dataCurta(dados.data)} (07h → 07h)` : ""}
          {dados && (
            <span className="ml-2 font-normal text-gray-500">
              {feitos} de {dados.itens.length} feitos
            </span>
          )}
        </h2>
          <button type="button" onClick={carregar} className="rounded border p-1 hover:bg-gray-50" aria-label="Atualizar">
            <RefreshCw size={14} />
          </button>
      </div>
      {erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
      {dados && dados.pendencias_anteriores.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <b>Pendências do turno anterior ({dataCurta(dados.pendencias_anteriores[0].data)}):</b> {dados.pendencias_anteriores.map((p) => `${p.hora ?? ""} ${p.titulo}`.trim()).join(" · ")}
          <div className="mt-0.5 text-[11px]">Se der, resolva; se não, avise o próximo técnico.</div>
        </div>
      )}
      <ol className="space-y-1.5">
        {dados?.itens.map((i) => {
          const atual = dados.proximo === i.codigo;
          const cor = i.feito ? "border-emerald-200 bg-emerald-50" : atual ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300" : i.atrasado ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-white";
          return (
            <li key={i.codigo} className={`flex flex-wrap items-start gap-3 rounded-lg border px-3 py-2 sm:flex-nowrap ${cor}`}>
              <button type="button" disabled={!edita || salvando === i.codigo} onClick={() => alternar(i.codigo, !i.feito)} className="mt-0.5 shrink-0" aria-label={i.feito ? `Desmarcar: ${i.titulo}` : `Marcar como feito: ${i.titulo}`}>
                {i.feito ? <Check size={18} className="rounded-full bg-emerald-600 p-0.5 text-white" /> : <Circle size={18} className={atual ? "text-blue-600" : "text-gray-400"} />}
              </button>
              <span className="w-12 shrink-0 text-xs font-bold tabular-nums text-gray-600">{i.hora ?? "no dia"}</span>
              <span className="min-w-0 flex-1 text-sm">
                <span className={i.feito ? "text-gray-500 line-through" : "font-semibold"}>{i.titulo}</span>
                {i.condicional && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">se houver</span>}
                {i.detalhe && <span className="block text-[11px] text-gray-500">{i.detalhe}</span>}
                {i.feito && (
                  <span className="block text-[11px] text-emerald-700">
                    {i.feito.por} às {hhmm(i.feito.em)}
                  </span>
                )}
                {!i.feito && i.atrasado && <span className="block text-[11px] font-semibold text-amber-700">atrasado</span>}
              </span>
              {i.numerado && i.feito && (
                <span className="flex w-full shrink-0 items-center justify-end gap-2 text-xs text-gray-700 sm:w-auto">
                <label className="flex items-center gap-1">nº
                  <input
                    key={i.feito.numero ?? ""} defaultValue={i.feito.numero ?? ""} disabled={!edita} inputMode="numeric" maxLength={5} aria-label={`Número: ${i.titulo}`}
                    onBlur={(e) => completar(i.codigo, "numero", e.target, String(i.feito?.numero ?? ""))} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className={`w-16 rounded border bg-white px-1.5 py-0.5 text-sm ${i.feito.numero ? "border-gray-300" : "border-amber-500"}`}
                  />
                </label>
                <label className="flex items-center gap-1" title="Hora da postagem no Instagram (opcional)">Instagram
                  <input
                    key={i.feito.instagram_hora} type="time" disabled={!edita} defaultValue={i.feito.instagram_hora} aria-label={`Hora no Instagram: ${i.titulo}`}
                    onBlur={(e) => completar(i.codigo, "instagram_hora", e.target, i.feito?.instagram_hora ?? "")} className="w-28 rounded border border-gray-300 bg-white px-1 py-0.5 text-sm"
                  />
                </label>
                </span>
              )}
              {atalho[i.codigo] && onAbrir && (
                <button type="button" onClick={() => onAbrir(atalho[i.codigo], dados ? { data: dados.data, codigo: i.codigo } : undefined)} className="shrink-0 rounded border border-gray-300 px-2 py-0.5 text-[11px] font-semibold text-gray-700 hover:bg-white">
                  Abrir
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {!dados && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
      </div>
    </div>
  );
}
