"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import { CircleMarker, MapContainer, Tooltip, useMap } from "react-leaflet";

import CamadaFundo from "@/components/mapa/CamadaFundo";
import { COTA_ESTILOS, InformeHidrologia } from "@/lib/api";

/** Mapa da aba Hidrologia → Nowcasting (22/12/2026): onde estão as estações dos informes, coloridas pela cota.
 * Clique na estação = seleciona o card do município; card selecionado = o mapa centraliza nas estações dele. */

const RJ: [[number, number], [number, number]] = [[-23.37, -44.9], [-20.75, -40.95]];
const fmt = (v: number | null) => (v == null ? "—" : v.toFixed(2).replace(".", ","));
const SETA = { subindo: "▲", descendo: "▼", estavel: "▬" } as const;

export const chaveInforme = (i: InformeHidrologia) => `${i.redec ?? "x"}|${i.municipio}`;

function Enquadrar({ informes, selecionado }: { informes: InformeHidrologia[]; selecionado: string | null }) {
  const map = useMap();
  useEffect(() => {
    const alvo = selecionado ? informes.filter((i) => chaveInforme(i) === selecionado) : informes;
    const pts = alvo.flatMap((i) => i.estacoes).filter((e) => e.latitude != null && e.longitude != null).map((e) => [e.latitude!, e.longitude!] as [number, number]);
    if (pts.length === 0) {
      map.fitBounds(RJ);
      return;
    }
    if (selecionado) map.flyToBounds(pts, { padding: [60, 60], maxZoom: 10, duration: 0.6 });
    else map.fitBounds(pts, { padding: [40, 40], maxZoom: 9 });
  }, [map, informes, selecionado]);
  return null;
}

export default function MapaInformes({
  informes,
  selecionado,
  onSelecionar,
}: {
  informes: InformeHidrologia[];
  selecionado: string | null;
  onSelecionar: (chave: string | null) => void;
}) {
  const pontos = useMemo(
    () =>
      informes.flatMap((i) =>
        i.estacoes.filter((e) => e.latitude != null && e.longitude != null).map((e) => ({ e, chave: chaveInforme(i), municipio: i.municipio, uf: i.uf })),
      ),
    [informes],
  );
  return (
    <MapContainer bounds={RJ} className="h-full w-full" scrollWheelZoom zoomControl>
      <CamadaFundo />
      <Enquadrar informes={informes} selecionado={selecionado} />
      {pontos.map(({ e, chave, municipio, uf }) => {
        const est = COTA_ESTILOS[e.classe];
        const sel = chave === selecionado;
        return (
          <CircleMarker
            key={`${chave}-${e.id}`}
            center={[e.latitude!, e.longitude!]}
            radius={sel ? 11 : 8}
            pathOptions={{ color: sel ? "#111827" : "#ffffff", weight: sel ? 3 : 2, fillColor: est.bg, fillOpacity: 0.95 }}
            eventHandlers={{ click: () => onSelecionar(sel ? null : chave) }}
          >
            <Tooltip direction="top" offset={[0, -8]} permanent={sel}>
              <div className="text-[11px] leading-tight">
                <b>{e.name}</b>
                {e.rio && e.rio !== "Rio a definir" ? ` · ${e.rio}` : ""}
                <br />
                {municipio}
                {uf !== "RJ" ? `/${uf}` : ""} · {fmt(e.atual_m)} m {e.tendencia ? SETA[e.tendencia] : ""}
                <br />
                <span style={{ color: est.bg === "#E5E7EB" ? "#6B7280" : est.bg, fontWeight: 700 }}>{est.label}</span>
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
