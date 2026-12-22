"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Tooltip, useMap } from "react-leaflet";
import { Info, Layers, X } from "lucide-react";

import CamadaFundo from "@/components/mapa/CamadaFundo";
import { COTA_ESTILOS, CotaClasse, fetchPrecipitacao, fetchRiosMonitoramento, PrecipitacaoStation, RioEstacao } from "@/lib/api";
import {
  baciaDoPonto,
  carregarGeo,
  carregarLigacoes,
  dentroDeAlguma,
  estaAMontante,
  LigacaoOtto,
  GeoColecao,
  indexar,
  Indexada,
  mediaDe,
  montanteDaEstacao,
  NOME_RH,
  ondeFica,
} from "@/lib/bacias";

/** Hidrologia → Bacias e rios (22/12/2026): regiões hidrográficas, bacias (INEA no RJ e ANA fora dele), rios principais e as
 * estações hidrológicas na cor da cota. Clique numa estação = área de drenagem a montante (BHO 6 da ANA), estações acima
 * dela e a chuva média nessa área em 24 h e 72 h. */

const INICIO: [[number, number], [number, number]] = [[-23.45, -46.2], [-20.3, -40.9]];
const CORES_BACIA = ["#2563eb", "#0891b2", "#059669", "#65a30d", "#ca8a04", "#ea580c", "#db2777", "#7c3aed", "#0d9488", "#4f46e5", "#b45309"];
const ORDEM: Record<CotaClasse, number> = { extrema: 0, transbordo: 1, alerta: 2, atencao: 3, normal: 4, sem_cota: 5 };
const fmt = (v: number | null | undefined, casas = 2) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));
const SETA = { subindo: "▲", descendo: "▼", estavel: "▬" } as const;

type Geo = { lig: Record<string, LigacaoOtto>; rhIdx: Indexada[]; rh: GeoColecao; baciasRj: Indexada[]; baciasRjFc: GeoColecao; otto4: Indexada[]; otto4Fc: GeoColecao; otto6: Indexada[]; rios: GeoColecao };
type Camadas = { rh: boolean; bacias: boolean; fora: boolean; rios: boolean };
type EstacaoMapa = RioEstacao & { latitude: number; longitude: number };

function Enquadrar({ alvo }: { alvo: Indexada[] | null }) {
  const map = useMap();
  useEffect(() => {
    if (!alvo || alvo.length === 0) return;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const o of alvo) {
      a = Math.min(a, o.bb[0]);
      b = Math.min(b, o.bb[1]);
      c = Math.max(c, o.bb[2]);
      d = Math.max(d, o.bb[3]);
    }
    map.flyToBounds([[b, a], [d, c]], { padding: [30, 30], maxZoom: 11, duration: 0.6 });
  }, [map, alvo]);
  return null;
}

