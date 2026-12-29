"use client";

import { useMemo, useState } from "react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import ShareModal from "@/components/ShareModal";
import { COTA_ESTILOS, CotaClasse, REDECS, RioEstacao, RiosMonitoramento } from "@/lib/api";
import { ALTURA_POR_PROPORCAO, horaNoFuturo, Proporcao, ShareData } from "@/lib/shareExport";

// Compartilhar o "Monitoramento dos rios" como imagem/texto (29/11/2026): mesmo cartão das demais artes (cabeçalho azul, logos, rodapé), com
// escolha prévia do que vai na imagem — REDECs, só em alerta ou acima, rios e estações (combos de múltipla escolha) e nível ou vazão.
// 05/12/2026 (erro apontado pelo usuário: a imagem trazia estações que não estavam na tela): o Compartilhar abre com EXATAMENTE os filtros da
// tela e usa a mesma regra dela (`filtrarRios`, por estação). Nenhuma escolha fica guardada de uma vez para outra.

const TZ = "America/Sao_Paulo";
const ACIMA_DO_ALERTA: (CotaClasse | null)[] = ["alerta", "transbordo", "extrema"];
const HORAS_COLUNAS = [1, 2, 3, 6, 12]; // colunas de "h atrás" na imagem (a tela mostra todas)
const ORCAMENTO_LINHAS: Record<Proporcao, number> = { "3:4": 55, "1:1": 38, "4:3": 26 }; // linhas que ainda cabem legíveis

const fmtM = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2).replace(".", ","));
const fmtQ = (v: number | null | undefined) => (v == null ? "—" : v >= 100 ? v.toFixed(0) : v.toFixed(1).replace(".", ","));
const nomeRegiao = (r: string) => r.charAt(0) + r.slice(1).toLowerCase().replace(/ (i{1,2})$/, (_, x: string) => ` ${x.toUpperCase()}`);
const rotuloRedec = (n: number | null, regiao: string) => (n == null ? "Sem REDEC" : `REDEC ${n} — ${nomeRegiao(regiao)}`);
export const temVazao = (e: RioEstacao) => e.vazao_atual != null || e.vazao_serie.some((s) => s.v != null);
const emAlerta = (e: RioEstacao) => ACIMA_DO_ALERTA.includes(e.atual_classe) || e.serie.some((s) => ACIMA_DO_ALERTA.includes(s.c));
const sinal = (n: number | null) => (n != null && n > 0 ? "+" : "");

export const OPCOES_TENDENCIA = [
  { value: "subindo", label: "▲ Subindo" },
  { value: "descendo", label: "▼ Descendo" },
  { value: "estavel", label: "▬ Estável" },
];

type Escolha = { redecs: string[]; tendencias: string[]; somenteAlerta: boolean; vazao: boolean; rios: string[]; estacoes: string[] };

/** Regra única de filtro da tabela e do Compartilhar. Vazio = todos. "Em alerta ou acima" vale para cada ESTAÇÃO (nível atual ou na janela). */
export function filtrarRios(estacoes: RioEstacao[], f: Pick<Escolha, "redecs" | "tendencias" | "somenteAlerta" | "vazao">): RioEstacao[] {
  return estacoes.filter(
    (e) =>
      (f.redecs.length === 0 || f.redecs.includes(String(e.redec))) &&
      (!f.vazao || temVazao(e)) &&
      (f.tendencias.length === 0 || f.tendencias.includes((f.vazao ? e.vazao_tendencia : e.tendencia) ?? "")) &&
      (!f.somenteAlerta || emAlerta(e)),
  );
}

const nomesDosRios = (estacoes: RioEstacao[]) => [...new Set(estacoes.map((e) => e.rio))].sort((a, b) => a.localeCompare(b, "pt-BR"));

