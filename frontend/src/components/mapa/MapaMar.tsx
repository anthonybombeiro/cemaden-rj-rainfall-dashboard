"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Popup, TileLayer } from "react-leaflet";

import { Boia, boiaAtrasada, fetchBoias } from "@/lib/boias";
import { Balneabilidade, fetchBalneabilidade } from "@/lib/balneabilidade";
import { cardeal, COR_RISCO, NivelRisco, ROTULO_RISCO } from "@/lib/condicoesPraia";
import { GeoJsonFeatureCollection } from "@/lib/geo";
import { fetchPraias, Praia } from "@/lib/praias";
import { fetchRiscoPraias, riscoDaPraia, RiscoPonto } from "@/lib/riscoPraias";

const nf = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d).replace(".", ","));
const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const ORDEM: NivelRisco[] = ["sem_dado", "baixo", "atencao", "alto"];

/** Mapa do Mar (Mapa → Mar e Hidrologia → Praias e mar, 21/12/2026): praias coloridas pelo risco ao banhista nas próximas
 * 24 h (previsão), a boia do SiMCosta (medição real) e as bandeiras de balneabilidade do INEA. */
// Litoral do RJ, de Paraty a São Francisco de Itabapoana: o mapa abre enquadrando a costa inteira (celular ou PC).
const LITORAL_RJ: [[number, number], [number, number]] = [[-23.37, -44.75], [-21.3, -40.95]];

