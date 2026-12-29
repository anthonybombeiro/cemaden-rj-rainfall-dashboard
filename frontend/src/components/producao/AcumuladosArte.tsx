"use client";

import { useEffect, useMemo, useState } from "react";

import { Cabecalho, COR, Folha, PERFIS, QuadroArte, Rodape } from "@/components/producao/ArteComum";
import { normalizeMunicipioName } from "@/lib/api";
import { Acumulados, fmtMm, ItemAcumulado } from "@/lib/producaoMet";

/** Arte "Maiores acumulados de chuva em 24 h" (modelo aprovado em 24/12/2026), 1080×1350: mapa do estado com os municípios numerados, o maior
 * acumulado em destaque e a lista dos 10 maiores com barras. A fonte vem do backend com o rótulo da arte (INMET, CEMADEN/MCTIC, DC <município>…). */
const N = 10;
const MAPA_L = 520;
const MAPA_A = 330;

type Geo = { features: { properties: { nome: string; nomeNormalizado: string }; geometry: { type: string; coordinates: number[][][] | number[][][][] } }[] };
let cacheGeo: Promise<Geo> | null = null;
const carregarGeo = () => (cacheGeo ??= fetch("/rj_municipios.geojson").then((r) => r.json()).catch((e) => { cacheGeo = null; throw e; }));
const poligonos = (g: Geo["features"][number]["geometry"]) => (g.type === "Polygon" ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]));

type Ponto = { i: number; cx: number; cy: number; x: number; y: number };

/** Projeta os municípios e coloca os números; números que cairiam um sobre o outro se afastam, ligados ao município por um traço. */
function montarMapa(geo: Geo, itens: ItemAcumulado[]) {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const f of geo.features) for (const p of poligonos(f.geometry)) for (const [x, y] of p[0]) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  const k = Math.cos((22.2 * Math.PI) / 180);
  const s = Math.min((MAPA_L - 20) / ((x1 - x0) * k), (MAPA_A - 20) / (y1 - y0));
  const X = (x: number) => 10 + (x - x0) * k * s;
  const Y = (y: number) => 10 + (y1 - y) * s;
  const areas: { d: string; nome: string; destaque: boolean }[] = [];
  const pontos: Ponto[] = [];
  // Comparar sempre pela chave comum, que aceita outras grafias do mesmo município, nunca pelo nome direto.
  const chaves = itens.map((t) => normalizeMunicipioName(t.municipio));
  for (const f of geo.features) {
    const partes = poligonos(f.geometry);
    const i = chaves.indexOf(f.properties.nomeNormalizado);
    areas.push({ nome: f.properties.nome, destaque: i >= 0, d: partes.map((p) => p.map((r) => `M${r.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join("L")}Z`).join("")).join("") });
    if (i < 0) continue;
    const maior = partes.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
    const xs = maior.map((q) => X(q[0]));
    const ys = maior.map((q) => Y(q[1]));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    pontos.push({ i, cx, cy, x: cx, y: cy });
  }
  const dist = 31;
  for (let n = 0; n < 400; n++)
    for (const a of pontos)
      for (const b of pontos) {
        if (a.i >= b.i) continue;
        const dx = b.x - a.x || 0.1;
        const dy = b.y - a.y || 0.1;
        const q = Math.hypot(dx, dy);
        if (q >= dist) continue;
        const m = (dist - q) / 2;
        a.x -= (dx / q) * m;
        a.y -= (dy / q) * m;
        b.x += (dx / q) * m;
        b.y += (dy / q) * m;
      }
  areas.sort((a, b) => Number(a.destaque) - Number(b.destaque));
  return { areas, pontos };
}

