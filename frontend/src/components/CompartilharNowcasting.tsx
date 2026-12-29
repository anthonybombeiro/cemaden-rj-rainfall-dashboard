"use client";

import { useEffect, useMemo, useState } from "react";

import ShareModal from "@/components/ShareModal";
import { COTA_ESTILOS, InformeHidrologia, normalizeMunicipioName } from "@/lib/api";
import { computeBBox, geometryToPath, GeoJsonFeatureCollection, makeProjector } from "@/lib/geo";
import { Proporcao, ShareData } from "@/lib/shareExport";

// Card de imagem do Nowcasting hidrológico (22/12/2026, pedido do usuário, como o card da recomendação de sirenes): mapinha do RJ com os
// municípios dos informes coloridos pela cota e as estações, e ao lado (ou embaixo) cada estação com nível, cota de referência e tendência.
// Pode ser de um município só ou o resumo de vários (todos ou uma REDEC). O texto que acompanha é o mesmo dos cards da tela.

const fmt = (v: number | null) => (v == null ? "—" : v.toFixed(2).replace(".", ","));
const SETA = { subindo: "▲ subindo", descendo: "▼ descendo", estavel: "▬ estável" } as const;
const W = 900;
const H = 640;
let cacheMun: GeoJsonFeatureCollection | null = null;
let cacheRedec: GeoJsonFeatureCollection | null = null;

export const rotuloLocal = (i: Pick<InformeHidrologia, "redec" | "uf">) => (i.uf && i.uf !== "RJ" ? `${i.uf} · a montante da REDEC ${i.redec ?? "—"}` : `REDEC ${i.redec ?? "—"}`);

function MiniMapa({ informes, altura }: { informes: InformeHidrologia[]; altura: number }) {
  const [mun, setMun] = useState<GeoJsonFeatureCollection | null>(cacheMun);
  const [redec, setRedec] = useState<GeoJsonFeatureCollection | null>(cacheRedec);
  useEffect(() => {
    if (!cacheMun) fetch("/rj_municipios.geojson").then((r) => r.json()).then((d) => { cacheMun = d; setMun(d); }).catch(() => {});
    if (!cacheRedec) fetch("/redecs.geojson").then((r) => r.json()).then((d) => { cacheRedec = d; setRedec(d); }).catch(() => {});
  }, []);
  const pts = informes.flatMap((i) => i.estacoes).filter((e) => e.latitude != null && e.longitude != null);
  const projetor = useMemo(() => {
    if (!mun) return null;
    const b = computeBBox(mun);
    for (const e of pts) {
      // estações de MG (ex.: Belmiro Braga) ficam fora do contorno do RJ: o enquadramento cresce para caber
      b.minLat = Math.min(b.minLat, e.latitude! - 0.05);
      b.maxLat = Math.max(b.maxLat, e.latitude! + 0.05);
      b.minLon = Math.min(b.minLon, e.longitude! - 0.05);
      b.maxLon = Math.max(b.maxLon, e.longitude! + 0.05);
    }
    return makeProjector(b, W, H, 12);
  }, [mun, pts]);
  if (!mun || !projetor) return <div style={{ height: altura }} className="flex items-center justify-center text-xs text-gray-400">Carregando mapa…</div>;
  const corMun = new Map<string, string>();
  for (const i of informes) corMun.set(normalizeMunicipioName(i.municipio), COTA_ESTILOS[i.classe].bg);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ height: altura, width: "100%" }} preserveAspectRatio="xMidYMid meet">
      {mun.features.map((f, k) => {
        const cor = corMun.get(f.properties.nomeNormalizado);
        return <path key={k} d={geometryToPath(f.geometry, projetor)} fill={cor ?? "#f1f5f9"} fillOpacity={cor ? 0.35 : 1} stroke="#94a3b8" strokeWidth={0.6} />;
      })}
      {redec?.features.map((f, k) => <path key={`r${k}`} d={geometryToPath(f.geometry, projetor)} fill="none" stroke="#1d4ed8" strokeWidth={1.4} />)}
      {pts.map((e) => {
        const [x, y] = projetor(e.longitude!, e.latitude!);
        return <circle key={e.id} cx={x} cy={y} r={9} fill={COTA_ESTILOS[e.classe].bg} stroke="#111827" strokeWidth={2} />;
      })}
    </svg>
  );
}

