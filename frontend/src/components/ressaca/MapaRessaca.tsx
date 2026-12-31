"use client";

import { useEffect, useMemo, useState } from "react";

import { BotoesZoom, useZoomSvg } from "@/components/mapa/zoomSvg";
import { normalizeMunicipioName } from "@/lib/api";
import { centroFeature, computeBBox, geometryToPath, GeoJsonFeatureCollection, makeProjector } from "@/lib/geo";
import { categoria, CATEGORIAS, MunicipioRessaca, num, PontoRessaca } from "@/lib/ressaca";

const W = 900, H = 600;
const NOME_NO_MAR = new Set(["Arraial do Cabo", "Niterói"]);
let cache: GeoJsonFeatureCollection | null = null;

/** Mapa do litoral por município, na cor do nível. Os círculos são os pontos de praia consultados. Municípios sem praia na lista ficam claros. */
export default function MapaRessaca({ municipios, pontos, selecionado = null, onSelecionar, semControles = false, escalaRotulo = 1 }: {
  municipios: MunicipioRessaca[]; pontos: PontoRessaca[]; selecionado?: string | null; onSelecionar?: (m: string) => void; semControles?: boolean; escalaRotulo?: number;
}) {
  const { ligarSvg, vista, zoom, todo, posicao, arrastou, eventos, transform, classeToque } = useZoomSvg(W, H);
  const [geo, setGeo] = useState<GeoJsonFeatureCollection | null>(cache);
  const [erro, setErro] = useState(false);
  const [nomes, setNomes] = useState(true);
  const [dica, setDica] = useState<{ x: number; y: number; m: MunicipioRessaca } | null>(null);
  useEffect(() => {
    if (cache) return;
    let vivo = true;
    fetch("/rj_municipios.geojson").then((r) => r.json()).then((d) => { cache = d; if (vivo) setGeo(d); }).catch(() => { if (vivo) setErro(true); });
    return () => { vivo = false; };
  }, []);
  const porNome = useMemo(() => new Map(municipios.map((m) => [normalizeMunicipioName(m.municipio), m])), [municipios]);
  const proj = useMemo(() => (geo ? makeProjector(computeBBox(geo), W, H, 10) : null), [geo]);
  const formas = useMemo(() => {
    if (!geo || !proj) return [];
    return geo.features.map((f) => {
      const m = porNome.get(f.properties.nomeNormalizado) ?? null;
      const [cx, cy] = centroFeature(f, proj);
      const caixa = computeBBox({ type: "FeatureCollection", features: [f] });
      const [, base] = proj(caixa.minLon, caixa.minLat);
      return { chave: f.properties.nomeNormalizado, d: geometryToPath(f.geometry, proj), m, cx, cy, base };
    }).sort((a, b) => Number(!!a.m) - Number(!!b.m)); // os do litoral por cima, para o contorno aparecer inteiro
  }, [geo, proj, porNome]);
  if (!geo || !proj) return <p className="p-6 text-center text-sm text-gray-500">{erro ? "O mapa não carregou. Os cartões abaixo trazem os mesmos dados." : "Carregando mapa…"}</p>;

  // Nomes sem sobreposição: entram primeiro o selecionado, a ressaca e a maior onda; o que não couber aparece ao ampliar.
  const fonte = (14 * escalaRotulo) / Math.sqrt(vista.k);
  const rotulos: { m: MunicipioRessaca; cx: number; cy: number }[] = [];
  const peso = (m: MunicipioRessaca) => (m.municipio === selecionado ? 1000 : 0) + (categoria(m) === "alto" ? 100 : 0) + (m.onda_max ?? 0);
  for (const f of formas.filter((x) => x.m).sort((a, b) => peso(b.m!) - peso(a.m!))) {
    const m = f.m!;
    if (m.municipio !== selecionado && !(nomes && (["alto", "atencao"].includes(categoria(m)) || vista.k >= 2))) continue;
    const meia = (t: string) => t.length * fonte * 0.29;
    // o nome dos pequenos com mar aberto ao sul vai para baixo deles, sem cobrir a cor
    const cy = NOME_NO_MAR.has(m.municipio) ? f.base + fonte * 1.2 : f.cy;
    if (rotulos.every((r) => Math.abs(r.cy - cy) > fonte * 1.1 || Math.abs(r.cx - f.cx) > meia(r.m.municipio) + meia(m.municipio))) rotulos.push({ m, cx: f.cx, cy });
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="relative flex min-h-0 w-full select-none flex-col overflow-hidden rounded-lg border border-gray-200 bg-sky-50">
        <svg ref={ligarSvg} viewBox={`0 0 ${W} ${H}`} className={`h-full max-h-[70vh] w-full ${classeToque}`} role="img" aria-label="Mapa da previsão de ondas por município do litoral do Estado do Rio de Janeiro" {...eventos} onPointerLeave={() => setDica(null)}>
          <g transform={transform}>
            {formas.map(({ chave, d, m }) => {
              const sel = !!m && m.municipio === selecionado;
              return (
                <path
                  key={chave} d={d} fill={m ? CATEGORIAS[categoria(m)].cor : "#f3f4f6"} stroke={sel ? "#111827" : m ? "#475569" : "#cbd5e1"} strokeWidth={(sel ? 3 : 0.7) / vista.k}
                  style={{ cursor: m && onSelecionar ? "pointer" : "default" }}
                  onPointerMove={(e) => setDica(m && !semControles ? { ...posicao(e), m } : null)}
                  onClick={() => { if (m && !arrastou()) onSelecionar?.(m.municipio); }}
                />
              );
            })}
            {pontos.map((p) => {
              const m = porNome.get(normalizeMunicipioName(p.municipio));
              const [x, y] = proj(p.ponto[1], p.ponto[0]);
              return <circle key={`${p.municipio}-${p.ponto.join()}`} cx={x} cy={y} r={4.2 / Math.sqrt(vista.k)} fill={CATEGORIAS[m && !m.gera_alerta ? "fora" : p.nivel].cor} stroke="#fff" strokeWidth={1.3 / vista.k} pointerEvents="none" />;
            })}
            {rotulos.map(({ m, cx, cy }) => (
              <text key={`t-${m.municipio}`} x={cx} y={cy} textAnchor="middle" fontSize={fonte} fontWeight={700} fill="#111827" stroke="#ffffff" strokeWidth={3.5 / vista.k} paintOrder="stroke" pointerEvents="none">{m.municipio}</text>
            ))}
          </g>
        </svg>
        {dica && (
          <div className="pointer-events-none absolute z-10 w-52 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs shadow-lg" style={{ left: `${Math.min((dica.x / W) * 100 + 1, 72)}%`, top: `${Math.min((dica.y / H) * 100 + 3, 78)}%` }}>
            <p className="font-semibold text-gray-900">{dica.m.municipio}</p>
            <p className="font-medium">{CATEGORIAS[categoria(dica.m)].rotulo}</p>
            {dica.m.gera_alerta && <p className="text-gray-600">Onda de até {num(dica.m.onda_max, 2)} m</p>}
          </div>
        )}
        {!semControles && (
          <BotoesZoom zoom={zoom} todo={todo} barraNoCelular>
            <button type="button" aria-pressed={nomes} onClick={() => setNomes((n) => !n)} className="border-t border-gray-200 px-2 py-1 text-[10px] leading-tight hover:bg-gray-100">{nomes ? "sem nomes" : "nomes"}</button>
          </BotoesZoom>
        )}
      </div>
    </div>
  );
}
