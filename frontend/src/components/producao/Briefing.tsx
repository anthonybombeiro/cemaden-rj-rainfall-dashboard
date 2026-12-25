"use client";

import { RefreshCw } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";

import BarraProduto from "@/components/producao/BarraProduto";
import { OrigemChecklist } from "@/components/producao/Plantao";
import { useProduto } from "@/components/producao/useProduto";
import {
  BriefingResposta, CampoBriefing, ConteudoBriefing, dataLonga, diaDoBriefing, extremosDoPeriodo, fetchBriefing, marcarBriefing, Periodo, periodoDeAgora, salvarBriefing, SECOES,
  somarDias, textoBriefing,
} from "@/lib/briefing";

/** Briefing das condições meteorológicas, dois por turno (18 h e 06 h). Abre preenchido com o que o painel já sabe; o técnico confere, edita e digita o
 * número. A arte espera a aprovação do modelo (`NEXT_PUBLIC_MET_EXPERIMENTAL=1`). */
const ARTE_LIBERADA = process.env.NEXT_PUBLIC_MET_EXPERIMENTAL === "1";
const BriefingArte = ARTE_LIBERADA ? lazy(() => import("@/components/producao/BriefingArte")) : null;
const VAZIO = {} as ConteudoBriefing;
const CAMPO = "w-full rounded border border-gray-300 px-2 py-1 text-sm";

export default function Briefing({ origem }: { origem?: OrigemChecklist }) {
  const [periodo, setPeriodo] = useState<Periodo>(() => (origem ? (origem.codigo === "briefing_dia" ? "dia" : "noite") : periodoDeAgora()));
  const [data, setData] = useState<string | undefined>(origem?.data);
  const acoes = useMemo(() => ({
    buscar: () => fetchBriefing(periodo, data),
    montar: (r: BriefingResposta) => r.registro?.conteudo ?? r.sugestao?.conteudo ?? VAZIO,
    salvar: (r: BriefingResposta, numero: string, conteudo: ConteudoBriefing) => salvarBriefing({ data: r.data, periodo: r.periodo, numero, conteudo }),
    marcar: (r: BriefingResposta, enviado: boolean) => marcarBriefing(r.data, r.periodo, enviado),
  }), [periodo, data]);
  const p = useProduto(acoes);
  const { resposta: r, form } = p;

  const ext = extremosDoPeriodo(periodo);
  const curto = (campo: CampoBriefing, rotulo: string, max = 80) => (
    <label className="block text-xs">{rotulo}
      <input value={form?.[campo] ?? ""} maxLength={max} onChange={(e) => form && p.editar({ ...form, [campo]: e.target.value })} className={CAMPO} />
    </label>
  );
  const longo = (campo: CampoBriefing, rotulo: string, linhas: number, max: number) => (
    <label className="block text-xs">{rotulo}
      <textarea value={form?.[campo] ?? ""} rows={linhas} maxLength={max} onChange={(e) => form && p.editar({ ...form, [campo]: e.target.value })} className={`${CAMPO} leading-snug`} />
    </label>
  );
  const texto = r && form ? textoBriefing(r.data, r.periodo, r.ano, p.numero, form) : "";

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(["noite", "dia"] as const).map((x) => (
          <button key={x} type="button" onClick={() => x !== periodo && p.podeSair() && setPeriodo(x)} className={`rounded border px-3 py-1 font-semibold ${x === periodo ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>
            {x === "noite" ? "Noite (18h)" : "Manhã (06h)"}
          </button>
        ))}
        {r && (
          <>
            <span className="text-gray-600">Sai em <b>{dataLonga(diaDoBriefing(r.data, r.periodo))}</b> · turno de {dataLonga(r.data)}</span>
            <button type="button" onClick={() => p.podeSair() && setData(somarDias(r.data, -1))} className="ml-auto rounded border px-2 py-1 hover:bg-gray-50">Turno anterior</button>
            {data && <button type="button" onClick={() => p.podeSair() && setData(undefined)} className="rounded border px-2 py-1 hover:bg-gray-50">Turno atual</button>}
          </>
        )}
      </div>
      {p.erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{p.erro}</p>}
      {!r && !p.erro && <p className="text-xs text-gray-500">Carregando…</p>}
      {r && form && (
        <>
          <BarraProduto titulo="Briefing" resposta={r} numero={p.numero} texto={texto} ocupado={p.ocupado} sujo={p.sujo} onNumero={p.editarNumero} onSalvar={p.salvar} onEnviar={p.enviar} onDesfazer={p.desfazerEnvio} />
          {r.sugestao && (
            <div className="flex flex-wrap items-center gap-2 rounded bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
              <span>
                {r.registro ? "Texto salvo pela equipe." : "Preenchido com os dados do painel. Confira antes de enviar."}
                {!r.registro && !!r.sugestao.faltas.length && <> O painel não tem: <b>{r.sugestao.faltas.join("; ")}</b>.</>}
              </span>
              <button
                type="button" className="ml-auto inline-flex items-center gap-1 rounded border border-blue-300 bg-white px-2 py-0.5 font-semibold hover:bg-blue-100"
                onClick={() => r.sugestao && window.confirm("Trocar todo o texto pelos dados do painel?") && p.editar(r.sugestao.conteudo)}
              >
                <RefreshCw size={12} /> Usar os dados do painel
              </button>
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <fieldset className="space-y-2 rounded-lg border border-gray-200 p-3">
                <legend className="px-1 text-xs font-bold">Cenário atual</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {curto("atual_temperatura", `Temperatura ${ext.atual} registrada`, 60)}
                  {curto("atual_ventos", "Ventos")}
                  {curto("atual_umidade_max", "Umidade máxima", 10)}
                  {curto("atual_umidade_min", "Umidade mínima", 10)}
                </div>
                {longo("atual_texto", "Texto", 3, 600)}
              </fieldset>
              <fieldset className="space-y-2 rounded-lg border border-gray-200 p-3">
                <legend className="px-1 text-xs font-bold">Cenário futuro</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {curto("futuro_temperatura", `Temperatura ${ext.futuro} prevista`, 60)}
                  {curto("futuro_ventos", "Ventos")}
                </div>
                {curto("futuro_chuvas", "Chuvas", 100)}
                {longo("futuro_texto", "Texto", 5, 800)}
              </fieldset>
              <fieldset className="space-y-2 rounded-lg border border-gray-200 p-3">
                <legend className="px-1 text-xs font-bold">Avisos e riscos <span className="font-normal text-gray-500">(em branco não entra)</span></legend>
                {SECOES.map((s) => <div key={s.campo}>{longo(s.campo, s.titulo, s.campo === "aviso" ? 4 : 2, s.campo === "aviso" ? 1500 : s.campo === "ressaca" ? 800 : 600)}</div>)}
              </fieldset>
            </div>
            <div className="space-y-3">
              <div>
                <h3 className="mb-1 text-xs font-bold">Como o texto vai ficar</h3>
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed">{texto}</pre>
              </div>
              {BriefingArte && (
                <Suspense fallback={<p className="text-xs text-gray-500">Carregando a arte…</p>}>
                  <BriefingArte data={r.data} periodo={r.periodo} numero={p.numero} conteudo={form} />
                </Suspense>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
