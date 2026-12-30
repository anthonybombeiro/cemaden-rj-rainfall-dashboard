"use client";

import { RefreshCw } from "lucide-react";
import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import AvisosTelegram, { ListaEnvios } from "@/components/producao/AvisosTelegram";
import ExportMapButton from "@/components/ExportMapButton";
import RiskChoroplethMap, { RiskMapHandle } from "@/components/RiskChoroplethMap";
import { normalizeMunicipioName, RISK_ALERT_TIPO_LABELS, RISK_LEGEND_ITEMS, RISK_LEVEL_COLORS, RISK_LEVEL_LABELS, RiskAlert, RiskAlertTipo, RiskLevel, rotuloGrupoRedec } from "@/lib/api";
import {
  abrirAviso,
  atualizarAviso,
  Aviso,
  Boletim,
  emitirBoletim,
  EnvioTelegram,
  fetchAvisos,
  fetchBoletins,
  fetchSituacao,
  Oficial,
  Pagina,
  Situacao,
  SituacaoRedec,
  TipoAviso,
  TipoBoletim,
} from "@/lib/avisosRisco";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { corTextoSobre, ErrosRegistro, fmtDataHora } from "@/lib/nivelMonitoramento";
import { usePermissoes } from "@/lib/permissoes";

const NIVEIS: RiskLevel[] = ["muito_baixo", "baixo", "moderado", "alto", "muito_alto"];
const ABAS: [RiskAlertTipo, string][] = [
  ["hidrologico", "Risco Hidrológico"],
  ["geologico", "Risco Geológico"],
  ["meteorologico", "Severidade Meteorológica"],
  ["incendio", "Incêndio Florestal"],
];
type Aba = RiskAlertTipo | "telegram";
/** Só para administradores. */
const ABAS_ADMIN: [Aba, string][] = [["telegram", "Telegram"]];
type AvisoSalvo = Aviso & { telegram: EnvioTelegram[] };
/** Nomes que o painel antigo mostra ao lado de cada nível no boletim de incêndio. */
const FOGO: Record<RiskLevel, string> = { muito_baixo: "Nenhum", baixo: "Fraco", moderado: "Médio", alto: "Grande", muito_alto: "Perigosíssimo" };
const ehAviso = (t: Aba): t is TipoAviso => t === "hidrologico" || t === "geologico";
const mensagens = (e: unknown) => (e instanceof ErrosRegistro ? e.erros : [e instanceof Error ? e.message : "Falha na requisição."]);
const BOTAO = "rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40";
const PRINCIPAL = "rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40";

function Selo({ risco, children }: { risco: RiskLevel; children?: React.ReactNode }) {
  const cor = RISK_LEVEL_COLORS[risco];
  return <span className="inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold" style={{ background: cor, color: corTextoSobre(cor) }}>{children ?? RISK_LEVEL_LABELS[risco]}</span>;
}

/** O que o painel antigo (o que está valendo) informa para a REDEC; destaca quando difere do teste. */
function NoAntigo({ oficial, redec, aqui }: { oficial: Oficial; redec: string; aqui: RiskLevel | null }) {
  const r = oficial.redecs[redec];
  if (!r) return <span className="text-gray-400">sem dado</span>;
  return <span className={aqui && aqui !== r ? "font-semibold text-gray-900" : "text-gray-500"}>{RISK_LEVEL_LABELS[r]}{aqui && aqui !== r ? " (diferente)" : ""}</span>;
}

