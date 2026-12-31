"use client";

import { AlertTriangle, ArrowLeft, Check, Copy, ExternalLink, RefreshCw, Send, Trash2, Undo2 } from "lucide-react";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import { Copiar, Escolha, Estado, Texto } from "@/components/producao/alertas/comum";
import Municipios from "@/components/producao/alertas/Municipios";
import Sugestao from "@/components/producao/alertas/Sugestao";
import { AcaoAlerta, acaoAlerta, Alerta, AZUL, CAMPO, Criterios, descartarAlerta, fetchAlerta, linkIdap, mensagemErro, mudarAlerta, MudancaAlerta, OpcoesAlerta, PORTAL_IDAP, quando, QUADRO, SIMPLES } from "@/lib/alertasIdap";
import { usePode } from "@/lib/permissoes";
import { paraInputLocal } from "@/lib/producaoMet";

const ESPERA_MS = 700;
const CANAIS = [["sms", "SMS"], ["dca", "Cell Broadcast (Defesa Civil Alerta)"], ["tv", "TV por assinatura"]] as const;
const agoraLocal = () => paraInputLocal(new Date().toISOString());

/** Um alerta do começo ao fim. Cada mudança grava sozinha; o servidor devolve o que falta, os textos prontos e a sugestão. */
export default function Editor({ inicial, opcoes, onVoltar, onAbrir }: { inicial: Alerta; opcoes: OpcoesAlerta; onVoltar: () => void; onAbrir: (a: Alerta) => void }) {
  const prepara = usePode("alertas");
  const [a, setA] = useState(inicial);
  const [local, setLocal] = useState<MudancaAlerta>({}); // o que ainda não foi gravado
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const estado = useRef({ a: inicial, local: {} as MudancaAlerta });
  const fila = useRef<Promise<boolean>>(Promise.resolve(true));

  const receber = useCallback((x: Alerta) => { estado.current.a = x; setA(x); }, []);
  const gravar = useCallback((): Promise<boolean> => {
    fila.current = fila.current.then(async () => {
      const enviado = estado.current.local;
      if (!Object.keys(enviado).length) return true;
      setGravando(true);
      try {
        receber(await mudarAlerta(estado.current.a.id, estado.current.a.versao, enviado));
        const resta = Object.fromEntries(Object.entries(estado.current.local).filter(([k, v]) => v !== enviado[k as keyof MudancaAlerta])) as MudancaAlerta;
        estado.current.local = resta;
        setLocal(resta);
        setErro(null);
        return true;
      } catch (e) {
        setErro(mensagemErro(e));
        return false;
      } finally {
        setGravando(false);
      }
    });
    return fila.current;
  }, [receber]);
  const mudar = useCallback((d: MudancaAlerta) => {
    estado.current.local = { ...estado.current.local, ...d };
    setLocal(estado.current.local);
  }, []);
  useEffect(() => {
    if (!Object.keys(local).length) return;
    const t = window.setTimeout(() => void gravar(), ESPERA_MS);
    return () => window.clearTimeout(t);
  }, [local, gravar]);

  const executar = async (acao: AcaoAlerta, d: Parameters<typeof acaoAlerta>[2] = {}) => {
    setOcupado(true);
    try {
      if (!(await gravar())) return false;
      const x = await acaoAlerta(estado.current.a.id, acao, d);
      if (acao === "duplicar" || acao === "atualizar") onAbrir(x);
      else receber(x);
      setErro(null);
      return true;
    } catch (e) {
      setErro(mensagemErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const recarregar = async () => {
    try {
      estado.current.local = {};
      setLocal({});
      receber(await fetchAlerta(a.id));
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  };
  const voltar = async () => { if ((await gravar()) || window.confirm("A última mudança não foi gravada. Sair assim mesmo?")) onVoltar(); };
  const descartar = async () => {
    if (!window.confirm("Descartar este rascunho?")) return;
    try {
      await descartarAlerta(a.id);
      onVoltar();
    } catch (e) {
      setErro(mensagemErro(e));
    }
  };

  const v: Alerta = { ...a, ...local, referencia: { ...a.referencia, ...(local.rio !== undefined ? { rio: local.rio } : {}) } };
  const travado = !a.editavel || !prepara;
  const c = v.criterios;
  const criterio = (d: Criterios) => mudar({ criterios: { ...v.criterios, ...d } });
  const grave = (v.nivel ?? 0) >= 4;
  const pendente = Object.keys(local).length > 0;
  const pedeRio = v.categoria === "Inundações" || v.categoria === "Enxurradas";
  const lista = (xs: string[]) => xs.map((x) => ({ valor: x, rotulo: x }));

  return (
    <div className="mx-auto max-w-6xl space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void voltar()} className={SIMPLES}><ArrowLeft size={13} /> Todos os alertas</button>
        <h2 className="text-sm font-bold">{v.categoria || "Novo alerta"}</h2>
        <Estado a={a} />
        {a.editavel && prepara && <span role="status" className="text-gray-500">{gravando || pendente ? "Gravando…" : "Gravado"}</span>}
        {a.referencia.titulo && <span className="text-gray-500">A partir de: {a.referencia.titulo}</span>}
      </div>
      {erro && <p role="alert" className="flex flex-wrap items-center gap-2 rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}<button type="button" onClick={() => void recarregar()} className={SIMPLES}><RefreshCw size={12} /> Abrir de novo</button></p>}
      {a.estado === "devolvido" && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-900"><b>Devolvido:</b> {a.historico.filter((h) => h.acao === "Devolvido").at(-1)?.nota}</p>}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <Parte n={1} titulo="Tipo e nível">
            <Categoria valor={v.categoria} opcoes={opcoes} travado={travado} onMudar={(x) => mudar({ categoria: x })} />
            <Escolha rotulo="Nível de Monitoramento" opcoes={opcoes.niveis.map((n) => ({ valor: n.nivel, rotulo: `${n.sigla} · ${n.nome}`, cor: n.cor }))} valor={v.nivel} travado={travado} onMudar={(nivel) => {
              const n = opcoes.niveis.find((x) => x.nivel === nivel)!;
              mudar({ nivel, severidade: n.severidade, urgencia: n.urgencia, confianca: n.confianca, acao: n.acao });
            }} />
            <p className="text-gray-500">O nível já marca os quatro campos abaixo, como no plano de contingência. Mude se precisar.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Escolha rotulo="Severidade" opcoes={lista(opcoes.severidades)} valor={v.severidade} travado={travado} onMudar={(severidade) => mudar({ severidade })} />
              <Escolha rotulo="Urgência" opcoes={lista(opcoes.urgencias)} valor={v.urgencia} travado={travado} onMudar={(urgencia) => mudar({ urgencia })} />
              <Escolha rotulo="Confiança" opcoes={lista(opcoes.confiancas)} valor={v.confianca} travado={travado} onMudar={(confianca) => mudar({ confianca })} />
              <Escolha rotulo="Ação necessária" opcoes={lista(opcoes.acoes)} valor={v.acao} travado={travado} onMudar={(acao) => mudar({ acao })} />
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={v.simulado} disabled={travado} onChange={(e) => mudar({ simulado: e.target.checked })} /> É simulado (o texto sai marcado e não entra nas contas)</label>
          </Parte>

          <Parte n={2} titulo="Vigência">
            <div className="flex flex-wrap items-end gap-3">
              <label><span className="mb-1 block font-semibold text-gray-700">Início</span><input type="datetime-local" disabled={travado || v.inicio_agora} value={v.inicio_agora ? "" : paraInputLocal(v.inicio)} onChange={(e) => mudar({ inicio: e.target.value || null })} className={CAMPO} /></label>
              <label className="flex h-9 items-center gap-2"><input type="checkbox" disabled={travado} checked={v.inicio_agora} onChange={(e) => mudar({ inicio_agora: e.target.checked, ...(e.target.checked ? { inicio: null } : { inicio: agoraLocal() }) })} /> Agora (no envio)</label>
              <label><span className="mb-1 block font-semibold text-gray-700">Fim</span><input type="datetime-local" disabled={travado} value={paraInputLocal(v.fim)} onChange={(e) => mudar({ fim: e.target.value || null })} className={CAMPO} /></label>
            </div>
            <p className="text-gray-500">Até 24 horas. Se a situação continuar, atualize o alerta.</p>
          </Parte>

          <Parte n={3} titulo="Onde">
            <Municipios municipios={v.municipios} regioes={v.regioes} opcoes={opcoes} travado={travado} onMudar={mudar} />
            <Texto rotulo="Área do polígono (bairro ou comunidade)" valor={v.area} travado={travado} onMudar={(area) => mudar({ area })} dica={grave ? "O Severo e o Extremo pedem a área de risco delimitada." : "Vazio: o município inteiro."} />
            {pedeRio && <Texto rotulo="Rio" valor={v.referencia.rio ?? ""} travado={travado} onMudar={(rio) => mudar({ rio })} />}
            <Texto rotulo="Ponto de apoio ou área segura" valor={v.area_segura} travado={travado} onMudar={(area_segura) => mudar({ area_segura })} />
            {!travado && !!a.pontos?.length && (
              <details open={a.pontos.some((p) => p.perto)} className="rounded border border-sky-200 bg-sky-50 p-2 text-sky-950">
                <summary className="cursor-pointer font-bold">Pontos de apoio do protocolo das sirenes ({a.pontos.length})</summary>
                <ul className="mt-1 max-h-44 divide-y divide-sky-200 overflow-y-auto">
                  {a.pontos.map((p, i) => (
                    <li key={`${p.sirene}-${p.ponto}-${i}`} className="flex items-start gap-2 py-1.5">
                      <span className="min-w-0 flex-1"><b>{p.ponto}</b>{p.perto && <span className="ml-1 whitespace-nowrap rounded bg-sky-800 px-1.5 py-0.5 text-[10px] font-semibold text-white">nesta área</span>}<span className="block text-[11px] text-sky-800">Sirene {p.sirene}{p.endereco && ` · ${p.endereco}`}{p.conferir && " · dados a conferir"}</span></span>
                      <button type="button" aria-label={`Usar ${p.ponto}`} onClick={() => mudar({ area_segura: p.ponto })} className="shrink-0 rounded border border-sky-300 bg-white px-2.5 py-1 font-medium hover:bg-sky-100">Usar</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Parte>

          {!travado && <Sugestao key={`${a.id}-${v.categoria}`} a={v} onMudar={mudar} />}

          <Parte n={4} titulo="Mensagem">
            <Texto rotulo="Descrição do alerta" linhas={3} valor={v.descricao} travado={travado} onMudar={(descricao) => mudar({ descricao })} />
            <Texto rotulo="Recomendações à população" linhas={7} valor={v.recomendacoes} travado={travado} onMudar={(recomendacoes) => mudar({ recomendacoes })} dica="Uma por linha." />
            <fieldset><legend className="mb-1 font-semibold text-gray-700">Enviar por</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">{CANAIS.map(([k, t]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" disabled={travado} checked={v[k]} onChange={(e) => mudar({ [k]: e.target.checked })} /> {t}</label>)}</div>
            </fieldset>
            <Texto rotulo={v.dca ? "Mensagem do SMS e do Cell Broadcast" : "Mensagem do SMS"} linhas={3} limite={opcoes.limite_sms} valor={v.texto_sms} travado={travado} onMudar={(texto_sms) => mudar({ texto_sms })} dica="A Idap usa a mesma caixa para os dois e põe “Defesa Civil:” na frente." />
            {v.tv && <Texto rotulo="Mensagem da TV" limite={opcoes.limite_tv} valor={v.texto_tv} travado={travado} onMudar={(texto_tv) => mudar({ texto_tv })} />}
          </Parte>

          {grave && (
            <Parte n={5} titulo="O que o Severo e o Extremo exigem">
              <Escolha rotulo="Quando chega o impacto" opcoes={opcoes.antecedencias} valor={c.antecedencia ?? ""} travado={travado} onMudar={(antecedencia) => criterio({ antecedencia })} />
              <Texto rotulo="Gatilho atingido ou fenômeno observado" valor={c.gatilho ?? ""} travado={travado} onMudar={(gatilho) => criterio({ gatilho })} />
              <label className="flex items-center gap-2"><input type="checkbox" disabled={travado} checked={!!c.populacao_exposta} onChange={(e) => criterio({ populacao_exposta: e.target.checked })} /> Há população exposta na área</label>
              <div className="flex flex-wrap gap-4">
                {([["comdec_em", "COMDEC avisada às"], ["redec_em", "REDEC avisada às"]] as const).map(([k, t]) => (
                  <label key={k}><span className="mb-1 block font-semibold text-gray-700">{t}</span>
                    <span className="flex gap-1"><input type="time" disabled={travado} value={c[k] ?? ""} onChange={(e) => criterio({ [k]: e.target.value })} className={`${CAMPO} w-28`} />{!travado && <button type="button" onClick={() => criterio({ [k]: agoraLocal().slice(11) })} className={SIMPLES}>Agora</button>}</span>
                  </label>
                ))}
              </div>
              {v.nivel === 5 && <Texto rotulo="Se avisou junto com o envio, por quê" valor={c.aviso_motivo ?? ""} travado={travado} onMudar={(aviso_motivo) => criterio({ aviso_motivo })} />}
            </Parte>
          )}
        </div>

        <div className="min-w-0 space-y-3 lg:sticky lg:top-0 lg:max-h-[calc(100vh-14rem)] lg:self-start lg:overflow-y-auto">
          {(!!a.erros?.length || !!a.avisos?.length || (a.editavel && !a.erros?.length)) && (
            <section aria-label="Conferência" className={QUADRO}>
              <h3 className="text-sm font-bold">Conferência</h3>
              {a.erros?.map((x) => <p key={x} className="flex gap-1.5 text-red-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {x}</p>)}
              {a.avisos?.map((x) => <p key={x} className="flex gap-1.5 text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {x}</p>)}
              {a.editavel && !a.erros?.length && <p className="flex gap-1.5 text-emerald-800"><Check size={14} className="mt-0.5 shrink-0" /> {a.avisos?.length ? "Dá para pedir a aprovação. Veja os avisos acima." : "Tudo preenchido."}</p>}
              {a.gera_dca && <p className="text-gray-600">Com esta severidade e esta ação, a Idap marca SMS e Cell Broadcast sozinha.</p>}
            </section>
          )}
          <Passos a={a} prepara={prepara} ocupado={ocupado || gravando || pendente} executar={executar} />
          {a.texto_aprovacao && (a.editavel || a.estado === "cancelado") && (
            <section className={QUADRO}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">Texto do pedido de aprovação</h3><Copiar texto={a.texto_aprovacao} /></div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-gray-50 p-2 font-sans">{a.texto_aprovacao}</pre>
            </section>
          )}
          <section className={QUADRO}>
            <h3 className="text-sm font-bold">Registro</h3>
            <ul className="space-y-1">{a.historico.map((h, i) => <li key={i}><b>{h.acao}</b> por {h.por}, {quando(h.em)}{h.nota && <span className="block text-gray-600">{h.nota}</span>}</li>)}</ul>
            {prepara && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={ocupado} onClick={() => void executar("duplicar")} className={SIMPLES}><Copy size={13} /> Duplicar para outro município</button>
                {a.estado === "rascunho" && a.historico.length === 1 && <button type="button" onClick={() => void descartar()} className={SIMPLES}><Trash2 size={13} /> Descartar</button>}
                {a.editavel && (a.estado !== "rascunho" || a.historico.length > 1) && <button type="button" disabled={ocupado} onClick={() => window.confirm("Cancelar este alerta? O registro fica guardado.") && void executar("cancelar")} className={SIMPLES}><Trash2 size={13} /> Cancelar alerta</button>}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Parte({ n, titulo, children }: { n: number; titulo: string; children: ReactNode }) {
  return <section className={`${QUADRO} !space-y-3`}><h3 className="text-sm font-bold"><span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-gray-800 text-[11px] text-white">{n}</span>{titulo}</h3>{children}</section>;
}

function Categoria({ valor, opcoes, travado, onMudar }: { valor: string; opcoes: OpcoesAlerta; travado: boolean; onMudar: (v: string) => void }) {
  const [todas, setTodas] = useState(false);
  const mostrar = todas || opcoes.categorias.indexOf(valor) >= opcoes.principais ? opcoes.categorias : opcoes.categorias.slice(0, opcoes.principais);
  return (
    <div>
      <Escolha rotulo="Categoria" opcoes={mostrar.map((x) => ({ valor: x, rotulo: x }))} valor={valor} travado={travado} onMudar={onMudar} />
      {mostrar.length < opcoes.categorias.length && !travado && <button type="button" onClick={() => setTodas(true)} className="mt-1 text-blue-700 underline">Mostrar todas</button>}
    </div>
  );
}

/** O próximo passo de cada estado: pedir, aprovar, copiar para a Idap e registrar o envio. */
function Passos({ a, prepara, ocupado, executar }: { a: Alerta; prepara: boolean; ocupado: boolean; executar: (acao: AcaoAlerta, d?: Parameters<typeof acaoAlerta>[2]) => Promise<boolean> }) {
  const [por, setPor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [em, setEm] = useState("");
  const [ident, setIdent] = useState("");
  const temErro = !!a.erros?.length;
  const titulo = `${a.categoria || "Alerta"} · ${a.para_quem}`.slice(0, 180);
  const registrar = (
    <div className="space-y-2 rounded border border-gray-200 p-2">
      <p className="font-semibold">Depois de enviar na Idap</p>
      <div className="flex flex-wrap items-end gap-2">
        <label>Horário do envio<input type="datetime-local" value={em || agoraLocal()} onChange={(e) => setEm(e.target.value)} className={CAMPO} /></label>
        <label>Número na Idap<input inputMode="numeric" value={ident} onChange={(e) => setIdent(e.target.value)} placeholder="opcional" className={`${CAMPO} w-28`} /></label>
        <button type="button" disabled={ocupado} onClick={() => void executar("enviar", { enviado_em: em || agoraLocal(), id_idap: ident })} className={AZUL}><Check size={13} /> Registrar envio</button>
      </div>
      <p className="text-gray-500">O registro entra no livro de ocorrências e no boletim extraordinário.</p>
    </div>
  );
  if (a.estado === "rascunho" || a.estado === "devolvido") {
    if (!prepara) return null;
    return (
      <section className={QUADRO}>
        <h3 className="text-sm font-bold">Aprovação</h3>
        <button type="button" disabled={ocupado || temErro} onClick={() => void executar("pedir")} className={AZUL}><Send size={13} /> Pedir aprovação</button>
        <details><summary className="cursor-pointer text-blue-700">O alerta já saiu, só quero registrar</summary><div className="mt-2">{registrar}</div></details>
      </section>
    );
  }
  if (a.estado === "aprovacao") {
    return (
      <section className={`${QUADRO} border-amber-300`}>
        <h3 className="text-sm font-bold">Aguardando aprovação</h3>
        {prepara && <EnvioTelegram tipo="alerta_pedido" titulo={`Pedido de aprovação · ${titulo}`} legenda={a.texto_aprovacao} soTexto rotulo="Enviar o pedido ao grupo" />}
        {a.pode_aprovar && (
          <div className="space-y-2 rounded border border-gray-200 p-2">
            <button type="button" disabled={ocupado || temErro} onClick={() => void executar("aprovar")} className={AZUL}><Check size={13} /> Aprovar</button>
            <div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1">O que corrigir<input value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></label><button type="button" disabled={ocupado || !motivo.trim()} onClick={() => void executar("devolver", { motivo })} className={SIMPLES}><Undo2 size={13} /> Devolver</button></div>
          </div>
        )}
        {prepara && (
          <div className="flex flex-wrap items-end gap-2 rounded border border-gray-200 p-2"><label className="min-w-0 flex-1">Aprovado no grupo do Telegram por<input value={por} onChange={(e) => setPor(e.target.value)} placeholder="Nome de quem aprovou" className={CAMPO} /></label><button type="button" disabled={ocupado || !por.trim() || temErro} onClick={() => void executar("aprovar", { via: "grupo", por })} className={SIMPLES}><Check size={13} /> Registrar aprovação</button></div>
        )}
      </section>
    );
  }
  if (a.estado === "aprovado") {
    return (
      <section className={`${QUADRO} border-blue-300`}>
        <h3 className="text-sm font-bold">Aprovado por {a.aprovado_por}{a.aprovado_via === "grupo" && ", no grupo do Telegram"}, {quando(a.aprovado_em)}</h3>
        {prepara && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Copie para a Idap, na ordem do portal</p><a href={PORTAL_IDAP} target="_blank" rel="noreferrer" className={SIMPLES}><ExternalLink size={13} /> Abrir a Idap (VPN)</a></div>
            <ul className="divide-y divide-gray-100">
              {a.copia?.map((x) => (
                <li key={x.campo} className="flex items-start gap-2 py-1.5"><span className="min-w-0 flex-1 whitespace-pre-line break-words"><span className="text-gray-500">{x.campo}:</span> <b className="font-semibold">{x.valor}</b></span>{x.copiar && <Copiar texto={x.valor} classe={`${SIMPLES} shrink-0 !px-2 !py-1`} />}</li>
              ))}
            </ul>
            {registrar}
          </>
        )}
        {a.pode_aprovar && <div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1">Voltar atrás: o que corrigir<input value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></label><button type="button" disabled={ocupado || !motivo.trim()} onClick={() => void executar("devolver", { motivo })} className={SIMPLES}><Undo2 size={13} /> Devolver</button></div>}
      </section>
    );
  }
  if (a.estado !== "enviado" && a.estado !== "encerrado") return null;
  return (
    <section className={`${QUADRO} border-emerald-300`}>
      <h3 className="text-sm font-bold">Enviado em {quando(a.enviado_em)}</h3>
      {a.id_idap && <a href={linkIdap(a.id_idap)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 underline"><ExternalLink size={13} /> Alerta {a.id_idap} na Idap</a>}
      {a.frase_livro && <p><span className="text-gray-500">No livro de ocorrências:</span> {a.frase_livro}</p>}
      {a.encerrado_em && <p>Encerrado por {a.encerrado_por}, {quando(a.encerrado_em)}.</p>}
      {a.texto_enviado && <><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Aviso ao grupo</p><Copiar texto={a.texto_enviado} /></div><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-gray-50 p-2 font-sans">{a.texto_enviado}</pre></>}
      {prepara && (
        <>
          <EnvioTelegram tipo="alerta_enviado" titulo={`Alerta enviado · ${titulo}`} legenda={a.texto_enviado} soTexto rotulo="Enviar o aviso ao grupo" />
          <div className="flex flex-wrap gap-2">
            {a.estado === "enviado" && <><button type="button" disabled={ocupado} onClick={() => void executar("atualizar")} className={SIMPLES}><RefreshCw size={13} /> Atualizar o alerta</button><button type="button" disabled={ocupado} onClick={() => void executar("encerrar")} className={SIMPLES}><Check size={13} /> Encerrar</button></>}
            <button type="button" disabled={ocupado} onClick={() => window.confirm("Desfazer o registro do envio? Isso não cancela o alerta na Idap.") && void executar("desfazer")} className={SIMPLES}><Undo2 size={13} /> Desfazer registro</button>
          </div>
        </>
      )}
    </section>
  );
}
