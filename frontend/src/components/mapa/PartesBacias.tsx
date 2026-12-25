"use client";

import { Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, Pane, Tooltip, useMap } from "react-leaflet";

import { HORAS_ATRASO_NIVEL } from "@/components/MapaBolhas";
import { COTA_ESTILOS, CotaClasse, fetchPrecipitacao, fetchRiosMonitoramento, PrecipitacaoStation, RioEstacao } from "@/lib/api";
import {
  baciaDoPonto,
  carregarGeo,
  carregarLigacoes,
  dentroDeAlguma,
  estaAMontante,
  GeoColecao,
  indexar,
  Indexada,
  LigacaoOtto,
  mediaDe,
  montanteDaEstacao,
  NOME_RH,
  ondeFica,
} from "@/lib/bacias";
import { FAIXA_ATRASADA } from "@/lib/ventoFaixas";

/** Partes de "Bacias e rios" usadas em dois lugares: Hidrologia → Bacias e rios e Mapa → Hidrologia (24/12/2026). */

export const INICIO_BACIAS: [[number, number], [number, number]] = [[-23.45, -46.2], [-20.3, -40.9]];
const CORES_BACIA = ["#2563eb", "#0891b2", "#059669", "#65a30d", "#ca8a04", "#ea580c", "#db2777", "#7c3aed", "#0d9488", "#4f46e5", "#b45309"];
const ORDEM: Record<CotaClasse, number> = { extrema: 0, transbordo: 1, alerta: 2, atencao: 3, normal: 4, sem_cota: 5 };
const fmt = (v: number | null | undefined, casas = 2) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));
const SETA = { subindo: "▲", descendo: "▼", estavel: "▬" } as const;

type Geo = { lig: Record<string, LigacaoOtto>; rhIdx: Indexada[]; rh: GeoColecao; baciasRj: Indexada[]; baciasRjFc: GeoColecao; otto4: Indexada[]; otto4Fc: GeoColecao; otto6: Indexada[]; rios: GeoColecao };
export type CamadasBacia = { rh: boolean; bacias: boolean; fora: boolean; rios: boolean };
export const CAMADAS_BACIA = [
  ["rh", "Regiões hidrográficas (INEA)", "#581c87"],
  ["bacias", "Bacias do RJ (INEA)", "#0891b2"],
  ["fora", "Bacias fora do RJ (ANA)", "#6b7280"],
  ["rios", "Rios principais (ANA)", "#1d4ed8"],
] as const;
export type EstacaoMapa = RioEstacao & { latitude: number; longitude: number };

/** Nível sem leitura há mais de 6 h (mesma regra do modo "Rios e Cotas" do mapa de estações). */
export function nivelAtrasado(e: RioEstacao): boolean {
  return !e.atual_em || Date.now() - new Date(e.atual_em).getTime() > HORAS_ATRASO_NIVEL * 3_600_000;
}

/** Enquadra a área a montante da estação escolhida. */
export function EnquadrarBacia({ alvo }: { alvo: Indexada[] | null }) {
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
    map.invalidateSize({ pan: false }); // a ficha pode ter acabado de encolher o mapa
    map.flyToBounds([[b, a], [d, c]], { padding: [30, 30], maxZoom: 11, duration: 0.6 });
  }, [map, alvo]);
  return null;
}

/** Geometrias, estações e a análise da estação escolhida. Só baixa os dados quando `ativo`. */
export function useBacias(sel: number | null, ativo = true) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [erroGeo, setErroGeo] = useState<string | null>(null);
  const [estacoesRio, setEstacoesRio] = useState<RioEstacao[]>([]);
  const [chuva, setChuva] = useState<PrecipitacaoStation[]>([]);

  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    Promise.all([carregarLigacoes(), Promise.all(["rh-inea.geojson", "bacias-rj-inea.geojson", "otto4.geojson", "otto6.geojson", "rios-principais.geojson"].map(carregarGeo))])
      .then(([lig, [rh, bRj, o4, o6, rios]]) => {
        if (vivo) setGeo({ lig, rhIdx: indexar(rh), rh, baciasRj: indexar(bRj), baciasRjFc: bRj, otto4: indexar(o4), otto4Fc: o4, otto6: indexar(o6), rios });
      })
      .catch((e: Error) => vivo && setErroGeo(e.message));
    return () => {
      vivo = false;
    };
  }, [ativo]);

  useEffect(() => {
    if (!ativo) return;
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
  }, [ativo]);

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

  return { geo, erroGeo, estacoes, analise, montanteFc, idsAcima };
}
type Bacias = ReturnType<typeof useBacias>;
export type AnaliseBacia = NonNullable<Bacias["analise"]>;

