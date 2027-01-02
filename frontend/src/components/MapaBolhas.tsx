"use client";

import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { ESTILO_EVENTO, ESTILO_SEVERIDADE, EventoFH, ORDEM_SEVERIDADE, PostoFH, ROTULO_TENDENCIA, severidadeEfetiva } from "@/lib/floodhub";
import { Pane, GeoJSON, CircleMarker, Marker, Popup, useMapEvents } from "react-leaflet";

import {
  getChuva1hFaixa,
  COTA_DEFINICOES,
  COTA_ESTILOS,
  CotaClasse,
  getChuva24hNivel,
  getDelayStatus,
  HidrologicaStation,
  PrecipitacaoStation,
  SireneStation,
  SOURCE_LABELS,
  Station,
} from "@/lib/api";
import { ModoMapa, MODOS_MAPA } from "@/lib/mapaModos";
import { fmtLimiar, LIMIARES } from "@/lib/mapaLimiar";
import { useFicha } from "@/components/mapa/FichaLayout";
import {
  COR_ACAO,
  COR_DESCONHECIDO,
  COR_OFFLINE,
  COR_ONLINE,
  ROTULO_ACAO,
} from "@/lib/sirenesEstilo";
import { estaAtrasadoVento, FAIXA_ATRASADA, FAIXAS_RAJADA, faixaDaRajada, HORAS_ATRASO_VENTO } from "@/lib/ventoFaixas";
import { corDaFaixa, FAIXAS_TEMP, FAIXAS_UMID, HORAS_ATRASO_CLIMA } from "@/lib/climaFaixas";

// Modos de visualização das bolinhas do mapa (botão "Estações", 08/10/2026): sirenes (tocando ×
// não tocando) e chuva 1 h / chuva 24 h / rajada de vento com o VALOR dentro da bolinha, usando as
// MESMAS faixas e cores das tabelas (Precipitação, Ventos, Sirenes).

const COR_SEM_CHUVA = "#4ade80"; // verde: estação em dia sem chuva
const TEXTO_SEM_CHUVA = "#14532d";
const COR_ATRASADA = "#BEBEBE";
// 30/11/2026: estação SEM cota definida em AZUL (o cinza já significa "atrasada" no mapa); vazão tem cor própria (ciano).
const COR_SEM_COTA = { bg: "#3B82F6", text: "#ffffff", label: "Sem cota definida" };
const COR_VAZAO = { bg: "#0891B2", text: "#ffffff" };
const estiloCota = (c: CotaClasse) => (c === "sem_cota" ? COR_SEM_COTA : COTA_ESTILOS[c] ?? COR_SEM_COTA);
const ptm = (v: number | null | undefined, casas: number, un: string) => (v == null ? "—" : `${v.toFixed(casas).replace(".", ",")} ${un}`);
const SETA_VAZAO: Record<string, string> = { subindo: "↑", descendo: "↓", estavel: "" };
const rotuloVazao = (v: number, tend?: string | null) => (v >= 10 ? String(Math.round(v)) : v.toFixed(1)) + (tend ? SETA_VAZAO[tend] ?? "" : "");
/** "Pch Secretário Montante" (ANA, Title Case) → "PCH Secretário Montante". */
const nomeBonito = (n: string) => n.replace(/\b(Pch|Uhe|Uel|Cgh|Ugh)\b/g, (m) => m.toUpperCase());

function fmtHora(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return iso;
  }
}

const iconCache = new Map<string, L.DivIcon>();
/** Bolinha numerada (DivIcon): `tam` px, fundo/cor do texto e rótulo. */
function iconeBolha(bg: string, texto: string, rotulo: string, tam: number): L.DivIcon {
  const chave = `${bg}|${texto}|${rotulo}|${tam}`;
  let ic = iconCache.get(chave);
  if (!ic) {
    const fonte = rotulo.length >= 4 ? Math.round(tam * 0.3) : rotulo.length === 3 ? Math.round(tam * 0.36) : Math.round(tam * 0.4);
    ic = L.divIcon({
      className: "",
      html: `<div class="mapa-bolha" style="width:${tam}px;height:${tam}px;background:${bg};color:${texto};font-size:${fonte}px">${rotulo}</div>`,
      iconSize: [tam, tam],
      iconAnchor: [tam / 2, tam / 2],
      popupAnchor: [0, -tam / 2],
    });
    iconCache.set(chave, ic);
  }
  return ic;
}

function useTamanho(): number {
  const [zoom, setZoom] = useState(8);
  useMapEvents({ zoomend: (e) => setZoom(e.target.getZoom()) });
  return zoom >= 11 ? 36 : zoom >= 9 ? 30 : 24;
}

function BotaoHistorico({ id, onOpenStation }: { id: number; onOpenStation?: (id: number) => void }) {
  if (!onOpenStation) return null;
  return (
    <button
      type="button"
      onClick={() => onOpenStation(id)}
      className="mt-1 rounded border border-sky-300 px-2 py-0.5 text-xs font-medium text-sky-700 hover:bg-sky-50"
    >
      Ver histórico da estação
    </button>
  );
}

// --------------------------------------------------------------------------- chuva 1 h / 24 h
function rotuloMm(mm: number | null): string {
  if (mm == null) return "–";
  if (mm >= 100) return String(Math.round(mm));
  if (mm < 0.05) return "0";
  return (Math.round(mm * 10) / 10).toFixed(1);
}

export function corChuva(janela: "1h" | "24h", mm: number | null, atrasado: boolean): { bg: string; texto: string; faixa: string } {
  if (atrasado) return { bg: COR_ATRASADA, texto: "#1f2937", faixa: "Atrasada" };
  if (janela === "1h") {
    const f = getChuva1hFaixa(mm, false);
    return f ? { bg: f.bg, texto: f.text, faixa: f.label } : { bg: COR_SEM_CHUVA, texto: TEXTO_SEM_CHUVA, faixa: "Sem chuva" };
  }
  const n = getChuva24hNivel(mm);
  if (!n) return { bg: COR_SEM_CHUVA, texto: TEXTO_SEM_CHUVA, faixa: "Abaixo de 10 mm em 24 h" };
  return { bg: n.color, texto: n.color === "#eab308" ? "#1f2937" : "#ffffff", faixa: n.label };
}