function EscolhaRisco({ valor, onChange, niveis = NIVEIS, fogo = false, rotulo }: { valor: RiskLevel | null; onChange: (r: RiskLevel) => void; niveis?: RiskLevel[]; fogo?: boolean; rotulo: string }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className={`grid w-full gap-1 sm:flex sm:w-auto ${niveis.length === 5 ? "grid-cols-5" : "grid-cols-4"}`}>
      {niveis.map((n) => {
        const cor = RISK_LEVEL_COLORS[n];
        const sel = valor === n;
        return (
          <button key={n} type="button" role="radio" aria-checked={sel} onClick={() => onChange(n)}
            className={`min-h-10 rounded border px-0.5 py-1 text-[11px] font-semibold leading-tight sm:min-h-9 sm:px-2.5 sm:text-xs ${sel ? "border-gray-900 ring-2 ring-gray-900/30" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}
            style={sel ? { background: cor, color: corTextoSobre(cor) } : { boxShadow: `inset 0 -4px 0 ${cor}` }}>
            {RISK_LEVEL_LABELS[n]}{fogo && <span className="block text-[10px] font-normal">{FOGO[n]}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Erros({ lista }: { lista: string[] }) {
  return lista.length ? <ul role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">{lista.map((e) => <li key={e}>{e}</li>)}</ul> : null;
}

/** Texto no modelo do painel antigo, com botão de copiar. */
function TextoCopiavel({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="rounded border border-gray-200 bg-gray-50 p-2">
      <pre className="whitespace-pre-wrap font-sans text-xs text-gray-800">{texto}</pre>
      <button type="button" className={`${BOTAO} mt-2`} onClick={() => navigator.clipboard.writeText(texto).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); }, () => {})}>
        {copiado ? "Copiado" : "Copiar texto"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- hidrológico e geológico
function EditorAviso({ tipo, sit, onSalvo, onFechar }: { tipo: TipoAviso; sit: SituacaoRedec; onSalvo: (a: AvisoSalvo) => void; onFechar: () => void }) {
  const [risco, setRisco] = useState<RiskLevel | null>(null);
  const [escopo, setEscopo] = useState<"redec" | "municipios">("redec");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [confirmar, setConfirmar] = useState<"lancar" | "encerrar" | null>(null);
  const [erros, setErros] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  // última atualização vista ao abrir o formulário: se outra pessoa lançar no meio, o servidor recusa
  const [esperada] = useState(sit.aviso?.ultima_sequencia ?? 0);
  const alvo = escopo === "redec" ? sit.municipios : sit.municipios.filter((m) => marcados.includes(m.municipio));
  const mudam = risco ? alvo.filter((m) => m.risco !== risco) : [];
  const pronto = risco !== null && alvo.length > 0;
  const alternar = (m: string) => setMarcados((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]));

  const salvar = async (r: RiskLevel, municipios: string[]) => {
    setSalvando(true);
    setErros([]);
    try {
      onSalvo(sit.aviso ? await atualizarAviso(sit.aviso.id, { risco: r, municipios, esperada }) : await abrirAviso({ tipo, redec: sit.redec, risco: r, municipios }));
    } catch (e) {
      setErros(mensagens(e));
      setConfirmar(null);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border-2 border-blue-600 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-gray-800">{sit.aviso ? `Atualizar aviso nº ${sit.aviso.numero}` : "Abrir aviso novo"} · REDEC {rotuloGrupoRedec(sit.redec)}</h3>
          <p className="text-xs text-gray-500">{sit.aviso ? `Será a atualização ${String(esperada + 1).padStart(2, "0")}` : "Sem aviso aberto: a REDEC está em Muito baixo"}</p>
        </div>
        <button type="button" onClick={onFechar} className={BOTAO}>Fechar</button>
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold text-gray-700">1. Nível de risco</p>
        <EscolhaRisco rotulo="Nível de risco" niveis={NIVEIS.slice(1)} valor={risco} onChange={(r) => { setRisco(r); setConfirmar(null); }} />
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold text-gray-700">2. Onde</p>
        <div className="mb-2 flex flex-wrap gap-3 text-xs">
          {([["redec", `Toda a REDEC (${sit.municipios.length} ${sit.municipios.length === 1 ? "município" : "municípios"})`], ["municipios", "Só alguns municípios"]] as const).map(([k, t]) => (
            <label key={k} className="inline-flex items-center gap-1.5"><input type="radio" name="escopo-aviso" checked={escopo === k} onChange={() => { setEscopo(k); setConfirmar(null); }} /> {t}</label>
          ))}
        </div>
        <ul className="grid gap-1 sm:grid-cols-2">
          {sit.municipios.map((m) => (
            <li key={m.municipio}>
              <label className="flex min-h-8 items-center justify-between gap-2 rounded border border-gray-200 px-2 py-1 text-xs">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <input type="checkbox" disabled={escopo === "redec"} checked={escopo === "redec" || marcados.includes(m.municipio)} onChange={() => { alternar(m.municipio); setConfirmar(null); }} />
                  <span className="truncate">{m.municipio}</span>
                </span>
                <Selo risco={m.risco} />
              </label>
            </li>
          ))}
        </ul>
        {escopo === "municipios" && <p className="mt-1 text-xs text-gray-500">Os municípios não marcados continuam com o risco que já têm.</p>}
      </div>

      {pronto && (
        <p className="rounded bg-blue-50 px-3 py-2 text-xs text-blue-900">
          {mudam.length ? <>Passam para <b>{RISK_LEVEL_LABELS[risco]}</b>: {mudam.length === sit.municipios.length ? "todos os municípios" : mudam.map((m) => m.municipio).join(", ")}.</> : "Nenhum município muda de nível: fica só o registro da atualização."}
        </p>
      )}
      <Erros lista={erros} />

      {confirmar ? (
        <div className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3 text-xs text-amber-900">
          <p>{confirmar === "encerrar" ? <>Voltar toda a REDEC para <b>Muito baixo</b> e encerrar o aviso nº {sit.aviso?.numero}? Depois disso, só abrindo um aviso novo.</> : <>Registrar <b>{risco && RISK_LEVEL_LABELS[risco]}</b> no ambiente de teste? O lançamento não pode ser editado nem apagado.</>}</p>
          <div className="flex gap-2">
            <button type="button" disabled={salvando} className={PRINCIPAL} onClick={() => (confirmar === "encerrar" ? salvar("muito_baixo", []) : risco && salvar(risco, escopo === "redec" ? [] : marcados))}>{salvando ? "Gravando…" : confirmar === "encerrar" ? "Encerrar aviso" : "Registrar"}</button>
            <button type="button" className={BOTAO} onClick={() => setConfirmar(null)}>Voltar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" disabled={!pronto} className={PRINCIPAL} onClick={() => setConfirmar("lancar")}>{sit.aviso ? "Lançar atualização" : "Abrir aviso"}</button>
          {sit.aviso && <button type="button" className={BOTAO} onClick={() => setConfirmar("encerrar")}>Muito baixo (encerrar aviso)</button>}
        </div>
      )}
    </section>
  );
}

function HistoricoAvisos({ tipo, versao, redecs }: { tipo: TipoAviso; versao: number; redecs: string[] }) {
  const [redec, setRedec] = useState("");
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Pagina<Aviso> | null>(null);
  const [erro, setErro] = useState<string[]>([]);
  useEffect(() => {
    let vale = true;
    fetchAvisos(tipo, redec, pagina).then((d) => { if (vale) { setDados(d); setErro([]); } }, (e) => { if (vale) setErro(mensagens(e)); });
    return () => { vale = false; };
  }, [tipo, redec, pagina, versao]);
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-gray-700">Histórico{dados ? ` (${dados.total})` : ""}</h3>
        <select value={redec} onChange={(e) => { setRedec(e.target.value); setPagina(1); }} className="rounded border border-gray-300 px-2 py-1 text-xs" aria-label="Filtrar por REDEC">
          <option value="">Todas as REDECs</option>
          {redecs.map((r) => <option key={r} value={r}>{rotuloGrupoRedec(r)}</option>)}
        </select>
      </div>
      <Erros lista={erro} />
      {dados?.total === 0 && <p className="text-xs text-gray-500">Nenhum aviso lançado no teste.</p>}
      <div className="space-y-1">
        {dados?.resultados.map((a) => {
          const ult = a.atualizacoes[a.atualizacoes.length - 1];
          return (
            <details key={a.id} className="rounded border border-gray-200">
              <summary className="cursor-pointer px-3 py-2 text-xs">
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
                  <b>Nº {a.numero}</b> {rotuloGrupoRedec(a.redec)} <Selo risco={ult.risco} />
                  <span className="text-gray-500">{a.encerrado_em ? `encerrado ${fmtDataHora(a.encerrado_em)}` : "aberto"} · {a.atualizacoes.length} {a.atualizacoes.length === 1 ? "lançamento" : "lançamentos"}</span>
                </span>
              </summary>
              <div className="space-y-2 border-t border-gray-200 p-2">
                {[...a.atualizacoes].reverse().map((u) => (
                  <div key={u.sequencia}>
                    <p className="mb-1 text-xs text-gray-500">Atualização {String(u.sequencia).padStart(2, "0")} · {fmtDataHora(u.registrado_em)} · {u.registrado_por}</p>
                    <TextoCopiavel texto={u.texto} />
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
      <Paginas dados={dados} onIr={setPagina} />
    </section>
  );
}

function Paginas({ dados, onIr }: { dados: Pagina<unknown> | null; onIr: (p: number) => void }) {
  if (!dados || dados.total <= dados.por_pagina) return null;
  const ultima = Math.ceil(dados.total / dados.por_pagina);
  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-gray-600">
      <button type="button" className={BOTAO} disabled={dados.pagina <= 1} onClick={() => onIr(dados.pagina - 1)}>Anterior</button>
      {dados.pagina} de {ultima}
      <button type="button" className={BOTAO} disabled={dados.pagina >= ultima} onClick={() => onIr(dados.pagina + 1)}>Próxima</button>
    </div>
  );
}

function PainelAvisos({ tipo, dados, geradoEm, pode, versao, onSalvo }: { geradoEm: string; tipo: TipoAviso; pode: boolean; dados: Situacao["avisos"][TipoAviso]; versao: number; onSalvo: () => Promise<void> }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [ultimo, setUltimo] = useState<AvisoSalvo | null>(null);
  const sit = dados.redecs.find((r) => r.redec === aberta);
  const coluna = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<RiskMapHandle>(null);
  const dadosMapa = useDadosMapa(tipo, dados.redecs);
  const lancado = ultimo?.atualizacoes[ultimo.atualizacoes.length - 1];
  // o formulário e o texto gravado ficam no alto da coluna (no celular, acima da lista): leva a tela até eles
  useEffect(() => {
    if (aberta || ultimo) coluna.current?.scrollIntoView({ block: "start" });
  }, [aberta, ultimo]);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold text-gray-700">Situação por REDEC</h3>
          <ul className="space-y-1">
            {dados.redecs.map((r) => (
              <li key={r.redec} className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${r.redec === aberta ? "border-blue-600 bg-blue-50" : "border-gray-200"}`}>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-800">{rotuloGrupoRedec(r.redec)} <Selo risco={r.risco_maximo} /></p>
                  <p className="text-gray-600">{r.aviso ? `Aviso nº ${r.aviso.numero} · atualização ${String(r.aviso.ultima_sequencia).padStart(2, "0")} · ${fmtDataHora(r.aviso.atualizado_em)} · ${r.aviso.atualizado_por}` : "Sem aviso aberto"}</p>
                  <p className="text-gray-500">Painel antigo: <NoAntigo oficial={dados.oficial} redec={r.redec} aqui={r.aviso ? r.risco_maximo : null} /></p>
                </div>
                <button type="button" disabled={!pode} className={r.aviso ? PRINCIPAL : BOTAO} onClick={() => { setAberta(r.redec); setUltimo(null); }}>{r.aviso ? "Atualizar" : "Abrir aviso"}</button>
              </li>
            ))}
          </ul>
        </div>
        <div ref={coluna} className="order-first min-w-0 scroll-mt-2 space-y-3 xl:order-none">
          {ultimo && lancado && (
            <section className="space-y-2 rounded-lg border border-green-600 bg-green-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-green-900">{ultimo.encerrado_em ? `Aviso nº ${ultimo.numero} encerrado (teste)` : `Lançamento gravado no teste: aviso nº ${ultimo.numero}`}</p>
                <CompartilharTeste tipo={tipo} dados={dadosMapa} mapaRef={mapaRef} geradoEm={geradoEm} texto={lancado.texto} esperar={mapaAntigo(geradoEm, lancado.registrado_em)} />
              </div>
              <TextoCopiavel texto={lancado.texto} />
              {ultimo.telegram.length > 0 && <div><p className="mb-1 text-xs font-semibold text-gray-700">Telegram</p><ListaEnvios envios={ultimo.telegram} /></div>}
            </section>
          )}
          {sit && <EditorAviso key={`${tipo}-${sit.redec}`} tipo={tipo} sit={sit} onFechar={() => setAberta(null)} onSalvo={(a) => { setAberta(null); setUltimo(a); onSalvo(); }} />}
          <Mapa tipo={tipo} dados={dadosMapa} mapaRef={mapaRef} geradoEm={geradoEm} />
        </div>
      </div>
      <HistoricoAvisos tipo={tipo} versao={versao} redecs={dados.redecs.map((r) => r.redec)} />
    </div>
  );
}