export default function MapaMar({ onAbrirPraia, altura = "h-full" }: { onAbrirPraia?: (p: Praia) => void; altura?: string }) {
  const [praias, setPraias] = useState<Praia[]>([]);
  const [risco, setRisco] = useState<Map<string, RiscoPonto> | null>(null);
  const [erroRisco, setErroRisco] = useState(false);
  const [boias, setBoias] = useState<Boia[]>([]);
  const [bal, setBal] = useState<Balneabilidade | null>(null);
  const [municipios, setMunicipios] = useState<GeoJsonFeatureCollection | null>(null);
  const [mostrar, setMostrar] = useState({ praias: true, boias: true, bal: true });
  const [legendaAberta, setLegendaAberta] = useState(true);

  useEffect(() => {
    let cancelado = false;
    fetchPraias()
      .then((l) => {
        if (cancelado) return;
        setPraias(l);
        fetchRiscoPraias(l)
          .then((r) => !cancelado && setRisco(r))
          .catch(() => !cancelado && setErroRisco(true));
      })
      .catch(() => {});
    fetchBoias().then((b) => !cancelado && setBoias(b)).catch(() => {});
    fetchBalneabilidade().then((b) => !cancelado && setBal(b)).catch(() => {});
    fetch("/rj_municipios.geojson").then((r) => r.json()).then((g) => !cancelado && setMunicipios(g)).catch(() => {});
    return () => {
      cancelado = true;
    };
  }, []);

  const itens = useMemo(
    () =>
      praias
        .map((p) => ({ p, r: risco ? riscoDaPraia(risco, p) : null }))
        .sort((a, b) => ORDEM.indexOf(a.r?.risco ?? "sem_dado") - ORDEM.indexOf(b.r?.risco ?? "sem_dado")),
    [praias, risco],
  );
  const contagem = useMemo(() => {
    const c: Record<NivelRisco, number> = { baixo: 0, atencao: 0, alto: 0, sem_dado: 0 };
    for (const i of itens) c[i.r?.risco ?? "sem_dado"] += 1;
    return c;
  }, [itens]);

  return (
    <div className={`relative w-full ${altura}`}>
      <MapContainer bounds={LITORAL_RJ} boundsOptions={{ padding: [8, 8] }} className="h-full w-full" scrollWheelZoom>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {municipios && (
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          <GeoJSON data={municipios as any} style={() => ({ color: "#64748b", weight: 1, opacity: 0.5, fillOpacity: 0, interactive: false })} />
        )}
        {mostrar.praias &&
          itens.map(({ p, r }) => {
            const nivel = r?.risco ?? "sem_dado";
            return (
              <CircleMarker key={`${p.n}-${p.m}-${p.lat}`} center={[p.lat, p.lon]} radius={nivel === "alto" ? 8 : 6} pathOptions={{ color: "#fff", weight: 1.5, fillColor: COR_RISCO[nivel], fillOpacity: 0.95 }}>
                <Popup>
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold">🏖 {p.n}</p>
                    <p className="text-gray-600">{p.m}</p>
                    <p>
                      <span className="rounded px-1.5 py-0.5 text-xs font-semibold text-white" style={{ background: COR_RISCO[nivel] }}>
                        {ROTULO_RISCO[nivel]}
                      </span>
                    </p>
                    {r && (
                      <p className="text-xs text-gray-700">
                        Próximas 24 h: onda até {nf(r.ondaMax)} m ({nf(r.perMax, 0)} s), vento até {r.ventoMax == null ? "—" : Math.round(r.ventoMax)} km/h, rajada até{" "}
                        {r.rajadaMax == null ? "—" : Math.round(r.rajadaMax)} km/h
                      </p>
                    )}
                    {onAbrirPraia && (
                      <button type="button" onClick={() => onAbrirPraia(p)} className="mt-1 rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700">
                        Ver previsão completa
                      </button>
                    )}
                    <p className="text-[10px] text-gray-400">Previsão de modelo (Open-Meteo), indicativa.</p>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        {mostrar.bal &&
          bal?.pontos.map((b) => (
            <CircleMarker key={b.codigo} center={[b.lat, b.lon]} radius={5} pathOptions={{ color: "#111827", weight: 1.5, fillColor: b.propria ? "#16a34a" : "#dc2626", fillOpacity: 1, dashArray: b.antigo ? "2 2" : undefined }}>
              <Popup>
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold">{b.propria ? "🟢 Própria para banho" : "🔴 Imprópria para banho"}</p>
                  <p>
                    {b.praia} · {b.municipio}
                  </p>
                  <p className="text-xs text-gray-500">
                    Ponto {b.codigo} · coleta de {b.data}
                    {b.antigo && " (mais de 10 dias)"}
                  </p>
                  <p className="text-[10px] text-gray-400">Fonte: INEA, boletim de balneabilidade de {bal.boletim}.</p>
                </div>
              </Popup>
            </CircleMarker>
          ))}
        {mostrar.boias &&
          boias.map((b) => {
            const d = b.ultima?.dados;
            const atrasada = boiaAtrasada(b.ultima);
            return (
              <CircleMarker key={b.codigo} center={[b.lat, b.lon]} radius={10} pathOptions={{ color: "#f59e0b", weight: 3, fillColor: atrasada ? "#9ca3af" : "#1d4ed8", fillOpacity: 1 }}>
                <Popup>
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold">🛟 Boia {b.nome}</p>
                    {b.ultima ? (
                      <>
                        <p className="text-xs text-gray-500">
                          Medição de {horaLocal(b.ultima.instante)} {atrasada && <span className="text-amber-700">(desatualizada)</span>}
                        </p>
                        <p>
                          Onda {nf(d?.Hsig, 2)} m (máx. {nf(d?.Hmax, 2)} m) · {nf(d?.Tp, 0)} s · {cardeal(d?.Avg_Wv_Dir_N ?? null)}
                        </p>
                        <p>
                          Vento {d?.Avg_Wnd_Sp == null ? "—" : Math.round(d.Avg_Wnd_Sp * 3.6)} km/h, rajada {d?.Gust_Sp == null ? "—" : Math.round(d.Gust_Sp * 3.6)} km/h ·{" "}
                          {cardeal(d?.Avg_Wnd_Dir_N ?? null)}
                        </p>
                        <p>Água {nf(d?.Avg_W_Tmp1)} °C</p>
                      </>
                    ) : (
                      <p className="text-gray-500">Sem medição nas últimas 48 h.</p>
                    )}
                    <p className="text-[10px] text-gray-400">Fonte: SiMCosta (FURG) — medição real.</p>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
      </MapContainer>
      <div className="absolute bottom-2 left-2 z-[1000] max-w-[calc(100%-1rem)] rounded-lg border border-gray-200 bg-white/95 p-2 text-[11px] shadow-md">
        <button type="button" onClick={() => setLegendaAberta((v) => !v)} className="mb-1 flex w-full items-center justify-between gap-2 font-semibold text-gray-700" aria-expanded={legendaAberta}>
          Risco ao banhista · próximas 24 h <span className="text-gray-400">{legendaAberta ? "▾" : "▸"}</span>
        </button>
        {legendaAberta && (<>
        <div className="flex flex-wrap gap-x-2 gap-y-0.5">
          {(["baixo", "atencao", "alto"] as NivelRisco[]).map((n) => (
            <span key={n} className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COR_RISCO[n] }} />
              {ROTULO_RISCO[n]} ({contagem[n]})
            </span>
          ))}
        </div>
        <p className="mt-0.5 text-[10px] text-gray-500">Verde &lt; 1,5 m · amarelo 1,5–2,5 m ou vento ≥ 37 km/h · vermelho ≥ 2,5 m</p>
        {!risco && !erroRisco && <p className="text-[10px] text-gray-400">Calculando a previsão das praias…</p>}
        {erroRisco && <p className="text-[10px] text-red-600">Previsão das praias indisponível agora.</p>}
        <div className="mt-1 flex flex-wrap gap-x-3 border-t border-gray-100 pt-1">
          {([
            ["praias", "Praias"],
            ["boias", "Boia (medição)"],
            ["bal", `Balneabilidade INEA${bal ? "" : " (indisponível)"}`],
          ] as const).map(([k, l]) => (
            <label key={k} className="inline-flex cursor-pointer items-center gap-1">
              <input type="checkbox" className="h-3 w-3" checked={mostrar[k]} onChange={(e) => setMostrar((m) => ({ ...m, [k]: e.target.checked }))} />
              {l}
            </label>
          ))}
        </div>
        </>)}
      </div>
    </div>
  );
}
