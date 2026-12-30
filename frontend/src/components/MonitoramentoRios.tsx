"use client";

import { ArrowDown, ArrowUp, Minus, RefreshCw } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { COTA_ESTILOS, CotaClasse, fetchRiosMonitoramento, REDECS, RioEstacao, RiosMonitoramento } from "@/lib/api";
import BotaoCompartilhar from "@/components/BotaoCompartilhar";
import CompartilharRios, { filtrarRios, OPCOES_TENDENCIA } from "@/components/CompartilharRios";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

// Aba Hidrologia > "Monitoramento dos rios" (21/11/2026): nível horário das estações automáticas (INEA e ANA) agrupado por REDEC e, dentro dela, por rio.
// Um rio que corta várias REDECs (ex.: Paraíba do Sul) aparece em cada uma só com as estações daquela REDEC. As cores são as das cotas do painel (COTA_ESTILOS).
// Colunas relativas a AGORA (22/11): Transb. | Tendência (seta) | Atual | 1h | 2h | 3h… (leitura de k horas atrás); o cursor sobre um valor mostra a hora real da leitura.
// Celular: fonte menor, a coluna "Rio" vira linha de título e a barra de controles rola junto com a tabela (sobra tela para os números).
// Lançamento manual (COMDEC/DBM) fica para uma segunda etapa.

const JANELAS = [12, 24, 48] as const;
const TZ = "America/Sao_Paulo";
const fmtM = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2).replace(".", ","));
const fmtQ = (v: number | null | undefined) => (v == null ? "—" : v >= 100 ? v.toFixed(0) : v.toFixed(1).replace(".", ","));
const hmDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const diaDe = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
const leituraEm = (iso: string | null | undefined) => (iso ? `leitura de ${diaDe(iso)} ${hmDe(iso)}` : "sem leitura");
const nomeRegiao = (r: string) => r.charAt(0) + r.slice(1).toLowerCase().replace(/ (i{1,2})$/, (_, x: string) => ` ${x.toUpperCase()}`); // "SUL I" → "Sul I"
const rotuloRedec = (n: number | null, regiao: string) => (n == null ? "Sem REDEC" : `REDEC ${n} — ${nomeRegiao(regiao)}`);

function Celula({ v, c, t, forte = false, vazao = false }: { v: number | null; c: CotaClasse | null; t?: string | null; forte?: boolean; vazao?: boolean }) {
  // Só colore o que passou da cota de atenção (normal e sem cota ficam neutros, como na tabela impressa).
  const destaque = c && c !== "normal" && c !== "sem_cota";
  const e = destaque ? COTA_ESTILOS[c] : null;
  return (
    <td
      className={`min-w-9 whitespace-nowrap border border-gray-200 px-1 py-0.5 text-center tabular-nums sm:min-w-11 sm:px-1.5 sm:py-1 ${forte ? "font-bold" : ""} ${v == null ? "text-gray-300" : "text-gray-900"}`}
      style={e ? { backgroundColor: e.bg, color: e.text } : undefined}
      title={v == null ? "sem leitura" : vazao ? `${fmtQ(v)} m³/s · ${leituraEm(t)}` : `${fmtM(v)} m · ${c ? COTA_ESTILOS[c].label : "sem cota"} · ${leituraEm(t)}`}
    >
      {vazao ? fmtQ(v) : fmtM(v)}
    </td>
  );
}

const TENDENCIA = {
  subindo: { Icone: ArrowUp, cor: "text-red-600", rotulo: "Subindo" },
  descendo: { Icone: ArrowDown, cor: "text-emerald-600", rotulo: "Descendo" },
  estavel: { Icone: Minus, cor: "text-gray-500", rotulo: "Estável" },
} as const;