function Mapa({ itens }: { itens: ItemAcumulado[] }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  useEffect(() => {
    let vivo = true;
    carregarGeo().then((g) => vivo && setGeo(g)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  const m = useMemo(() => (geo ? montarMapa(geo, itens) : null), [geo, itens]);
  return (
    <svg width={MAPA_L} height={MAPA_A} style={{ display: "block", flex: "none", overflow: "visible" }}>
      {m?.areas.map((a) => <path key={a.nome} d={a.d} fill={a.destaque ? "#ff8a4a" : "#dfe8f3"} stroke="#fff" strokeWidth={1.2} />)}
      {m?.pontos.map((p) => <line key={p.i} x1={p.cx} y1={p.cy} x2={p.x} y2={p.y} stroke={COR.marinho} strokeWidth={2} />)}
      {m?.pontos.map((p) => (
        <g key={p.i}>
          <circle cx={p.x} cy={p.y} r={14} fill={COR.marinho} stroke="#fff" strokeWidth={2} />
          <text x={p.x} y={p.y + 6} textAnchor="middle" fill="#fff" fontSize={17} fontWeight={700}>{p.i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

/** Região com mais municípios na lista (só quando há uma única, com 3 ou mais). */
function regiaoPrincipal(itens: ItemAcumulado[]): [string, number] | null {
  const c = new Map<string, number>();
  for (const i of itens) c.set(i.regiao_nome, (c.get(i.regiao_nome) ?? 0) + 1);
  const [a, b] = [...c.entries()].sort((x, y) => y[1] - x[1]);
  return a && a[1] >= 3 && a[1] !== b?.[1] ? a : null;
}

export function ArteAcumulados({ dados }: { dados: Acumulados }) {
  const itens = useMemo(() => dados.itens.slice(0, N), [dados.itens]);
  const ref = new Date(dados.ref);
  const hora = `${ref.getHours()}h${ref.getMinutes() ? String(ref.getMinutes()).padStart(2, "0") : ""}`;
  const maior = itens[0];
  const principal = regiaoPrincipal(itens);
  return (
    <Folha>
      <Cabecalho altura={140}>
        <div style={{ fontWeight: 800, fontSize: 34, lineHeight: "40px" }}>{ref.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" })}</div>
        <div style={{ fontSize: 22 }}>24 h até as {hora}</div>
      </Cabecalho>
      <div style={{ flex: "none", background: COR.laranja, color: "#fff", padding: "16px 52px", fontWeight: 800, fontSize: 41, lineHeight: "50px" }}>Maiores acumulados de chuva em 24 h</div>
      <div style={{ flex: "none", display: "flex", alignItems: "center", padding: "16px 52px 6px", gap: 26 }}>
        <Mapa itens={itens} />
        {maior && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 22 }}>Maior acumulado</div>
            <div style={{ fontWeight: 800, fontSize: 92, lineHeight: "96px", color: COR.marinho, whiteSpace: "nowrap" }}>
              {fmtMm(maior.valor)}
              <span style={{ fontSize: 36 }}> mm</span>
            </div>
            <div data-linha="34,20" style={{ whiteSpace: "nowrap", fontWeight: 700, lineHeight: 1.2, color: COR.laranjaTexto }}>{maior.municipio}</div>
            {principal && (
              <div style={{ fontSize: 22, lineHeight: "30px", marginTop: 14, paddingTop: 12, borderTop: `2px solid ${COR.linha}` }}>
                <b>{principal[1]} dos {itens.length}</b> municípios da lista ficam na região <b>{principal[0]}</b>.
              </div>
            )}
          </div>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: "0 52px 8px", display: "flex", flexDirection: "column" }}>
        {itens.map((l, i) => (
          <div key={`${l.municipio}-${l.estacao}`} style={{ flex: 1, minHeight: 0, maxHeight: 70, display: "grid", gridTemplateColumns: "44px 335px 1fr 215px", alignItems: "center", gap: 12, borderTop: `1.5px solid ${COR.linha}` }}>
            <div style={{ width: 36, height: 36, borderRadius: "50%", background: COR.marinho, color: "#fff", fontWeight: 700, fontSize: 20, textAlign: "center", lineHeight: "36px" }}>{i + 1}</div>
            <div style={{ minWidth: 0, lineHeight: 1.15 }}>
              <div data-linha="26,18" style={{ whiteSpace: "nowrap", fontWeight: 700 }}>{l.municipio}</div>
              <div style={{ fontSize: 19 }}>{l.regiao_nome}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: `${maior.valor > 0 ? (l.valor / maior.valor) * 66 : 0}%`, height: 22, background: COR.laranja, borderRadius: "0 5px 5px 0" }} />
              <b style={{ fontSize: 25, whiteSpace: "nowrap" }}>{fmtMm(l.valor)}</b>
            </div>
            <div data-celula="20,14" style={{ minWidth: 0, textAlign: "right", lineHeight: 1.15 }}>{l.fonte_rotulo}</div>
          </div>
        ))}
      </div>
      <div style={{ flex: "none", textAlign: "center", fontSize: 16, paddingBottom: 10 }}>Valores em milímetros (mm). Um município por linha, com a estação de maior valor.</div>
      <Rodape altura={140}>
        <div style={{ fontSize: 19, lineHeight: "28px" }}>Siga nossas redes</div>
        {PERFIS.map((p) => <div key={p} style={{ fontSize: 25, fontWeight: 700, lineHeight: "32px" }}>{p}</div>)}
      </Rodape>
    </Folha>
  );
}

export default function AcumuladosArte({ dados }: { dados: Acumulados }) {
  const arte = useMemo(() => <ArteAcumulados dados={dados} />, [dados]);
  return (
    <QuadroArte
      telegram={{ tipo: "acumulados", titulo: `Maiores acumulados de chuva em 24 h até ${new Date(dados.ref).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` }}
      arquivo={`acumulados-24h-${dados.ref.slice(0, 10)}-${dados.ref.slice(11, 13)}h.png`}
      bloqueio={dados.itens.length < N ? `A arte leva sempre ${N} municípios e só ${dados.itens.length} têm dados nesta janela.` : null}
      avisoEstouro="Um nome não coube na arte. Avise a equipe do painel."
    >
      {arte}
    </QuadroArte>
  );
}
