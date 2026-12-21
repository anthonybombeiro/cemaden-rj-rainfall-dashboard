"use client";

import { useEffect, useMemo, useState } from "react";

import { cardeal, classeUv, corPeriodo, FAIXAS_PERIODO, fetchCondicoesPeriodo, HoraPrevisao } from "@/lib/condicoesPraia";

const nf = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d).replace(".", ","));
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const rotuloDia = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};
function somaDias(iso: string, n: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

function corOnda(v: number | null): string {
  if (v == null) return "transparent";
  if (v < 0.5) return "#dbeafe";
  if (v < 1) return "#bbf7d0";
  if (v < 1.5) return "#fef08a";
  if (v < 2.5) return "#fdba74";
  return "#fca5a5";
}
function corVento(kmh: number | null): string {
  if (kmh == null) return "transparent";
  if (kmh < 12) return "#e0f2fe";
  if (kmh < 20) return "#bbf7d0";
  if (kmh < 29) return "#fef08a";
  if (kmh < 37) return "#fdba74";
  return "#fca5a5";
}

type LinhaTab = { rotulo: string; valor: (h: HoraPrevisao) => string; cor?: (h: HoraPrevisao) => string; texto?: (h: HoraPrevisao) => string };
const LINHAS: LinhaTab[] = [
  { rotulo: "Onda (m)", valor: (h) => nf(h.onda), cor: (h) => corOnda(h.onda) },
  { rotulo: "Período (s)", valor: (h) => nf(h.ondaPer, 0), cor: (h) => corPeriodo(h.ondaPer) },
  { rotulo: "Direção onda", valor: (h) => cardeal(h.ondaDir) },
  { rotulo: "Swell (m)", valor: (h) => nf(h.ondulacao) },
  { rotulo: "Swell per. (s)", valor: (h) => nf(h.swellPer, 0) },
  { rotulo: "Onda de vento (m)", valor: (h) => nf(h.mvAlt) },
  { rotulo: "Vento (km/h)", valor: (h) => (h.vento == null ? "—" : String(Math.round(h.vento))), cor: (h) => corVento(h.vento) },
  { rotulo: "Rajada (km/h)", valor: (h) => (h.rajada == null ? "—" : String(Math.round(h.rajada))), cor: (h) => corVento(h.rajada) },
  { rotulo: "Direção vento", valor: (h) => cardeal(h.ventoDir) },
  { rotulo: "UV", valor: (h) => nf(h.uv, 0), cor: (h) => (h.uv == null ? "transparent" : classeUv(h.uv).cor), texto: (h) => (h.uv == null ? "" : "#fff") },
  { rotulo: "Temp. (°C)", valor: (h) => nf(h.temp, 0) },
  { rotulo: "Chuva (%)", valor: (h) => (h.chuvaProb == null ? "—" : String(Math.round(h.chuvaProb))) },
];

/** Gráfico de barras da altura da onda (7 dias, de 3 em 3 h), cor da barra pelo período. */
function GraficoOnda({ horas }: { horas: HoraPrevisao[] }) {
  const pts = horas.filter((h) => h.hora % 3 === 0);
  const max = Math.max(2, ...pts.map((h) => h.onda ?? 0));
  const W = 700;
  const H = 150;
  const base = H - 18;
  const bw = W / Math.max(1, pts.length);
  const y = (v: number) => base - (v / max) * (base - 10);
  return (
    // No celular o gráfico rola para o lado (largura mínima), para os rótulos não ficarem minúsculos.
    <div className="overflow-x-auto">
    <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full min-w-[640px]" role="img" aria-label="Altura da onda nos próximos 7 dias, colorida pelo período">
      {[1, 1.5, 2.5].filter((v) => v <= max).map((v) => (
        <g key={v}>
          <line x1={0} x2={W} y1={y(v)} y2={y(v)} stroke={v === 2.5 ? "#dc2626" : v === 1.5 ? "#ca8a04" : "#e5e7eb"} strokeDasharray="4 3" strokeWidth={1} />
          <text x={2} y={y(v) - 2} fontSize={9} fill="#6b7280">
            {nf(v)} m
          </text>
        </g>
      ))}
      {pts.map((h, i) => (
        <g key={`${h.dia}-${h.hora}`}>
          {h.onda != null && <rect x={i * bw + 0.5} y={y(h.onda)} width={Math.max(1, bw - 1)} height={base - y(h.onda)} fill={corPeriodo(h.ondaPer)} />}
          {h.hora === 0 && (
            <>
              <line x1={i * bw} x2={i * bw} y1={6} y2={base} stroke="#9ca3af" strokeWidth={0.5} />
              <text x={i * bw + 3} y={H - 5} fontSize={10} fill="#374151">
                {rotuloDia(h.dia)}
              </text>
            </>
          )}
        </g>
      ))}
      <line x1={0} x2={W} y1={base} y2={base} stroke="#9ca3af" />
    </svg>
    </div>
  );
}

/** Previsão de 7 dias para o ponto: gráfico de onda colorido pelo período + tabela colorida (hora a hora no 1º dia, de 6 em 6 h depois). */
export default function Previsao7Dias({ lat, lon, hoje, horaAgora }: { lat: number; lon: number; hoje: string; horaAgora: number }) {
  const [horas, setHoras] = useState<HoraPrevisao[] | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let cancelado = false;
    Promise.resolve().then(() => !cancelado && (setHoras(null), setErro(false)));
    fetchCondicoesPeriodo(lat, lon, hoje, somaDias(hoje, 6))
      .then((h) => !cancelado && setHoras(h))
      .catch(() => !cancelado && setErro(true));
    return () => {
      cancelado = true;
    };
  }, [lat, lon, hoje]);

  const colunas = useMemo(
    () => (horas ?? []).filter((h) => (h.dia === hoje ? h.hora >= horaAgora : h.hora % 6 === 0)),
    [horas, hoje, horaAgora],
  );
  const grupos = useMemo(() => {
    const g: { dia: string; n: number }[] = [];
    for (const c of colunas) {
      const ult = g[g.length - 1];
      if (ult && ult.dia === c.dia) ult.n += 1;
      else g.push({ dia: c.dia, n: 1 });
    }
    return g;
  }, [colunas]);

  return (
    <section className="mt-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <h3 className="mb-1 text-sm font-bold text-gray-700">Próximos 7 dias</h3>
      {erro ? (
        <p className="text-sm text-gray-500">Previsão indisponível no momento.</p>
      ) : !horas ? (
        <p className="text-sm text-gray-400">Carregando…</p>
      ) : (
        <>
          <GraficoOnda horas={horas} />
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
            <span>Cor da barra = período da onda:</span>
            {FAIXAS_PERIODO.map((f) => (
              <span key={f.rotulo} className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-3 rounded-sm" style={{ background: f.cor }} />
                {f.rotulo}
              </span>
            ))}
            <span className="text-gray-400">· linhas: 1,5 m atenção, 2,5 m ressaca</span>
          </div>
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-0 text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-white" />
                  {grupos.map((g) => (
                    <th key={g.dia} colSpan={g.n} className="border-l border-gray-300 bg-gray-50 px-1 py-0.5 text-left font-semibold text-gray-700">
                      {g.dia === hoje ? "Hoje" : rotuloDia(g.dia)}
                    </th>
                  ))}
                </tr>
                <tr>
                  <th className="sticky left-0 z-10 bg-white" />
                  {colunas.map((c, i) => (
                    <th key={`${c.dia}-${c.hora}`} className={`px-1 py-0.5 text-center font-normal text-gray-500 ${i > 0 && colunas[i - 1].dia !== c.dia ? "border-l border-gray-300" : ""}`}>
                      {String(c.hora).padStart(2, "0")}h
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LINHAS.map((l) => (
                  <tr key={l.rotulo}>
                    <th className="sticky left-0 z-10 whitespace-nowrap border-t border-gray-100 bg-white py-0.5 pr-2 text-left font-medium text-gray-600">{l.rotulo}</th>
                    {colunas.map((c, i) => (
                      <td
                        key={`${c.dia}-${c.hora}`}
                        className={`min-w-[2.1rem] border-t border-white px-1 py-0.5 text-center tabular-nums ${i > 0 && colunas[i - 1].dia !== c.dia ? "border-l border-l-gray-300" : ""}`}
                        style={{ background: l.cor?.(c), color: l.texto?.(c) || undefined }}
                      >
                        {l.valor(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-[11px] text-gray-400">Hoje: hora a hora a partir de agora; demais dias: 00h, 06h, 12h e 18h. Previsão de modelos (Open-Meteo), indicativa.</p>
        </>
      )}
    </section>
  );
}