/** Contornos das bacias, rios principais e área a montante da estação escolhida. */
export function CamadaBacias({ geo, camadas, montanteFc = null, sel = null }: { geo: Geo | null; camadas: CamadasBacia; montanteFc?: GeoColecao | null; sel?: number | null }) {
  return (
    // Painel próprio, abaixo dos pontos: ligar uma camada depois não cobre as estações nem rouba o clique delas.
    <Pane name="bacias" style={{ zIndex: 350 }}>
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
    </Pane>
  );
}

/** Estações hidrológicas na cor da cota. */
export function CamadaEstacoesRio({ estacoes, sel, idsAcima, onSel, marcarAtrasadas = false }: { estacoes: EstacaoMapa[]; sel: number | null; idsAcima: Set<number>; onSel: (id: number | null) => void; marcarAtrasadas?: boolean }) {
  return (
    <>
      {estacoes.map((e) => {
        const est = COTA_ESTILOS[e.atual_classe ?? "sem_cota"];
        const atrasada = marcarAtrasadas && nivelAtrasado(e);
        const eh = e.id === sel;
        const acima = idsAcima.has(e.id);
        return (
          <CircleMarker
            key={e.id}
            center={[e.latitude, e.longitude]}
            radius={eh ? 10 : acima ? 7 : 5.5}
            pathOptions={{ color: eh ? "#111827" : acima ? "#9a3412" : "#ffffff", weight: eh ? 3 : acima ? 2 : 1.5, fillColor: atrasada ? FAIXA_ATRASADA.bg : est.bg, fillOpacity: 0.95 }}
            eventHandlers={{ click: () => onSel(eh ? null : e.id) }}
          >
            <Tooltip direction="top" offset={[0, -6]}>
              <div className="text-[11px] leading-tight">
                <b>{e.name}</b>
                {e.rio && e.rio !== "Rio a definir" ? ` · ${e.rio}` : ""}
                <br />
                {e.municipality} · {fmt(e.atual_m)} m {e.tendencia ? SETA[e.tendencia] : ""}
                <br />
                <span style={{ color: est.bg === "#E5E7EB" ? "#6B7280" : est.bg, fontWeight: 700 }}>{est.label}</span>
                {atrasada && " (atrasada)"}
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </>
  );
}

/** Situação da estação, área a montante, chuva média nela e estações acima. */
export function DetalheBacia({ analise, onSel, onOpenStation }: { analise: AnaliseBacia; onSel: (id: number) => void; onOpenStation?: (id: number) => void }) {
  return (
    <div className="space-y-3 text-sm">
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
                  <button type="button" onClick={() => onSel(x.id)} className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-gray-50">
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
      <FontesBacias />
    </div>
  );
}

export const subtituloEstacaoRio = (e: RioEstacao) => [e.rio && e.rio !== "Rio a definir" ? e.rio : null, e.municipality, e.fonte].filter(Boolean).join(" · ");

export function romano(rh: string): number {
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

export function FontesBacias() {
  return (
    <p className="text-[10px] leading-snug text-gray-400">
      Fontes: INEA (regiões hidrográficas 2024 e bacias 1:50 mil, via INDE) · ANA, Base Hidrográfica Ottocodificada BHO 6 (ottobacias e cursos d&apos;água) ·
      níveis e chuva do painel.
    </p>
  );
}

