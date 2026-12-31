"use client";

import L, { type LatLngBoundsExpression, type PathOptions } from "leaflet";
import { useEffect, useState } from "react";
import { GeoJSON, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

import { AvisoMauTempo } from "@/lib/api";
import { AvisoInmet } from "@/lib/inmet";
import { AlertaCemaden, corAlertaCemaden, corTextoAlertaCemaden, dataHoraFonte, nomeMunicipio, TIPO_ALERTA_CEMADEN } from "@/lib/cemadenNacional";
import { humanizarDescricao } from "@/lib/avisosMauTempo";

/** Mapa dos avisos de outros órgãos. Marinha (pedido de 18/10/2026, "semelhante ao da Marinha"): cada aviso é o polígono
 * que a Marinha publica na página (convertido no backend para lon/lat), colorido pela categoria, sobre o contorno do RJ.
 * INMET: polígono com a cor da severidade. Cemaden Nacional (30/12/2026): marcador H (hidrológico) ou G (geológico) no município, na cor do nível, e o
 * município do RJ pintado. Sem SSR (Leaflet precisa de `window`) — importar com `next/dynamic`. */
export const COR_CATEGORIA: Record<string, { cor: string; rotulo: string }> = {
  vento: { cor: "#2563eb", rotulo: "Vento" },
  onda: { cor: "#d97706", rotulo: "Ondas" },
  ressaca: { cor: "#dc2626", rotulo: "Ressaca" },
};

const BOUNDS_PADRAO: LatLngBoundsExpression = [
  [-24.6, -46],
  [-20.5, -40],
];

const GRAVIDADE = ["", "moderado", "alto", "muito_alto"];

/** H à esquerda e G à direita do ponto: os dois alertas do mesmo município ficam à vista. */
function icone(a: AlertaCemaden) {
  const dx = a.tipo === "hidrologico" ? 21 : a.tipo === "geologico" ? -1 : 10;
  return L.divIcon({
    className: "",
    iconSize: [20, 20],
    iconAnchor: [dx, 10],
    popupAnchor: [10 - dx, -10],
    html: `<div style="width:20px;height:20px;border-radius:9999px;border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:700 11px/1 sans-serif;background:${corAlertaCemaden(a)};color:${corTextoAlertaCemaden(a)}">${TIPO_ALERTA_CEMADEN[a.tipo].letra}</div>`,
  });
}

/** Volta ao RJ, ou abre para caber todos os alertas do Brasil, quando a escolha muda. */
function Enquadrar({ brasil, pontos }: { brasil: boolean; pontos: [number, number][] }) {
  const map = useMap();
  const chave = brasil ? JSON.stringify(pontos) : "";
  useEffect(() => {
    if (chave && chave !== "[]") map.fitBounds(L.latLngBounds(JSON.parse(chave)).pad(0.15), { maxZoom: 8 });
    else map.fitBounds(BOUNDS_PADRAO);
  }, [map, chave]);
  return null;
}

export default function AvisosMapa({ avisos, avisosInmet = [], alertasCemaden = [], brasil = false }: { avisos: AvisoMauTempo[]; avisosInmet?: AvisoInmet[]; alertasCemaden?: AlertaCemaden[]; brasil?: boolean }) {
  const [rj, setRj] = useState<GeoJSON.GeoJsonObject | null>(null);

  useEffect(() => {
    let cancelado = false;
    fetch("/rj_municipios.geojson")
      .then((r) => r.json())
      .then((g) => {
        if (!cancelado) setRj(g);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, []);

  const comPoligono = avisos.filter((a) => a.geojson);
  const comPonto = alertasCemaden.filter((a) => a.latitude != null && a.longitude != null);
  const maior = new Map<string, AlertaCemaden>(); // município → alerta mais grave (pinta o contorno)
  for (const a of alertasCemaden) {
    const atual = maior.get(a.codibge);
    if (!atual || GRAVIDADE.indexOf(a.nivel) > GRAVIDADE.indexOf(atual.nivel)) maior.set(a.codibge, a);
  }

  return (
    <div className="relative">
      <MapContainer bounds={BOUNDS_PADRAO} className="h-80 w-full rounded-lg sm:h-[28rem]" scrollWheelZoom={false}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {rj && (
          <GeoJSON
            data={rj}
            style={(f) => {
              const a = maior.get(String(f?.properties?.codarea ?? ""));
              return { color: "#334155", weight: 1, fillColor: a ? corAlertaCemaden(a) : "#94a3b8", fillOpacity: a ? 0.55 : 0.12 } as PathOptions;
            }}
            interactive={false}
          />
        )}
        {avisosInmet
          .filter((a) => a.poligono)
          .map((a) => (
            <GeoJSON
              key={`inmet-${a.id_aviso}-${a.previsto}`}
              data={a.poligono as unknown as GeoJSON.GeoJsonObject}
              style={() => ({ color: a.aviso_cor, weight: 2, dashArray: a.previsto ? "6 4" : undefined, fillColor: a.aviso_cor, fillOpacity: a.previsto ? 0.08 : 0.2 }) as PathOptions}
            >
              <Tooltip sticky>
                INMET · {a.descricao} ({a.severidade}){a.previsto ? " · previsto" : ""}
              </Tooltip>
              <Popup>
                <div className="max-w-[16rem] text-xs">
                  <p className="font-semibold">
                    INMET · {a.descricao} — {a.severidade}
                  </p>
                  <p className="mt-1 text-gray-600">
                    {a.inicio} → {a.fim}
                  </p>
                  {a.riscos[0] && <p className="mt-1 leading-snug text-gray-700">{a.riscos[0]}</p>}
                </div>
              </Popup>
            </GeoJSON>
          ))}
        {comPoligono.map((a) => {
          const c = COR_CATEGORIA[a.categoria]?.cor ?? "#6b7280";
          return (
            <GeoJSON
              key={a.id}
              data={a.geojson as unknown as GeoJSON.GeoJsonObject}
              style={() => ({ color: c, weight: 2, fillColor: c, fillOpacity: 0.18 }) as PathOptions}
            >
              <Tooltip sticky>
                NR {a.numero_externo} · {COR_CATEGORIA[a.categoria]?.rotulo ?? a.tipo}
              </Tooltip>
              <Popup>
                <div className="max-w-[16rem] text-xs">
                  <p className="font-semibold">
                    NR {a.numero_externo} · {COR_CATEGORIA[a.categoria]?.rotulo ?? a.tipo}
                  </p>
                  <p className="mt-1 leading-snug text-gray-700">{humanizarDescricao(a.descricao, a.emitido_em)}</p>
                </div>
              </Popup>
            </GeoJSON>
          );
        })}
        <Enquadrar brasil={brasil} pontos={comPonto.map((a) => [a.latitude!, a.longitude!])} />
        {comPonto.map((a) => (
          <Marker key={`cemaden-${a.codigo}`} position={[a.latitude!, a.longitude!]} icon={icone(a)} title={`${nomeMunicipio(a.municipio)}: ${a.evento} (${a.nivel_texto})`}>
            <Popup>
              <div className="max-w-[16rem] text-xs">
                <p className="font-semibold">
                  Cemaden Nacional · {nomeMunicipio(a.municipio)} ({a.uf})
                </p>
                <p className="mt-1">
                  {a.evento}: <b>{a.nivel_texto}</b>
                </p>
                <p className="mt-1 text-gray-600">
                  Aberto em {dataHoraFonte(a.aberto_em)} · nº {a.codigo}
                </p>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
      <div className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded bg-white/90 px-2 py-1 text-[11px] shadow">
        {comPonto.length > 0 && <span className="mr-3 font-medium">Cemaden Nacional: H hidrológico, G geológico (cor = nível)</span>}
        {avisosInmet.length > 0 && (
          <span className="mr-3 inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-gray-500 bg-amber-300" />
            INMET (cor = severidade)
          </span>
        )}
        {Object.entries(COR_CATEGORIA).map(([k, v]) => (
          <span key={k} className="mr-3 inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: v.cor, opacity: 0.8 }} />
            {v.rotulo}
          </span>
        ))}
      </div>
    </div>
  );
}
