"use client";

import { ChevronDown, ChevronUp, Copy, FileText, Image as IconeImagem, Info, RefreshCw, RotateCcw } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import CompartilharNowcasting, { rotuloLocal } from "@/components/CompartilharNowcasting";
import {
  COTA_ESTILOS,
  fetchNotasHidrologicas,
  fetchNowcastingHidrologia,
  fetchRascunhoNotaHidrologica,
  fetchSituacaoHidrologia,
  InformeHidrologia,
  NotaHidrologica,
  NowcastingHidrologia as Dados,
  registrarNotaHidrologica,
} from "@/lib/api";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { SePode } from "@/lib/permissoes";

// Aba Hidrologia > "Nowcasting" (22/11/2026; refeita em 22/12/2026 a pedido do usuário):
// - Informes por município no modelo "SEDEC-RJ / CEMADEN-RJ / NOWCASTING HIDROLÓGICO – REDEC n" (município de MG aparece como "MG"),
//   com mapa das estações ao lado (PC) ou em cima (celular), "Situação" detalhada (7 dias) e card de imagem.
// - Resumo do monitoramento: um texto com vários municípios (em atenção ou acima, ou que variaram ≥ 10 cm em 3 h), escolhidos pelo plantão.
// - Nota Hidrológica: rascunho com os fatos do painel e registro com nº/AAAA e atualizações.
// Os textos são gerados no backend (core/nowcasting_hidrologia.py e api/nota_hidrologica_views.py); o plantão edita e copia. Nada é enviado sozinho.

