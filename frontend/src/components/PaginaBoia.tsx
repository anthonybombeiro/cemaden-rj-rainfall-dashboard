"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { LinhaSerie, num, SeletorPeriodo } from "@/components/mapa/GraficosFicha";
import { cabecalhoBoia, fmtHoraBoia, serieBoia, valorBoia } from "@/components/mapa/FichaBoia";
import { BoiaDados, BoiaHistorico, fetchBoiaHistorico, VARIAVEIS_BOIA } from "@/lib/boias";
import { downloadCsv } from "@/lib/csvExport";

const TZ = "America/Sao_Paulo";
const MAX_DIAS = 35;
type Preset = "24" | "72" | "168" | "720" | "personalizado";
const isoDia = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10); // dia em Brasília

/** Página da boia (/boia?codigo=RJ-4): o mesmo conteúdo da ficha do mapa, com período livre (até 35 dias por consulta),
 * gráficos de todas as variáveis medidas, tabela das medições e exportação em CSV. Pública (dado aberto do SiMCosta). */
export default function PaginaBoia({ codigo }: { codigo: string }) {
  const [preset, setPreset] = useState<Preset>("72");
  const [hoje] = useState(() => isoDia(new Date()));
  const [de, setDe] = useState(() => isoDia(new Date(Date.now() - 7 * 86_400_000)));
  const [ate, setAte] = useState(hoje);
  const [h, setH] = useState<BoiaHistorico | null>(null);
  const [resp, setResp] = useState<{ chave: string; erro: string | null } | null>(null);

  const dias = (new Date(ate).getTime() - new Date(de).getTime()) / 86_400_000 + 1;
  const periodoInvalido = preset === "personalizado" && (dias < 1 || dias > MAX_DIAS);
  const chave = `${codigo}|${preset}|${de}|${ate}`;
  const carregando = !periodoInvalido && resp?.chave !== chave;
  const erro = resp?.chave === chave ? resp.erro : null;
  useEffect(() => {
    if (periodoInvalido) return;
    let c = false;
    const p =
      preset === "personalizado"
        ? { inicio: `${de}T00:00:00-03:00`, fim: `${ate}T23:59:59-03:00` }
        : { horas: Number(preset) };
    fetchBoiaHistorico(codigo, p)
      .then((r) => {
        if (c) return;
        setH(r);
        setResp({ chave, erro: null });
      })
      .catch((e) => !c && setResp({ chave, erro: e instanceof Error ? e.message : "erro" }));
    return () => {
      c = true;
    };
  }, [codigo, preset, de, ate, periodoInvalido, chave]);

  const cab = cabecalhoBoia(h);
  // só as variáveis com algum valor no período
  const variaveis = useMemo(() => VARIAVEIS_BOIA.filter((v) => (h?.serie ?? []).some((l) => l.dados[v.k] != null)), [h]);
  const graficos: { titulo: string; k: keyof BoiaDados; k2?: keyof BoiaDados; un: string; casas: number; fator?: number; cor: string; r1?: string; r2?: string; zero?: boolean }[] = [
    { titulo: "Altura da onda", k: "Hsig", k2: "Hmax", un: "m", casas: 2, cor: "#1d4ed8", r1: "significativa", r2: "máxima", zero: true },
    { titulo: "Período de pico", k: "Tp", k2: "Tp5", un: "s", casas: 1, cor: "#7c3aed", r1: "Tp", r2: "Tp5" },
    { titulo: "Direção da onda (de onde vem)", k: "Avg_Wv_Dir_N", un: "°", casas: 0, cor: "#0f766e" },
    { titulo: "Vento", k: "Avg_Wnd_Sp", k2: "Gust_Sp", un: "km/h", casas: 0, fator: 3.6, cor: "#0d9488", r1: "médio", r2: "rajada", zero: true },
    { titulo: "Direção do vento (de onde vem)", k: "Avg_Wnd_Dir_N", un: "°", casas: 0, cor: "#64748b" },
    { titulo: "Temperatura da água", k: "Avg_W_Tmp1", k2: "Avg_W_Tmp2", un: "°C", casas: 1, cor: "#ea580c", r1: "sensor 1", r2: "sensor 2" },
    { titulo: "Salinidade", k: "Avg_Sal", un: "PSU", casas: 1, cor: "#0891b2" },
    { titulo: "Temperatura do ar", k: "Avg_Air_Tmp", un: "°C", casas: 1, cor: "#dc2626" },
    { titulo: "Pressão", k: "Avg_Air_Press", un: "hPa", casas: 1, cor: "#4b5563" },
    { titulo: "Turbidez", k: "Avg_Turb", un: "NTU", casas: 1, cor: "#a16207" },
    { titulo: "Clorofila", k: "Avg_Chl", un: "µg/L", casas: 2, cor: "#15803d" },
  ];

  const exportar = () => {
    if (!h) return;
    downloadCsv(
      `boia-${codigo}-${isoDia(new Date(h.inicio))}-a-${isoDia(new Date(h.fim))}.csv`,
      ["Data/hora (Brasília)", "Data/hora (UTC)", ...variaveis.map((v) => `${v.rotulo} (${v.un === "km/h" ? "m/s" : v.un})`)],
      h.serie.map((l) => [fmtHoraBoia(l.instante), l.instante, ...variaveis.map((v) => (l.dados[v.k] ?? null) as number | null)]),
    );
  };

  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <Link href="/" className="text-sm text-sedec-600 hover:underline">
        ← Voltar ao painel
      </Link>
      <header className="mb-4 mt-2">
        <h1 className="text-xl font-bold text-gray-900">{cab.titulo}</h1>
        <p className="text-sm text-gray-600">{cab.subtitulo}</p>
        <div className="mt-1">{cab.extra}</div>
      </header>

      {h?.ultima && (
        <section className="mb-4 rounded-lg border border-gray-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-gray-800">Última medição · {fmtHoraBoia(h.ultima.instante)}</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 lg:grid-cols-6">
            {VARIAVEIS_BOIA.map((v) => {
              const x = valorBoia(h.ultima?.dados, v.k);
              return x ? (
                <div key={v.k}>
                  <dt className="text-[10px] uppercase tracking-wide text-gray-400">{v.rotulo}</dt>
                  <dd className="text-sm font-semibold text-gray-800">{x}</dd>
                </div>
              ) : null;
            })}
          </dl>
        </section>
      )}

      <BarraDeslizante className="mb-4" linha="gap-2">
        <SeletorPeriodo
          opcoes={[["24", "24 h"], ["72", "72 h"], ["168", "7 dias"], ["720", "30 dias"], ["personalizado", "Escolher datas"]]}
          valor={preset}
          onValor={setPreset}
        />
        {preset === "personalizado" && (
          <span className="flex items-center gap-1.5 text-xs text-gray-700">
            de <input type="date" value={de} max={ate} onChange={(e) => setDe(e.target.value)} className="rounded border border-gray-300 px-1.5 py-0.5" />
            até <input type="date" value={ate} max={hoje} onChange={(e) => setAte(e.target.value)} className="rounded border border-gray-300 px-1.5 py-0.5" />
            {periodoInvalido && <span className="text-red-600">Escolha de 1 a {MAX_DIAS} dias.</span>}
          </span>
        )}
        <button type="button" onClick={exportar} disabled={!h?.serie.length} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <Download size={14} /> Exportar CSV
        </button>
      </BarraDeslizante>
      {carregando && <p className="mb-2 text-xs text-gray-400">Carregando…</p>}
      {erro && <p className="mb-2 rounded bg-red-50 p-2 text-xs text-red-700">Não foi possível carregar: {erro}</p>}
      {h && h.serie.length === 0 && !carregando && <p className="mb-2 rounded bg-gray-50 p-2 text-xs text-gray-600">Sem medições gravadas neste período.</p>}

      {h && h.serie.length > 0 && (
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          {graficos
            .filter((g) => serieBoia(h, g.k).length > 1)
            .map((g) => (
              <section key={g.k} className="rounded-lg border border-gray-200 bg-white p-3">
                <h2 className="mb-1 text-sm font-semibold text-gray-800">
                  {g.titulo} ({g.un})
                </h2>
                <LinhaSerie
                  pontos={serieBoia(h, g.k, g.fator)}
                  pontos2={g.k2 && serieBoia(h, g.k2, g.fator).length > 1 ? serieBoia(h, g.k2, g.fator) : undefined}
                  unidade={g.un}
                  casas={g.casas}
                  cor={g.cor}
                  rotulo1={g.r1}
                  rotulo2={g.r2}
                  zeroNaBase={g.zero}
                  area={g.k === "Hsig"}
                />
              </section>
            ))}
        </div>
      )}

      {h && h.serie.length > 0 && (
        <section className="rounded-lg border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 px-3 py-2 text-sm font-semibold text-gray-800">
            Medições ({h.serie.length}) · mais recentes primeiro
          </h2>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-gray-50 text-left text-[10px] uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-2 py-1.5">Data/hora</th>
                  {variaveis.map((v) => (
                    <th key={v.k} className="whitespace-nowrap px-2 py-1.5 text-right">
                      {v.rotulo} ({v.un})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...h.serie].reverse().map((l) => (
                  <tr key={l.instante} className="border-t border-gray-100">
                    <td className="whitespace-nowrap px-2 py-1">{fmtHoraBoia(l.instante)}</td>
                    {variaveis.map((v) => {
                      const x = l.dados[v.k];
                      return (
                        <td key={v.k} className="px-2 py-1 text-right tabular-nums">
                          {x == null ? "—" : num((x as number) * (v.fator ?? 1), v.casas)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="mt-4 text-[11px] text-gray-500">
        Fonte: SiMCosta — Sistema de Monitoramento da Costa Brasileira (FURG), dado público. Valores gravados como a fonte publica; na tela, o vento é
        convertido de m/s para km/h (o CSV mantém m/s). Horários em Brasília. {h?.primeira_medicao && `Histórico no painel desde ${new Date(h.primeira_medicao).toLocaleDateString("pt-BR", { timeZone: TZ })}.`}
      </p>
    </div>
  );
}
