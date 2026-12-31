"use client";

import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import BarraDias from "@/components/producao/BarraDias";
import { Texto } from "@/components/producao/alertas/comum";
import EnviadasNoDia from "@/components/producao/alertas/EnviadasNoDia";
import Historico from "@/components/producao/Historico";
import { AZUL, CAMPO, fetchModelos, gravarModelo, hoje, mensagemErro, ModeloAlerta, OpcoesAlerta, QUADRO, retirarModelo, SIMPLES } from "@/lib/alertasIdap";
import { usePode } from "@/lib/permissoes";

const NOVO: Omit<ModeloAlerta, "id" | "atualizado_por" | "atualizado_em"> = { nome: "", categoria: "", nivel: 2, acao: "", descricao: "", recomendacoes: "", texto_sms: "", texto_tv: "", com_sirene: false, validado: true };

/** Mensagens prontas por categoria: as que a equipe já usa e as que o painel propôs, marcadas até alguém conferir. */
export default function Mensagens({ opcoes, onAbrir }: { opcoes: OpcoesAlerta; onAbrir: (id: number) => void }) {
  const edita = usePode("alertas");
  const [lista, setLista] = useState<ModeloAlerta[] | null>(null);
  const [form, setForm] = useState<(typeof NOVO & { id: number | null }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [dia, setDia] = useState(hoje);
  const [historico, setHistorico] = useState(false);
  const irPara = (d: string | undefined) => { setHistorico(false); setDia(d ?? hoje()); };
  const carregar = useCallback(() => fetchModelos().then((r) => setLista(r.modelos)).catch((e) => setErro(mensagemErro(e))), []);
  useEffect(() => void carregar(), [carregar]);
  const executar = async (f: () => Promise<unknown>) => {
    setOcupado(true);
    try {
      await f();
      await carregar();
      setForm(null);
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  };
  const mudar = (d: Partial<typeof NOVO>) => setForm((x) => x && { ...x, ...d });
  if (!lista) return <p className="text-xs text-gray-500">{erro ?? "Carregando…"}</p>;
  const propostas = lista.filter((m) => !m.validado).length;
  const editor = form && (
    <div className={`${QUADRO} border-blue-300`}>
      <div className="grid gap-2 sm:grid-cols-4">
        <div className="sm:col-span-2"><Texto rotulo="Nome" valor={form.nome} onMudar={(nome) => mudar({ nome })} /></div>
        <label><span className="mb-1 block font-semibold text-gray-700">Categoria</span><select value={form.categoria} onChange={(e) => mudar({ categoria: e.target.value })} className={CAMPO}><option value="">Escolha</option>{opcoes.categorias.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label><span className="mb-1 block font-semibold text-gray-700">Nível</span><select value={form.nivel} onChange={(e) => mudar({ nivel: Number(e.target.value) })} className={CAMPO}>{opcoes.niveis.map((n) => <option key={n.nivel} value={n.nivel}>{n.sigla} · {n.nome}</option>)}</select></label>
      </div>
      <Texto rotulo="Descrição do alerta" linhas={2} valor={form.descricao} onMudar={(descricao) => mudar({ descricao })} />
      <Texto rotulo="Recomendações" linhas={7} valor={form.recomendacoes} onMudar={(recomendacoes) => mudar({ recomendacoes })} dica="Uma por linha." />
      <Texto rotulo="Mensagem do SMS e do Cell Broadcast" linhas={2} limite={opcoes.limite_sms} valor={form.texto_sms} onMudar={(texto_sms) => mudar({ texto_sms })} />
      <Texto rotulo="Mensagem da TV" limite={opcoes.limite_tv} valor={form.texto_tv} onMudar={(texto_tv) => mudar({ texto_tv })} />
      <p className="text-gray-500">O painel troca pelos dados do alerta: {Object.entries(opcoes.campos_modelo).map(([k, v]) => `{${k}} = ${v}`).join("; ")}.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.validado} onChange={(e) => mudar({ validado: e.target.checked })} /> Conferida pela equipe</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.com_sirene} onChange={(e) => mudar({ com_sirene: e.target.checked })} /> Usar quando o alerta parte de uma sirene</label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado} onClick={() => { const { id, ...d } = form; void executar(() => gravarModelo(id, d)); }} className={AZUL}><Check size={13} /> Salvar</button>
        <button type="button" onClick={() => { setForm(null); setErro(null); }} className={SIMPLES}>Cancelar</button>
        {form.id !== null && <button type="button" disabled={ocupado} onClick={() => window.confirm("Tirar esta mensagem da lista?") && void executar(() => retirarModelo(form.id!))} className={`${SIMPLES} ml-auto`}><Trash2 size={13} /> Tirar da lista</button>}
      </div>
    </div>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-3 text-xs">
      <BarraDias rotulo="Dia" dia={dia} hoje={hoje()} onIr={irPara} historico={historico} onHistorico={setHistorico} />
      {historico && <Historico tipo="alertas" dica="Dias com mensagem enviada pelo CEMADEN-RJ." onAbrir={(i) => irPara(i.ref.data)} />}
      {!historico && <EnviadasNoDia key={dia} dia={dia} onAbrir={onAbrir} />}
      {/* as mensagens prontas são as de agora: só aparecem no dia de hoje */}
      <div className={historico || dia !== hoje() ? "hidden" : "space-y-3"}>
      <h2 className="text-sm font-bold">Mensagens prontas</h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>{lista.length} mensagens.{propostas > 0 && <b className="ml-1 text-amber-800">{propostas} {propostas === 1 ? "é proposta" : "são propostas"} do painel e {propostas === 1 ? "espera" : "esperam"} conferência.</b>}</p>
        {edita && !form && <button type="button" onClick={() => setForm({ ...NOVO, id: null })} className={AZUL}><Plus size={14} /> Nova mensagem</button>}
      </div>
      {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}</p>}
      {form?.id === null && editor}
      {opcoes.categorias.filter((c) => lista.some((m) => m.categoria === c)).map((c) => (
        <section key={c}>
          <h3 className="mb-1 text-sm font-bold">{c}</h3>
          <ul className="space-y-2">
            {lista.filter((m) => m.categoria === c).map((m) => (
              <li key={m.id}>{form?.id === m.id ? editor : (
                <div className={QUADRO}>
                  <div className="flex flex-wrap items-center gap-2"><b>{m.nome}</b><span className="text-gray-600">NM {m.nivel}</span>{!m.validado && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Proposta: conferir</span>}
                    {edita && <span className="ml-auto flex gap-1.5">{!m.validado && <button type="button" disabled={ocupado} onClick={() => void executar(() => gravarModelo(m.id, { validado: true }))} className={SIMPLES}><Check size={13} /> Está certa</button>}<button type="button" onClick={() => { setErro(null); setForm({ ...m }); }} className={SIMPLES}><Pencil size={13} /> Editar</button></span>}
                  </div>
                  <p className="text-gray-700"><span className="text-gray-500">SMS:</span> {m.texto_sms}</p>
                  <details><summary className="cursor-pointer text-blue-700">Descrição e recomendações</summary><p className="mt-1">{m.descricao}</p><p className="mt-1 whitespace-pre-line text-gray-600">{m.recomendacoes}</p>{m.texto_tv && <p className="mt-1"><span className="text-gray-500">TV:</span> {m.texto_tv}</p>}</details>
                </div>
              )}</li>
            ))}
          </ul>
        </section>
      ))}
      </div>
    </div>
  );
}
