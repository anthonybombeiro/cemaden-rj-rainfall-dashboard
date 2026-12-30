"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import BotaoCompartilhar from "@/components/BotaoCompartilhar";
import CompartilharNM from "@/components/CompartilharNM";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import Etiqueta from "@/components/monitoramento/Etiqueta";
import GuiaPlantao from "@/components/monitoramento/GuiaPlantao";
import LancarNivel, { PreLancamento } from "@/components/monitoramento/LancarNivel";
import MapaNiveis from "@/components/monitoramento/MapaNiveis";
import { SeletorDia } from "@/components/producao/BarraDias";
import { API_BASE_URL } from "@/lib/api";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { AutomacaoNm, ESCALA_NM, fetchAutomacaoNm, fetchNiveis, fetchRegistrosNivel, fetchSugestoes, fmtDataHora, NiveisResposta, NIVEIS_NM, RegistroNivel, Sugestao } from "@/lib/nivelMonitoramento";
import { AreaEdicao, usePode } from "@/lib/permissoes";

type Sub = "lancar" | "pendencias" | "historico" | "suporte";

const LIMITE_HIST = 300;
const hojeIso = () => new Date().toLocaleDateString("sv-SE");
const semAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const ROTULO_TIPO: Record<Sugestao["tipo"], string> = {
  risco_tecnico: "Risco técnico acima do nível",
  cota_hidrologica: "Cota do rio acima do nível",
  recomendacao_sirene: "Recomendação de sirene hoje",
  vigencia_vencida: "Vigência vencida",
};
const ROTULO_RISCO: Record<string, string> = { hidrologico: "Hidrológico", geologico: "Geológico", meteorologico: "Meteorológico", recomendacao_sirene: "Sirene", vigencia: "Vigência", cota: "Cota do rio" };
const NOME_RISCO: Record<string, string> = { muito_baixo: "muito baixo", baixo: "baixo", moderado: "moderado", alto: "alto", muito_alto: "muito alto" };

/** Aba "Produção": onde o plantonista lança o Nível de Monitoramento (PLANCON 2026/2027) com as regras do plano, vê as pendências
 * (onde o risco pede inserção humana), o histórico de lançamentos e o Suporte (Guia do Plantão). A visualização do NM vigente
 * (mapa, contagens, regionais) fica em Alertas → Nível de Monitoramento. */