function CelulaTendencia({ e, vazao = false }: { e: RioEstacao; vazao?: boolean }) {
  const tend = vazao ? e.vazao_tendencia : e.tendencia;
  const t = tend ? TENDENCIA[tend] : null;
  const d = vazao ? e.vazao_variacao : e.variacao_cm;
  const h = vazao ? e.vazao_tendencia_h : e.tendencia_h;
  const un = vazao ? "m³/s" : "cm";
  return (
    <td
      className="whitespace-nowrap border border-gray-200 px-1 py-0.5 text-center sm:px-1.5 sm:py-1"
      title={t ? `${t.rotulo}: ${d != null && d > 0 ? "+" : ""}${d} ${un} em ${h} h (atual × ${h} h atrás)` : "sem leitura recente para comparar"}
    >
      {t ? (
        <span className={`inline-flex items-center gap-0.5 font-bold ${t.cor}`}>
          <t.Icone size={13} strokeWidth={3} />
          <span className="hidden text-[9px] tabular-nums sm:inline">{d != null && d > 0 ? "+" : ""}{d}</span>
        </span>
      ) : (
        <span className="text-gray-300">—</span>
      )}
    </td>
  );
}

export default function MonitoramentoRios({ publico = false }: { publico?: boolean }) {
  const [horas, setHoras] = useState<12 | 24 | 48>(12);
  const [dados, setDados] = useState<RiosMonitoramento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [redecs, setRedecs] = useState<string[]>([]); // vazio = todas (29/11/2026: múltipla escolha, como nos outros filtros)
  const [redecsLidas, setRedecsLidas] = useState(false);
  const [compartilhando, setCompartilhando] = useState(false);

  // Lembra as REDECs abertas na tela (neste navegador) e as usa como ponto de partida do Compartilhar.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem("cemaden.rios.redecs") ?? "[]");
      if (Array.isArray(salvo)) setRedecs(salvo.filter((x) => typeof x === "string"));
    } catch {
      /* sem armazenamento */
    }
    setRedecsLidas(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!redecsLidas) return;
    try {
      localStorage.setItem("cemaden.rios.redecs", JSON.stringify(redecs));
    } catch {
      /* sem armazenamento */
    }
  }, [redecs, redecsLidas]);
  const [somenteComAlerta, setSomenteComAlerta] = useState(false);
  const [tendencias, setTendencias] = useState<string[]>([]); // filtro por tendência (vazio = todas); vale para nível ou vazão, conforme a alternância
  const [grandeza, setGrandeza] = useState<"nivel" | "vazao">("nivel");
  const [fontes, setFontes] = useState<string[]>([]); // filtro por fonte do dado (22/12/2026; vazio = todas)
  const vazao = grandeza === "vazao";

  const carregar = useCallback(() => {
    setCarregando(true);
    fetchRiosMonitoramento(horas, publico)
      .then((d) => { setDados(d); setErro(null); })
      .catch((e) => setErro(e instanceof Error ? e.message : "Erro ao carregar"))
      .finally(() => setCarregando(false));
  }, [horas, publico]);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    carregar();
    return intervaloVisivel(carregar, 300_000);
  }, [carregar]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const opcoesFonte = useMemo(() => [...new Set((dados?.estacoes ?? []).map((e) => e.fonte).filter(Boolean))].sort().map((f) => ({ value: f, label: f })), [dados]);
  // A fonte filtra antes de tudo e vale também para o Compartilhar.
  const dadosFonte = useMemo(() => (dados && fontes.length ? { ...dados, estacoes: dados.estacoes.filter((e) => fontes.includes(e.fonte)) } : dados), [dados, fontes]);

  const grupos = useMemo(() => {
    const lista = filtrarRios(dadosFonte?.estacoes ?? [], { redecs, tendencias, somenteAlerta: somenteComAlerta, vazao });
    const porRedec = new Map<string, { titulo: string; rios: Map<string, RioEstacao[]> }>();
    for (const e of lista) {
      const chave = String(e.redec ?? "x");
      if (!porRedec.has(chave)) porRedec.set(chave, { titulo: rotuloRedec(e.redec, e.regiao), rios: new Map() });
      const g = porRedec.get(chave)!;
      g.rios.set(e.rio, [...(g.rios.get(e.rio) ?? []), e]);
    }
    return [...porRedec.values()];
  }, [dadosFonte, redecs, somenteComAlerta, vazao, tendencias]);

  const total = grupos.reduce((n, g) => n + [...g.rios.values()].reduce((m, l) => m + l.length, 0), 0);
  const marcas = dados?.horas ?? [];
  const idade = dados ? Math.max(0, Math.round((Date.now() - Date.parse(dados.gerado_em)) / 60_000)) : null;

  const barra = (
    <div className="sticky left-0 z-40 w-full max-w-[100vw] border-b border-gray-200 bg-white">
      <BarraDeslizante linha="gap-x-2 px-2 py-1.5 text-xs sm:gap-x-3 sm:px-3 sm:py-2 sm:text-sm">
        <div>
          <MultiSelectFilter
            inline
            label="REDEC"
            options={REDECS.map((nome, i) => ({ value: String(i + 1), label: `${i + 1} — ${nomeRegiao(nome)}` }))}
            selected={redecs}
            onChange={setRedecs}
          />
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Grandeza">
          {([["nivel", "Nível (m)"], ["vazao", "Vazão (m³/s)"]] as const).map(([k, rot]) => (
            <button key={k} type="button" onClick={() => setGrandeza(k)} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold sm:px-3 sm:py-1 sm:text-xs ${grandeza === k ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
              {rot}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Janela de horas">
          {JANELAS.map((h) => (
            <button key={h} type="button" onClick={() => setHoras(h)} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold sm:px-3 sm:py-1 sm:text-xs ${horas === h ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
              {h} h
            </button>
          ))}
        </div>
        <MultiSelectFilter inline label="Tendência" options={OPCOES_TENDENCIA} selected={tendencias} onChange={setTendencias} />
        {opcoesFonte.length > 0 && <MultiSelectFilter inline label="Fonte" options={opcoesFonte} selected={fontes} onChange={setFontes} />}
        <label className="flex items-center gap-1 text-[11px] text-gray-600 sm:text-xs">
          <input type="checkbox" checked={somenteComAlerta} onChange={(ev) => setSomenteComAlerta(ev.target.checked)} />
          só em alerta ou acima
        </label>
        <button type="button" onClick={carregar} className="flex items-center gap-1 rounded border border-gray-300 px-1.5 py-0.5 text-[11px] text-gray-700 hover:bg-gray-50 sm:px-2 sm:py-1 sm:text-xs" title="Atualizar agora">
          <RefreshCw size={12} className={carregando ? "animate-spin" : ""} /> Atualizar
        </button>
        <BotaoCompartilhar onClick={() => setCompartilhando(true)} disabled={!dados} title="Gerar imagem e texto para WhatsApp/Telegram, escolhendo REDECs, rios e estações" />
        <span className="text-[10px] text-gray-500 sm:text-xs">
          {total} estações{idade != null ? ` · há ${idade} min` : ""} · {vazao ? "vazões em m³/s" : "níveis em m"} · hora de Brasília
        </span>
      </BarraDeslizante>
      <BarraDeslizante className="border-t border-gray-100" linha="gap-x-3 px-2 pb-1 pt-1 text-[10px] text-gray-600 sm:px-3 sm:text-[11px]">
        {(["atencao", "alerta", "transbordo", "extrema"] as const).map((c) => (
          <span key={c} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COTA_ESTILOS[c].bg }} />
            {COTA_ESTILOS[c].label.replace("Cota de ", "").replace("Cota ", "")}
          </span>
        ))}
        <span>— sem leitura · colunas 1h, 2h… = última leitura de N horas atrás (máx. 60 min antes) · passe o cursor para ver a hora</span>
        <span className="flex items-center gap-1"><ArrowUp size={11} strokeWidth={3} className="text-red-600" /> sobe <ArrowDown size={11} strokeWidth={3} className="text-emerald-600" /> desce <Minus size={11} strokeWidth={3} className="text-gray-500" /> estável (atual × 3 h antes, ≥ 1 cm/h)</span>
      </BarraDeslizante>
    </div>
  );

  return (
    <div className="h-full overflow-auto bg-white text-[10px] sm:text-xs">
      {barra}
      {erro && <div className="m-3 rounded bg-red-50 p-2 text-xs text-red-600">Não foi possível carregar o monitoramento dos rios ({erro}).</div>}
      {!dados && !erro && <div className="p-6 text-sm text-gray-500">Carregando…</div>}
      {dados && !total && <div className="p-6 text-sm text-gray-500">Nenhuma estação para este filtro.</div>}
      {dados && total > 0 && (
        <table className="min-w-full border-separate border-spacing-0">
          <thead className="sticky top-0 z-20 bg-blue-200 text-[9px] uppercase text-gray-800 sm:text-[11px]">
            <tr>
              <th className="sticky left-0 z-30 hidden min-w-24 border border-gray-300 bg-blue-200 px-2 py-1 sm:table-cell">Rio</th>
              <th className="sticky left-0 z-30 min-w-28 max-w-32 border border-gray-300 bg-blue-200 px-1.5 py-1 text-left sm:left-24 sm:min-w-44 sm:max-w-none sm:px-2">Estação</th>
              <th className="border border-gray-300 bg-yellow-100 px-1 py-1 text-red-700 sm:px-2">{vazao ? "—" : "Transb."}</th>
              <th className="border border-gray-300 px-1 py-1 sm:px-2" title="Tendência: atual × 3 h antes">Tend.</th>
              <th className="border border-gray-300 px-1 py-1 sm:px-2">Atual</th>
              {marcas.map((m, i) => (
                <th key={m} className="whitespace-nowrap border border-gray-300 px-1 py-1 sm:px-1.5" title={`${i + 1} h atrás (≈ ${hmDe(m)} de ${diaDe(m)})`}>
                  {i + 1}h
                </th>
              ))}
              <th className="border border-gray-300 px-1 py-1 sm:px-2">Fonte</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <Fragment key={g.titulo}>
                <tr>
                  <td colSpan={marcas.length + 6} className="border border-gray-300 bg-slate-700 p-0 text-left font-bold uppercase tracking-wide text-white">
                    <div className="sticky left-0 w-fit px-2 py-0.5 sm:py-1">{g.titulo}</div>
                  </td>
                </tr>
                {[...g.rios.entries()].map(([rio, ests]) => (
                  <Fragment key={rio}>
                    {/* Celular: o rio vira uma linha de título (a coluna "Rio" some para sobrar largura para os números) */}
                    <tr className="sm:hidden">
                      <td colSpan={marcas.length + 5} className="border border-gray-200 bg-indigo-50 p-0 text-left font-bold text-gray-800">
                        <div className="sticky left-0 w-fit px-1.5 py-0.5">{rio}</div>
                      </td>
                    </tr>
                    {ests.map((e, i) => (
                      <tr key={e.id} className="hover:bg-blue-50/40">
                        {i === 0 && (
                          <td rowSpan={ests.length} className="sticky left-0 z-10 hidden border border-gray-300 bg-indigo-50 px-2 py-1 text-center font-bold text-gray-800 sm:table-cell">
                            {rio}
                          </td>
                        )}
                        <td className="sticky left-0 z-10 max-w-32 truncate whitespace-nowrap border border-gray-200 bg-white px-1.5 py-0.5 font-semibold text-gray-900 sm:left-24 sm:max-w-none sm:px-2 sm:py-1" title={`${e.municipality} — ${e.name}`}>
                          <span className="hidden sm:inline">{e.municipality} <span className="font-normal text-gray-500">— </span></span>
                          <span className="sm:font-normal sm:text-gray-500">{e.name}</span>
                        </td>
                        <td className="border border-gray-200 bg-yellow-50 px-1 py-0.5 text-center font-bold tabular-nums text-red-700 sm:px-1.5 sm:py-1">{!vazao && e.transbordo_m != null ? fmtM(e.transbordo_m) : "—"}</td>
                        <CelulaTendencia e={e} vazao={vazao} />
                        {vazao ? <Celula v={e.vazao_atual} c={null} t={e.vazao_atual_em} forte vazao /> : <Celula v={e.atual_m} c={e.atual_classe} t={e.atual_em} forte />}
                        {vazao ? e.vazao_serie.map((s, j) => <Celula key={j} v={s.v} c={null} t={s.t} vazao />) : e.serie.map((s, j) => <Celula key={j} v={s.v} c={s.c} t={s.t} />)}
                        <td className="border border-gray-200 px-1 py-0.5 text-center font-bold text-gray-700 sm:px-2 sm:py-1">{e.fonte}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {compartilhando && dados && (
        <CompartilharRios dados={dadosFonte ?? dados} redecsNaTela={redecs} somenteAlertaNaTela={somenteComAlerta} tendenciasNaTela={tendencias} vazaoNaTela={vazao} onClose={() => setCompartilhando(false)} />
      )}
      <div className="h-6 sm:h-2" aria-hidden />{/* folga no fim: a última linha nunca fica sob a barra inferior do celular */}
    </div>
  );
}
