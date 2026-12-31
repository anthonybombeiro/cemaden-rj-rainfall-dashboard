"use client";

import { lazy, Suspense, useMemo, useState } from "react";

import BarraDias from "@/components/producao/BarraDias";
import BarraProduto from "@/components/producao/BarraProduto";
import Historico from "@/components/producao/Historico";
import { OrigemChecklist } from "@/components/producao/Plantao";
import TextoImportado from "@/components/producao/TextoImportado";
import { useProduto } from "@/components/producao/useProduto";
import { CorpoTendencia, DiaTendencia, diaMes, diaSemana, diasSemTexto, fetchTendencia, marcarTendencia, salvarTendencia, somarDias, TendenciaResposta, textoTendencia } from "@/lib/briefing";
import { ICONES_TEMPO } from "@/lib/meteorologia";
import { usePode } from "@/lib/permissoes";
import { plantaoAtual } from "@/lib/producaoMet";

/** Tendência meteorológica dos próximos dias (segunda e quinta). Os dias que já têm previsão cadastrada vêm preenchidos; o resto o técnico completa. */
const TendenciaArte = lazy(() => import("@/components/producao/TendenciaArte"));
const MAX_DIAS = 5;
const CAMPO = "w-full rounded border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100 disabled:text-gray-600";
const inteiro = (v: string) => (/^-?\d+$/.test(v) ? Number(v) : null);