export default function BaciasRios({ onOpenStation }: { onOpenStation?: (id: number) => void }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [erroGeo, setErroGeo] = useState<string | null>(null);
  const [estacoesRio, setEstacoesRio] = useState<RioEstacao[]>([]);
  const [chuva, setChuva] = useState<PrecipitacaoStation[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [camadas, setCamadas] = useState<Camadas>({ rh: true, bacias: true, fora: true, rios: true });
  const [verCamadas, setVerCamadas] = useState(false);

  useEffect(() => {
    let vivo = true;
    Promise.all([carregarLigacoes(), Promise.all(["rh-inea.geojson", "bacias-rj-inea.geojson", "otto4.geojson", "otto6.geojson", "rios-principais.geojson"].map(carregarGeo))])
      .then(([lig, [rh, bRj, o4, o6, rios]]) => {
        if (vivo) setGeo({ lig, rhIdx: indexar(rh), rh, baciasRj: indexar(bRj), baciasRjFc: bRj, otto4: indexar(o4), otto4Fc: o4, otto6: indexar(o6), rios });
      })
      .catch((e: Error) => vivo && setErroGeo(e.message));
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    let vivo = true;
    const carrega = () => {
      fetchRiosMonitoramento(12).then((r) => vivo && setEstacoesRio(r.estacoes)).catch(() => {});
      fetchPrecipitacao().then((r) => vivo && setChuva(r)).catch(() => {});
    };
    carrega();
    const t = setInterval(carrega, 5 * 60 * 1000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);

  const estacoes = useMemo(
    () => estacoesRio.filter((e): e is EstacaoMapa => e.latitude != null && e.longitude != null),
    [estacoesRio],
  );

  const analise = useMemo(() => {
    if (!geo || sel == null) return null;
    const e = estacoes.find((x) => x.id === sel);
    if (!e) return null;
    const bacia = baciaDoPonto(geo.baciasRj, geo.otto4, e.longitude, e.latitude);
    const rh = ondeFica(geo.rhIdx, e.longitude, e.latitude);
    const m = montanteDaEstacao(geo.otto6, geo.lig[String(e.id)], e.longitude, e.latitude);
    if (!m) return { e, bacia, rh, m: null, montante: null, area: null, acima: [] as EstacaoMapa[], c24: mediaDe([]), c72: mediaDe([]) };
    const montante = m.montante;
    const dentro = (lon: number, lat: number) => dentroDeAlguma(montante, lon, lat);
    const pluvios = chuva.filter((c) => c.qualidade !== "invalido" && c.latitude != null && dentro(c.longitude, c.latitude));
    // Estação acima: pelo código Otto dos dois trechos quando ligados; se não, pela posição dentro da área a montante.
    const acimaDe = (x: EstacaoMapa) => {
      const lx = geo.lig[String(x.id)];
      return lx ? lx[0] !== m.codigo && estaAMontante(lx[0], m.codigo) : dentro(x.longitude, x.latitude);
    };
    const acima = estacoes
      .filter((x) => x.id !== e.id && acimaDe(x))
      .sort((a, b) => ORDEM[a.atual_classe ?? "sem_cota"] - ORDEM[b.atual_classe ?? "sem_cota"] || a.name.localeCompare(b.name));
    return {
      e,
      bacia,
      rh,
      m,
      montante,
      area: m.area,
      acima,
      c24: mediaDe(pluvios.map((c) => c.acumulado_24h_mm)),
      c72: mediaDe(pluvios.map((c) => c.acumulado_72h_mm)),
    };
  }, [geo, sel, estacoes, chuva]);

  const montanteFc = useMemo<GeoColecao | null>(
    () => (analise?.montante ? { type: "FeatureCollection", features: analise.montante.map((o) => o.f) } : null),
    [analise],
  );
  const idsAcima = useMemo(() => new Set(analise?.acima.map((x) => x.id) ?? []), [analise]);

  return (
    <div className="flex h-full w-full flex-col lg:flex-row">
      <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
        <MapContainer bounds={INICIO} className="h-full w-full" scrollWheelZoom zoomControl>
          <CamadaFundo />
          {geo && camadas.fora && (
            <GeoJSON
              key="otto4"
              data={geo.otto4Fc as never}
              style={() => ({ color: "#6b7280", weight: 0.8, fillOpacity: 0, dashArray: "3 3" })}
              onEachFeature={(f, l) => f.properties?.nome && l.bindTooltip(`${f.properties.nome} · ANA`, { sticky: true })}
            />
          )}
          {geo && camadas.bacias && (
            <GeoJSON
              key="bacias-rj"
              data={geo.baciasRjFc as never}
              style={(f) => {
                const i = geo.baciasRjFc.features.findIndex((x) => x.properties.nome === f?.properties?.nome);
                const cor = CORES_BACIA[i % CORES_BACIA.length];
                return { color: cor, weight: 1, fillColor: cor, fillOpacity: 0.1 };
              }}
              onEachFeature={(f, l) => l.bindTooltip(`${f.properties?.nome} · INEA`, { sticky: true })}
            />
          )}
          {geo && camadas.rh && (
            <GeoJSON
              key="rh"
              data={geo.rh as never}
              style={() => ({ color: "#581c87", weight: 2, fillOpacity: 0, interactive: false })}
            />
          )}
          {montanteFc && (
            <GeoJSON key={`montante-${sel}`} data={montanteFc as never} style={() => ({ color: "#ea580c", weight: 0, fillColor: "#f97316", fillOpacity: 0.4, interactive: false })} />
          )}
          {geo && camadas.rios && (
            <GeoJSON
              key="rios"
              data={geo.rios as never}
              style={(f) => {
                const a = Number(f?.properties?.a ?? 0);
                return { color: "#1d4ed8", weight: a >= 20000 ? 3.2 : a >= 5000 ? 2.4 : a >= 1000 ? 1.6 : 1, opacity: 0.85 };
              }}
              onEachFeature={(f, l) => f.properties?.nome && l.bindTooltip(String(f.properties.nome), { sticky: true })}
            />
          )}
          <Enquadrar alvo={analise?.montante ?? null} />
          {estacoes.map((e) => {
            const est = COTA_ESTILOS[e.atual_classe ?? "sem_cota"];
            const eh = e.id === sel;
            const acima = idsAcima.has(e.id);
            return (
              <CircleMarker
                key={e.id}
                center={[e.latitude, e.longitude]}
                radius={eh ? 10 : acima ? 7 : 5.5}
                pathOptions={{ color: eh ? "#111827" : acima ? "#9a3412" : "#ffffff", weight: eh ? 3 : acima ? 2 : 1.5, fillColor: est.bg, fillOpacity: 0.95 }}
                eventHandlers={{ click: () => setSel(eh ? null : e.id) }}
              >
                <Tooltip direction="top" offset={[0, -6]}>
                  <div className="text-[11px] leading-tight">
                    <b>{e.name}</b>
                    {e.rio && e.rio !== "Rio a definir" ? ` · ${e.rio}` : ""}
                    <br />
                    {e.municipality} · {fmt(e.atual_m)} m {e.tendencia ? SETA[e.tendencia] : ""}
                    <br />
                    <span style={{ color: est.bg === "#E5E7EB" ? "#6B7280" : est.bg, fontWeight: 700 }}>{est.label}</span>
                  </div>
                </Tooltip>
              </CircleMarker>
            );
          })}
        </MapContainer>

        <div className="absolute right-2 top-2 z-[500] flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => setVerCamadas((v) => !v)}
            className="flex items-center gap-1 rounded-md bg-white px-2 py-1 text-xs font-medium text-gray-700 shadow ring-1 ring-black/10"
          >
            <Layers size={14} /> Camadas
          </button>
          {verCamadas && (
            <div className="w-56 rounded-md bg-white p-2 text-xs shadow-lg ring-1 ring-black/10">
              {(
                [
                  ["rh", "Regiões hidrográficas (INEA)", "#581c87"],
                  ["bacias", "Bacias do RJ (INEA)", "#0891b2"],
                  ["fora", "Bacias fora do RJ (ANA)", "#6b7280"],
                  ["rios", "Rios principais (ANA)", "#1d4ed8"],
                ] as const
              ).map(([k, rot, cor]) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 py-0.5">
                  <input type="checkbox" checked={camadas[k]} onChange={(ev) => setCamadas({ ...camadas, [k]: ev.target.checked })} className="h-3 w-3" />
                  <span className="inline-block h-2 w-4 rounded-sm" style={{ backgroundColor: cor }} />
                  {rot}
                </label>
              ))}
            </div>
          )}
        </div>
        {!geo && (
          <div className="absolute inset-x-0 top-2 z-[500] mx-auto w-fit rounded bg-white/90 px-3 py-1 text-xs text-gray-600 shadow">
            {erroGeo ? `Não foi possível carregar as bacias (${erroGeo}).` : "Carregando bacias e rios…"}
          </div>
        )}
      </div>

      <aside className="min-h-0 flex-1 overflow-y-auto border-t border-gray-200 bg-white p-3 text-sm lg:w-96 lg:flex-none lg:border-l lg:border-t-0">
        {!analise ? (
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-gray-900">Bacias e rios</h2>
            <p className="text-gray-600">
              Clique numa estação para ver a <b>área de drenagem a montante</b>, as estações acima dela e a <b>chuva média</b> nessa área.
            </p>
            <div>
              <p className="mb-1 text-xs font-semibold text-gray-700">Estações hidrológicas</p>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {(Object.keys(COTA_ESTILOS) as CotaClasse[]).map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-full ring-1 ring-black/10" style={{ backgroundColor: COTA_ESTILOS[k].bg }} />
                    {COTA_ESTILOS[k].label}
                  </span>
                ))}
              </div>
            </div>
            {geo && (
              <div>
                <p className="mb-1 text-xs font-semibold text-gray-700">Regiões hidrográficas do RJ</p>
                <ul className="space-y-0.5 text-xs text-gray-600">
                  {geo.rh.features
                    .map((f) => String(f.properties.rh))
                    .sort((a, b) => romano(a) - romano(b))
                    .map((rh) => (
                      <li key={rh}>
                        <b>{rh}</b> · {NOME_RH[rh] ?? ""}
                      </li>
                    ))}
                </ul>
              </div>
            )}
            <Fontes />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold leading-tight text-gray-900">{analise.e.name}</h2>
                <p className="text-xs text-gray-500">
                  {[analise.e.rio && analise.e.rio !== "Rio a definir" ? analise.e.rio : null, analise.e.municipality, analise.e.fonte].filter(Boolean).join(" · ")}
                </p>
              </div>
              <button type="button" onClick={() => setSel(null)} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded px-2 py-0.5 text-[11px] font-bold"
                style={{ backgroundColor: COTA_ESTILOS[analise.e.atual_classe ?? "sem_cota"].bg, color: COTA_ESTILOS[analise.e.atual_classe ?? "sem_cota"].text }}
              >
                {COTA_ESTILOS[analise.e.atual_classe ?? "sem_cota"].label}
              </span>
              <span className="font-semibold tabular-nums">{fmt(analise.e.atual_m)} m</span>
              {analise.e.tendencia && (
                <span className="text-xs text-gray-600">
                  {SETA[analise.e.tendencia]} {analise.e.variacao_cm != null ? `${analise.e.variacao_cm > 0 ? "+" : ""}${analise.e.variacao_cm} cm em ${analise.e.tendencia_h} h` : ""}
                </span>
              )}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-gray-500">Bacia</dt>
              <dd className="text-gray-900">{analise.bacia ?? "—"}</dd>
              <dt className="text-gray-500">Região hidrográfica</dt>
              <dd className="text-gray-900">{analise.rh ? `${analise.rh.f.properties.rh} · ${NOME_RH[String(analise.rh.f.properties.rh)] ?? ""}` : "fora do RJ"}</dd>
              <dt className="text-gray-500">Área a montante</dt>
              <dd className="text-gray-900">
                {analise.area != null ? `${analise.m?.aproximado ? "≈ " : ""}${Math.round(analise.area).toLocaleString("pt-BR")} km²` : "—"}
                {analise.m?.rioAna && <span className="text-gray-500"> · {analise.m.rioAna} (ANA)</span>}
              </dd>
            </dl>

            <div className="rounded-md border border-orange-200 bg-orange-50 p-2">
              <p className="text-xs font-semibold text-orange-900">Chuva média na área a montante</p>
              <div className="mt-1 grid grid-cols-2 gap-2 text-center">
                {(
                  [
                    ["24 h", analise.c24],
                    ["72 h", analise.c72],
                  ] as const
                ).map(([rot, m]) => (
                  <div key={rot} className="rounded bg-white px-2 py-1 ring-1 ring-orange-100">
                    <p className="text-[11px] text-gray-500">{rot}</p>
                    <p className="text-lg font-bold tabular-nums text-gray-900">{m.media != null ? `${fmt(m.media, 1)} mm` : "—"}</p>
                    <p className="text-[10px] text-gray-500">{m.n ? `${m.n} ${m.n === 1 ? "estação" : "estações"} · máx. ${fmt(m.maximo, 1)} mm` : "sem estação de chuva"}</p>
                  </div>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-gray-500">Média simples das estações de chuva dentro da área (sem as marcadas como inválidas).</p>
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-gray-700">Estações a montante ({analise.acima.length})</p>
              {analise.acima.length === 0 ? (
                <p className="text-xs text-gray-500">Nenhuma estação hidrológica nossa acima desta.</p>
              ) : (
                <ul className="divide-y divide-gray-100 rounded border border-gray-200">
                  {analise.acima.map((x) => {
                    const est = COTA_ESTILOS[x.atual_classe ?? "sem_cota"];
                    return (
                      <li key={x.id}>
                        <button type="button" onClick={() => setSel(x.id)} className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-gray-50">
                          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: est.bg }} />
                          <span className="min-w-0 flex-1 truncate">
                            {x.name} <span className="text-gray-500">· {x.municipality}</span>
                          </span>
                          <span className="tabular-nums text-gray-700">{fmt(x.atual_m)} m</span>
                          {x.tendencia && <span className="text-gray-500">{SETA[x.tendencia]}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {onOpenStation && (
              <button type="button" onClick={() => onOpenStation(analise.e.id)} className="w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">
                Página completa da estação
              </button>
            )}
            <p className="flex gap-1 text-[10px] text-gray-500">
              <Info size={12} className="mt-px shrink-0" />
              {analise.m?.distanciaM != null && analise.m.aproximado
                ? `Área aproximada: a estação está a ${(analise.m.distanciaM / 1000).toFixed(1).replace(".", ",")} km do trecho de rio da ANA mais provável (posição cadastrada da estação).`
                : analise.m?.aproximado
                ? "Área aproximada: estação ainda não ligada a um trecho de rio da ANA; somamos as ottobacias nível 6 a montante do ponto."
                : "Área a montante do trecho de rio da ANA (BHO 6) onde está a estação. O desenho no mapa usa as ottobacias nível 6, por isso é aproximado."}
            </p>
            <Fontes />
          </div>
        )}
      </aside>
    </div>
  );
}

function romano(rh: string): number {
  const v: Record<string, number> = { I: 1, V: 5, X: 10 };
  const s = rh.replace("RH ", "");
  let t = 0;
  for (let i = 0; i < s.length; i++) {
    const a = v[s[i]] ?? 0;
    const b = v[s[i + 1]] ?? 0;
    t += a < b ? -a : a;
  }
  return t;
}

function Fontes() {
  return (
    <p className="text-[10px] leading-snug text-gray-400">
      Fontes: INEA (regiões hidrográficas 2024 e bacias 1:50 mil, via INDE) · ANA, Base Hidrográfica Ottocodificada BHO 6 (ottobacias e cursos d&apos;água) ·
      níveis e chuva do painel.
    </p>
  );
}

