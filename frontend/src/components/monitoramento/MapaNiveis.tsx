"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from "react";

import { BotoesZoom, useZoomSvg } from "@/components/mapa/zoomSvg";
import { normalizeMunicipioName } from "@/lib/api";
import { centroFeature, computeBBox, geometryToPath, GeoJsonFeature, GeoJsonFeatureCollection, makeProjector } from "@/lib/geo";
import { corTextoSobre, ESCALA_NM, fmtDataHora, NivelMunicipio } from "@/lib/nivelMonitoramento";

const W = 900;
const H = 640;
const SEM_DADO = "#e5e7eb";

let cacheMun: GeoJsonFeatureCollection | null = null;
let cacheRedec: GeoJsonFeatureCollection | null = null;

export type MapaNiveisHandle = { getSvgElement: () => SVGSVGElement | null };

/** Mapa interativo do Nível de Monitoramento por município (SVG, sem biblioteca de mapas — serve também à página pública):
 * cor da escala NM 0–5, contorno das REDECs, zoom (roda, botões, arrastar), nome nos municípios em NM alto, dica ao passar o mouse e
 * seleção por clique. Vigência vencida aparece hachurada ("em revisão"). */
const MapaNiveis = forwardRef<
  MapaNiveisHandle,
  {
    niveis: NivelMunicipio[];
    selecionados?: Set<string>;
    onClique?: (municipio: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void;
    /** Mostra o nome dos municípios com NM a partir deste nível (padrão 3). */
    rotuloMin?: number;
    altura?: string;
    /** Sem os botões de zoom (mapa estático para imagem compartilhada). */
    semControles?: boolean;
    /** Multiplica o tamanho do nome dos municípios (imagem compartilhada precisa de letra maior). */
    escalaRotulo?: number;
  }
>(function MapaNiveis({ niveis, selecionados, onClique, rotuloMin = 3, altura = "min(70vh, 640px)", semControles = false, escalaRotulo = 1 }, ref) {
  const { svgRef, ligarSvg, vista, zoom, todo, posicao: posicaoSvg, arrastou, eventos, transform, classeToque } = useZoomSvg(W, H);
  useImperativeHandle(ref, () => ({ getSvgElement: () => svgRef.current }), [svgRef]);
  const [mun, setMun] = useState<GeoJsonFeatureCollection | null>(cacheMun);
  const [redec, setRedec] = useState<GeoJsonFeatureCollection | null>(cacheRedec);
  const [dica, setDica] = useState<{ x: number; y: number; n: NivelMunicipio } | null>(null);
  // Nomes dos municípios (22/12/2026): o botão "Nomes" alterna NM 3+ → NM 4+ → sem nomes, para o mapa não ficar poluído em dia de muitos municípios em NM alto.
  const [minNome, setMinNome] = useState(rotuloMin);
  const [minNomeProp, setMinNomeProp] = useState(rotuloMin);
  if (rotuloMin !== minNomeProp) { setMinNomeProp(rotuloMin); setMinNome(rotuloMin); }
  const proximoNome = () => setMinNome((m) => (m <= 3 ? 4 : m === 4 ? 99 : 3));
  const rotuloBotaoNome = minNome >= 99 ? "sem nomes" : `nomes NM ${minNome}+`;

  useEffect(() => {
    let cancelado = false;
    if (!cacheMun) {
      fetch("/rj_municipios.geojson").then((r) => r.json()).then((d) => { cacheMun = d; if (!cancelado) setMun(d); }).catch(() => {});
    }
    if (!cacheRedec) {
      fetch("/redecs.geojson").then((r) => r.json()).then((d) => { cacheRedec = d; if (!cancelado) setRedec(d); }).catch(() => {});
    }
    return () => { cancelado = true; };
  }, []);

  const porNome = useMemo(() => new Map(niveis.map((n) => [normalizeMunicipioName(n.municipio), n])), [niveis]);
  const projetor = useMemo(() => (mun ? makeProjector(computeBBox(mun), W, H, 10) : null), [mun]);
  const caminhos = useMemo(() => {
    if (!mun || !projetor) return [];
    return mun.features.map((f: GeoJsonFeature) => {
      const [x, y] = centroFeature(f, projetor);
      return { chave: f.properties.nomeNormalizado, nome: f.properties.nome, d: geometryToPath(f.geometry, projetor), cx: x, cy: y };
    });
  }, [mun, projetor]);
  const caminhosRedec = useMemo(() => (redec && projetor ? redec.features.map((f) => geometryToPath(f.geometry, projetor)) : []), [redec, projetor]);

  if (!mun || !projetor) return <div className="p-6 text-center text-sm text-gray-400">Carregando mapa…</div>;

  return (
    <div className="relative w-full select-none overflow-hidden rounded-lg border border-gray-200 bg-sky-50" style={{ aspectRatio: `${W} / ${H}`, maxHeight: altura }}>
      <svg
        ref={ligarSvg}
        viewBox={`0 0 ${W} ${H}`}
        className={`h-full w-full ${classeToque}`}
        role="img"
        aria-label="Mapa do Nível de Monitoramento por município do Estado do Rio de Janeiro"
        preserveAspectRatio="xMidYMid meet"
        {...eventos}
        onPointerLeave={() => setDica(null)}
      >
        <defs>
          <pattern id="hachura-vencida" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="rgba(255,255,255,0.35)" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="#111827" strokeWidth="2.5" />
          </pattern>
        </defs>
        <g transform={transform}>
          {caminhos.map((c) => {
            const n = porNome.get(c.chave);
            const nivel = n?.nivel ?? 0;
            const sel = !!n && !!selecionados?.has(n.municipio);
            return (
              <g key={c.chave}>
                <path
                  d={c.d}
                  fill={n ? ESCALA_NM[nivel].cor : SEM_DADO}
                  stroke={sel ? "#111827" : "#475569"}
                  strokeWidth={(sel ? 2.4 : 0.5) / vista.k}
                  strokeDasharray={sel ? `${4 / vista.k} ${2 / vista.k}` : undefined}
                  style={{ cursor: onClique ? "pointer" : "default" }}
                  onPointerEnter={(e) => n && setDica({ ...posicaoSvg(e), n })}
                  onPointerMove={(e) => n && setDica({ ...posicaoSvg(e), n })}
                  onClick={(e) => {
                    if (arrastou()) return;
                    if (n && onClique) onClique(n.municipio, e);
                  }}
                />
                {n?.vencida && <path d={c.d} fill="url(#hachura-vencida)" pointerEvents="none" />}
              </g>
            );
          })}
          {caminhosRedec.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="#1d4ed8" strokeWidth={1.6 / vista.k} pointerEvents="none" />
          ))}
          {caminhos.map((c) => {
            const n = porNome.get(c.chave);
            if (!n || n.nivel < minNome) return null;
            const cor = ESCALA_NM[n.nivel].cor;
            return (
              <text key={`t-${c.chave}`} x={c.cx} y={c.cy} textAnchor="middle" fontSize={(10 * escalaRotulo) / Math.sqrt(vista.k)} fontWeight={700} fill={corTextoSobre(cor)} stroke={corTextoSobre(cor) === "#ffffff" ? "#00000066" : "#ffffff99"} strokeWidth={2 / vista.k} paintOrder="stroke" pointerEvents="none">
                {c.nome}
              </text>
            );
          })}
        </g>
      </svg>
      {!semControles && <BotoesZoom zoom={zoom} todo={todo}>
        <button type="button" className={`border-t border-gray-200 px-1.5 py-1 text-[10px] leading-tight hover:bg-gray-100 ${minNome >= 99 ? "text-gray-400" : ""}`} onClick={proximoNome} title="Nomes dos municípios: NM 3 ou mais → NM 4 ou mais → sem nomes" aria-label={`Nomes dos municípios: ${rotuloBotaoNome}`}>{rotuloBotaoNome}</button>
      </BotoesZoom>}
      {dica && (
        <div className="pointer-events-none absolute z-10 max-w-[14rem] rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs shadow-lg" style={{ left: `${Math.min((dica.x / W) * 100, 70)}%`, top: `${Math.min((dica.y / H) * 100 + 3, 85)}%` }}>
          <p className="font-semibold text-gray-800">{dica.n.municipio}</p>
          <p className="flex items-center gap-1.5 text-gray-600">
            <span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/20" style={{ background: ESCALA_NM[dica.n.nivel].cor }} />
            {ESCALA_NM[dica.n.nivel].sigla} · {ESCALA_NM[dica.n.nivel].nome}
          </p>
          <p className="text-gray-400">{dica.n.regiao}</p>
          {dica.n.nivel >= 2 && dica.n.vigencia_ate && <p className={dica.n.vencida ? "text-red-600" : "text-gray-500"}>{dica.n.vencida ? "Vigência vencida (em revisão)" : `Vigência até ${fmtDataHora(dica.n.vigencia_ate)}`}</p>}
        </div>
      )}
    </div>
  );
});

export default MapaNiveis;