export default function CompartilharRios({
  dados,
  redecsNaTela,
  somenteAlertaNaTela,
  tendenciasNaTela = [],
  vazaoNaTela,
  onClose,
}: {
  dados: RiosMonitoramento;
  redecsNaTela: string[];
  somenteAlertaNaTela: boolean;
  tendenciasNaTela?: string[];
  vazaoNaTela: boolean;
  onClose: () => void;
}) {
  const [escolha, setEscolha] = useState<Escolha>(() => ({
    redecs: redecsNaTela,
    somenteAlerta: somenteAlertaNaTela,
    tendencias: tendenciasNaTela,
    vazao: vazaoNaTela,
    rios: [],
    estacoes: [],
  }));
  const mudar = (p: Partial<Escolha>) => setEscolha((e) => ({ ...e, ...p }));

  // Funil de escolhas: filtros (os mesmos da tela) → rios → estações. Vazio em qualquer nível = todos.
  const { opcoesRios, opcoesEstacoes, riosDeFora, finais } = useMemo(() => {
    const filtradas = filtrarRios(dados.estacoes, escolha);
    const opcoesRios = nomesDosRios(filtradas);
    // rios das REDECs escolhidas que os filtros de alerta/tendência deixaram sem nenhuma estação (avisados na tela)
    const semFiltro = filtrarRios(dados.estacoes, { ...escolha, somenteAlerta: false, tendencias: [] });
    const riosDeFora = nomesDosRios(semFiltro).filter((r) => !opcoesRios.includes(r));
    const rios = escolha.rios.filter((r) => opcoesRios.includes(r));
    const porRio = rios.length ? filtradas.filter((e) => rios.includes(e.rio)) : filtradas;
    const ids = escolha.estacoes.filter((id) => porRio.some((e) => String(e.id) === id));
    const finais = ids.length ? porRio.filter((e) => ids.includes(String(e.id))) : porRio;
    return { opcoesRios, opcoesEstacoes: porRio, riosDeFora, finais };
  }, [dados, escolha]);

  const grupos = useMemo(() => {
    const porRedec = new Map<string, { titulo: string; rios: Map<string, RioEstacao[]> }>();
    for (const e of finais) {
      const k = String(e.redec ?? "x");
      if (!porRedec.has(k)) porRedec.set(k, { titulo: rotuloRedec(e.redec, e.regiao), rios: new Map() });
      const g = porRedec.get(k)!;
      g.rios.set(e.rio, [...(g.rios.get(e.rio) ?? []), e]);
    }
    return [...porRedec.values()];
  }, [finais]);

  const linhasTotal = finais.length + grupos.length; // estações + faixas de REDEC
  const ultimaLeitura = finais.reduce<number>((m, e) => {
    const iso = escolha.vazao ? e.vazao_atual_em : e.atual_em;
    const t = horaNoFuturo(iso) ? NaN : Date.parse(iso ?? "");
    return Number.isFinite(t) && t > m ? t : m;
  }, 0);
  const dataHora = new Date(ultimaLeitura || Date.parse(dados.gerado_em)).toLocaleString("pt-BR", { timeZone: TZ });
  const grandeza = escolha.vazao ? "vazão (m³/s)" : "nível (m)";

  const texto = useMemo(() => {
    const L: string[] = [`*Monitoramento dos rios — ${grandeza}*`, `Dados de: ${dataHora}`, ""];
    for (const g of grupos) {
      L.push(`*${g.titulo}*`);
      for (const [rio, ests] of g.rios) {
        L.push(`_${rio}_`);
        for (const e of ests) {
          const t = escolha.vazao ? e.vazao_tendencia : e.tendencia;
          const d = escolha.vazao ? e.vazao_variacao : e.variacao_cm;
          const h = escolha.vazao ? e.vazao_tendencia_h : e.tendencia_h;
          const seta = t === "subindo" ? "▲" : t === "descendo" ? "▼" : t === "estavel" ? "▬" : "";
          const valor = escolha.vazao ? `${fmtQ(e.vazao_atual)} m³/s` : `${fmtM(e.atual_m)} m`;
          const variacao = t && d != null ? ` ${seta} ${sinal(d)}${String(d).replace(".", ",")} ${escolha.vazao ? "m³/s" : "cm"} em ${h} h` : "";
          const classe = !escolha.vazao && e.atual_classe && e.atual_classe !== "normal" && e.atual_classe !== "sem_cota" ? ` ⚠ ${COTA_ESTILOS[e.atual_classe].label}` : "";
          L.push(`• ${e.name} (${e.municipality}): ${valor}${variacao}${classe}`);
        }
      }
      L.push("");
    }
    return L.join("\n").trim();
  }, [grupos, grandeza, dataHora, escolha.vazao]);

  const corpo = (p: Proporcao) => {
    const area = ALTURA_POR_PROPORCAO[p] - 160; // cabeçalho, rodapé, margens e legenda
    const linhaH = Math.max(11, Math.min(26, Math.floor(area / (linhasTotal + 1))));
    const fonte = Math.max(8, Math.min(12.5, Math.round(linhaH * 0.52 * 10) / 10));
    const ks = HORAS_COLUNAS.filter((k) => k <= (dados.horas.length || 12));
    const celula = "border border-gray-300 px-0.5 text-center tabular-nums whitespace-nowrap overflow-hidden";
    const cel = (v: number | null, c: CotaClasse | null, negrito = false) => {
      const destaque = !escolha.vazao && c && c !== "normal" && c !== "sem_cota" ? COTA_ESTILOS[c] : null;
      return { className: `${celula} ${negrito ? "font-bold" : ""} ${v == null ? "text-gray-300" : "text-gray-900"}`, style: destaque ? { backgroundColor: destaque.bg, color: destaque.text } : undefined, txt: escolha.vazao ? fmtQ(v) : fmtM(v) };
    };
    return (
      <div className="flex h-full flex-col" style={{ fontSize: fonte }}>
        <div className="min-h-0 flex-1 overflow-hidden">
          <table className="w-full border-collapse" style={{ tableLayout: "fixed" }}>
            <colgroup>
              <col style={{ width: "12%" }} />
              <col style={{ width: "38%" }} />
              <col style={{ width: "6%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "8%" }} />
              {ks.map((k) => <col key={k} style={{ width: `${28 / ks.length}%` }} />)}
            </colgroup>
            <thead>
              <tr className="bg-blue-200 text-gray-800" style={{ height: linhaH }}>
                <th className="border border-gray-300">Rio</th>
                <th className="border border-gray-300 text-left">Estação</th>
                <th className="border border-gray-300 bg-yellow-100 text-red-700">{escolha.vazao ? "—" : "Transb."}</th>
                <th className="border border-gray-300">Tend.</th>
                <th className="border border-gray-300 leading-tight">Atual<br />({escolha.vazao ? "m³/s" : "m"})</th>
                {ks.map((k) => <th key={k} className="border border-gray-300">{k}h</th>)}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <GrupoRedec key={g.titulo} titulo={g.titulo} colunas={5 + ks.length} linhaH={linhaH}>
                  {[...g.rios.entries()].flatMap(([rio, ests]) =>
                    ests.map((e, i) => {
                      const t = escolha.vazao ? e.vazao_tendencia : e.tendencia;
                      const d = escolha.vazao ? e.vazao_variacao : e.variacao_cm;
                      const seta = t === "subindo" ? "▲" : t === "descendo" ? "▼" : t === "estavel" ? "▬" : "—";
                      const corSeta = t === "subindo" ? "text-red-600" : t === "descendo" ? "text-emerald-600" : "text-gray-500";
                      const atual = cel(escolha.vazao ? e.vazao_atual : e.atual_m, e.atual_classe, true);
                      return (
                        <tr key={e.id} style={{ height: linhaH }}>
                          {i === 0 && (
                            <td rowSpan={ests.length} className="border border-gray-300 bg-indigo-50 px-0.5 text-center font-bold leading-tight text-gray-800">{rio}</td>
                          )}
                          <td className="truncate border border-gray-300 px-1 font-semibold text-gray-900 whitespace-nowrap">{e.municipality} <span className="font-normal text-gray-500">— {e.name}</span></td>
                          <td className="border border-gray-300 bg-yellow-50 text-center font-bold tabular-nums text-red-700">{!escolha.vazao && e.transbordo_m != null ? fmtM(e.transbordo_m) : "—"}</td>
                          <td className={`border border-gray-300 text-center font-bold whitespace-nowrap ${corSeta}`}>{seta}{t && d != null ? <span className="ml-0.5 text-[0.8em]">{sinal(d)}{d}</span> : null}</td>
                          <td className={atual.className} style={atual.style}>{atual.txt}</td>
                          {ks.map((k) => {
                            const s = escolha.vazao ? e.vazao_serie[k - 1] : e.serie[k - 1];
                            const c = cel(s?.v ?? null, !escolha.vazao ? ((s as RioEstacao["serie"][number])?.c ?? null) : null);
                            return <td key={k} className={c.className} style={c.style}>{c.txt}</td>;
                          })}
                        </tr>
                      );
                    }),
                  )}
                </GrupoRedec>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 pt-1.5 text-[10px] text-gray-600">
          {!escolha.vazao && (["atencao", "alerta", "transbordo", "extrema"] as const).map((c) => (
            <span key={c} className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/10" style={{ backgroundColor: COTA_ESTILOS[c].bg }} />
              {COTA_ESTILOS[c].label.replace("Cota de ", "").replace("Cota ", "")}
            </span>
          ))}
          <span className="font-semibold text-gray-700">{escolha.vazao ? "Vazão em m³/s" : "Nível em metros (m)"} · Tend. = variação {escolha.vazao ? "em m³/s" : "em cm"}</span>
          <span><span className="font-bold text-red-600">▲</span> sobe · <span className="font-bold text-emerald-600">▼</span> desce · <span className="font-bold text-gray-500">▬</span> estável (atual × 3 h antes) · colunas = horas atrás</span>
        </div>
      </div>
    );
  };

  const dadosShare: ShareData = {
    titulo: "CEMADEN-RJ - Monitoramento dos rios",
    dataHora,
    cabecalho: [`Monitoramento dos rios — ${escolha.vazao ? "Vazão (m³/s)" : "Nível (m)"}`, `Dados de: ${dataHora}`],
    colunas: [],
    linhas: [],
    fonteTexto: "Fonte: CEMADEN-RJ - SEDEC (INEA e ANA) · hora de Brasília",
    telegram: { tipo: "rios" },
    nomeArquivo: `cemaden-rj-rios-${escolha.vazao ? "vazao" : "nivel"}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
    proporcoes: ["3:4", "1:1", "4:3"],
    semRolagem: true,
    textoComImagem: true,
    corpoPor: corpo,
    textoPronto: texto || "Nenhuma estação para este filtro.",
    topo: (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <MultiSelectFilter
            inline
            label="REDEC"
            options={REDECS.map((nome, i) => ({ value: String(i + 1), label: `${i + 1} — ${nomeRegiao(nome)}` }))}
            selected={escolha.redecs}
            onChange={(redecs) => mudar({ redecs })}
          />
          <MultiSelectFilter inline label="Rios" options={opcoesRios.map((r) => ({ value: r, label: r }))} selected={escolha.rios.filter((r) => opcoesRios.includes(r))} onChange={(rios) => mudar({ rios })} />
          <MultiSelectFilter
            inline
            label="Estações"
            options={opcoesEstacoes.map((e) => ({ value: String(e.id), label: `${e.name} (${e.municipality})` }))}
            selected={escolha.estacoes.filter((id) => opcoesEstacoes.some((e) => String(e.id) === id))}
            onChange={(estacoes) => mudar({ estacoes })}
          />
        </div>
        {riosDeFora.length > 0 && (
          <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">
            Os filtros marcados deixam {riosDeFora.length === 1 ? "1 rio" : `${riosDeFora.length} rios`} de fora: {riosDeFora.length > 6 ? `${riosDeFora.slice(0, 6).join(", ")}…` : riosDeFora.join(", ")}.{" "}
            <button type="button" onClick={() => mudar({ somenteAlerta: false, tendencias: [] })} className="font-semibold underline">mostrar todos os rios</button>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <MultiSelectFilter inline label="Tendência" options={OPCOES_TENDENCIA} selected={escolha.tendencias} onChange={(tendencias) => mudar({ tendencias })} />
          <label className="flex items-center gap-1 text-gray-700">
            <input type="checkbox" checked={escolha.somenteAlerta} onChange={(ev) => mudar({ somenteAlerta: ev.target.checked })} />
            só estações em alerta ou acima
          </label>
          <div className="flex items-center gap-1" role="group" aria-label="Grandeza">
            {([[false, "Nível (m)"], [true, "Vazão (m³/s)"]] as const).map(([v, rot]) => (
              <button key={rot} type="button" onClick={() => mudar({ vazao: v })} className={`rounded-full px-2.5 py-0.5 font-semibold ${escolha.vazao === v ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
                {rot}
              </button>
            ))}
          </div>
          <span className={linhasTotal > ORCAMENTO_LINHAS["3:4"] ? "font-semibold text-red-600" : "text-gray-500"}>
            {finais.length} estações ({linhasTotal} linhas) · cabem legíveis: 3:4 ≈ {ORCAMENTO_LINHAS["3:4"]}, 1:1 ≈ {ORCAMENTO_LINHAS["1:1"]}, 4:3 ≈ {ORCAMENTO_LINHAS["4:3"]}
          </span>
          <button type="button" onClick={() => mudar({ redecs: [], rios: [], estacoes: [], tendencias: [], somenteAlerta: false })} className="text-sedec-600 underline">limpar escolhas</button>
        </div>
      </div>
    ),
  };

  return <ShareModal data={dadosShare} onClose={onClose} />;
}

function GrupoRedec({ titulo, colunas, linhaH, children }: { titulo: string; colunas: number; linhaH: number; children: React.ReactNode }) {
  return (
    <>
      <tr style={{ height: linhaH }}>
        <td colSpan={colunas} className="border border-gray-300 bg-slate-700 px-1.5 text-left font-bold uppercase tracking-wide text-white">{titulo}</td>
      </tr>
      {children}
    </>
  );
}
