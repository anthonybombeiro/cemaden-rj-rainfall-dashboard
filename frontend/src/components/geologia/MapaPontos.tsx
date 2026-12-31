"use client";

import { latLngBounds } from "leaflet";
import { useEffect } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

import { PontoApoio } from "@/lib/pontosApoio";

type Localizado = PontoApoio & { lat: number; lon: number };

/** Mapa dos pontos de apoio. Sem SSR: importar com `next/dynamic`. */
export default function MapaPontos({ pontos, foco, onAbrir }: { pontos: PontoApoio[]; foco: number | null; onAbrir: (id: number) => void }) {
  const com = pontos.filter((p): p is Localizado => p.lat !== null && p.lon !== null);
  return (
    <MapContainer center={[-22.4, -43.2]} zoom={8} className="z-0 h-64 w-full rounded-lg sm:h-80" scrollWheelZoom={false}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Enquadrar pontos={com} foco={foco} />
      {com.map((p) => {
        const cor = p.conferir ? "#b45309" : "#1d4ed8";
        return (
          <CircleMarker key={p.id} center={[p.lat, p.lon]} radius={p.id === foco ? 11 : 6} pathOptions={{ color: cor, fillColor: cor, fillOpacity: 0.8, weight: p.id === foco ? 4 : 1.5 }}>
            <Popup><b>{p.nome}</b><br />{p.municipio}{p.endereco && <><br />{p.endereco}</>}<br /><button type="button" onClick={() => onAbrir(p.id)} className="text-blue-700 underline">Ver na lista</button></Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}

function Enquadrar({ pontos, foco }: { pontos: Localizado[]; foco: number | null }) {
  const map = useMap();
  const chave = pontos.map((p) => p.id).join(",");
  useEffect(() => {
    const alvo = pontos.find((p) => p.id === foco);
    if (alvo) map.setView([alvo.lat, alvo.lon], 16);
    else if (pontos.length) map.fitBounds(latLngBounds(pontos.map((p) => [p.lat, p.lon] as [number, number])), { padding: [24, 24], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a lista muda de referência a cada leitura; só reenquadra quando muda o conjunto
  }, [map, chave, foco]);
  return null;
}
