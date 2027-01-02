"use client";

import { useEffect, useState } from "react";
import { CircleMarker, ImageOverlay, Pane, TileLayer } from "react-leaflet";

import CamadaGeografica from "@/components/CamadaGeografica";
import type { ImageryLayer } from "@/lib/api";
import { INPE_BOUNDS, NOAA_BOUNDS, prepararInpe, RINDAT_FAIXAS, urlRindat } from "@/lib/raios";

function RaiosInpe({ url, opacidade }: { url: string; opacidade: number }) {
  const [pronta, setPronta] = useState<string | null>(null);
  useEffect(() => {
    let cancelado = false;
    prepararInpe(url).then((p) => !cancelado && setPronta(p)).catch(() => !cancelado && setPronta(null));
    return () => {
      cancelado = true;
    };
  }, [url]);
  return pronta ? <CamadaGeografica url={pronta} bounds={INPE_BOUNDS} opacity={opacidade} zIndex={400} pane="raios" /> : null;
}

/** Raios da fonte escolhida em Camadas (30/12/2026). `imagem.tipo` diz a fonte: raios-inpe, raios-noaa, raios-rindat ou raios-redemet. */
export default function CamadaRaios({ imagem, opacidade }: { imagem: ImageryLayer; opacidade: number }) {
  return (
    <Pane name="raios" style={{ zIndex: 650, pointerEvents: "none" }}>
      {imagem.tipo === "raios-inpe" && <RaiosInpe url={imagem.image_url} opacidade={opacidade} />}
      {imagem.tipo === "raios-noaa" && <ImageOverlay url={imagem.image_url} bounds={NOAA_BOUNDS} opacity={opacidade} />}
      {imagem.tipo === "raios-rindat" &&
        // a chave leva o horário: sem isso o navegador reaproveitaria por até 4 h os blocos antigos
        RINDAT_FAIXAS.map((f, i) => <TileLayer key={`${f}-${imagem.timestamp}`} url={urlRindat(f, imagem.timestamp)} tms opacity={opacidade} zIndex={400 + i} minNativeZoom={5} maxNativeZoom={8} pane="raios" />)}
      {imagem.tipo === "raios-redemet" &&
        (imagem.pontos ?? []).map(([lat, lon], i) => <CircleMarker key={`${imagem.timestamp}-${i}`} center={[lat, lon]} radius={7} interactive={false} pane="raios" pathOptions={{ color: "#581c87", weight: 2, fillColor: "#facc15", fillOpacity: opacidade, opacity: opacidade }} />)}
    </Pane>
  );
}
