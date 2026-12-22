"use client";

import { ExternalLink, Link2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { baciaDoPonto, carregarGeo, carregarLigacoes, indexar, montanteDaEstacao, NOME_RH, ondeFica } from "@/lib/bacias";
import {
  COTA_DEFINICOES,
  COTA_ESTILOS,
  CotaClasse,
  fetchPrecipitacaoSerie,
  fetchStation,
  fetchStationReadings,
  getDelayStatus,
  HidrologicaStation,
  PrecipitacaoStation,
  Reading,
  SireneStation,
  SOURCE_LABELS,
  Station,
  STATION_TYPE_LABELS,
} from "@/lib/api";
import { COR_ACAO } from "@/lib/sirenesEstilo";
import { BarrasChuva, LinhaRef, LinhaSerie, num, SecaoFicha, SeletorPeriodo, Valores, vu } from "./GraficosFicha";

/** Tudo o que o mapa sabe de uma estação (vem das camadas já carregadas; o que faltar a ficha busca). */
export type DadosEstacaoMapa = {
  id: number;
  base?: Station;
  chuva?: PrecipitacaoStation;
  hidro?: HidrologicaStation;
  sirene?: SireneStation;
  /** Sirene tocando agora (eventos de alerta ativos). */
  tocando?: boolean;
};

const TZ = "America/Sao_Paulo";
const fmtHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const TENDENCIA: Record<string, string> = { subindo: "↗ subindo", estavel: "→ estável", descendo: "↘ descendo" };
const COR_COTA: Record<string, string> = { atencao: "#f97316", alerta: "#dc2626", inundacao: "#7e22ce", extrema: "#db2777" };
const ROT_COTA: Record<string, string> = { atencao: "atenção", alerta: "alerta", inundacao: "transbordo", extrema: "extrema" };

export function nomeEstacao(d: DadosEstacaoMapa): string {
  return d.base?.name ?? d.hidro?.name ?? d.chuva?.name ?? d.sirene?.name ?? `Estação ${d.id}`;
}
function fonteDe(d: DadosEstacaoMapa): string {
  const s = d.base?.source ?? d.hidro?.source ?? d.chuva?.source;
  return s ? SOURCE_LABELS[s] ?? s : d.sirene ? "Sirenes CEMADEN-RJ" : "—";
}

/** Título, subtítulo e a linha de situação (aparece já na altura "espiada" do celular). */
export function cabecalhoEstacao(d: DadosEstacaoMapa): { titulo: string; subtitulo: string; extra: React.ReactNode } {
  const mun = d.base?.municipality ?? d.hidro?.municipality ?? d.chuva?.municipality ?? d.sirene?.municipality ?? "";
  const rio = d.hidro?.rio_monitorado;
  const subtitulo = [rio, mun || "Município não informado", fonteDe(d)].filter(Boolean).join(" · ");
  let extra: React.ReactNode = null;
  if (d.sirene?.tocando || d.tocando) {
    const cor = COR_ACAO[d.sirene?.acao_categoria ?? "outro"] ?? COR_ACAO.outro;
    extra = <span className="inline-block rounded px-2 py-0.5 text-xs font-bold text-white" style={{ background: cor }}>🔊 {d.sirene?.acao_nome ?? "SIRENE TOCANDO"}</span>;
  } else if (d.hidro && d.hidro.nivel_atual_m != null) {
    const est = COTA_ESTILOS[(d.hidro.cota_classe ?? "sem_cota") as CotaClasse];
    extra = (
      <span className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded px-2 py-0.5 font-bold" style={{ background: est.bg, color: est.text }}>{est.label}</span>
        <span className="font-semibold text-gray-800">Nível {num(d.hidro.nivel_atual_m, 2)} m</span>
        {d.hidro.tendencia && <span className="text-gray-600">{TENDENCIA[d.hidro.tendencia]}</span>}
      </span>
    );
  } else if (d.chuva) {
    extra = (
      <span className="text-xs text-gray-700">
        Chuva 1 h <b>{vu(d.chuva.acumulado_1h_mm, "mm")}</b> · 24 h <b>{vu(d.chuva.acumulado_24h_mm, "mm")}</b>
      </span>
    );
  } else if (d.base) {
    const t = d.base.latest_readings.find((r) => r.reading_type === "temperatura_c");
    if (t) extra = <span className="text-xs text-gray-700">Temperatura <b>{num(t.value)} °C</b> · {fmtHora(t.timestamp)}</span>;
  }
  return { titulo: nomeEstacao(d), subtitulo, extra };
}

/** Leituras de um tipo nas últimas `horas` (null enquanto carrega). */
function useLeituras(id: number, tipo: string | null, horas: number) {
  const chave = `${id}|${tipo}|${horas}`;
  const [st, setSt] = useState<{ chave: string; l: Reading[] } | null>(null);
  useEffect(() => {
    if (!tipo) return;
    let c = false;
    fetchStationReadings(id, tipo, { since: new Date(Date.now() - horas * 3_600_000), limit: 5000 })
      .then((r) => !c && setSt({ chave, l: [...r].sort((a, b) => a.timestamp.localeCompare(b.timestamp)) }))
      .catch(() => !c && setSt({ chave, l: [] }));
    return () => {
      c = true;
    };
  }, [id, tipo, horas, chave]);
  return st?.chave === chave ? st.l : null;
}

function BlocoChuva({ d }: { d: DadosEstacaoMapa }) {
  const [janela, setJanela] = useState<"4h" | "24h" | "7d">("24h");
  const chave = `${d.id}|${janela}`;
  const [st, setSt] = useState<{ chave: string; serie: { t: number; mm: number }[] | null; erro: boolean } | null>(null);
  useEffect(() => {
    let c = false;
    fetchPrecipitacaoSerie(d.id, janela)
      .then((r) => !c && setSt({ chave, serie: r.serie.map((b) => ({ t: new Date(b.inicio).getTime(), mm: b.chuva_mm })), erro: false }))
      .catch(() => !c && setSt({ chave, serie: null, erro: true }));
    return () => {
      c = true;
    };
  }, [d.id, janela, chave]);
  const serie = st?.chave === chave ? st.serie : null;
  const erro = st?.chave === chave && st.erro;
  const passo = serie && serie.length > 1 ? Math.round((serie[1].t - serie[0].t) / 60_000) : 60;
  const ch = d.chuva;
  const s = d.sirene;
  return (
    <SecaoFicha titulo="Chuva" direita={<SeletorPeriodo opcoes={[["4h", "4 h"], ["24h", "24 h"], ["7d", "7 dias"]]} valor={janela} onValor={setJanela} />}>
      {ch ? (
        <Valores
          itens={[
            ["1 h", vu(ch.acumulado_1h_mm, "mm")],
            ["3 h", vu(ch.acumulado_3h_mm, "mm")],
            ["24 h", vu(ch.acumulado_24h_mm, "mm")],
            ["72 h", vu(ch.acumulado_72h_mm, "mm")],
            ["Hoje", vu(ch.acumulado_hoje_mm, "mm")],
            ["No mês", vu(ch.acumulado_mes_mm, "mm")],
          ]}
        />
      ) : s ? (
        <Valores itens={[["1 h", vu(s.chuva_1h_mm, "mm")], ["24 h", vu(s.chuva_24h_mm, "mm")], ["96 h", vu(s.chuva_96h_mm, "mm")], ["30 dias", vu(s.chuva_30d_mm, "mm")]]} />
      ) : null}
      {ch?.acumulados_oficiais && <p className="mt-1 text-[10px] text-gray-500">Janelas com o valor oficial da fonte.</p>}
      <div className="mt-2">
        {erro ? <p className="text-xs text-gray-500">Série de chuva indisponível.</p> : serie ? <BarrasChuva serie={serie} passoMin={passo} /> : <p className="text-xs text-gray-400">Carregando…</p>}
      </div>
    </SecaoFicha>
  );
}

function BlocoRio({ h, lat, lon }: { h: HidrologicaStation; lat?: number; lon?: number }) {
  const [horas, setHoras] = useState<"24" | "72" | "168">("72");
  const leit = useLeituras(h.id, "nivel_m", Number(horas));
  const refs: LinhaRef[] = h.cota
    ? (Object.entries({ atencao: h.cota.atencao_cm, alerta: h.cota.alerta_cm, inundacao: h.cota.inundacao_cm, extrema: h.cota.extrema_cm }) as [string, number | null][])
        .filter(([, v]) => v != null)
        .map(([k, v]) => ({ valor: (v as number) / 100, rotulo: ROT_COTA[k], cor: COR_COTA[k] }))
    : [];
  const cm = (v: number | null | undefined) => (v == null ? "—" : vu(v / 100, "m", 2));
  const classe = (h.cota_classe ?? "sem_cota") as CotaClasse;
  return (
    <SecaoFicha titulo="Nível do rio" direita={<SeletorPeriodo opcoes={[["24", "24 h"], ["72", "72 h"], ["168", "7 dias"]]} valor={horas} onValor={setHoras} />}>
      <Valores
        itens={[
          ["Nível", vu(h.nivel_atual_m, "m", 2)],
          ["Tendência", h.tendencia ? TENDENCIA[h.tendencia] : "—"],
          ["Leitura", fmtHora(h.nivel_atualizado_em)],
          ["Máx. 24 h", vu(h.nivel_max_24h_m, "m", 2)],
          ["Mín. 24 h", vu(h.nivel_min_24h_m, "m", 2)],
          ...(h.vazao_atual_m3s != null ? ([["Vazão", `${num(h.vazao_atual_m3s, 1)} m³/s${h.vazao_tendencia ? ` ${TENDENCIA[h.vazao_tendencia]?.split(" ")[0]}` : ""}`]] as [string, string][]) : []),
        ]}
      />
      <div className="mt-2">{leit ? <LinhaSerie pontos={leit.map((r) => ({ t: new Date(r.timestamp).getTime(), v: r.value }))} unidade="m" casas={2} area refs={refs} rotulo1="nível" /> : <p className="text-xs text-gray-400">Carregando…</p>}</div>
      {h.cota ? (
        <>
          <p className="mt-1 text-[11px] text-gray-600">{`Cotas: atenção ${cm(h.cota.atencao_cm)} · alerta ${cm(h.cota.alerta_cm)} · transbordo ${cm(h.cota.inundacao_cm)} · extrema ${cm(h.cota.extrema_cm)}`}</p>
          <p className="text-[10px] text-gray-500">{COTA_DEFINICOES[classe]}</p>
        </>
      ) : (
        <p className="mt-1 text-[11px] text-gray-600">{COTA_DEFINICOES[classe] ?? "Cotas não cadastradas para esta estação."}</p>
      )}
      {lat != null && lon != null ? (
        <BaciaDaEstacao id={h.id} lat={lat} lon={lon} cadastro={h.bacia} rhCadastro={h.regiao_hidrografica} />
      ) : (
        (h.bacia || h.regiao_hidrografica) && <p className="text-[10px] text-gray-500">{[h.bacia && `Bacia: ${h.bacia}`, h.regiao_hidrografica && `RH: ${h.regiao_hidrografica}`].filter(Boolean).join(" · ")}</p>
      )}
    </SecaoFicha>
  );
}

/** Bacia, região hidrográfica e área a montante da estação (22/12/2026), calculadas no navegador com as camadas do INEA e da ANA (lib/bacias.ts). */
function BaciaDaEstacao({ id, lat, lon, cadastro, rhCadastro }: { id: number; lat: number; lon: number; cadastro?: string; rhCadastro?: string }) {
  const [info, setInfo] = useState<{ bacia: string | null; rh: string | null; area: number | null; aprox: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    Promise.all([carregarLigacoes(), Promise.all(["bacias-rj-inea.geojson", "otto4.geojson", "rh-inea.geojson", "otto6.geojson"].map(carregarGeo))])
      .then(([lig, [bRj, o4, rh, o6]]) => {
        if (!vivo) return;
        const m = montanteDaEstacao(indexar(o6), lig[String(id)], lon, lat);
        const r = ondeFica(indexar(rh), lon, lat);
        setInfo({
          bacia: baciaDoPonto(indexar(bRj), indexar(o4), lon, lat),
          rh: r ? `${r.f.properties.rh} · ${NOME_RH[String(r.f.properties.rh)] ?? ""}` : null,
          area: m?.area ?? null,
          aprox: m?.aproximado ?? true,
        });
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [id, lat, lon]);
  const bacia = info?.bacia ?? cadastro ?? null;
  const rh = info?.rh ?? rhCadastro ?? null;
  if (!bacia && !rh && info?.area == null) return null;
  return (
    <p className="mt-1 text-[10px] text-gray-500">
      {[bacia && `Bacia: ${bacia}`, rh && `RH: ${rh}`, info?.area != null && `área a montante ${info.aprox ? "≈ " : ""}${Math.round(info.area).toLocaleString("pt-BR")} km²`].filter(Boolean).join(" · ")}
    </p>
  );
}

function BlocoTempo({ st }: { st: Station }) {
  const v = (t: string) => st.latest_readings.find((r) => r.reading_type === t);
  const temp = v("temperatura_c");
  const vento = v("vento_ms");
  const raj = v("vento_rajada_ms");
  const [aba, setAba] = useState<"temp" | "vento">(temp ? "temp" : "vento");
  const leitTemp = useLeituras(st.id, aba === "temp" && temp ? "temperatura_c" : null, 24);
  const leitVento = useLeituras(st.id, aba === "vento" && vento ? "vento_ms" : null, 24);
  const leitRaj = useLeituras(st.id, aba === "vento" && raj ? "vento_rajada_ms" : null, 24);
  const itens: [string, string][] = [];
  const add = (r: string, tipo: string, f: (x: number) => string) => {
    const l = v(tipo);
    if (l) itens.push([r, f(l.value)]);
  };
  add("Temperatura", "temperatura_c", (x) => vu(x, "°C"));
  add("Umidade", "umidade_pct", (x) => vu(x, "%", 0));
  add("Sensação", "sensacao_termica_c", (x) => vu(x, "°C"));
  add("Vento", "vento_ms", (x) => vu(x * 3.6, "km/h", 0));
  add("Rajada", "vento_rajada_ms", (x) => vu(x * 3.6, "km/h", 0));
  add("Direção", "vento_dir_graus", (x) => `${Math.round(x)}°`);
  add("Pressão", "pressao_nm_hpa", (x) => vu(x, "hPa", 1));
  if (!itens.some(([r]) => r === "Pressão")) add("Pressão", "pressao_hpa", (x) => vu(x, "hPa", 1));
  add("Radiação", "radiacao_wm2", (x) => vu(x, "W/m²", 0));
  const ex = st.extremos_24h;
  if (ex?.temp_max != null) itens.push(["Tmáx 24 h", vu(ex.temp_max, "°C")]);
  if (ex?.temp_min != null) itens.push(["Tmín 24 h", vu(ex.temp_min, "°C")]);
  if (itens.length === 0) return null;
  const pts = (l: Reading[] | null, k = 1) => (l ?? []).map((r) => ({ t: new Date(r.timestamp).getTime(), v: r.value * k }));
  return (
    <SecaoFicha
      titulo="Tempo agora"
      direita={temp && vento ? <SeletorPeriodo opcoes={[["temp", "Temperatura"], ["vento", "Vento"]]} valor={aba} onValor={setAba} /> : undefined}
    >
      <Valores itens={itens} />
      {(temp || vento) && (
        <div className="mt-2">
          <p className="mb-0.5 text-[11px] font-medium text-gray-700">{aba === "temp" ? "Temperatura nas últimas 24 h" : "Vento nas últimas 24 h (km/h)"}</p>
          {aba === "temp" ? (
            leitTemp ? <LinhaSerie pontos={pts(leitTemp)} unidade="°C" cor="#ea580c" /> : <p className="text-xs text-gray-400">Carregando…</p>
          ) : leitVento ? (
            <LinhaSerie pontos={pts(leitVento, 3.6)} unidade="km/h" casas={0} zeroNaBase pontos2={raj ? pts(leitRaj, 3.6) : undefined} rotulo1="vento médio" rotulo2="rajada" cor="#0d9488" />
          ) : (
            <p className="text-xs text-gray-400">Carregando…</p>
          )}
        </div>
      )}
    </SecaoFicha>
  );
}

function BlocoSirene({ s, tocando }: { s: SireneStation; tocando: boolean }) {
  const online = s.status_estacao === "ativa";
  return (
    <SecaoFicha titulo="Sirene">
      <Valores
        itens={[
          ["Situação", tocando || s.tocando ? s.acao_nome ?? "Tocando" : "Não está tocando"],
          ["Estação", online ? "online" : s.status_estacao === "desconhecido" ? "desconhecida" : "offline"],
          ...(s.tocando_desde ? ([["Tocando desde", fmtHora(s.tocando_desde)]] as [string, string][]) : []),
          ["Último acionamento", s.ultimo_acionamento_nome ? `${s.ultimo_acionamento_nome}${s.ultimo_acionamento_fim ? ` (${fmtHora(s.ultimo_acionamento_fim)})` : ""}` : "—"],
          ...(s.bairro ? ([["Bairro", s.bairro]] as [string, string][]) : []),
        ]}
      />
      {s.chuva_suspensa && <p className="mt-1 text-[11px] font-medium text-amber-700">Pluviômetro com chuva suspensa (dado espúrio): gatilhos calculados como sem dado.</p>}
    </SecaoFicha>
  );
}

/** Corpo da ficha de uma estação: blocos conforme o que ela mede, gráficos e atalhos. */
export default function FichaEstacao({ d, onOpenStation, link }: { d: DadosEstacaoMapa; onOpenStation?: (id: number) => void; link: string }) {
  // o que o mapa já tem; se a estação não está na camada atual, busca uma vez
  const [buscada, setBuscada] = useState<Station | null>(null);
  const precisaBuscar = !d.base;
  useEffect(() => {
    if (!precisaBuscar) return;
    let c = false;
    fetchStation(d.id).then((s) => !c && setBuscada(s)).catch(() => {});
    return () => {
      c = true;
    };
  }, [d.id, precisaBuscar]);
  const base = d.base ?? (buscada?.id === d.id ? buscada : null);
  const [copiado, setCopiado] = useState(false);
  const tipos = useMemo(() => new Set((base?.latest_readings ?? []).map((r) => r.reading_type)), [base]);
  const temChuva = !!d.chuva || tipos.has("chuva_mm") || !!d.sirene?.tem_pluviometro;
  const ultima = base?.latest_readings.reduce<string | null>((m, r) => (m === null || r.timestamp > m ? r.timestamp : m), null) ?? d.chuva?.updated_at ?? null;
  const atraso = ultima ? getDelayStatus(ultima, base?.source ?? d.chuva?.source) : null;
  const lat = base?.latitude ?? d.chuva?.latitude ?? d.hidro?.latitude ?? d.sirene?.latitude;
  const lon = base?.longitude ?? d.chuva?.longitude ?? d.hidro?.longitude ?? d.sirene?.longitude;

  return (
    <div>
      {atraso?.atrasado && <p className="mb-3 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">Estação atrasada: última leitura em {fmtHora(ultima)}.</p>}
      {d.sirene && <BlocoSirene s={d.sirene} tocando={!!d.tocando} />}
      {d.hidro && d.hidro.nivel_atual_m != null && <BlocoRio h={d.hidro} lat={d.base?.latitude ?? d.chuva?.latitude} lon={d.base?.longitude ?? d.chuva?.longitude} />}
      {temChuva && <BlocoChuva d={d} />}
      {base && <BlocoTempo st={base} />}

      <SecaoFicha titulo="Informações">
        <Valores
          itens={[
            ["Fonte", fonteDe(d)],
            ["Código", base?.external_id ?? d.chuva?.external_id ?? d.sirene?.external_id ?? "—"],
            ["Tipo", base ? STATION_TYPE_LABELS[base.station_type] ?? base.station_type : "—"],
            ["Última leitura", fmtHora(ultima)],
            ["Lat / Lon", lat != null && lon != null ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : "—"],
            ...(base?.altitude_m != null ? ([["Altitude", `${Math.round(base.altitude_m)} m`]] as [string, string][]) : []),
          ]}
        />
      </SecaoFicha>

      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-gray-100 bg-white px-4 py-2">
        {onOpenStation && (
          <button type="button" onClick={() => onOpenStation(d.id)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">
            <ExternalLink size={15} /> Página completa
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(link).then(() => {
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            });
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <Link2 size={15} /> {copiado ? "Link copiado" : "Copiar link"}
        </button>
      </div>
    </div>
  );
}
