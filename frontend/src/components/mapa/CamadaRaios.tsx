"use client";

import { useEffect, useState } from "react";
import { CircleMarker, ImageOverlay, Pane, TileLayer } from "react-leaflet";

import CamadaGeografica from "@/components/CamadaGeografica";
import type { ImageryLayer } from "@/lib/api";
import { INPE_BOUNDS, NOAA_BOUNDS, prepararInpe, PRODUTOS_RINDAT, urlRindat } from "@/lib/raios";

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
  // na RINDAT, `image_url` é "pasta|produto" da leitura guardada, ou "ao-vivo|produto|versão" quando não há histórico
  const [origem, produto, versao] = imagem.tipo === "raios-rindat" ? imagem.image_url.split("|") : [];
  const aoVivo = origem === "ao-vivo" ? PRODUTOS_RINDAT.find((p) => p.id === produto)?.camadas ?? [] : [];
  return (
    <Pane name="raios" style={{ zIndex: 650, pointerEvents: "none" }}>
      {imagem.tipo === "raios-inpe" && <RaiosInpe url={imagem.image_url} opacidade={opacidade} />}
      {imagem.tipo === "raios-noaa" && <ImageOverlay url={imagem.image_url} bounds={NOAA_BOUNDS} opacity={opacidade} />}
      {imagem.tipo === "raios-rindat" && (imagem.camadas ?? []).map((c) => <ImageOverlay key={c.url} pane="raios" url={c.url} bounds={c.bounds} opacity={opacidade} zIndex={400} />)}
      {/* a versão vai na chave e no endereço: sem isso o navegador reaproveitaria por até 4 h os blocos antigos */}
      {aoVivo.map((c, i) => <TileLayer key={`${c}-${versao}`} url={urlRindat(c, versao)} tms opacity={opacidade} zIndex={400 + i} minNativeZoom={5} maxNativeZoom={8} pane="raios" />)}
      {imagem.tipo === "raios-redemet" &&
        (imagem.pontos ?? []).map(([lat, lon], i) => <CircleMarker key={`${imagem.timestamp}-${i}`} center={[lat, lon]} radius={7} interactive={false} pane="raios" pathOptions={{ color: "#581c87", weight: 2, fillColor: "#facc15", fillOpacity: opacidade, opacity: opacidade }} />)}
    </Pane>
  );
}