export default function ProducaoPanel({ selecaoInicial = [] }: { selecaoInicial?: string[] }) {
  const edita = usePode("nivel");
  const [dados, setDados] = useState<NiveisResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [auto, setAuto] = useState<AutomacaoNm | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [registros, setRegistros] = useState<RegistroNivel[] | null>(null);
  const [erroHist, setErroHist] = useState<string | null>(null);
  const [sub, setSub] = useState<Sub>("lancar");
  const [selecionados, setSelecionados] = useState<string[]>(selecaoInicial);
  const [pre, setPre] = useState<PreLancamento | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroHist, setFiltroHist] = useState<"24h" | "7d" | "sel" | "dia">("24h");
  const [diaHist, setDiaHist] = useState(hojeIso);
  const [buscaHist, setBuscaHist] = useState("");
  const pedidoHist = useRef(0);
  const [abrindo, setAbrindo] = useState(false);
  const [compartilhar, setCompartilhar] = useState<NiveisResposta | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [n, s, a] = await Promise.all([fetchNiveis(), fetchSugestoes(), fetchAutomacaoNm().catch(() => null)]);
      setDados(n);
      setSugestoes(s.sugestoes);
      setAuto(a);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    }
  }, []);
  useEffect(() => {
    carregar();
    return intervaloVisivel(carregar, 60_000);
  }, [carregar]);

  /** Busca o NM de novo antes de abrir: a imagem tem de trazer o que acabou de ser registrado. */
  const abrirCompartilhar = async () => {
    setAbrindo(true);
    try {
      const n = await fetchNiveis();
      setDados(n);
      setErro(null);
      setCompartilhar(n);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    } finally {
      setAbrindo(false);
    }
  };

  const carregarHist = useCallback(async () => {
    const n = ++pedidoHist.current; // trocando de dia rápido, só vale a resposta do último
    setRegistros(null);
    setErroHist(null);
    try {
      const l = await fetchRegistrosNivel({ horas: filtroHist === "7d" ? 168 : filtroHist === "24h" ? 24 : undefined, dia: filtroHist === "dia" ? diaHist : undefined, limit: LIMITE_HIST });
      if (n === pedidoHist.current) setRegistros(l);
    } catch (e) {
      if (n === pedidoHist.current) setErroHist(e instanceof Error ? e.message : "Falha ao carregar o histórico.");
    }
  }, [filtroHist, diaHist]);
  useEffect(() => {
    if (sub === "historico") carregarHist();
  }, [sub, carregarHist]);

  const regioes = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const n of dados?.niveis ?? []) m.set(n.regiao, [...(m.get(n.regiao) ?? []), n.municipio]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [dados]);

  // mesma fonte e mesmo nível numa regional (ex.: severidade meteorológica por REDEC) viram um cartão só, com todos os municípios
  const grupos = useMemo(() => {
    const m = new Map<string, { base: Sugestao; municipios: string[] }>();
    for (const s of sugestoes) {
      const chave = [s.tipo, s.regiao, s.atual, s.sugerido, s.fontes.map((f) => `${f.tipo}${f.risco ?? ""}${f.numero ?? ""}`).join(",")].join("|");
      const g = m.get(chave) ?? { base: s, municipios: [] };
      g.municipios.push(s.municipio);
      m.set(chave, g);
    }
    return [...m.values()];
  }, [sugestoes]);

  const alternar = (municipio: string) => setSelecionados((s) => (s.includes(municipio) ? s.filter((x) => x !== municipio) : [...s, municipio]));
  const adicionar = (lista: string[]) => setSelecionados((s) => [...new Set([...s, ...lista])]);

  if (!dados) return <div className="p-6 text-center text-sm text-gray-500">{erro ? `Não foi possível carregar a Produção (${erro}).` : "Carregando…"}</div>;

  const pendentes = sugestoes.length;
  const procurado = semAcento(buscaHist.trim());
  const histFiltrado = (registros ?? []).filter((r) => (filtroHist !== "sel" || selecionados.includes(r.municipio)) && (!procurado || semAcento(`${r.municipio} ${r.registrado_por} ${r.motivo ?? ""}`).includes(procurado)));
  const SUBS: [Sub, string][] = [["lancar", "Lançar nível"], ["pendencias", `Pendências${pendentes ? ` (${pendentes})` : ""}`], ["historico", "Histórico"], ["suporte", "Suporte"]];

  return (
    <div className="h-full w-full overflow-auto bg-white p-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-gray-800">Produção — Nível de Monitoramento</h2>
            <p className="text-xs text-gray-500">Lançamento do NM por município (PLANCON 2026/2027) · o painel só registra o nível; o envio pela Idap continua manual · atualizado {fmtDataHora(dados.gerado_em)}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { setAtualizando(true); carregar().finally(() => setAtualizando(false)); }} className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
              <RefreshCw size={13} className={atualizando ? "animate-spin" : ""} aria-hidden /> Atualizar
            </button>
            <BotaoCompartilhar onClick={abrirCompartilhar} disabled={abrindo} title="Gerar as imagens do Nível de Monitoramento (mapa e cards; tabelas) e o texto para WhatsApp/Telegram" className="py-1.5" />
          </div>
        </div>

        <BarraDeslizante ativo={sub} className="border-b border-gray-200" linha="gap-1 pb-2" role="tablist">
          {SUBS.map(([k, t]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={sub === k}
              onClick={() => setSub(k)}
              className={`rounded-full px-3 py-1 text-sm font-medium ${sub === k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"} ${k === "pendencias" && pendentes && sub !== k ? "ring-2 ring-amber-400" : ""}`}
            >
              {t}
            </button>
          ))}
        </BarraDeslizante>

        {sub === "lancar" && (
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-2">
              <BarraDeslizante linha="gap-2 text-xs">
                <input
                  list="municipios-nm"
                  value={busca}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBusca(v);
                    const achou = dados.niveis.find((n) => n.municipio.toLowerCase() === v.trim().toLowerCase());
                    if (achou) {
                      adicionar([achou.municipio]);
                      setBusca("");
                    }
                  }}
                  placeholder="Buscar município…"
                  className="w-44 rounded border border-gray-300 px-2 py-1.5"
                  aria-label="Buscar município"
                />
                <datalist id="municipios-nm">{dados.niveis.map((n) => <option key={n.municipio} value={n.municipio} />)}</datalist>
                <select className="rounded border border-gray-300 px-2 py-1.5" value="" onChange={(e) => { if (e.target.value) adicionar(regioes.find(([r]) => r === e.target.value)?.[1] ?? []); }} aria-label="Selecionar uma regional">
                  <option value="">Selecionar regional…</option>
                  {regioes.map(([r, ms]) => <option key={r} value={r}>{r} ({ms.length})</option>)}
                </select>
                <select className="rounded border border-gray-300 px-2 py-1.5" value="" onChange={(e) => { if (e.target.value) setSelecionados(dados.niveis.filter((n) => n.nivel === Number(e.target.value)).map((n) => n.municipio)); }} aria-label="Selecionar municípios por nível vigente">
                  <option value="">Selecionar por nível vigente…</option>
                  {NIVEIS_NM.filter((n) => (dados.resumo[String(n)] ?? 0) > 0).map((n) => <option key={n} value={n}>{ESCALA_NM[n].sigla} {ESCALA_NM[n].nome} ({dados.resumo[String(n)]})</option>)}
                </select>
                {selecionados.length > 0 && <button type="button" onClick={() => setSelecionados([])} className="rounded border border-gray-300 px-2 py-1.5 text-gray-600 hover:bg-gray-50">Limpar seleção ({selecionados.length})</button>}
                <span className="text-gray-400">Clique nos municípios para escolher; roda do mouse = zoom.</span>
              </BarraDeslizante>
              <MapaNiveis niveis={dados.niveis} selecionados={new Set(selecionados)} onClique={(m) => alternar(m)} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
                {NIVEIS_NM.map((n) => <span key={n} className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-black/20" style={{ background: ESCALA_NM[n].cor }} />{ESCALA_NM[n].sigla} {ESCALA_NM[n].nome}</span>)}
                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-black/30" style={{ background: "repeating-linear-gradient(45deg,#fff 0 3px,#111827 3px 5px)" }} />vigência vencida (revisar)</span>
              </div>
            </div>
            <div className="min-w-0 rounded-lg border border-gray-200 bg-white p-3">
              <AreaEdicao area="nivel"><LancarNivel dados={dados} selecionados={selecionados} pre={pre} onLimpar={() => setSelecionados([])} onRegistrado={() => { carregar(); setPre(null); }} onCompartilhar={abrirCompartilhar} /></AreaEdicao>
            </div>
          </div>
        )}

        {sub === "pendencias" && (
          <div className="max-w-4xl space-y-2">
            {auto && (
              <div className={`rounded-md border p-2.5 text-xs ${auto.ativo ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    NM automático {auto.ativo ? `ligado — o sistema gera sozinho até ${ESCALA_NM[auto.nivel_maximo_auto].sigla}` : "desligado (interruptor no Admin)"}
                  </span>
                  <button
                    type="button"
                    disabled={!edita || aplicando || !auto.ativo}
                    onClick={async () => {
                      setAplicando(true);
                      try {
                        const t = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/);
                        await fetch(`${API_BASE_URL}/monitoramento/automatico/`, { method: "POST", credentials: "include", headers: t ? { "X-CSRFToken": decodeURIComponent(t[1]) } : {} });
                      } finally {
                        await carregar();
                        setAplicando(false);
                      }
                    }}
                    className="rounded border border-emerald-300 bg-white px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {aplicando ? "Aplicando…" : "Aplicar agora"}
                  </button>
                </div>
                <p className="mt-1">
                  A partir dos mapas de risco (hidrológico, geológico e severidade meteorológica): baixo → NM 1, moderado → NM 2, alto → NM 3; sobe e desce na hora, acompanhando o risco. Níveis lançados por você ficam protegidos por {auto.regras.humano_expira_h ?? 3} h sem atualização sua; depois disso entra o nível calculado pelo sistema. Os NM 2 e 3 automáticos são renovados a cada 24 h
                  enquanto o risco continua. Agora: {auto.vigentes_automaticos["1"] ?? 0} município(s) em NM 1, {auto.vigentes_automaticos["2"] ?? 0} em NM 2{(auto.vigentes_automaticos["3"] ?? 0) > 0 ? `, ${auto.vigentes_automaticos["3"]} em NM 3` : ""}, gerados automaticamente. Última execução: {auto.ultima_execucao ? fmtDataHora(auto.ultima_execucao) : "ainda não rodou"}.
                </p>
              </div>
            )}
            <p className="text-xs text-gray-500">Onde o nível vigente parece defasado em relação ao risco técnico, à cota dos rios, à recomendação de sirene de hoje ou à vigência. O que passa do teto automático fica aqui como <b>sugestão</b>: o lançamento é do plantonista (NM 4 e NM 5 nunca são automáticos).</p>
            {sugestoes.length === 0 && <p className="rounded bg-green-50 p-3 text-sm text-green-800">Nenhuma pendência: os níveis vigentes acompanham o risco técnico atual.</p>}
            {grupos.map(({ base: s, municipios }) => (
              <div key={`${s.regiao}-${s.tipo}-${s.sugerido}-${municipios[0]}`} className="rounded-md border border-gray-200 p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-gray-800">{municipios.length > 1 ? `${s.regiao} · ${municipios.length} municípios` : s.municipio} {municipios.length === 1 && <span className="font-normal text-gray-400">· {s.regiao}</span>}</span>
                  <span className="flex items-center gap-1">{ROTULO_TIPO[s.tipo]}: <Etiqueta n={s.atual} /> {s.sugerido !== null && <>→ <Etiqueta n={s.sugerido} /></>}</span>
                </div>
                <p className="mt-1 text-gray-600">
                  {s.fontes.map((f, i) => (
                    <span key={i} className="mr-2">
                      {ROTULO_RISCO[f.tipo] ?? f.tipo}
                      {f.risco ? `: ${NOME_RISCO[f.risco] ?? f.risco}` : ""}
                      {f.numero ? ` ${f.numero} às ${f.hora}` : ""}
                      {f.fonte === "cota" ? `: ${f.estacao} em ${f.classe} (${f.nivel_cm} cm)` : ""}
                      {f.vigencia_ate ? ` (até ${fmtDataHora(f.vigencia_ate)})` : ""}
                    </span>
                  ))}
                </p>
                {municipios.length > 1 && <p className="mt-1 text-gray-500">{municipios.join(", ")}</p>}
                <p className="mt-1 text-gray-500">{s.orientacao}</p>
                {edita && <button
                  type="button"
                  className="mt-1.5 rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700"
                  onClick={() => {
                    setSelecionados(municipios);
                    setPre({ nivel: s.sugerido ?? s.atual, motivo: s.tipo === "risco_tecnico" ? `Risco técnico: ${s.fontes.map((f) => `${ROTULO_RISCO[f.tipo] ?? f.tipo} ${NOME_RISCO[f.risco] ?? ""}`).join("; ")}.` : s.tipo === "cota_hidrologica" ? `Cota do rio: ${s.fontes.map((f) => `${f.estacao} (${f.rio || "rio"}) em ${f.classe}, ${f.nivel_cm} cm`).join("; ")}.` : s.tipo === "recomendacao_sirene" ? `Recomendação de mobilização de sirene ${s.fontes[0]?.numero ?? ""} (${s.fontes[0]?.estacao ?? ""}).` : "" });
                    setSub("lancar");
                  }}
                >
                  Abrir no formulário
                </button>}
              </div>
            ))}
          </div>
        )}

        {sub === "historico" && (
          <div className="space-y-2">
            <BarraDeslizante linha="gap-1.5 text-xs">
              {([["24h", "Últimas 24 h"], ["7d", "7 dias"], ["sel", "Municípios selecionados"]] as ["24h" | "7d" | "sel", string][]).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setFiltroHist(k)} className={`h-9 rounded border px-3 font-semibold sm:h-8 ${filtroHist === k ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>{t}</button>
              ))}
              <div className="flex"><SeletorDia dia={diaHist} max={hojeIso()} ativo={filtroHist === "dia"} onIr={(d) => { setDiaHist(d); setFiltroHist("dia"); }} /></div>
              <input value={buscaHist} onChange={(e) => setBuscaHist(e.target.value)} placeholder="Município, nome ou motivo" aria-label="Buscar no histórico" className="h-9 w-60 rounded border border-gray-300 px-2 text-sm sm:h-8" />
            </BarraDeslizante>
            {registros && registros.length >= LIMITE_HIST && <p className="text-xs text-amber-800">Mostrando só os {LIMITE_HIST} lançamentos mais recentes do período.</p>}
            {erroHist ? <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{erroHist} <button type="button" onClick={carregarHist} className="ml-1 underline">Tentar de novo</button></p> : registros === null ? <p className="text-sm text-gray-400">Carregando…</p> : histFiltrado.length === 0 ? <p className="rounded bg-gray-50 p-3 text-sm text-gray-500">Nenhum lançamento neste período.</p> : (
              <div className="overflow-auto rounded border border-gray-200 sm:max-h-[36rem]">
                <table className="w-full text-xs max-sm:block">
                  <thead className="sticky top-0 bg-gray-50 max-sm:hidden text-left text-gray-500"><tr><th className="px-2 py-1.5">Quando</th><th className="px-2 py-1.5">Município</th><th className="px-2 py-1.5">Nível</th><th className="px-2 py-1.5">Quem / motivo</th></tr></thead>
                  <tbody className="max-sm:block">
                    {histFiltrado.map((r) => (
                      <tr key={r.id} className="border-t border-gray-100 align-top max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:py-1.5">
                        <td className="whitespace-nowrap px-2 py-1 text-gray-600 max-sm:col-span-2 max-sm:py-0">{fmtDataHora(r.registrado_em)}</td>
                        <td className="px-2 py-1 font-medium text-gray-800">{r.municipio}</td>
                        <td className="whitespace-nowrap px-2 py-1"><Etiqueta n={r.nivel_anterior} /> → <Etiqueta n={r.nivel} />{r.encerramento && <span className="ml-1 text-gray-500">(encerrado)</span>}</td>
                        <td className="px-2 py-1 text-gray-600 max-sm:col-span-2 max-sm:py-0">
                          {r.origem === "automatico" && <span className="mr-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">automático</span>}<b>{r.registrado_por}</b>{r.equipe ? ` · ${dados.equipes[r.equipe] ?? r.equipe}` : ""}
                          {r.motivo && <span className="block text-gray-500">{r.motivo}</span>}
                          {r.aprovado_por && <span className="block text-gray-500">Aprovado por {r.aprovado_por}{r.comdec_avisada_em ? ` · COMDEC ${fmtDataHora(r.comdec_avisada_em)}` : ""}{r.redec_avisada_em ? ` · REDEC ${fmtDataHora(r.redec_avisada_em)}` : ""}{r.aviso_simultaneo ? ` · aviso simultâneo (${r.aviso_motivo})` : ""}</span>}
                          {r.ferramentas && <span className="block text-gray-400">{r.ferramentas}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {sub === "suporte" && <GuiaPlantao onAssistente={() => setSub("lancar")} />}

        {erro && <p className="text-xs text-red-600">Última atualização falhou ({erro}); mostrando o último dado carregado.</p>}
      </div>
      {compartilhar && <CompartilharNM dados={compartilhar} onClose={() => setCompartilhar(null)} />}
    </div>
  );
}