export function CamadaChuva({
  janela,
  estacoes,
  onOpenStation,
  noHorario,
}: {
  janela: "1h" | "24h";
  estacoes: PrecipitacaoStation[];
  onOpenStation?: (id: number) => void;
  /** "HH:MM": os valores são a chuva de 1 h até essa hora (quadro do radar), não a de agora — sem marcar atraso. */
  noHorario?: string;
}) {
  const ficha = useFicha();
  const tam = useTamanho();
  const itens = useMemo(
    () =>
      estacoes
        .map((s) => {
          const mm = janela === "1h" ? s.acumulado_1h_mm : s.acumulado_24h_mm;
          const atrasado = noHorario ? false : getDelayStatus(s.updated_at, s.source).atrasado;
          if (mm == null && !atrasado) return null; // sem dado de chuva nessa janela e em dia: não há o que mostrar
          return { s, mm, atrasado, cor: corChuva(janela, mm, atrasado) };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => (a.mm ?? -1) - (b.mm ?? -1)), // as maiores ficam por cima
    [estacoes, janela, noHorario],
  );
  return (
    <>
      {itens.map(({ s, mm, atrasado, cor }) => (
        <Marker
          key={`${s.source}-${s.id}`}
          position={[s.latitude, s.longitude]}
          eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `est:${s.id}`, lat: s.latitude, lon: s.longitude }) } : undefined}
          icon={iconeBolha(cor.bg, cor.texto, rotuloMm(mm), tam)}
          zIndexOffset={Math.round((mm ?? 0) * 10)}
        >
          {!ficha && (<Popup>
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold">{s.name}</p>
              <p className="text-gray-600">{s.municipality || "Município não informado"}</p>
              <p className="text-xs uppercase tracking-wide text-gray-400">Fonte: {SOURCE_LABELS[s.source] ?? s.source}</p>
              <p>
                Chuva {janela === "1h" ? (noHorario ? `1 h até ${noHorario}` : "1 h") : "24 h"}: <strong>{mm == null ? "sem dado" : `${rotuloMm(mm)} mm`}</strong>
                {" · "}
                <span className="text-gray-500">{cor.faixa}</span>
              </p>
              <p className="text-xs text-gray-500">
                {janela === "1h" ? `24 h: ${rotuloMm(s.acumulado_24h_mm)} mm` : `1 h: ${rotuloMm(s.acumulado_1h_mm)} mm`}
                {s.acumulados_oficiais ? " · valor oficial da fonte" : ""}
              </p>
              <p className="text-xs text-gray-500">
                Atualizado: {fmtHora(s.updated_at)}
                {atrasado ? " (atrasada)" : ""}
              </p>
              <BotaoHistorico id={s.id} onOpenStation={onOpenStation} />
            </div>
          </Popup>)}
        </Marker>
      ))}
    </>
  );
}

// --------------------------------------------------------------------------- vento (rajada)
export function CamadaVento({ estacoes, onOpenStation }: { estacoes: Station[]; onOpenStation?: (id: number) => void }) {
  const ficha = useFicha();
  const tam = useTamanho();
  const itens = useMemo(
    () =>
      estacoes
        .map((s) => {
          const r = s.latest_readings.find((x) => x.reading_type === "vento_rajada_ms");
          if (!r) return null; // só as fontes/estações que informam rajada
          const kmh = r.value * 3.6;
          const atrasado = estaAtrasadoVento(r.timestamp);
          const faixa = faixaDaRajada(kmh, atrasado);
          const vento = s.latest_readings.find((x) => x.reading_type === "vento_ms");
          const dir = s.latest_readings.find((x) => x.reading_type === "vento_dir_graus");
          return { s, kmh, atrasado, faixa, ts: r.timestamp, ventoKmh: vento ? vento.value * 3.6 : null, dir: dir?.value ?? null };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => a.kmh - b.kmh),
    [estacoes],
  );
  return (
    <>
      {itens.map(({ s, kmh, atrasado, faixa, ts, ventoKmh, dir }) => (
        <Marker
          key={`${s.source}-${s.id}`}
          position={[s.latitude, s.longitude]}
          eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `est:${s.id}`, lat: s.latitude, lon: s.longitude }) } : undefined}
          icon={iconeBolha(faixa?.bg ?? FAIXA_ATRASADA.bg, faixa?.text ?? FAIXA_ATRASADA.text, String(Math.round(kmh)), tam)}
          zIndexOffset={Math.round(kmh * 10)}
        >
          {!ficha && (<Popup>
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold">{s.name}</p>
              <p className="text-gray-600">{s.municipality || "Município não informado"}</p>
              <p className="text-xs uppercase tracking-wide text-gray-400">Fonte: {SOURCE_LABELS[s.source] ?? s.source}</p>
              <p>
                Rajada: <strong>{(Math.round(kmh * 10) / 10).toFixed(1)} km/h</strong> · <span className="text-gray-500">{faixa?.label}</span>
              </p>
              {ventoKmh != null && <p className="text-xs text-gray-500">Vento médio: {(Math.round(ventoKmh * 10) / 10).toFixed(1)} km/h</p>}
              {dir != null && <p className="text-xs text-gray-500">Direção: {Math.round(dir)}°</p>}
              <p className="text-xs text-gray-500">
                Atualizado: {fmtHora(ts)}
                {atrasado ? " (atrasada)" : ""}
              </p>
              <BotaoHistorico id={s.id} onOpenStation={onOpenStation} />
            </div>
          </Popup>)}
        </Marker>
      ))}
    </>
  );
}

// --------------------------------------------------------------------------- temperatura e umidade
export type ModoClima = "temperatura" | "tmax" | "tmin" | "umax" | "umin";

