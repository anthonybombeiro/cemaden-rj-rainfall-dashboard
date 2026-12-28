"use client";

import { useEffect, useMemo, useState } from "react";

import { normalizeMunicipioName, RISK_LEGEND_ITEMS, RISK_LEVEL_COLORS } from "@/lib/api";
import { MapaRisco } from "@/lib/briefing";
import { computeBBox, GeoJsonFeatureCollection, geometryToPath, makeProjector } from "@/lib/geo";

const LARGURA = 860;
const ALTURA = 520;
const SEM_NIVEL = "#cbd5e1";
type Desenho = { municipios: { chave: string; d: string }[]; redecs: string[] };
let pronto: Promise<Desenho> | null = null;
let guardado: Desenho | null = null; // já carregado: o mapa nasce desenhado, senão a arte seria medida com o espaço vazio no lugar dele

function carregar(): Promise<Desenho> {
  pronto ??= Promise.all(["/rj_municipios.geojson", "/redecs.geojson"].map((u) => fetch(u).then((r) => r.json() as Promise<GeoJsonFeatureCollection>)))
    .then(([mun, redecs]) => {
      const proj = makeProjector(computeBBox(mun), LARGURA, ALTURA, 8);
      guardado = {
        municipios: mun.features.map((f) => ({ chave: f.properties.nomeNormalizado, d: geometryToPath(f.geometry, proj) })),
        redecs: redecs.features.map((f) => geometryToPath(f.geometry, proj)),
      };
      return guardado;
    })
    .catch((e) => {
      pronto = null; // tenta de novo na próxima vez
      throw e;
    });
  return pronto;
}

/** Contornos dos municípios e das REDECs, carregados uma vez. null = ainda carregando (ou falhou). */
export function useDesenhoRj(): Desenho | null {
  const [desenho, setDesenho] = useState<Desenho | null>(guardado);
  useEffect(() => {
    let vivo = true;
    carregar().then((d) => vivo && setDesenho(d)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  return desenho;
}

/** Mapa do estado com cada município na cor do seu nível de risco (as cores oficiais do painel) e o contorno das REDECs. Cinza: a fonte não informa. */
export default function MapaRiscoBriefing({ mapa, legenda = true, largura = "100%" }: { mapa: MapaRisco; legenda?: boolean; largura?: number | string }) {
  const desenho = useDesenhoRj();
  const cores = useMemo(() => new Map(Object.entries(mapa).map(([m, n]) => [normalizeMunicipioName(m), RISK_LEVEL_COLORS[n]])), [mapa]);
  if (!desenho) return <div style={{ aspectRatio: `${LARGURA}/${ALTURA}` }} />;
  const itens = [...RISK_LEGEND_ITEMS, ...(desenho.municipios.some((m) => !cores.has(m.chave)) ? [{ cor: SEM_NIVEL, rotulo: "Não informado" }] : [])];
  return (
    <div>
      <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} style={{ display: "block", width: largura, margin: "0 auto" }} role="img" aria-label="Mapa do risco por município">
        {desenho.municipios.map((m) => <path key={m.chave} d={m.d} fill={cores.get(m.chave) ?? SEM_NIVEL} stroke="#fff" strokeWidth={0.8} />)}
        {desenho.redecs.map((d, i) => <path key={i} d={d} fill="none" stroke="#152f60" strokeWidth={2} strokeLinejoin="round" />)}
      </svg>
      {legenda && (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "2px 16px", fontSize: "1em" }}>
          {itens.map((l) => (
            <span key={l.rotulo} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <i style={{ display: "inline-block", width: "0.85em", height: "0.85em", borderRadius: 3, background: l.cor, border: "1px solid #64748b" }} />{l.rotulo}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