type DadosMapa = { porRedec: RiskAlert[]; porMunicipio: RiskAlert[]; mapa: Record<string, string> };
/** A situação do teste no formato dos mapas de risco. */
function useDadosMapa(tipo: RiskAlertTipo, grupos: SituacaoRedec[], riscos?: Record<string, RiskLevel> | null): DadosMapa {
  return useMemo(() => {
    const base = { id: 0, tipo, numero_externo: "", responsavel: "", criado_em: null, atualizado_em: null, fonte: "teste" };
    const mapa: Record<string, string> = {};
    const porMunicipio: RiskAlert[] = [];
    for (const g of grupos) for (const m of g.municipios) {
      mapa[normalizeMunicipioName(m.municipio)] = g.redec;
      porMunicipio.push({ ...base, redec: g.redec, municipio: m.municipio, risco: m.risco });
    }
    const porRedec = riscos === null ? [] : grupos.map((g) => ({ ...base, redec: g.redec, municipio: "", risco: riscos?.[g.redec] ?? g.risco_maximo }));
    return { mapa, porMunicipio, porRedec };
  }, [tipo, grupos, riscos]);
}

/** Compartilhar o mapa do teste (imagem, texto e Telegram). `texto`: o do lançamento que acabou de ser gravado. */
function CompartilharTeste({ tipo, dados, mapaRef, geradoEm, texto, esperar = false }: { tipo: RiskAlertTipo; dados: DadosMapa; mapaRef: RefObject<RiskMapHandle | null>; geradoEm: string; texto?: string; esperar?: boolean }) {
  return <ExportMapButton teste disabled={esperar || !dados.porRedec.length} mapa={() => mapaRef.current} texto={texto} titulo={RISK_ALERT_TIPO_LABELS[tipo]} tipo={tipo} legendaItens={RISK_LEGEND_ITEMS} atualizadoTexto={`Atualizado em ${fmtDataHora(geradoEm)}`} redecAlerts={dados.porRedec} municipioAlerts={dados.porMunicipio} municipioRedecMap={dados.mapa} />;
}