const CFG_CLIMA: Record<ModoClima, { rotulo: string; unidade: string; faixas: typeof FAIXAS_TEMP; casas: number }> = {
  temperatura: { rotulo: "Temperatura agora", unidade: "°C", faixas: FAIXAS_TEMP, casas: 1 },
  tmax: { rotulo: "Temperatura máxima (24 h)", unidade: "°C", faixas: FAIXAS_TEMP, casas: 1 },
  tmin: { rotulo: "Temperatura mínima (24 h)", unidade: "°C", faixas: FAIXAS_TEMP, casas: 1 },
  umax: { rotulo: "Umidade máxima (24 h)", unidade: "%", faixas: FAIXAS_UMID, casas: 0 },
  umin: { rotulo: "Umidade mínima (24 h)", unidade: "%", faixas: FAIXAS_UMID, casas: 0 },
};

export function valorClima(s: Station, modo: ModoClima): number | null {
  const ex = s.extremos_24h;
  if (modo === "tmax") return ex?.temp_max ?? null;
  if (modo === "tmin") return ex?.temp_min ?? null;
  if (modo === "umax") return ex?.umid_max ?? null;
  if (modo === "umin") return ex?.umid_min ?? null;
  return s.latest_readings.find((r) => r.reading_type === "temperatura_c")?.value ?? null;
}

/** Estações com temperatura/umidade: valor dentro da bolinha, na escala de `climaFaixas.ts`. Só entra quem tem o dado. */
export function CamadaClima({ modo, estacoes, onOpenStation }: { modo: ModoClima; estacoes: Station[]; onOpenStation?: (id: number) => void }) {
  const ficha = useFicha();
  const tam = useTamanho();
  const cfg = CFG_CLIMA[modo];
  const itens = useMemo(
    () =>
      estacoes
        .map((s) => {
          const v = valorClima(s, modo);
          if (v == null) return null;
          // atraso pela leitura de temperatura/umidade mais recente da estação
          const ref = s.latest_readings.find((r) => r.reading_type === "temperatura_c" || r.reading_type === "umidade_pct");
          const horas = ref ? (Date.now() - new Date(ref.timestamp).getTime()) / 3_600_000 : null;
          const atrasado = horas != null && horas > HORAS_ATRASO_CLIMA;
          return { s, v, atrasado, ts: ref?.timestamp ?? null };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => a.v - b.v),
    [estacoes, modo],
  );
  return (
    <>
      {itens.map(({ s, v, atrasado, ts }) => {
        const f = corDaFaixa(cfg.faixas, v);
        const ex = s.extremos_24h;
        const fmt = (x: number | null | undefined, c: number, u: string) => (x == null ? "—" : `${x.toFixed(c).replace(".", ",")} ${u}`);
        return (
          <Marker
            key={`${modo}-${s.source}-${s.id}`}
            position={[s.latitude, s.longitude]}
            eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `est:${s.id}`, lat: s.latitude, lon: s.longitude }) } : undefined}
            icon={iconeBolha(atrasado ? FAIXA_ATRASADA.bg : f.bg, atrasado ? FAIXA_ATRASADA.text : f.text, v.toFixed(cfg.casas), tam)}
            zIndexOffset={Math.round(v * 10)}
          >
            {!ficha && (<Popup>
              <div className="space-y-0.5 text-sm">
                <p className="font-semibold">{s.name}</p>
                <p className="text-gray-600">{s.municipality || "Município não informado"}</p>
                <p className="text-xs uppercase tracking-wide text-gray-400">Fonte: {SOURCE_LABELS[s.source] ?? s.source}</p>
                <p>
                  {cfg.rotulo}: <strong>{fmt(v, cfg.casas, cfg.unidade)}</strong>
                </p>
                <p className="text-xs text-gray-500">
                  Agora: {fmt(s.latest_readings.find((r) => r.reading_type === "temperatura_c")?.value, 1, "°C")} · umidade{" "}
                  {fmt(s.latest_readings.find((r) => r.reading_type === "umidade_pct")?.value, 0, "%")}
                </p>
                <p className="text-xs text-gray-500">
                  24 h: Tmáx {fmt(ex?.temp_max, 1, "°C")} · Tmín {fmt(ex?.temp_min, 1, "°C")} · Umáx {fmt(ex?.umid_max, 0, "%")} · Umín {fmt(ex?.umid_min, 0, "%")}
                </p>
                <p className="text-xs text-gray-500">
                  Atualizado: {fmtHora(ts)}
                  {atrasado ? " (atrasada)" : ""}
                </p>
                <BotaoHistorico id={s.id} onOpenStation={onOpenStation} />
              </div>
            </Popup>)}
          </Marker>
        );
      })}
    </>
  );
}

// --------------------------------------------------------------------------- hidrologia (nível dos rios)
const TENDENCIA_SETA: Record<string, string> = { subindo: "↗ subindo", estavel: "→ estável", descendo: "↘ descendo" };
export const HORAS_ATRASO_NIVEL = 6;

