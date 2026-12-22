"use client";

import { useState } from "react";

/** Gráficos pequenos da ficha do mapa (21/12/2026): leves (SVG puro), legíveis em 360 px e com o valor no toque/mouse. */

const TZ = "America/Sao_Paulo";
const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const ddmm = (t: number) => new Date(t).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
export const num = (v: number | null | undefined, casas = 1) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(casas).replace(".", ","));
/** Valor com unidade ("4,2 mm"); sem dado, só "—". */
export const vu = (v: number | null | undefined, un: string, casas = 1) => (v == null || !Number.isFinite(v) ? "—" : `${num(v, casas)} ${un}`);

const W = 380;

function eixoTempo(t0: number, t1: number, x: (t: number) => number, H: number) {
  const dur = t1 - t0;
  const passo = dur > 4 * 86_400_000 ? 86_400_000 : dur > 36 * 3_600_000 ? 12 * 3_600_000 : dur > 12 * 3_600_000 ? 6 * 3_600_000 : 3 * 3_600_000;
  const marcas: number[] = [];
  // marcas em horas "redondas" no horário de Brasília (UTC-3)
  const off = 3 * 3_600_000;
  for (let t = Math.ceil((t0 - off) / passo) * passo + off; t <= t1; t += passo) marcas.push(t);
  return marcas.map((t) => (
    <g key={t}>
      <line x1={x(t)} y1={8} x2={x(t)} y2={H - 18} stroke="#f1f5f9" />
      <text x={x(t)} y={H - 5} fontSize="9" fill="#6b7280" textAnchor="middle">
        {passo >= 86_400_000 || hhmm(t) === "00:00" ? ddmm(t) : hhmm(t)}
      </text>
    </g>
  ));
}