export default function Tendencia({ origem }: { origem?: OrigemChecklist }) {
  const edita = usePode("meteorologia");
  const [data, setData] = useState<string | undefined>(origem?.data);
  const acoes = useMemo(() => ({
    buscar: () => fetchTendencia(data),
    montar: (r: TendenciaResposta): CorpoTendencia => {
      const de = r.registro?.dias.length ? r.registro : r.sugestao;
      return { resumo: r.registro?.resumo ?? "", dias: de?.dias ?? [] };
    },
    salvar: (r: TendenciaResposta, numero: string, f: CorpoTendencia) => salvarTendencia({ data: r.data, numero, ...f }),
    marcar: (r: TendenciaResposta, enviado: boolean) => marcarTendencia(r.data, enviado),
  }), [data]);
  const p = useProduto(acoes);
  const { resposta: r, form } = p;
  const mudarDia = (i: number, d: Partial<DiaTendencia>) => form && p.editar({ ...form, dias: form.dias.map((x, j) => (j === i ? { ...x, ...d } : x)) });
  const mover = (n: number) => form && p.editar({ ...form, dias: form.dias.map((d) => ({ ...d, data: somarDias(d.data, n) })) });
  const texto = r && form ? textoTendencia(r.ano, p.numero, form.resumo, form.dias) : "";
  const vazios = form ? diasSemTexto(form.dias).map((d) => diaMes(d.data)).join(", ") : "";
  const enviar = () => {
    if (!vazios || window.confirm(`Sem texto: ${vazios}. Esses dias não entram na mensagem. Marcar como enviada assim mesmo?`)) p.enviar();
  };
  const telegram = r && edita ? {
    tipo: "tendencia" as const, titulo: `Tendência nº ${p.numero}/${r.ano}`, legenda: texto,
    impedido: p.numero ? undefined : "Digite o número da tendência primeiro.", aviso: vazios ? `Sem texto: ${vazios}.` : undefined, antes: p.gravarAntes,
  } : undefined;
  const [historico, setHistorico] = useState(false);
  const atual = plantaoAtual();
  const irPara = (dia: string | undefined) => {
    const novo = dia === atual ? undefined : dia;
    if (novo !== data && !p.podeSair()) return;
    setHistorico(false);
    setData(novo);
  };
  const botao = "rounded border px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-50";

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <BarraDias
        rotulo="Plantão de" dia={data ?? atual} hoje={atual} onIr={irPara} historico={historico} onHistorico={setHistorico}
        detalhe="A tendência sai às segundas e quintas."
      />
      {historico && <Historico tipo="tendencia" onAbrir={(i) => irPara(i.ref.data)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
      {p.erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{p.erro}</p>}
      {!r && !p.erro && <p className="text-xs text-gray-500">Carregando…</p>}
      {r?.registro?.texto_original && <TextoImportado titulo="Tendência" numero={r.registro.numero} ano={r.ano} em={r.registro.enviado_em} texto={r.registro.texto_original} repetidoEm={r.numeracao.repetido_em} />}
      {r && form && !r.registro?.texto_original && (
        <>
          <BarraProduto titulo="Tendência" resposta={r} numero={p.numero} texto={texto} ocupado={p.ocupado} sujo={p.sujo} onNumero={p.editarNumero} onSalvar={p.salvar} onEnviar={enviar} onDesfazer={p.desfazerEnvio} />
          {!r.registro && !!r.sugestao?.sem_previsao.length && (
            <p className="rounded bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
              Ainda não há previsão cadastrada no painel para <b>{r.sugestao.sem_previsao.map(diaMes).join(", ")}</b>: preencha esses dias à mão.
            </p>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <fieldset disabled={!edita} className="min-w-0 space-y-3">
              <label className="block text-xs font-bold">Resumo do período
                <textarea value={form.resumo} rows={4} maxLength={1500} onChange={(e) => p.editar({ ...form, resumo: e.target.value })} className={`${CAMPO} font-normal leading-snug`} />
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <b className="mr-1">Dias</b>
                <button type="button" className={botao} onClick={() => mover(-1)}>Começar 1 dia antes</button>
                <button type="button" className={botao} onClick={() => mover(1)}>Começar 1 dia depois</button>
                <button type="button" className={botao} disabled={form.dias.length <= 1} onClick={() => p.editar({ ...form, dias: form.dias.slice(0, -1) })}>Tirar o último</button>
                <button
                  type="button" className={botao} disabled={form.dias.length >= MAX_DIAS || !form.dias.length}
                  onClick={() => p.editar({ ...form, dias: [...form.dias, { data: somarDias(form.dias[form.dias.length - 1].data, 1), texto: "", tmax: null, tmin: null, icone: "" }] })}
                >
                  Mais um dia
                </button>
              </div>
              {form.dias.map((d, i) => (
                <fieldset key={i} className="space-y-2 rounded-lg border border-gray-200 p-3">
                  <legend className="px-1 text-xs font-bold">{diaSemana(d.data)} ({diaMes(d.data)})</legend>
                  <textarea value={d.texto} rows={3} maxLength={500} aria-label={`Texto de ${diaMes(d.data)}`} placeholder="Céu e chuva; umidade, se for o caso; ventos. As temperaturas entram sozinhas." onChange={(e) => mudarDia(i, { texto: e.target.value })} className={`${CAMPO} leading-snug`} />
                  <div className="grid grid-cols-[5rem_5rem_1fr] gap-2">
                    <label className="text-xs">Mín. °C<input type="number" min={-10} max={50} step={1} value={d.tmin ?? ""} onChange={(e) => mudarDia(i, { tmin: inteiro(e.target.value) })} className={CAMPO} /></label>
                    <label className="text-xs">Máx. °C<input type="number" min={-10} max={50} step={1} value={d.tmax ?? ""} onChange={(e) => mudarDia(i, { tmax: inteiro(e.target.value) })} className={CAMPO} /></label>
                    <label className="text-xs">Imagem do tempo
                      <select value={d.icone} onChange={(e) => mudarDia(i, { icone: e.target.value })} className={CAMPO}>
                        <option value="">Sem imagem</option>
                        {ICONES_TEMPO.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                      </select>
                    </label>
                  </div>
                </fieldset>
              ))}
            </fieldset>
            <div className="space-y-3">
              <div>
                <h3 className="mb-1 text-xs font-bold">Como o texto vai ficar</h3>
                {vazios && <p className="mb-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">Falta o texto de <b>{vazios}</b>. Sem ele, o dia não entra na mensagem.</p>}
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed">{texto}</pre>
              </div>
              {!!form.dias.length && (
                <Suspense fallback={<p className="text-xs text-gray-500">Carregando a arte…</p>}>
                  <TendenciaArte numero={p.numero} ano={r.ano} resumo={form.resumo} dias={form.dias} texto={texto} telegram={telegram} />
                </Suspense>
              )}
            </div>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