/** O mapa em tela ainda é de antes do lançamento? Se a releitura falhar, o Compartilhar espera a próxima (60 s ou o botão Atualizar). */
const mapaAntigo = (geradoEm: string, registradoEm: string) => Date.parse(geradoEm) < Date.parse(registradoEm);

function Mapa({ tipo, dados, mapaRef, geradoEm }: { tipo: RiskAlertTipo; dados: DadosMapa; mapaRef: RefObject<RiskMapHandle | null>; geradoEm: string }) {
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-700">Mapa do teste</h3>
        <CompartilharTeste tipo={tipo} dados={dados} mapaRef={mapaRef} geradoEm={geradoEm} />
      </div>
      <div className="h-72 xl:h-96"><RiskChoroplethMap ref={mapaRef} compact zoom tipo={tipo} redecAlerts={dados.porRedec} municipioAlerts={dados.porMunicipio} municipioRedecMap={dados.mapa} /></div>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
        {RISK_LEGEND_ITEMS.map((i) => <li key={i.rotulo} className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-gray-400" style={{ background: i.cor }} />{i.rotulo}</li>)}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- severidade meteorológica e incêndio
function PainelBoletim({ tipo, dados, geradoEm, grupos, pode, versao, onSalvo }: { geradoEm: string; tipo: TipoBoletim; pode: boolean; dados: Situacao["boletins"][TipoBoletim]; grupos: SituacaoRedec[]; versao: number; onSalvo: () => Promise<void> }) {
  const fogo = tipo === "incendio";
  const { vigente, oficial } = dados;
  const [riscos, setRiscos] = useState<Record<string, RiskLevel>>({});
  const [esperado, setEsperado] = useState<number | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [gravado, setGravado] = useState<{ numero: number; registrado_em: string; telegram: EnvioTelegram[] } | null>(null);
  const [pagina, setPagina] = useState(1);
  const [historico, setHistorico] = useState<Pagina<Boletim> | null>(null);
  useEffect(() => {
    let vale = true;
    fetchBoletins(tipo, pagina).then((d) => { if (vale) setHistorico(d); }, () => {});
    return () => { vale = false; };
  }, [tipo, pagina, versao]);

  const redecs = grupos.map((g) => g.redec);
  const faltam = redecs.filter((r) => !riscos[r]).length;
  const mexer = (novo: Record<string, RiskLevel>) => {
    setRiscos(novo);
    setConfirmar(false);
    setGravado(null);
    // guarda o boletim que estava valendo quando a pessoa começou a preencher
    if (esperado === null) setEsperado(vigente?.numero ?? 0);
  };
  const limpar = () => { setRiscos({}); setEsperado(null); setConfirmar(false); setErros([]); };
  const salvar = async () => {
    setSalvando(true);
    setErros([]);
    try {
      const b = await emitirBoletim({ tipo, riscos, esperado: esperado ?? 0 });
      limpar();
      setGravado(b);
      await onSalvo();
    } catch (e) {
      setErros(mensagens(e));
      setConfirmar(false);
    } finally {
      setSalvando(false);
    }
  };
  const mapaRef = useRef<RiskMapHandle>(null);
  const dadosMapa = useDadosMapa(tipo, grupos, vigente ? vigente.riscos : null);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-700">Novo boletim (as 11 REDECs)</h3>
            <div className="flex gap-2">
              <button type="button" className={BOTAO} disabled={!vigente} onClick={() => vigente && mexer({ ...vigente.riscos })}>Repetir o vigente</button>
              <button type="button" className={BOTAO} disabled={faltam === redecs.length} onClick={limpar}>Limpar</button>
            </div>
          </div>
          <ul className="space-y-1">
            {redecs.map((r) => (
              <li key={r} className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 px-3 py-2 text-xs">
                <div>
                  <p className="text-sm font-semibold text-gray-800">{rotuloGrupoRedec(r)}</p>
                  <p className="text-gray-500">Vigente no teste: {vigente ? RISK_LEVEL_LABELS[vigente.riscos[r]] : "nenhum"} · painel antigo: <NoAntigo oficial={oficial} redec={r} aqui={vigente?.riscos[r] ?? null} /></p>
                </div>
                <EscolhaRisco rotulo={`Risco da REDEC ${rotuloGrupoRedec(r)}`} fogo={fogo} valor={riscos[r] ?? null} onChange={(n) => mexer({ ...riscos, [r]: n })} />
              </li>
            ))}
          </ul>
          <Erros lista={erros} />
          {gravado !== null && (
            <div className="rounded border border-green-600 bg-green-50 px-3 py-2 text-xs text-green-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Boletim nº {gravado.numero} gravado no teste.</p>
                <CompartilharTeste tipo={tipo} dados={dadosMapa} mapaRef={mapaRef} geradoEm={geradoEm} esperar={mapaAntigo(geradoEm, gravado.registrado_em)} />
              </div>
              {gravado.telegram.length > 0 && <details className="mt-1"><summary className="cursor-pointer">Mensagens do Telegram ({gravado.telegram.length} canais)</summary><div className="mt-1"><ListaEnvios envios={gravado.telegram} /></div></details>}
            </div>
          )}
          {confirmar ? (
            <div className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3 text-xs text-amber-900">
              <p>Emitir o boletim no ambiente de teste{esperado ? ` no lugar do nº ${esperado}` : ""}? Ele não pode ser editado nem apagado.</p>
              <div className="flex gap-2">
                <button type="button" disabled={salvando} className={PRINCIPAL} onClick={salvar}>{salvando ? "Gravando…" : "Emitir boletim"}</button>
                <button type="button" className={BOTAO} onClick={() => setConfirmar(false)}>Voltar</button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={!pode || faltam > 0} className={PRINCIPAL} onClick={() => setConfirmar(true)}>{faltam ? `Faltam ${faltam} REDECs` : "Conferir e emitir"}</button>
          )}
        </section>
        <div className="min-w-0">
          <p className="mb-2 text-xs text-gray-600">{vigente ? `Boletim vigente no teste: nº ${vigente.numero} · ${fmtDataHora(vigente.registrado_em)} · ${vigente.registrado_por}` : "Ainda não há boletim no teste."}</p>
          <Mapa tipo={tipo} dados={dadosMapa} mapaRef={mapaRef} geradoEm={geradoEm} />
        </div>
      </div>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-gray-700">Histórico{historico ? ` (${historico.total})` : ""}</h3>
        {historico?.total === 0 && <p className="text-xs text-gray-500">Nenhum boletim lançado no teste.</p>}
        <div className="space-y-1">
          {historico?.resultados.map((b) => (
            <details key={b.id} className="rounded border border-gray-200 text-xs">
              <summary className="cursor-pointer px-3 py-2"><b>Nº {b.numero}</b> · {fmtDataHora(b.registrado_em)} · {b.registrado_por}{b.ativo ? " · vigente" : ""}</summary>
              <ul className="grid gap-1 border-t border-gray-200 p-2 sm:grid-cols-2 lg:grid-cols-3">
                {redecs.map((r) => <li key={r} className="flex items-center justify-between gap-2">{rotuloGrupoRedec(r)} <Selo risco={b.riscos[r]}>{fogo ? `${RISK_LEVEL_LABELS[b.riscos[r]]} · ${FOGO[b.riscos[r]]}` : undefined}</Selo></li>)}
              </ul>
            </details>
          ))}
        </div>
        <Paginas dados={historico} onIr={setPagina} />
      </section>
    </div>
  );
}

/** Produção → Avisos e alertas (EM TESTE): cópia da área de inserção do painel antigo da GridLab. Nada do que é lançado aqui alimenta a aba Alertas,
 * o Nível de Monitoramento nem as páginas públicas. */
export default function AvisosRisco() {
  const { pode } = usePermissoes();
  const [aba, setAba] = useState<Aba>("hidrologico");
  const [dados, setDados] = useState<Situacao | null>(null);
  const [erro, setErro] = useState<string[]>([]);
  const [versao, setVersao] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
  const carregar = useCallback(
    () => fetchSituacao().then((d) => { setDados(d); setErro([]); }, (e) => setErro(mensagens(e))),
    [],
  );
  useEffect(() => {
    carregar();
    return intervaloVisivel(carregar, 60_000);
  }, [carregar]);
  const salvo = async () => { setVersao((v) => v + 1); await carregar(); };

  return (
    <div className="h-full w-full overflow-auto bg-white p-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-800">Produção — Avisos e alertas</h2>
          <button type="button" className={`${BOTAO} inline-flex items-center gap-1`} onClick={() => { setAtualizando(true); salvo().finally(() => setAtualizando(false)); }}><RefreshCw size={13} className={atualizando ? "animate-spin" : ""} aria-hidden /> Atualizar</button>
        </div>
        <p className="rounded border-2 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>Em teste, sem validade operacional.</b> O que for lançado aqui não muda a aba Alertas, o Nível de Monitoramento nem as páginas públicas. O lançamento que vale continua no painel antigo. Nenhum aviso sai sozinho para o Telegram: só vai o mapa que alguém enviar pelo botão Compartilhar, marcado como teste.</p>
        <BarraDeslizante ativo={aba} className="border-b border-gray-200" linha="gap-1 pb-2" role="tablist">
          {[...ABAS, ...(pode("administracao") ? ABAS_ADMIN : [])].map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)} className={`rounded-full px-3 py-1 text-sm font-medium ${aba === k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{t}</button>)}
        </BarraDeslizante>
        <Erros lista={erro} />
        {dados && aba !== "telegram" && !pode(`aviso_${aba}`) && <p className="text-xs text-gray-600">O seu tipo de acesso só consulta este tipo de aviso.</p>}
        {!dados ? !erro.length && <p className="p-6 text-center text-sm text-gray-500">Carregando…</p>
          : aba === "telegram" && pode("administracao") ? <AvisosTelegram key={versao} />
          : ehAviso(aba) ? <PainelAvisos key={aba} tipo={aba} pode={pode(`aviso_${aba}`)} dados={dados.avisos[aba]} geradoEm={dados.gerado_em} versao={versao} onSalvo={salvo} />
          : <PainelBoletim key={aba} tipo={aba as TipoBoletim} dados={dados.boletins[aba as TipoBoletim]} geradoEm={dados.gerado_em} pode={pode(`aviso_${aba as TipoBoletim}`)} grupos={dados.avisos.hidrologico.redecs} versao={versao} onSalvo={salvo} />}
      </div>
    </div>
  );
}