function Lista({ informes, escala, colunas }: { informes: InformeHidrologia[]; escala: number; colunas: number }) {
  return (
    <div className="grid gap-1.5" style={{ fontSize: 14 * escala, gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}>
      {informes.map((i) => (
        <div key={`${i.redec}-${i.municipio}`} className="rounded-md border border-gray-200 bg-white px-2 py-1">
          <p className="font-bold leading-tight text-gray-900">
            {i.municipio}
            {i.uf !== "RJ" ? `/${i.uf}` : ""} <span className="font-normal text-gray-500" style={{ fontSize: "0.85em" }}>· {rotuloLocal(i)}</span>
          </p>
          {i.estacoes.map((e) => {
            const est = COTA_ESTILOS[e.classe];
            const ref = e.classe === "atencao" ? e.atencao_m : e.classe === "alerta" ? e.alerta_m : e.transbordo_m;
            const rio = e.rio && e.rio !== "Rio a definir" && !e.name.toLowerCase().includes(e.rio.toLowerCase()) ? e.rio : "";
            return (
              <div key={e.id} className="mt-1 leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 rounded px-1.5 py-0.5 font-bold" style={{ backgroundColor: est.bg, color: est.text, fontSize: "0.78em" }}>{est.label.replace("Cota de ", "").replace("Cota ", "")}</span>
                  <span className="min-w-0 text-gray-800">{e.name}{rio ? <span className="text-gray-500"> ({rio})</span> : null}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 pl-1">
                  <span className="font-semibold tabular-nums text-gray-900">{fmt(e.atual_m)} m</span>
                  {ref != null && <span className="tabular-nums text-gray-500" style={{ fontSize: "0.9em" }}>cota {fmt(ref)} m</span>}
                  {e.tendencia && <span className={e.tendencia === "subindo" ? "text-red-600" : e.tendencia === "descendo" ? "text-emerald-700" : "text-gray-500"} style={{ fontSize: "0.9em" }}>{SETA[e.tendencia]}{e.tendencia !== "estavel" && e.variacao_cm != null ? ` ${e.variacao_cm > 0 ? "+" : ""}${e.variacao_cm} cm em ${e.tendencia_h} h` : ""}</span>}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function CompartilharNowcasting({
  informes,
  inicial,
  textoDe,
  geradoEm,
  onClose,
}: {
  informes: InformeHidrologia[];
  /** Município já escolhido (botão do card) ou null (botão "Imagem" do topo: resumo). */
  inicial: InformeHidrologia | null;
  textoDe: (i: InformeHidrologia) => string;
  geradoEm: string;
  onClose: () => void;
}) {
  const redecs = [...new Set(informes.map((i) => i.redec))].sort((a, b) => (a ?? 99) - (b ?? 99));
  const [escolha, setEscolha] = useState<string>(inicial ? `m:${inicial.redec}|${inicial.municipio}` : "todos");
  const selecionados = informes.filter((i) =>
    escolha === "todos" ? true : escolha.startsWith("r:") ? String(i.redec) === escolha.slice(2) : `m:${i.redec}|${i.municipio}` === escolha,
  );
  const quando = new Date(geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const n = selecionados.reduce((s, i) => s + i.estacoes.length + 1, 0);
  const corpoPor = (p: Proporcao) => {
    // 1:1 e 3:4: mapa em cima e estações embaixo; 4:3: lado a lado. A letra encolhe conforme o número de linhas.
    const lado = p === "4:3";
    const colunas = lado ? 1 : selecionados.length > 3 ? 2 : 1;
    const linhas = Math.ceil(n / colunas);
    const escala = Math.max(0.62, Math.min(1.2, (lado ? 16 : p === "3:4" ? 22 : 13) / Math.max(linhas, 1)));
    return (
      <div className={`flex h-full gap-2 p-3 ${lado ? "flex-row" : "flex-col"}`}>
        <div className={lado ? "w-[48%] shrink-0" : "shrink-0"}>
          <MiniMapa informes={selecionados} altura={lado ? 400 : p === "3:4" ? 420 : 330} />
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <Lista informes={selecionados} escala={escala} colunas={colunas} />
        </div>
      </div>
    );
  };
  const titulo = selecionados.length === 1 ? `Nowcasting hidrológico — ${selecionados[0].municipio}${selecionados[0].uf !== "RJ" ? `/${selecionados[0].uf}` : ""}` : "Nowcasting hidrológico";
  const dados: ShareData = {
    titulo: `CEMADEN-RJ - ${titulo}`,
    dataHora: quando,
    cabecalho: [titulo, `Atualizado em ${quando}`],
    colunas: [],
    linhas: [],
    fonteTexto: "Fonte: CEMADEN-RJ - SEDEC · estações hidrológicas (INEA, ANA, SGB/CPRM) · níveis em metros",
    telegram: { tipo: "rios" },
    nomeArquivo: `cemaden-rj-nowcasting-hidro-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
    proporcoes: ["1:1", "3:4", "4:3"],
    semRolagem: true,
    textoComImagem: true,
    corpoPor,
    textoPronto: selecionados.map(textoDe).join("\n\n"),
    topo: (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-gray-500">Imagem de:</span>
        <select value={escolha} onChange={(e) => setEscolha(e.target.value)} className="rounded border border-gray-300 px-2 py-1">
          <option value="todos">Todos os municípios ({informes.length})</option>
          {redecs.map((r) => (
            <option key={`r${r}`} value={`r:${r}`}>REDEC {r ?? "—"}</option>
          ))}
          {informes.map((i) => (
            <option key={`m${i.redec}-${i.municipio}`} value={`m:${i.redec}|${i.municipio}`}>
              {i.municipio}
              {i.uf !== "RJ" ? `/${i.uf}` : ""}
            </option>
          ))}
        </select>
      </div>
    ),
  };
  return <ShareModal key={escolha} data={dados} onClose={onClose} />;
}