/** Barras de chuva (mm por intervalo). */
export function BarrasChuva({ serie, passoMin }: { serie: { t: number; mm: number }[]; passoMin: number }) {
  const [sel, setSel] = useState<number | null>(null);
  if (serie.length === 0) return <p className="text-xs text-gray-500">Sem leituras de chuva no período.</p>;
  const H = 120, ML = 26, MR = 6, MT = 8, MB = 18;
  const t0 = serie[0].t, t1 = serie[serie.length - 1].t + passoMin * 60_000;
  const max = Math.max(1, ...serie.map((s) => s.mm));
  const x = (t: number) => ML + ((t - t0) / Math.max(1, t1 - t0)) * (W - ML - MR);
  const y = (v: number) => MT + (1 - v / max) * (H - MT - MB);
  const larg = Math.max(1.5, (W - ML - MR) / serie.length - 1);
  const total = serie.reduce((a, s) => a + s.mm, 0);
  const s = sel != null ? serie[sel] : null;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Chuva no período: ${num(total)} mm`} onMouseLeave={() => setSel(null)}>
        {eixoTempo(t0, t1, x, H)}
        <line x1={ML} y1={y(0)} x2={W - MR} y2={y(0)} stroke="#d1d5db" />
        <text x={ML - 3} y={y(max) + 8} fontSize="9" fill="#6b7280" textAnchor="end">{num(max, max >= 10 ? 0 : 1)}</text>
        <text x={ML - 3} y={y(0)} fontSize="9" fill="#6b7280" textAnchor="end">0</text>
        {serie.map((p, i) => (
          <rect
            key={p.t}
            x={x(p.t)}
            y={y(p.mm)}
            width={larg}
            height={Math.max(0, y(0) - y(p.mm))}
            fill={i === sel ? "#1d4ed8" : "#3b82f6"}
            onMouseEnter={() => setSel(i)}
            onClick={() => setSel(i)}
          />
        ))}
      </svg>
      <p className="text-[11px] text-gray-600">
        {s ? `${hhmm(s.t)}–${hhmm(s.t + passoMin * 60_000)}: ${num(s.mm)} mm` : `Total no período: ${num(total)} mm · toque numa barra para ver o valor`}
      </p>
    </div>
  );
}

export type LinhaRef = { valor: number; rotulo: string; cor: string };

/** Série em linha (nível, temperatura, onda…), com linhas de referência opcionais (cotas). */
export function LinhaSerie({
  pontos,
  unidade,
  casas = 1,
  cor = "#2563eb",
  area = false,
  refs = [],
  pontos2,
  cor2 = "#94a3b8",
  rotulo1,
  rotulo2,
  zeroNaBase = false,
}: {
  pontos: { t: number; v: number }[];
  unidade: string;
  casas?: number;
  cor?: string;
  area?: boolean;
  refs?: LinhaRef[];
  /** Segunda série (ex.: onda máxima, rajada) em cinza. */
  pontos2?: { t: number; v: number }[];
  cor2?: string;
  rotulo1?: string;
  rotulo2?: string;
  zeroNaBase?: boolean;
}) {
  const [sel, setSel] = useState<number | null>(null);
  if (pontos.length < 2) return <p className="text-xs text-gray-500">Poucas leituras no período.</p>;
  const H = 130, ML = 34, MR = 8, MT = 8, MB = 18;
  const todos = [...pontos, ...(pontos2 ?? [])];
  const t0 = Math.min(...todos.map((p) => p.t)), t1 = Math.max(...todos.map((p) => p.t));
  let vmin = Math.min(...todos.map((p) => p.v)), vmax = Math.max(...todos.map((p) => p.v));
  // mostra a primeira referência acima dos valores (ex.: a cota de atenção), sem esmagar a curva com as mais distantes
  const proxima = refs.map((r) => r.valor).filter((v) => v >= vmax).sort((a, b) => a - b)[0];
  if (proxima != null) vmax = proxima;
  if (zeroNaBase) vmin = Math.min(0, vmin);
  const folga = (vmax - vmin) * 0.08 || Math.abs(vmax) * 0.05 || 1;
  vmax += folga;
  if (!zeroNaBase) vmin -= folga;
  const x = (t: number) => ML + ((t - t0) / Math.max(1, t1 - t0)) * (W - ML - MR);
  const y = (v: number) => MT + (1 - (v - vmin) / (vmax - vmin)) * (H - MT - MB);
  const linha = (ps: { t: number; v: number }[]) => {
    // quebra a linha onde há buraco maior que 3 h (não liga pontos separados por falta de dado)
    const segs: string[] = [];
    let atual: string[] = [];
    ps.forEach((p, i) => {
      if (i > 0 && p.t - ps[i - 1].t > 3 * 3_600_000) {
        segs.push(atual.join(" "));
        atual = [];
      }
      atual.push(`${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`);
    });
    segs.push(atual.join(" "));
    return segs;
  };
  const p = sel != null ? pontos[sel] : pontos[pontos.length - 1];
  const aoMover = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const tx = t0 + (((e.clientX - r.left) / r.width) * W - ML) / (W - ML - MR) * (t1 - t0);
    let melhor = 0;
    for (let i = 1; i < pontos.length; i++) if (Math.abs(pontos[i].t - tx) < Math.abs(pontos[melhor].t - tx)) melhor = i;
    setSel(melhor);
  };
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`${rotulo1 ?? "Série"} em ${unidade}`} onPointerMove={aoMover} onPointerDown={aoMover} onPointerLeave={() => setSel(null)}>
        {eixoTempo(t0, t1, x, H)}
        <text x={ML - 3} y={y(vmax) + 8} fontSize="9" fill="#6b7280" textAnchor="end">{num(vmax, casas)}</text>
        <text x={ML - 3} y={y(vmin)} fontSize="9" fill="#6b7280" textAnchor="end">{num(vmin, casas)}</text>
        {refs.map((r) =>
          r.valor <= vmax ? (
            <g key={r.rotulo}>
              <line x1={ML} y1={y(r.valor)} x2={W - MR} y2={y(r.valor)} stroke={r.cor} strokeDasharray="4 3" />
              <text x={W - MR - 2} y={y(r.valor) - 2} fontSize="9" fill={r.cor} textAnchor="end">{r.rotulo}</text>
            </g>
          ) : null,
        )}
        {area && <polygon fill={cor} opacity={0.15} points={`${x(pontos[0].t)},${y(vmin)} ${pontos.map((q) => `${x(q.t)},${y(q.v)}`).join(" ")} ${x(pontos[pontos.length - 1].t)},${y(vmin)}`} />}
        {pontos2 && linha(pontos2).map((s, i) => <polyline key={`b${i}`} fill="none" stroke={cor2} strokeWidth={1.5} points={s} />)}
        {linha(pontos).map((s, i) => <polyline key={`a${i}`} fill="none" stroke={cor} strokeWidth={2} points={s} />)}
        <circle cx={x(p.t)} cy={y(p.v)} r={3.5} fill={cor} stroke="#fff" strokeWidth={1.5} />
      </svg>
      <p className="text-[11px] text-gray-600">
        {sel != null ? `${ddmm(p.t)} ${hhmm(p.t)}: ` : "Último: "}
        <b>
          {num(p.v, casas)} {unidade}
        </b>
        {rotulo1 && pontos2 ? ` (${rotulo1})` : ""}
        {pontos2 && rotulo2 && <span className="text-gray-400"> · linha cinza: {rotulo2}</span>}
      </p>
    </div>
  );
}

/** Seletor de período compacto (botões). */
export function SeletorPeriodo<T extends string>({ opcoes, valor, onValor }: { opcoes: [T, string][]; valor: T; onValor: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border border-gray-200 bg-gray-50 p-0.5 text-[11px]">
      {opcoes.map(([v, r]) => (
        <button key={v} type="button" onClick={() => onValor(v)} className={`rounded px-2 py-0.5 font-medium ${v === valor ? "bg-white text-blue-700 shadow" : "text-gray-600 hover:text-gray-900"}`}>
          {r}
        </button>
      ))}
    </div>
  );
}

/** Grade de valores (rótulo pequeno + valor). */
export function Valores({ itens }: { itens: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3 md:grid-cols-2">
      {itens.map(([r, v]) => (
        <div key={r} className="min-w-0">
          <dt className="truncate text-[10px] uppercase tracking-wide text-gray-400">{r}</dt>
          <dd className="text-sm font-semibold text-gray-800">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SecaoFicha({ titulo, direita, children }: { titulo: string; direita?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-800">{titulo}</h3>
        {direita}
      </div>
      {children}
    </section>
  );
}
