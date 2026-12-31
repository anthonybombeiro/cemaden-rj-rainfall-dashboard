"use client";

import { ArrowRight, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Estado } from "@/components/producao/alertas/comum";
import Consulta from "@/components/producao/alertas/Consulta";
import Editor from "@/components/producao/alertas/Editor";
import ListaDoDia from "@/components/producao/alertas/ListaDoDia";
import Mensagens from "@/components/producao/alertas/Mensagens";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { Alerta, AZUL, criarAlerta, EmAndamento, fetchAlerta, fetchEmAndamento, fetchOpcoes, mensagemErro, OpcoesAlerta, quando, SIMPLES, Situacao } from "@/lib/alertasIdap";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { usePode } from "@/lib/permissoes";

type Sub = "andamento" | "lista" | "consulta" | "mensagens";
const SUBS: [Sub, string][] = [["andamento", "Em andamento"], ["lista", "Lista do dia"], ["consulta", "Consulta"], ["mensagens", "Mensagens prontas"]];

/** Alertas à população pela Idap (pedido do usuário, 30/12/2026): do rascunho com a mensagem pronta até o registro do envio, a lista do dia e a consulta. O
 * painel não envia nada: o envio é no portal, por quem tem conta e VPN. */
export default function AlertasIdap() {
  const prepara = usePode("alertas");
  const [sub, setSub] = useState<Sub>("andamento");
  const [dados, setDados] = useState<EmAndamento | null>(null);
  const [opcoes, setOpcoes] = useState<OpcoesAlerta | null>(null);
  const [aberto, setAberto] = useState<Alerta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [d, o] = await Promise.all([fetchEmAndamento(), fetchOpcoes()]);
      setDados(d);
      setOpcoes(o);
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregar();
    return intervaloVisivel(() => void carregar(), 60_000);
  }, [carregar]);

  const abrir = async (f: () => Promise<Alerta>) => {
    setOcupado(true);
    try {
      setAberto(await f());
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  };
  const partir = (s: Situacao) => void abrir(() => (s.alerta ? fetchAlerta(s.alerta) : criarAlerta({ ...s.campos, referencia: { tipo: s.tipo, id: s.id, titulo: s.titulo } })));

  return (
    <div className="flex h-full flex-col">
      <BarraDeslizante ativo={sub} role="tablist" className="shrink-0 border-b border-gray-200" linha="gap-1 px-4 py-2" rotulo="Alertas à população">
        {SUBS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={sub === k} onClick={() => { setSub(k); setAberto(null); void carregar(); }} className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${sub === k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{t}</button>)}
      </BarraDeslizante>
      <div className="min-h-0 flex-1 overflow-auto bg-gray-50 p-2 sm:p-4">
        {erro && <p role="alert" className="mb-3 flex flex-wrap items-center gap-2 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">{erro}<button type="button" onClick={() => void carregar()} className={SIMPLES}><RefreshCw size={12} /> Tentar de novo</button></p>}
        {aberto && opcoes ? <Editor key={aberto.id} inicial={aberto} opcoes={opcoes} onAbrir={setAberto} onVoltar={() => { setAberto(null); void carregar(); }} />
          : sub === "lista" ? <ListaDoDia />
          : sub === "mensagens" ? opcoes && <Mensagens opcoes={opcoes} onAbrir={(id) => void abrir(() => fetchAlerta(id))} />
          : sub === "consulta" ? opcoes && <Consulta opcoes={opcoes} onAbrir={(id) => void abrir(() => fetchAlerta(id))} />
          : !dados ? !erro && <p className="text-xs text-gray-500">Carregando…</p> : (
            <div className="mx-auto max-w-5xl space-y-4 text-xs">
              {!!dados.situacoes.length && prepara && (
                <section aria-label="Sugestões do painel" className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sky-950">
                  <h2 className="text-sm font-bold">O que o painel vê agora</h2>
                  <p className="text-sky-800">Comece por aqui: o alerta já abre com o tipo, o nível, os municípios e a vigência. Nada é criado sem o seu clique.</p>
                  <ul className="mt-1 divide-y divide-sky-200">
                    {dados.situacoes.map((s) => (
                      <li key={`${s.tipo}-${s.id}`} className="flex flex-wrap items-center gap-2 py-2">
                        <span className="min-w-0 flex-1 basis-60"><b>{s.titulo}</b><span className="line-clamp-2 text-sky-800">{s.detalhe}</span></span>
                        <button type="button" disabled={ocupado} onClick={() => partir(s)} className="inline-flex items-center gap-1 rounded border border-sky-300 bg-white px-2.5 py-1.5 font-semibold hover:bg-sky-100 disabled:opacity-60">{s.alerta ? "Abrir o alerta" : "Preparar alerta"} <ArrowRight size={13} /></button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold">Alertas em andamento</h2>
                {prepara && <button type="button" disabled={ocupado} onClick={() => void abrir(() => criarAlerta())} className={AZUL}><Plus size={14} /> Novo alerta</button>}
              </div>
              {!dados.itens.length && <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-gray-600">Nenhum alerta em andamento.{prepara && " Use “Novo alerta” para preparar um ou para registrar um envio já feito."}</p>}
              <ul className="space-y-2">
                {dados.itens.map((a) => (
                  <li key={a.id}>
                    <button type="button" disabled={ocupado} onClick={() => void abrir(() => fetchAlerta(a.id))} className="w-full rounded-lg border border-gray-200 bg-white p-3 text-left hover:border-gray-400">
                      <span className="flex flex-wrap items-center gap-2"><Estado a={a} /><b className="text-sm">{a.categoria || "Sem categoria"}</b>{a.nivel && <span>NM {a.nivel}</span>}{!!a.canais.length && <span className="text-gray-600">{a.canais.join(" + ")}</span>}{a.vencido && <span className="font-semibold text-amber-800">Vigência terminada</span>}</span>
                      <span className="mt-1 block text-gray-700">{a.para_quem || "Sem município"}{a.area && ` · ${a.area}`}</span>
                      {a.texto_sms && <span className="mt-0.5 block text-gray-500">{a.texto_sms}</span>}
                      <span className="mt-0.5 block text-[11px] text-gray-500">{a.enviado_em ? `Enviado em ${quando(a.enviado_em)} por ${a.enviado_por}` : `Por ${a.criado_por}, ${quando(a.atualizado_em)}`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
      </div>
    </div>
  );
}
