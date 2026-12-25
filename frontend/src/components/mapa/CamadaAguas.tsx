"use client";

import L from "leaflet";
import { CircleMarker, Marker, Tooltip } from "react-leaflet";

import { corPonto, indicePrincipal, PontoAgua } from "@/lib/aguasInteriores";

/** Quadrado na cor da faixa do IQA; menor e sem borda escura quando não há índice ou a coleta tem mais de 1 ano. */
const icones = new Map<string, L.DivIcon>();
function iconeAgua(p: PontoAgua): L.DivIcon {
  const cor = corPonto(p);
  let icone = icones.get(cor);
  if (!icone) {
    const destaque = !p.antigo && !!indicePrincipal(p);
    const lado = destaque ? 14 : 10;
    icone = L.divIcon({
      className: "",
      iconSize: [lado, lado],
      iconAnchor: [lado / 2, lado / 2],
      html: `<div style="width:${lado}px;height:${lado}px;background:${cor};border:1.5px solid ${destaque ? "#111827" : p.antigo ? "#6b7280" : "#fff"};border-radius:2px"></div>`,
    });
    icones.set(cor, icone);
  }
  return icone;
}

/** Pontos de rios, lagoas, baías e reservatórios do INEA. */
export default function CamadaAguas({ pontos, onSel }: { pontos: PontoAgua[]; onSel: (p: PontoAgua) => void }) {
  return (
    <>
      {pontos.map((p) => (
        <Marker key={p.id} position={[p.lat, p.lon]} icon={iconeAgua(p)} zIndexOffset={p.antigo ? 0 : indicePrincipal(p) ? 1000 : 500} eventHandlers={{ click: () => onSel(p) }}>
          <Tooltip direction="top" offset={[0, -6]}>
            <div className="text-[11px] leading-tight">
              <b>{p.corpo}</b> · {p.municipio}
              <br />
              {resumoAgua(p)}
            </div>
          </Tooltip>
        </Marker>
      ))}
    </>
  );
}

export function resumoAgua(p: PontoAgua): string {
  const i = indicePrincipal(p);
  return `${i ? `${i.nome} ${i.valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} (${i.faixa})` : "sem índice"} · coleta ${p.data}${p.antigo ? " (atrasada)" : ""}`;
}

/** Anel azul em volta do ponto escolhido (não intercepta o clique). */
export function AnelSelecao({ lat, lon }: { lat: number; lon: number }) {
  return <CircleMarker center={[lat, lon]} radius={17} interactive={false} pathOptions={{ color: "#1d4ed8", weight: 3, fillOpacity: 0 }} />;
}
