"use client";

import { Check, History, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";

import { usePode } from "@/lib/permissoes";
import { acaoPendencia, criarPendencia, dataBr, fetchPendencias, PendenciaTecnica, semPonto } from "@/lib/producaoMet";

const CAMPO = "rounded border border-gray-300 bg-white px-2 py-1 text-sm";
const dia = (iso: string) => dataBr(`${iso}T12:00:00`);
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Pendências técnicas (internet, VPN, equipamentos): abertas uma vez, aparecem no livro de todo turno até alguém marcar como resolvidas. Gravam na
 * hora, sem depender de "Salvar registro do turno", porque valem para todos os turnos. */
export default function PendenciasTecnicas({ data, itens, categorias, onMudou }: { data: string; itens: PendenciaTecnica[]; categorias: { id: string; rotulo: string }[]; onMudou: () => Promise<void> }) {
  const edita = usePode("meteorologia");
  const [nova, setNova] = useState<{ categoria: string; descricao: string; desde: string } | null>(null);
  const [resolvendo, setResolvendo] = useState<{ id: number; solucao: string } | null>(null);
  const [historico, setHistorico] = useState<PendenciaTecnica[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const executar = async (acao: () => Promise<unknown>, depois?: () => void) => {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
      depois?.();
      await onMudou();
      if (historico) setHistorico((await fetchPendencias()).pendencias);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao gravar.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <section aria-label="Pendências técnicas" className="space-y-2 rounded border border-gray-200 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-bold">Pendências técnicas</h3>
        <button type="button" disabled={ocupado} onClick={() => (historico ? setHistorico(null) : executar(async () => setHistorico((await fetchPendencias()).pendencias)))} className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-gray-50"><History size={12} /> {historico ? "Fechar histórico" : "Histórico"}</button>
        {edita && !nova && <button type="button" onClick={() => setNova({ categoria: categorias[0].id, descricao: "", desde: data })} className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-gray-50"><Plus size={12} /> Nova pendência</button>}
      </div>
      {erro && <p className="rounded bg-red-50 px-2 py-1 text-red-700">{erro}</p>}
      {nova && (
        <div className="flex flex-wrap items-end gap-2 rounded bg-gray-50 p-2">
          <label className="flex flex-col gap-0.5">Tipo
            <select value={nova.categoria} onChange={(e) => setNova({ ...nova, categoria: e.target.value })} className={CAMPO}>{categorias.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}</select>
          </label>
          <label className="flex min-w-48 flex-1 flex-col gap-0.5">O que está acontecendo
            <input value={nova.descricao} maxLength={300} onChange={(e) => setNova({ ...nova, descricao: e.target.value })} placeholder="Ex.: para de funcionar durante a madrugada" className={CAMPO} />
          </label>
          <label className="flex flex-col gap-0.5">Desde
            <input type="date" value={nova.desde} max={data} onChange={(e) => setNova({ ...nova, desde: e.target.value })} className={CAMPO} />
          </label>
          <button type="button" disabled={ocupado || !nova.descricao.trim() || !nova.desde} onClick={() => executar(() => criarPendencia({ data, ...nova }), () => setNova(null))} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Registrar</button>
          <button type="button" onClick={() => setNova(null)} className="rounded border bg-white px-2 py-1.5 hover:bg-gray-100">Cancelar</button>
        </div>
      )}
      {itens.length === 0 && <p className="text-gray-500">Nenhuma pendência neste turno.</p>}
      <ul className="space-y-1.5">
        {itens.map((p) => (
          <li key={p.id} className={`rounded border px-2 py-1.5 ${p.resolvida ? "border-emerald-200 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1"><b>{p.categoria_rotulo}:</b> {semPonto(p.descricao)} <span className="text-gray-600">(desde {dia(p.desde)}{p.resolvida ? `; resolvida em ${quando(p.resolvida.em)} por ${p.resolvida.por}` : ""})</span>{p.resolvida?.solucao ? ` Solução: ${semPonto(p.resolvida.solucao)}.` : ""}</span>
              {edita && !p.resolvida && resolvendo?.id !== p.id && <button type="button" onClick={() => setResolvendo({ id: p.id, solucao: "" })} className="inline-flex items-center gap-1 rounded border border-emerald-600 bg-white px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"><Check size={12} /> Resolvida</button>}
              {edita && p.resolvida && <button type="button" disabled={ocupado} onClick={() => executar(() => acaoPendencia(p.id, "reabrir"))} className="inline-flex items-center gap-1 rounded border bg-white px-2 py-1 hover:bg-gray-50"><RotateCcw size={12} /> Reabrir</button>}
            </div>
            {resolvendo?.id === p.id && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <input aria-label="Como foi resolvida" value={resolvendo.solucao} maxLength={300} onChange={(e) => setResolvendo({ ...resolvendo, solucao: e.target.value })} placeholder="Como foi resolvida (opcional)" className={`${CAMPO} min-w-48 flex-1`} />
                <button type="button" disabled={ocupado} onClick={() => executar(() => acaoPendencia(p.id, "resolver", resolvendo.solucao), () => setResolvendo(null))} className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">Confirmar</button>
                <button type="button" onClick={() => setResolvendo(null)} className="rounded border bg-white px-2 py-1.5 hover:bg-gray-100">Cancelar</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {historico && (
        <div className="border-t pt-2">
          <p className="font-semibold">Histórico (as 100 mais recentes)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {historico.map((p) => <li key={p.id}>{p.categoria_rotulo}: {semPonto(p.descricao)}. Desde {dia(p.desde)}, registrada por {p.criada_por}. {p.resolvida ? `Resolvida em ${quando(p.resolvida.em)} por ${p.resolvida.por}${p.resolvida.solucao ? `: ${semPonto(p.resolvida.solucao)}` : ""}.` : "Em aberto."}</li>)}
            {historico.length === 0 && <li>Nenhuma pendência registrada até agora.</li>}
          </ul>
        </div>
      )}
    </section>
  );
}