/** Estações hidrológicas: nível (m) dentro da bolinha, na cor da cota (mesmas de Dados → Hidrológicos). */
export function CamadaHidrologia({ estacoes, onOpenStation, grandeza = "nivel" }: { estacoes: HidrologicaStation[]; onOpenStation?: (id: number) => void; grandeza?: "nivel" | "vazao" }) {
  const ficha = useFicha();
  const tam = useTamanho();
  const itens = useMemo(
    () =>
      estacoes
        .filter((s) => (grandeza === "vazao" ? s.vazao_atual_m3s != null : s.nivel_atual_m != null))
        .map((s) => {
          const ref = grandeza === "vazao" ? s.vazao_atualizada_em : s.nivel_atualizado_em;
          const horas = ref ? (Date.now() - new Date(ref).getTime()) / 3_600_000 : null;
          const atrasado = horas == null || horas > HORAS_ATRASO_NIVEL;
          const classe = (s.cota_classe ?? "sem_cota") as CotaClasse;
          return { s, atrasado, classe, peso: ["normal", "sem_cota", "atencao", "alerta", "transbordo", "extrema"].indexOf(classe) };
        })
        .sort((a, b) => a.peso - b.peso),
    [estacoes, grandeza],
  );
  return (
    <>
      {itens.map(({ s, atrasado, classe }) => {
        const est = estiloCota(classe);
        const bolha = grandeza === "vazao" ? COR_VAZAO : est;
        const c = s.cota;
        const cm = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v)} cm`);
        return (
          <Marker
            key={`hid-${s.source}-${s.id}`}
            position={[s.latitude, s.longitude]}
            eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `est:${s.id}`, lat: s.latitude, lon: s.longitude }) } : undefined}
            icon={iconeBolha(atrasado ? FAIXA_ATRASADA.bg : bolha.bg, atrasado ? FAIXA_ATRASADA.text : bolha.text, grandeza === "vazao" ? rotuloVazao(s.vazao_atual_m3s as number, s.vazao_tendencia) : (s.nivel_atual_m as number).toFixed(2), tam)}
            zIndexOffset={grandeza === "vazao" || classe === "normal" || classe === "sem_cota" ? 0 : 1000}
          >
            {!ficha && (<Popup>
              <div className="space-y-0.5 text-sm">
                <p className="rounded px-2 py-1 text-center font-bold" style={{ backgroundColor: est.bg, color: est.text }}>
                  {est.label}
                </p>
                <p className="font-semibold">{nomeBonito(s.name)}</p>
                <p className="text-gray-600">{[s.rio_monitorado, s.municipality].filter(Boolean).join(" · ") || "—"}</p>
                {(s.bacia || s.regiao_hidrografica) && (
                  <p className="text-xs text-gray-500">{[s.bacia && `Bacia: ${s.bacia}`, s.regiao_hidrografica && `RH: ${s.regiao_hidrografica}`].filter(Boolean).join(" · ")}</p>
                )}
                <p>
                  Nível: <strong>{ptm(s.nivel_atual_m, 2, "m")}</strong>
                  {s.tendencia ? ` · ${TENDENCIA_SETA[s.tendencia]}` : ""}
                </p>
                <p className="text-xs text-gray-500">24 h: máx {ptm(s.nivel_max_24h_m, 2, "m")} · mín {ptm(s.nivel_min_24h_m, 2, "m")}</p>
                <p>
                  Vazão: <strong>{ptm(s.vazao_atual_m3s, 1, "m³/s")}</strong>
                  {s.vazao_tendencia ? ` · ${TENDENCIA_SETA[s.vazao_tendencia]}` : ""}
                  {s.vazao_tendencia && s.vazao_variacao != null && s.vazao_tendencia_h ? ` (${s.vazao_variacao > 0 ? "+" : ""}${s.vazao_variacao.toFixed(1).replace(".", ",")} m³/s em ${s.vazao_tendencia_h} h)` : ""}
                </p>
                <p className="text-xs text-gray-500">24 h: máx {ptm(s.vazao_max_24h_m3s, 1, "m³/s")}</p>
                <p className="text-xs text-gray-500">
                  {c
                    ? `Cotas: atenção ${cm(c.atencao_cm)} · alerta ${cm(c.alerta_cm)} · transbordo ${cm(c.inundacao_cm)} · extrema ${cm(c.extrema_cm)}`
                    : "Cotas: não cadastradas para esta estação"}
                </p>
                <p className="text-xs text-gray-500">
                  Nível atualizado: {fmtHora(s.nivel_atualizado_em)}
                  {s.vazao_atualizada_em ? ` · vazão: ${fmtHora(s.vazao_atualizada_em)}` : ""}
                  {atrasado ? " (atrasada)" : ""}
                </p>
                <p className="text-[11px] text-gray-400">Fonte: {SOURCE_LABELS[s.source] ?? s.source}</p>
                <BotaoHistorico id={s.id} onOpenStation={onOpenStation} />
              </div>
            </Popup>)}
          </Marker>
        );
      })}
    </>
  );
}

// --------------------------------------------------------------------------- sirenes
export function CamadaSirenes({ sirenes, onOpenStation }: { sirenes: SireneStation[]; onOpenStation?: (id: number) => void }) {
  const ficha = useFicha();
  const ordenadas = useMemo(() => [...sirenes].sort((a, b) => Number(a.tocando) - Number(b.tocando)), [sirenes]);
  return (
    <>
      {ordenadas.map((s) => {
        const online = s.status_estacao === "ativa";
        const desconhecido = s.status_estacao === "desconhecido";
        const cor = s.tocando ? (COR_ACAO[s.acao_categoria ?? "outro"] ?? COR_ACAO.outro) : online ? COR_ONLINE : desconhecido ? COR_DESCONHECIDO : COR_OFFLINE;
        return (
          <CircleMarker
            key={s.id}
            center={[s.latitude, s.longitude]}
            eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `est:${s.id}`, lat: s.latitude, lon: s.longitude }) } : undefined}
            radius={s.tocando ? 13 : 7}
            pathOptions={{
              color: s.tocando ? "#7f1d1d" : "#ffffff",
              fillColor: cor,
              fillOpacity: s.tocando ? 0.95 : 0.9,
              weight: s.tocando ? 3 : 1.5,
              className: s.tocando ? "sirene-tocando" : undefined,
            }}
          >
            {!ficha && (<Popup>
              <div className="space-y-0.5 text-sm">
                {s.tocando ? (
                  <p className="rounded px-2 py-1 text-center font-bold text-white" style={{ backgroundColor: cor }}>
                    🔊 {s.acao_nome ?? "TOCANDO"}
                  </p>
                ) : (
                  <p className="text-xs font-semibold text-gray-500">Normal (não está tocando)</p>
                )}
                <p className="font-semibold">{s.name}</p>
                <p className="text-gray-600">
                  {s.municipality || "—"}
                  {s.bairro ? ` · ${s.bairro}` : ""}
                </p>
                <p className="text-xs text-gray-500">
                  Estação: {online ? "online" : desconhecido ? "desconhecida" : "offline"}
                  {s.tocando && s.tocando_desde ? ` · tocando desde ${fmtHora(s.tocando_desde)}` : ""}
                </p>
                {s.tem_pluviometro && (
                  <p className="text-xs text-gray-500">
                    Chuva 1 h: {s.chuva_1h_mm == null ? "—" : `${s.chuva_1h_mm.toFixed(1)} mm`} · 24 h: {s.chuva_24h_mm == null ? "—" : `${s.chuva_24h_mm.toFixed(1)} mm`}
                  </p>
                )}
                <BotaoHistorico id={s.id} onOpenStation={onOpenStation} />
              </div>
            </Popup>)}
          </CircleMarker>
        );
      })}
    </>
  );
}

/** Filtro "mostrar só a partir de" das bolinhas (22/12/2026). Fica no painel Camadas, logo depois da "Camada das estações" (pedido do usuário). */
export function FiltroLimiar({ modo, limiar = null, onLimiar }: { modo: ModoMapa; limiar?: number | null; onLimiar: (v: number | null) => void }) {
  const cfgLimiar = LIMIARES[modo];
  const nomeModo = (MODOS_MAPA.find((m) => m.key === modo)?.label ?? "").replace(/\s*\(.*$/, "");
  if (!cfgLimiar) {
    return <p className="mt-1 text-[11px] leading-snug text-gray-500">Para esconder valores baixos, escolha no botão Estações um modo de chuva, vento, temperatura ou umidade.</p>;
  }
  return (
        <div className="mt-2 rounded bg-gray-50 p-2">
          <p className="mb-1 text-[11px] font-semibold text-gray-700">{cfgLimiar.op === "min" ? "Mostrar só a partir de" : "Mostrar só até"}{nomeModo ? ` · ${nomeModo}` : ""}</p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Limiar das bolinhas">
            <button type="button" onClick={() => onLimiar(null)} aria-pressed={limiar == null} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${limiar == null ? "bg-blue-600 text-white" : "bg-white text-gray-700 ring-1 ring-gray-300 hover:bg-gray-100"}`}>todas</button>
            {cfgLimiar.valores.map((v) => (
              <button key={v} type="button" onClick={() => onLimiar(v)} aria-pressed={limiar === v} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${limiar === v ? "bg-blue-600 text-white" : "bg-white text-gray-700 ring-1 ring-gray-300 hover:bg-gray-100"}`}>
                {cfgLimiar.op === "min" ? "≥" : "≤"} {fmtLimiar(v, cfgLimiar)}
              </button>
            ))}
          </div>
          {limiar != null && <p className="mt-1 text-[10px] leading-snug text-gray-500">Estações fora da faixa e sem leitura (—) ficam escondidas. A escolha vale para este modo e fica guardada neste navegador.</p>}
        </div>
  );
}

// --------------------------------------------------------------------------- botão "Estações" na coluna à direita (21/12/2026)
/** Conteúdo do painel "Estações" da coluna de controles: modo das bolinhas e opções do Flood Hub. */
export function ConteudoModosMapa({
  modo,
  onModoChange,
  onEscolher,
  floodhubTodos = false,
  onFloodhubTodos,
  eventosTexto = "",
}: {
  modo: ModoMapa;
  onModoChange: (m: ModoMapa) => void;
  onEscolher?: () => void;
  floodhubTodos?: boolean;
  onFloodhubTodos?: (v: boolean) => void;
  eventosTexto?: string;
}) {
  return (
    <div className="space-y-0.5">
      {modo === "floodhub" && (
        <div className="mb-2 space-y-1 rounded bg-gray-50 p-2">
          <label className="flex cursor-pointer items-start gap-1.5 text-[11px] text-gray-700">
            <input type="checkbox" className="mt-0.5" checked={floodhubTodos} onChange={(e) => onFloodhubTodos?.(e.target.checked)} />
            <span>
              Incluir postos <b>não verificados</b> pelo Google (usar com cautela)
            </span>
          </label>
          {eventosTexto && <p className="text-[11px] text-gray-600">{eventosTexto}</p>}
        </div>
      )}
      <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Visualização das bolinhas</p>
      {MODOS_MAPA.map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => {
            onModoChange(m.key);
            onEscolher?.();
          }}
          aria-pressed={m.key === modo}
          className={`block w-full rounded px-2 py-1.5 text-left hover:bg-gray-50 ${m.key === modo ? "bg-sky-50 ring-1 ring-sky-300" : ""}`}
        >
          <span className="text-sm font-medium text-gray-800">{m.key === modo ? "● " : "○ "}{m.label}</span>
          <span className="block text-[11px] leading-snug text-gray-500">{m.descricao}</span>
        </button>
      ))}
    </div>
  );
}

/** Etiqueta pequena no canto do mapa com o modo atual e quantas estações aparecem (toque abre o painel "Estações"). */
export function EtiquetaModoMapa({
  modo,
  contagem,
  carregando,
  onAbrir,
  floodhubTodos = false,
  onFloodhubTodos,
  eventosTexto = "",
}: {
  modo: ModoMapa;
  contagem: number | null;
  carregando: boolean;
  onAbrir: () => void;
  /** Flood Hub (22/12/2026): a opção "postos não verificados" e o resumo dos eventos voltam a ficar logo abaixo da etiqueta, no mapa. */
  floodhubTodos?: boolean;
  onFloodhubTodos?: (v: boolean) => void;
  eventosTexto?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      L.DomEvent.disableClickPropagation(ref.current);
      L.DomEvent.disableScrollPropagation(ref.current);
    }
  }, []);
  const atual = MODOS_MAPA.find((m) => m.key === modo) ?? MODOS_MAPA[0];
  return (
    <div ref={ref} className="absolute z-[1000] flex max-w-[calc(100%-7.5rem)] flex-col items-start gap-1" style={{ left: 54, top: 10 }}>
      <button
        type="button"
        onClick={onAbrir}
        className="flex max-w-full items-center gap-1.5 truncate rounded-full border border-gray-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-gray-700 shadow hover:bg-white"
        title="Trocar o que as bolinhas mostram"
      >
        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
        <span className="truncate">
          {atual.label.replace("Todas as estações (por rede)", "Estações por rede")}
          {carregando ? " · carregando…" : contagem != null ? ` · ${contagem}` : ""}
        </span>
      </button>
      {modo === "floodhub" && onFloodhubTodos && (
        <label className="flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-gray-200 bg-white/95 px-2.5 py-1 text-[11px] text-gray-700 shadow hover:bg-white">
          <input type="checkbox" checked={floodhubTodos} onChange={(e) => onFloodhubTodos(e.target.checked)} />
          <span>
            Incluir postos <b>não verificados</b> pelo Google <span className="text-gray-400">(usar com cautela)</span>
          </span>
        </label>
      )}
      {modo === "floodhub" && eventosTexto && <p className="max-w-full rounded-lg bg-white/95 px-2.5 py-1 text-[11px] text-gray-700 shadow">{eventosTexto}</p>}
    </div>
  );
}

// --------------------------------------------------------------------------- botão "Estações" (canto superior esquerdo)
export function SeletorModoMapa({
  modo,
  onModoChange,
  carregando,
  contagem,
  floodhubTodos = false,
  onFloodhubTodos,
  eventosTexto = "",
}: {
  modo: ModoMapa;
  onModoChange: (m: ModoMapa) => void;
  carregando: boolean;
  contagem: number | null;
  floodhubTodos?: boolean;
  onFloodhubTodos?: (v: boolean) => void;
  eventosTexto?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const raizRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // Rolar/tocar no menu não deve mover o mapa ao fundo.
    if (raizRef.current) {
      L.DomEvent.disableScrollPropagation(raizRef.current);
      L.DomEvent.disableClickPropagation(raizRef.current);
    }
  }, []);
  const atual = MODOS_MAPA.find((m) => m.key === modo) ?? MODOS_MAPA[0];
  return (
    // left-14: logo à direita do controle de zoom do Leaflet (canto superior esquerdo)
    <div ref={raizRef} className="absolute z-[1000]" style={{ left: 56, top: 12, maxWidth: "calc(100vw - 4.5rem)" }}>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-md hover:bg-gray-50"
      >
        <span className="inline-block h-3 w-3 rounded-full bg-sky-500" />
        Estações
        <span className="hidden text-xs font-normal text-gray-500 sm:inline">· {atual.label.replace("Todas as estações (por rede)", "por rede")}</span>
        <span className="text-xs text-gray-400">{aberto ? "▴" : "▾"}</span>
      </button>
      {aberto && (
        <div className="mt-1 max-h-[55vh] w-72 max-w-full overflow-y-auto overscroll-contain rounded-md border border-gray-200 bg-white p-1.5 text-sm shadow-lg">
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Visualização das bolinhas</p>
          {MODOS_MAPA.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                onModoChange(m.key);
                setAberto(false);
              }}
              className={`block w-full rounded px-2 py-1.5 text-left hover:bg-gray-50 ${m.key === modo ? "bg-sky-50 ring-1 ring-sky-300" : ""}`}
            >
              <span className="font-medium text-gray-800">{m.key === modo ? "● " : "○ "}{m.label}</span>
              <span className="block text-[11px] leading-snug text-gray-500">{m.descricao}</span>
            </button>
          ))}
        </div>
      )}
      {modo === "floodhub" && !aberto && (
        <label className="mt-1 flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded bg-white/95 px-2 py-1 text-[11px] text-gray-700 shadow">
          <input type="checkbox" checked={floodhubTodos} onChange={(e) => onFloodhubTodos?.(e.target.checked)} />
          Incluir postos <b>não verificados</b> pelo Google (usar com cautela)
        </label>
      )}
      {modo === "floodhub" && !aberto && eventosTexto && (
        <p className="mt-1 inline-block rounded bg-white/95 px-2 py-0.5 text-[11px] text-gray-700 shadow">{eventosTexto}</p>
      )}
      {!aberto && (carregando || contagem != null) && (
        <p className="mt-1 inline-block rounded bg-white/90 px-2 py-0.5 text-[11px] text-gray-600 shadow">
          {carregando ? "Carregando dados…" : `${contagem} estações nesta visualização`}
        </p>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- Flood Hub: áreas de evento
const fmtData = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

/** Áreas de inundação significativa e de chuva repentina (flash flood) do Google Flood Hub que tocam o RJ. */
export function CamadaEventosFH({ eventos }: { eventos: EventoFH[] }) {
  return (
    <Pane name="eventosFH" style={{ zIndex: 620, pointerEvents: "none" }}>
      {eventos.flatMap((ev) =>
        ev.feicoes.map((f, i) => {
          const e = ESTILO_EVENTO[f.nivel] ?? ESTILO_EVENTO.significativo;
          return (
            <GeoJSON
              key={`${ev.id}-${f.nivel}-${i}-${ev.emitido_em ?? ev.inicio}`}
              data={{ type: "Feature", properties: {}, geometry: f.geometry } as GeoJSON.Feature}
              style={{ color: e.cor, weight: 2, fillColor: e.cor, fillOpacity: e.opacidade, dashArray: f.nivel === "provavel" ? "6 4" : undefined, className: "evento-fh" }}
            >
              <Popup>
                <div className="space-y-0.5 text-sm">
                  <p className="rounded px-2 py-1 text-center font-bold text-white" style={{ backgroundColor: e.cor }}>{e.rotulo}</p>
                  {ev.tipo === "flash" ? (
                    <p className="text-xs text-gray-600">
                      Probabilidade nas próximas {ev.periodo_horas ?? 24} h · previsão emitida {fmtData(ev.emitido_em)}
                    </p>
                  ) : (
                    <p className="text-xs text-gray-600">
                      {fmtData(ev.inicio)} → {fmtData(ev.fim)}
                      {ev.area_km2 ? ` · ${Math.round(ev.area_km2).toLocaleString("pt-BR")} km²` : ""}
                      {ev.populacao ? ` · ~${ev.populacao.toLocaleString("pt-BR")} pessoas` : ""}
                      {ev.postos ? ` · ${ev.postos} postos` : ""}
                    </p>
                  )}
                  <p className="text-[11px] text-gray-400">Fonte: Google Flood Hub (CC BY 4.0)</p>
                </div>
              </Popup>
            </GeoJSON>
          );
        }),
      )}
    </Pane>
  );
}

// --------------------------------------------------------------------------- Flood Hub
export function CamadaFloodHub({ postos, onAbrirFicha }: { postos: PostoFH[]; onAbrirFicha?: (p: PostoFH) => void }) {
  const ficha = useFicha();
  const ordenados = useMemo(
    () => [...postos].sort((a, b) => ORDEM_SEVERIDADE[severidadeEfetiva(a) ?? "UNKNOWN"] - ORDEM_SEVERIDADE[severidadeEfetiva(b) ?? "UNKNOWN"]),
    [postos],
  );
  return (
    <>
      {ordenados.map((p) => {
        const sev = severidadeEfetiva(p) ?? "UNKNOWN";
        const e = ESTILO_SEVERIDADE[sev] ?? ESTILO_SEVERIDADE.UNKNOWN;
        const alto = sev === "EXTREME" || sev === "SEVERE" || sev === "ABOVE_NORMAL";
        return (
          <CircleMarker
            key={p.gauge_id}
            center={[p.latitude, p.longitude]}
            eventHandlers={ficha ? { click: () => ficha.abrir({ chave: `fh:${p.gauge_id}`, lat: p.latitude, lon: p.longitude }) } : undefined}
            radius={alto ? 11 : p.verificado ? 8 : 6}
            pathOptions={{
              color: p.verificado ? "#ffffff" : "#4b5563",
              fillColor: e.bg,
              fillOpacity: 1, // sem transparência (cor original do Flood Hub)
              weight: alto ? 3 : 1.5,
              dashArray: p.verificado ? undefined : "3 2",
            }}
          >
            {!ficha && (<Popup>
              <div className="space-y-0.5 text-sm">
                <p className="rounded px-2 py-1 text-center font-bold" style={{ backgroundColor: e.bg, color: e.text }}>
                  Flood Hub: {e.rotulo}
                </p>
                <p className="font-semibold">{p.nome}</p>
                <p className="text-gray-600">{[p.rio, p.municipio].filter(Boolean).join(" · ") || "—"}</p>
                <p className="text-xs text-gray-500">
                  {p.tendencia ? ROTULO_TENDENCIA[p.tendencia] : "sem previsão"}
                  {p.previsao?.pico != null ? ` · pico previsto ${Math.round(p.previsao.pico)} m³/s` : ""}
                </p>
                {!p.verificado && <p className="text-[11px] font-semibold text-amber-700">Posto NÃO verificado pelo Google — usar com cautela</p>}
                <p className="text-[11px] text-gray-400">Fonte: Google Flood Hub (CC BY 4.0)</p>
                <button type="button" onClick={() => onAbrirFicha?.(p)} className="mt-1 rounded border border-blue-600 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50">
                  Ver ficha do posto
                </button>
              </div>
            </Popup>)}
          </CircleMarker>
        );
      })}
    </>
  );
}

// --------------------------------------------------------------------------- legenda do modo
export function ConteudoLegendaModo({ modo }: { modo: Exclude<ModoMapa, "redes"> }) {
  const bolinha = (bg: string, texto?: string) => (
    <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: bg, color: texto }} />
  );
  if (modo === "sirenes") {
    return (
      <div className="space-y-1.5">
        <p className="mb-1 font-semibold text-gray-700">Sirenes</p>
        {(["mobilizacao", "aviso", "teste", "retorno", "outro"] as const).map((k) => (
          <div key={k} className="flex items-center gap-2">
            {bolinha(COR_ACAO[k])}
            <span className="text-gray-700">Tocando — {ROTULO_ACAO[k]}</span>
          </div>
        ))}
        <div className="flex items-center gap-2 border-t border-gray-100 pt-1.5">{bolinha(COR_ONLINE)}<span className="text-gray-700">Normal (online, não toca)</span></div>
        <div className="flex items-center gap-2">{bolinha(COR_OFFLINE)}<span className="text-gray-700">Offline</span></div>
        <div className="flex items-center gap-2">{bolinha(COR_DESCONHECIDO)}<span className="text-gray-700">Desconhecido</span></div>
      </div>
    );
  }
  if (modo === "hidrologia" || modo === "vazao") {
    return (
      <div className="space-y-1.5">
        <p className="mb-1 font-semibold text-gray-700">{modo === "vazao" ? "Vazão dos rios (m³/s)" : "Nível dos rios (m)"}</p>
        {modo === "vazao" ? (
          <>
            <div className="flex items-center gap-2">{bolinha(COR_VAZAO.bg)}<span className="text-gray-700">Vazão atual (m³/s)</span></div>
            <p className="text-[11px] text-gray-500">↑ subindo · ↓ descendo (agora × 3 h antes); sem seta = estável. Detalhe no clique.</p>
          </>
        ) : (
          (["normal", "atencao", "alerta", "transbordo", "extrema", "sem_cota"] as const).map((k) => (
            <div key={k} className="flex items-center gap-2" title={COTA_DEFINICOES[k]}>
              {bolinha(estiloCota(k).bg)}
              <span className="text-gray-700">{estiloCota(k).label}</span>
            </div>
          ))
        )}
        <div className="flex items-center gap-2">{bolinha(FAIXA_ATRASADA.bg)}<span className="text-gray-700">Atrasada (&gt; {HORAS_ATRASO_NIVEL} h sem atualizar)</span></div>
        <p className="border-t border-gray-100 pt-1.5 text-[11px] text-gray-400">{modo === "vazao" ? "Valor = vazão atual em m³/s; só estações que informam vazão (ANA). " : "Valor = nível atual em metros. "}Cotas da tabela Hidrológicos (editáveis no Admin). Passe o mouse numa cota para ver o que ela significa.</p>
        <div className="flex items-center gap-2"><span className="inline-block h-0 w-4 border-t-2 border-blue-600" /><span className="text-gray-700">Rios da bacia do Muriaé (SGB)</span></div>
        <div className="flex items-center gap-2"><span className="inline-block h-3 w-4 rounded-sm border border-blue-400 bg-blue-100" /><span className="text-gray-700">Contorno da bacia do Muriaé (SGB)</span></div>
      </div>
    );
  }
  if (modo === "temperatura" || modo === "tmax" || modo === "tmin" || modo === "umax" || modo === "umin") {
    const cfg = CFG_CLIMA[modo];
    return (
      <div className="space-y-1.5">
        <p className="mb-1 font-semibold text-gray-700">{cfg.rotulo}</p>
        {cfg.faixas.map((f) => (
          <div key={f.rotulo} className="flex items-center gap-2">{bolinha(f.bg)}<span className="text-gray-700">{f.rotulo}</span></div>
        ))}
        <div className="flex items-center gap-2">{bolinha(FAIXA_ATRASADA.bg)}<span className="text-gray-700">Atrasada (&gt; {HORAS_ATRASO_CLIMA} h sem atualizar)</span></div>
        <p className="border-t border-gray-100 pt-1.5 text-[11px] text-gray-400">Só estações que informam o dado.</p>
      </div>
    );
  }
  if (modo === "floodhub") {
    return (
      <div className="space-y-1.5">
        <p className="mb-1 font-semibold text-gray-700">Google Flood Hub</p>
        {(["EXTREME", "SEVERE", "ABOVE_NORMAL", "NO_FLOODING", "UNKNOWN"] as const).map((k) => (
          <div key={k} className="flex items-center gap-2">
            {bolinha(ESTILO_SEVERIDADE[k].bg)}
            <span className="text-gray-700">{ESTILO_SEVERIDADE[k].rotulo}</span>
          </div>
        ))}
        <div className="space-y-1 border-t border-gray-100 pt-1.5">
          {(["significativo", "provavel", "muito_provavel"] as const).map((k) => (
            <div key={k} className="flex items-center gap-2">
              <span className="inline-block h-3.5 w-5 shrink-0 rounded-sm border" style={{ backgroundColor: ESTILO_EVENTO[k].cor + "55", borderColor: ESTILO_EVENTO[k].cor }} />
              <span className="text-gray-700">{ESTILO_EVENTO[k].rotulo}</span>
            </div>
          ))}
        </div>
        <p className="border-t border-gray-100 pt-1.5 text-[11px] text-gray-400">Postos: só verificados pelo Google (caixa no mapa inclui os demais). Dados: Google Flood Hub (CC BY 4.0).</p>
      </div>
    );
  }
  if (modo === "vento") {
    return (
      <div className="space-y-1.5">
        <p className="mb-1 font-semibold text-gray-700">Rajada de vento (km/h)</p>
        {FAIXAS_RAJADA.map((f, i) => {
          const sup = i === 0 ? null : FAIXAS_RAJADA[i - 1].min;
          const faixa = sup == null ? `≥ ${f.min}` : i === FAIXAS_RAJADA.length - 1 ? `< ${sup}` : `${f.min}–${(sup - 0.1).toFixed(1)}`;
          return (
            <div key={f.faixa.label} className="flex items-center gap-2">
              {bolinha(f.faixa.bg)}
              <span className="text-gray-700">{f.faixa.label} {faixa} km/h</span>
            </div>
          );
        })}
        <div className="flex items-center gap-2">{bolinha(FAIXA_ATRASADA.bg)}<span className="text-gray-700">Atrasada (&gt; {HORAS_ATRASO_VENTO} h sem atualizar)</span></div>
        <p className="border-t border-gray-100 pt-1.5 text-[11px] text-gray-400">Só estações que informam rajada.</p>
      </div>
    );
  }
  const um = modo === "chuva1h";
  return (
    <div className="space-y-1.5">
      <p className="mb-1 font-semibold text-gray-700">Chuva em {um ? "1 h" : "24 h"} (mm)</p>
      <div className="flex items-center gap-2">{bolinha(COR_SEM_CHUVA)}<span className="text-gray-700">{um ? "Sem chuva (< 0,2 mm)" : "Abaixo de 10 mm"}</span></div>
      {um ? (
        <>
          <div className="flex items-center gap-2">{bolinha("#63B8FF")}<span className="text-gray-700">Fraca 0,2–5 mm/h</span></div>
          <div className="flex items-center gap-2">{bolinha("#FFFF66")}<span className="text-gray-700">Moderada 5,1–25 mm/h</span></div>
          <div className="flex items-center gap-2">{bolinha("#FFA600")}<span className="text-gray-700">Forte 25,1–50 mm/h</span></div>
          <div className="flex items-center gap-2">{bolinha("#CC0000")}<span className="text-gray-700">Muito forte &gt; 50 mm/h</span></div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">{bolinha("#eab308")}<span className="text-gray-700">10–30 mm</span></div>
          <div className="flex items-center gap-2">{bolinha("#f97316")}<span className="text-gray-700">30–70 mm</span></div>
          <div className="flex items-center gap-2">{bolinha("#dc2626")}<span className="text-gray-700">&gt; 70 mm</span></div>
        </>
      )}
      <div className="flex items-center gap-2">{bolinha(COR_ATRASADA)}<span className="text-gray-700">Atrasada (&gt; 1 h sem atualizar; INMET, horária: &gt; 3 h)</span></div>
      <p className="border-t border-gray-100 pt-1.5 text-[11px] text-gray-400">
        Valor oficial da fonte quando ela informa (CEMADEN, Alerta Rio, Niterói, INEA, Macaé, Paracambi); nas demais, soma das leituras.
      </p>
    </div>
  );
}

/** Quantas bolinhas o modo atual desenha (texto "N estações nesta visualização"). */
export function contagemModo(
  modo: ModoMapa,
  dados: { estacoes: Station[]; precipitacao: PrecipitacaoStation[]; sirenes: SireneStation[]; floodhub?: PostoFH[]; hidrologicas?: HidrologicaStation[] },
): number {
  if (modo === "hidrologia") return (dados.hidrologicas ?? []).filter((s) => s.nivel_atual_m != null).length;
  if (modo === "vazao") return (dados.hidrologicas ?? []).filter((s) => s.vazao_atual_m3s != null).length;
  if (modo === "temperatura" || modo === "tmax" || modo === "tmin" || modo === "umax" || modo === "umin") {
    return dados.estacoes.filter((s) => valorClima(s, modo) != null).length;
  }
  if (modo === "floodhub") return (dados.floodhub ?? []).length;
  if (modo === "sirenes") return dados.sirenes.length;
  if (modo === "vento") return dados.estacoes.filter((s) => s.latest_readings.some((r) => r.reading_type === "vento_rajada_ms")).length;
  if (modo === "chuva1h" || modo === "chuva24h") {
    return dados.precipitacao.filter((s) => {
      const mm = modo === "chuva1h" ? s.acumulado_1h_mm : s.acumulado_24h_mm;
      return mm != null || getDelayStatus(s.updated_at, s.source).atrasado;
    }).length;
  }
  return dados.estacoes.length;
}