const MapaInformes = dynamic(() => import("@/components/mapa/MapaInformes"), { ssr: false, loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-400">Carregando mapa…</div> });

const chaveDe = (i: InformeHidrologia) => `${i.redec ?? "x"}|${i.municipio}`;
type Aba = "informes" | "resumo" | "nota";
const fmtData = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function useCopiar() {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (rotulo: string, texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(rotulo);
      setTimeout(() => setCopiado((c) => (c === rotulo ? null : c)), 2500);
    } catch {
      setCopiado(null);
    }
  };
  return { copiado, copiar };
}

const botaoAzul = "flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
const botaoBorda = "flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50";
const areaTexto = "w-full resize-y rounded-b-lg bg-white p-3 font-mono text-xs leading-relaxed text-gray-900 outline-none focus:ring-2 focus:ring-blue-300";

// --------------------------------------------------------------------------- situação detalhada (abre embaixo do card)
function Situacao({ municipio, negrito }: { municipio: string; negrito: boolean }) {
  const [texto, setTexto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const { copiado, copiar } = useCopiar();
  useEffect(() => {
    let vivo = true;
    fetchSituacaoHidrologia(municipio, negrito)
      .then((d) => vivo && setTexto(d.texto || "Sem estações hidrológicas com leitura neste município."))
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Erro"));
    return () => { vivo = false; };
  }, [municipio, negrito]);
  return (
    <div className="border-t border-dashed border-gray-200 bg-amber-50/40">
      <div className="flex items-center gap-2 px-3 pt-2 text-[11px] text-gray-600">
        <span className="font-semibold text-gray-800">Situação detalhada (últimos 7 dias)</span>
        {texto && <button type="button" className={`${botaoBorda} ml-auto`} onClick={() => copiar("s", texto)}><Copy size={12} /> {copiado ? "Copiado!" : "Copiar"}</button>}
      </div>
      {erro ? <p className="p-3 text-xs text-red-600">Não foi possível montar a situação ({erro}).</p> : texto == null ? <p className="p-3 text-xs text-gray-500">Calculando…</p> : (
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} rows={Math.max(6, texto.split("\n").length + 1)} className={`${areaTexto} bg-transparent`} />
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- resumo (vários municípios)
function Resumo({ dados }: { dados: Dados }) {
  const itens = dados.resumo.itens;
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [editado, setEditado] = useState<string | null>(null);
  const { copiado, copiar } = useCopiar();
  const gerado = [dados.resumo.cabecalho, ...itens.filter((i) => !fora.has(i.municipio)).map((i) => i.linha)].join("\n");
  const texto = editado ?? gerado;
  if (itens.length === 0) return <div className="m-3 rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">Nenhuma estação em cota de atenção ou acima, nem com variação de 10 cm ou mais em 3 h, neste momento.</div>;
  return (
    <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-[18rem_1fr]">
      <div className="rounded-lg border border-gray-200 bg-white p-3 text-xs">
        <p className="mb-1 font-semibold text-gray-800">Municípios no resumo</p>
        <p className="mb-2 text-[11px] text-gray-500">Entram as estações em atenção ou acima e as que variaram 10 cm ou mais em 3 h (leitura de até 3 h).</p>
        {itens.map((i) => (
          <label key={i.municipio} className="flex cursor-pointer items-center gap-2 py-0.5">
            <input type="checkbox" checked={!fora.has(i.municipio)} onChange={(e) => { setEditado(null); setFora((f) => { const n = new Set(f); if (e.target.checked) n.delete(i.municipio); else n.add(i.municipio); return n; }); }} />
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COTA_ESTILOS[i.classe].bg }} />
            <span className="text-gray-800">{i.municipio}{i.uf !== "RJ" ? `/${i.uf}` : ""}</span>
            <span className="text-gray-400">{i.uf !== "RJ" ? i.uf : `REDEC ${i.redec ?? "—"}`}</span>
          </label>
        ))}
      </div>
      <section className="flex flex-col rounded-lg border border-gray-200 bg-white shadow-sm">
        <header className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
          <span className="flex-1 text-sm font-semibold text-gray-900">Resumo do monitoramento hidrológico</span>
          {editado != null && <button type="button" onClick={() => setEditado(null)} className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800"><RotateCcw size={12} /> restaurar</button>}
          <button type="button" onClick={() => copiar("r", texto)} className={botaoAzul}><Copy size={12} /> {copiado ? "Copiado!" : "Copiar"}</button>
        </header>
        <textarea value={texto} onChange={(e) => setEditado(e.target.value)} spellCheck={false} rows={Math.max(10, texto.split("\n").length + 2)} className={areaTexto} />
      </section>
    </div>
  );
}

// --------------------------------------------------------------------------- Nota Hidrológica
function Nota({ negrito }: { negrito: boolean }) {
  const [notas, setNotas] = useState<NotaHidrologica[] | null>(null);
  const [atualiza, setAtualiza] = useState<number | null>(null);
  const [texto, setTexto] = useState("");
  const [info, setInfo] = useState<{ numero: number; ano: number; atualizacao: number } | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const { copiado, copiar } = useCopiar();
  const carregarNotas = useCallback(() => { fetchNotasHidrologicas().then(setNotas).catch(() => setNotas([])); }, []);
  useEffect(() => { carregarNotas(); }, [carregarNotas]);
  const gerar = () => {
    setEstado("Gerando rascunho…");
    fetchRascunhoNotaHidrologica(atualiza, negrito)
      .then((r) => { setTexto(r.texto); setInfo(r); setEstado(null); })
      .catch((e) => setEstado(e instanceof Error ? e.message : "Erro ao gerar"));
  };
  const registrar = () => {
    if (!texto.trim()) return;
    setSalvando(true);
    registrarNotaHidrologica(texto, atualiza)
      .then((n) => { setEstado(`Registrada: nº ${String(n.numero).padStart(2, "0")}/${n.ano}${n.atualizacao ? `, atualização ${String(n.atualizacao).padStart(2, "0")}` : ""}.`); setAtualiza(n.id); setInfo(null); carregarNotas(); })
      .catch((e) => setEstado(e instanceof Error ? e.message : "Erro ao registrar"))
      .finally(() => setSalvando(false));
  };
  const originais = (notas ?? []).filter((n, k, arr) => arr.findIndex((m) => m.ano === n.ano && m.numero === n.numero) === k);
  return (
    <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-[1fr_20rem]">
      <section className="flex flex-col rounded-lg border border-gray-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2 text-xs">
          <span className="text-sm font-semibold text-gray-900">Nota Hidrológica</span>
          <select value={atualiza ?? ""} onChange={(e) => { setAtualiza(e.target.value ? Number(e.target.value) : null); setInfo(null); }} className="rounded border border-gray-300 px-2 py-1" aria-label="Nova nota ou atualização">
            <option value="">Nova nota</option>
            {originais.map((n) => (
              <option key={n.id} value={n.id}>Atualização da nº {String(n.numero).padStart(2, "0")}/{n.ano}</option>
            ))}
          </select>
          <button type="button" onClick={gerar} className={botaoBorda}><FileText size={12} /> Gerar rascunho</button>
          <span className="ml-auto flex gap-2">
            <button type="button" disabled={!texto} onClick={() => copiar("n", texto)} className={botaoBorda}><Copy size={12} /> {copiado ? "Copiado!" : "Copiar"}</button>
            <SePode area="hidrologia"><button type="button" disabled={!texto.trim() || salvando} onClick={registrar} className={botaoAzul}>{salvando ? "Registrando…" : info ? `Registrar nº ${String(info.numero).padStart(2, "0")}/${info.ano}${info.atualizacao ? ` · atualização ${String(info.atualizacao).padStart(2, "0")}` : ""}` : "Registrar"}</button></SePode>
          </span>
        </header>
        {estado && <p className="border-b border-gray-100 bg-blue-50 px-3 py-1 text-[11px] text-blue-800">{estado}</p>}
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck placeholder="Clique em “Gerar rascunho”: o painel traz os rios em atenção ou acima por REDEC, os municípios e a tendência. Escreva a análise (risco, causa, ressalvas) antes de registrar." rows={18} className={areaTexto} />
        <p className="flex items-start gap-1 border-t border-gray-100 px-3 py-1.5 text-[11px] text-gray-500"><Info size={12} className="mt-0.5 shrink-0" /> O rascunho só traz os fatos do painel. Registrar guarda o texto com o número; o painel não envia nada.</p>
      </section>
      <aside className="rounded-lg border border-gray-200 bg-white p-3 text-xs">
        <p className="mb-2 font-semibold text-gray-800">Notas registradas</p>
        {notas == null ? <p className="text-gray-500">Carregando…</p> : notas.length === 0 ? <p className="text-gray-500">Nenhuma nota registrada ainda.</p> : (
          <ul className="space-y-1.5">
            {notas.slice(0, 30).map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => { setTexto(n.texto); setInfo(null); setEstado(`Texto da nº ${String(n.numero).padStart(2, "0")}/${n.ano}${n.atualizacao ? ` (atualização ${String(n.atualizacao).padStart(2, "0")})` : ""} carregado para copiar.`); }} className="w-full rounded border border-gray-200 px-2 py-1 text-left hover:bg-gray-50">
                  <b>nº {String(n.numero).padStart(2, "0")}/{n.ano}</b>{n.atualizacao ? ` · atualização ${String(n.atualizacao).padStart(2, "0")}` : ""}
                  <span className="block text-gray-500">{fmtData(n.emitida_em)}{n.criado_por ? ` · ${n.criado_por}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

// --------------------------------------------------------------------------- tela
export default function NowcastingHidrologia() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atencao, setAtencao] = useState(false);
  const [negrito, setNegrito] = useState(false);
  const [aba, setAba] = useState<Aba>("informes");
  const [editados, setEditados] = useState<Record<string, string>>({});
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [situacaoAberta, setSituacaoAberta] = useState<Set<string>>(new Set());
  const [imagem, setImagem] = useState<{ inicial: InformeHidrologia | null } | null>(null);
  const [mapaAberto, setMapaAberto] = useState(true);
  const { copiado, copiar } = useCopiar();
  const refsCards = useRef(new Map<string, HTMLElement>());

  const carregar = useCallback(() => {
    setCarregando(true);
    fetchNowcastingHidrologia(atencao, negrito)
      .then((d) => { setDados(d); setErro(null); })
      .catch((e) => setErro(e instanceof Error ? e.message : "Erro ao carregar"))
      .finally(() => setCarregando(false));
  }, [atencao, negrito]);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    carregar();
    return intervaloVisivel(carregar, 300_000);
  }, [carregar]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const informes = useMemo(() => dados?.informes ?? [], [dados]);
  const textoDe = (i: InformeHidrologia) => editados[chaveDe(i)] ?? i.texto;
  const idade = dados ? Math.max(0, Math.round((Date.parse(new Date().toISOString()) - Date.parse(dados.gerado_em)) / 60_000)) : null;

  const selecionarDoMapa = (chave: string | null) => {
    setSelecionado(chave);
    if (chave) refsCards.current.get(chave)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-gray-50">
      <BarraDeslizante className="shrink-0 border-b border-gray-200 bg-white" linha="gap-x-3 px-3 py-2 text-xs sm:text-sm">
        <div className="flex overflow-hidden rounded-full border border-gray-300 text-xs" role="tablist" aria-label="Produto">
          {([["informes", "Informes"], ["resumo", "Resumo"], ["nota", "Nota Hidrológica"]] as const).map(([k, r]) => (
            <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)} className={`px-3 py-1 font-semibold ${aba === k ? "bg-blue-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}>{r}</button>
          ))}
        </div>
        {aba === "informes" && (
          <label className="flex items-center gap-1 text-gray-600">
            <input type="checkbox" checked={atencao} onChange={(ev) => setAtencao(ev.target.checked)} />
            incluir cota de atenção
          </label>
        )}
        <label className="flex items-center gap-1 text-gray-600" title="Coloca *asteriscos* nos títulos: no WhatsApp eles viram negrito">
          <input type="checkbox" checked={negrito} onChange={(ev) => setNegrito(ev.target.checked)} />
          negrito do WhatsApp
        </label>
        <button type="button" onClick={carregar} className={botaoBorda}>
          <RefreshCw size={12} className={carregando ? "animate-spin" : ""} /> Atualizar
        </button>
        {aba === "informes" && informes.length > 1 && (
          <>
            <button type="button" onClick={() => copiar("todos", informes.map(textoDe).join("\n\n"))} className={botaoAzul}>
              <Copy size={12} /> {copiado === "todos" ? "Copiado!" : "Copiar todos"}
            </button>
            <button type="button" onClick={() => setImagem({ inicial: null })} className={botaoBorda}><IconeImagem size={12} /> Imagem</button>
          </>
        )}
        <span className="text-[11px] text-gray-500">{informes.length} município(s){idade != null ? ` · há ${idade} min` : ""} · estações automáticas com leitura de até 3 h</span>
      </BarraDeslizante>

      {erro && <div className="m-3 rounded bg-red-50 p-2 text-xs text-red-600">Não foi possível gerar o texto ({erro}).</div>}
      {!dados && !erro && <div className="p-6 text-sm text-gray-500">Carregando…</div>}

      {dados && aba === "resumo" && <div className="min-h-0 flex-1 overflow-auto"><Resumo dados={dados} /></div>}
      {aba === "nota" && <div className="min-h-0 flex-1 overflow-auto"><Nota negrito={negrito} /></div>}

      {dados && aba === "informes" && (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {informes.length > 0 && (
            <div className={`relative shrink-0 border-b border-gray-200 lg:h-auto lg:w-[42%] lg:border-b-0 lg:border-r ${mapaAberto ? "h-64 sm:h-80" : "h-9"}`}>
              {mapaAberto && <MapaInformes informes={informes} selecionado={selecionado} onSelecionar={selecionarDoMapa} />}
              <button type="button" onClick={() => setMapaAberto((a) => !a)} className="absolute bottom-1 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-1 rounded-full border border-gray-300 bg-white/95 px-3 py-0.5 text-[11px] text-gray-700 shadow lg:hidden">
                {mapaAberto ? <><ChevronUp size={12} /> recolher mapa</> : <><ChevronDown size={12} /> mostrar mapa</>}
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto">
            {informes.length === 0 && (
              <div className="m-3 rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                Nenhuma estação em cota de {atencao ? "atenção" : "alerta"} ou acima neste momento — sem informe a emitir. Veja a aba <b>Resumo</b> para as estações que estão variando.
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 p-3 2xl:grid-cols-2">
              {informes.map((i) => {
                const chave = chaveDe(i);
                const est = COTA_ESTILOS[i.classe];
                const editado = chave in editados;
                const sel = chave === selecionado;
                const sitAberta = situacaoAberta.has(chave);
                return (
                  <section
                    key={chave}
                    ref={(el) => { if (el) refsCards.current.set(chave, el); else refsCards.current.delete(chave); }}
                    onClick={() => setSelecionado(chave)}
                    className={`flex flex-col rounded-lg border bg-white shadow-sm ${sel ? "border-blue-500 ring-2 ring-blue-200" : "border-gray-200"}`}
                  >
                    <header className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2">
                      <span className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-0">
                        <span className="shrink-0 rounded px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: est.bg, color: est.text }}>{est.label}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900" title={`${i.municipio} · ${rotuloLocal(i)}`}>
                          {i.municipio}{i.uf !== "RJ" ? `/${i.uf}` : ""} <span className="font-normal text-gray-500">· {rotuloLocal(i)}</span>
                        </span>
                      </span>
                      {editado && (
                        <button type="button" onClick={() => setEditados((e) => { const n = { ...e }; delete n[chave]; return n; })} className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800" title="Voltar ao texto gerado">
                          <RotateCcw size={12} /> restaurar
                        </button>
                      )}
                      <button type="button" onClick={() => setSituacaoAberta((s) => { const n = new Set(s); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; })} className={botaoBorda} aria-expanded={sitAberta}>
                        {sitAberta ? <ChevronUp size={12} /> : <ChevronDown size={12} />} Situação
                      </button>
                      <button type="button" onClick={() => setImagem({ inicial: i })} className={botaoBorda}><IconeImagem size={12} /> Imagem</button>
                      <button type="button" onClick={() => copiar(chave, textoDe(i))} className={botaoAzul}>
                        <Copy size={12} /> {copiado === chave ? "Copiado!" : "Copiar"}
                      </button>
                    </header>
                    <textarea
                      value={textoDe(i)}
                      onChange={(ev) => setEditados((e) => ({ ...e, [chave]: ev.target.value }))}
                      spellCheck={false}
                      rows={Math.max(9, textoDe(i).split("\n").length + 3)}
                      className={`${areaTexto} flex-1`}
                    />
                    {sitAberta && <Situacao municipio={i.municipio} negrito={negrito} />}
                  </section>
                );
              })}
            </div>
            <div className="h-6" aria-hidden />
          </div>
        </div>
      )}
      {imagem && dados && <CompartilharNowcasting informes={informes} inicial={imagem.inicial} textoDe={textoDe} geradoEm={dados.gerado_em} onClose={() => setImagem(null)} />}
    </div>
  );
}
