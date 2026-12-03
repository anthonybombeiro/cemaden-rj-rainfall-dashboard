"use client";

import { forwardRef, useImperativeHandle, useMemo, useState } from "react";

import ColumnResizer from "@/components/ColumnResizer";
import CompartilharChuva, { LinhaChuva } from "@/components/CompartilharChuva";
import { CampoClicavel, HistoricoIconLink, W_HISTORICO } from "@/components/EstacaoCellLinks";
import { TableExportHandle } from "@/components/tableExportHandle";
import {
  getChuva1hFaixa,
  getChuva24hNivel,
  getDelayStatus,
  normalizeMunicipioName,
  PrecipitacaoStation,
  SOURCE_COLORS,
  SOURCE_LABELS,
} from "@/lib/api";
import { downloadCsv } from "@/lib/csvExport";
import { horaCompleta, horaCurta, nomeRedec, TABELA, TD_NUM, TD_TXT, TD_UMA_LINHA, TH, TH_ORDENADA } from "@/lib/tabelaChuvaEstilo";
import { useColumnWidths } from "@/lib/useColumnWidths";
import SeloSuspensao, { LINHA_SUSPENSA } from "@/components/SeloSuspensao";
import { suspensasNoFim, useSuspensoes } from "@/lib/suspensoes";

function formatMm(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${(Math.round(value * 10) / 10).toFixed(1)}`;
}

/** Uma coluna por janela de acumulado, na ordem do Alerta Rio e do portal de sirenes do CEMADEN-RJ (pedido de
 * 23/09/2026). Nomes revistos em 02/12/2026: "5 min", "1 h"… com espaço; "168h" → "7 dias", "1 Mês" → "30 dias"
 * (janela corrida), "No Mês" → "Mês" (calendário) e "Pico" → "Pico 24 h". `key` = campo de `PrecipitacaoStation`. */
const JANELAS: { key: keyof PrecipitacaoStation; label: string; titulo: string }[] = [
  {
    key: "chuva_agora_mm",
    label: "Últ.",
    titulo:
      "Última leitura recebida, como a fonte reporta. NÃO é uma janela fixa: cada rede tem sua cadência (5 min a 1 h), " +
      "então serve para ver o que a estação relatou por último, não para comparar fontes diferentes.",
  },
  { key: "acumulado_5min_mm", label: "5 min", titulo: "Acumulado nos últimos 5 minutos" },
  { key: "acumulado_10min_mm", label: "10 min", titulo: "Acumulado nos últimos 10 minutos" },
  { key: "acumulado_15min_mm", label: "15 min", titulo: "Acumulado nos últimos 15 minutos" },
  { key: "acumulado_30min_mm", label: "30 min", titulo: "Acumulado nos últimos 30 minutos" },
  { key: "acumulado_1h_mm", label: "1 h", titulo: "Acumulado na última 1 hora (define a cor da linha e a ordem padrão da tabela)" },
  { key: "acumulado_2h_mm", label: "2 h", titulo: "Acumulado nas últimas 2 horas" },
  { key: "acumulado_3h_mm", label: "3 h", titulo: "Acumulado nas últimas 3 horas" },
  { key: "acumulado_4h_mm", label: "4 h", titulo: "Acumulado nas últimas 4 horas" },
  { key: "acumulado_6h_mm", label: "6 h", titulo: "Acumulado nas últimas 6 horas" },
  { key: "acumulado_12h_mm", label: "12 h", titulo: "Acumulado nas últimas 12 horas" },
  { key: "acumulado_24h_mm", label: "24 h", titulo: "Acumulado nas últimas 24 horas (a bolinha mostra o nível da chuva em 24 h)" },
  { key: "acumulado_36h_mm", label: "36 h", titulo: "Acumulado nas últimas 36 horas" },
  { key: "acumulado_48h_mm", label: "48 h", titulo: "Acumulado nas últimas 48 horas" },
  { key: "acumulado_72h_mm", label: "72 h", titulo: "Acumulado nas últimas 72 horas" },
  { key: "acumulado_96h_mm", label: "96 h", titulo: "Acumulado nas últimas 96 horas" },
  { key: "acumulado_168h_mm", label: "7 dias", titulo: "Acumulado nas últimas 168 horas (7 dias corridos)" },
  { key: "acumulado_1mes_mm", label: "30 dias", titulo: "Acumulado nos últimos 30 dias corridos (janela móvel)" },
  { key: "acumulado_hoje_mm", label: "Hoje", titulo: "Acumulado calendário: desde 00h (hora local) até agora" },
  { key: "acumulado_mes_mm", label: "Mês", titulo: "Acumulado calendário: desde o dia 1 do mês corrente até agora" },
  {
    key: "pico_mm",
    label: "Pico 24 h",
    titulo: 'Maior leitura individual (balde) nas últimas 24 h. Não é o "TX-15" do Alerta Rio, que é uma taxa em mm/h (acumulado de 15 min × 4)',
  },
];

/** Janelas oferecidas no Compartilhar (sem "Últ." e "Pico", que não são acumulados comparáveis) e as que já vêm marcadas. */
const JANELAS_COMPARTILHAR = JANELAS.filter((j) => j.key !== "chuva_agora_mm" && j.key !== "pico_mm");
const COLUNAS_PADRAO_COMPARTILHAR = ["acumulado_15min_mm", "acumulado_1h_mm", "acumulado_3h_mm", "acumulado_6h_mm", "acumulado_12h_mm", "acumulado_24h_mm", "acumulado_48h_mm", "acumulado_72h_mm", "acumulado_96h_mm"];

/** Colunas em destaque (negrito): 1 h é a que pinta a linha e ordena a tabela; 24 h traz a bolinha de nível. */
const DESTAQUE = new Set<string>(["acumulado_1h_mm", "acumulado_24h_mm"]);
const COLUNAS_TEXTO = new Set(["name", "municipality", "redec", "source", "updated"]);

// 02/12/2026: o Município saiu da coluna própria e virou a 2ª linha (menor) da célula Estação — no celular as três
// colunas de texto (Estação, REDEC, Município) ocupavam a tela inteira e nenhum número aparecia. REDEC, Fonte, Origem e
// "Atualizado" vêm depois dos números. Só a coluna Estação fica fixa rolando para o lado.
// Larguras padrão (px) por tamanho de tela, ajustáveis arrastando a borda do cabeçalho (lembradas no navegador).
// Notebook (1024–1535 px): Estação + as 21 janelas cabem em 1280 px sem rolar. Monitor largo (≥ 1536 px): fonte e colunas maiores.
const W_DESKTOP: Record<string, number> = { estacao: 170, janela: 52, fonte: 104, origem: 74, redec: 138, atualizado: 88 };
const W_LARGO: Record<string, number> = { estacao: 210, janela: 58, fonte: 110, origem: 80, redec: 140, atualizado: 100 };
const W_TABLET: Record<string, number> = { estacao: 150, janela: 47, fonte: 92, origem: 66, redec: 128, atualizado: 78 };
const W_MOBILE: Record<string, number> = { estacao: 116, janela: 41, fonte: 84, origem: 60, redec: 114, atualizado: 70 };

const PrecipitationTable = forwardRef<
  TableExportHandle,
  {
    stations: PrecipitacaoStation[];
    /** Município (normalizado) → REDEC — ver DataTable.tsx/page.tsx. */
    municipioRedecMap?: Record<string, string>;
    /** Abre o painel de histórico da estação IN-APP (sem navegar). Sem isto (página pública /chuva), sem histórico. */
    onOpenStation?: (id: number) => void;
  }
>(function PrecipitationTable({ stations, municipioRedecMap = {}, onOpenStation }, ref) {
  const { widths: w, setWidth, resetWidth, resetAll, colW } = useColumnWidths("larguras-precipitacao-v2", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
  // Ordem padrão (02/12/2026): MAIOR chuva em 1 h primeiro — é a mesma coluna que pinta a linha. Antes era 15 min.
  // O usuário troca clicando em outro cabeçalho; ao recarregar volta para 1 h.
  const [sortKey, setSortKey] = useState<string>("acumulado_1h_mm");
  const [sortAsc, setSortAsc] = useState(false);
  const redecOf = (municipality: string) => municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";
  const { suspensaoDe } = useSuspensoes();

  const sorted = useMemo(() => {
    const copy = [...stations];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name);
      else if (sortKey === "municipality") cmp = a.municipality.localeCompare(b.municipality);
      else if (sortKey === "redec") cmp = redecOf(a.municipality).localeCompare(redecOf(b.municipality));
      else if (sortKey === "source") cmp = a.source.localeCompare(b.source);
      else if (sortKey === "updated") cmp = (a.updated_at ?? "").localeCompare(b.updated_at ?? "");
      else {
        // Coluna numérica: quem não tem valor para essa janela vai sempre para o fim, em qualquer direção.
        const va = a[sortKey as keyof PrecipitacaoStation] as number | null;
        const vb = b[sortKey as keyof PrecipitacaoStation] as number | null;
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        cmp = va - vb;
      }
      return sortAsc ? cmp : -cmp;
    });
    // Estação com chuva suspensa (dado espúrio) vai para o fim, em qualquer ordem
    return suspensasNoFim(copy, (x) => !!suspensaoDe(x.id, "chuva"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations, sortKey, sortAsc, municipioRedecMap, suspensaoDe]);

  const toggleSort = (key: string) => {
    if (key === sortKey) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      // Texto começa A→Z; número começa do maior para o menor (quem está chovendo mais primeiro).
      setSortAsc(COLUNAS_TEXTO.has(key));
    }
  };

  const arrow = (key: string) => (key === sortKey ? (sortAsc ? " ▲" : " ▼") : "");
  const thOrd = (key: string) => (key === sortKey ? TH_ORDENADA : "");
  // `coluna` (opcional): ajusta só aquela coluna do grupo `k` (ex.: uma janela de chuva), não o grupo inteiro.
  const resizer = (k: string, coluna?: string) => {
    const chave = coluna ? `${k}:${coluna}` : k;
    return <ColumnResizer width={coluna ? colW(k, coluna) : w[k]} onChange={(px) => setWidth(chave, px)} onReset={() => resetWidth(chave)} />;
  };

  const exportar = () => {
    const headers = ["REDEC", "Município", "Estação", ...JANELAS.map((j) => `${j.label} (mm)`), "Origem do valor", "Qualificação", "Fonte", "Atualizado em"];
    const rows = sorted.map((s) => [
      redecOf(s.municipality),
      s.municipality || "",
      s.name,
      ...JANELAS.map((j) => (s[j.key] as number | null) ?? ""),
      (s.campos_oficiais?.length ?? 0) > 0 ? "Oficial da fonte" : "Calculado (soma das leituras)",
      s.qualidade ? `${s.qualidade}: ${s.qualidade_motivo ?? ""}` : "",
      SOURCE_LABELS[s.source] ?? s.source,
      horaCompleta(s.updated_at),
    ]);
    downloadCsv(`cemaden-rj-precipitacao-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  // O botão "Exportar CSV" vive na barra de filtros (FilterToggleBar/Dashboard); aqui só expomos a ação.
  // Compartilhar (03/12/2026): imagem/texto da chuva, com as mesmas janelas da tabela; suspensas nunca entram.
  const [compartilhando, setCompartilhando] = useState(false);
  const linhasChuva = (): LinhaChuva[] =>
    stations
      .filter((s) => !suspensaoDe(s.id, "chuva"))
      .map((s) => ({
        id: s.id,
        nome: s.name,
        municipio: s.municipality,
        redec: redecOf(s.municipality).toUpperCase(),
        hora: s.updated_at,
        atrasada: getDelayStatus(s.updated_at, s.source).atrasado,
        chuva1h: s.acumulado_1h_mm,
        fonte: SOURCE_LABELS[s.source] ?? s.source,
        v: Object.fromEntries(JANELAS_COMPARTILHAR.map((j) => [j.key, s[j.key] as number | null])),
      }));

  useImperativeHandle(ref, () => ({ exportar, compartilhar: () => setCompartilhando(true) }));

  const larguraTotal = w.estacao + JANELAS.reduce((soma, j) => soma + colW("janela", j.key), 0) + w.fonte + w.origem + w.redec + w.atualizado + W_HISTORICO;

  return (
    <div className="h-full w-full overflow-auto bg-white">
      {compartilhando && (
        <CompartilharChuva
          chave="precipitacao"
          titulo="todas as fontes"
          fonteTexto="Fonte: CEMADEN-RJ - SEDEC (CEMADEN, INEA, Alerta Rio, INMET e demais redes) · hora de Brasília"
          colunas={JANELAS_COMPARTILHAR.map((j) => ({ key: j.key, label: j.label }))}
          colunasPadrao={COLUNAS_PADRAO_COMPARTILHAR}
          ordemPadrao="acumulado_1h_mm"
          linhas={linhasChuva()}
          comFonte
          onClose={() => setCompartilhando(false)}
        />
      )}
      <table className={TABELA} style={{ tableLayout: "fixed", width: larguraTotal }}>
        <colgroup>
          <col style={{ width: w.estacao }} />
          {JANELAS.map((j) => (
            <col key={j.key} style={{ width: colW("janela", j.key) }} />
          ))}
          <col style={{ width: w.fonte }} />
          <col style={{ width: w.redec }} />
          <col style={{ width: w.atualizado }} />
          <col style={{ width: w.origem }} />
          <col style={{ width: W_HISTORICO }} />
        </colgroup>
        <thead className="text-left">
          <tr>
            <th className={`${TH} left-0 z-30 px-1.5 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)] sm:px-2`} style={{ left: 0 }}>
              <span onClick={() => toggleSort("name")} className={sortKey === "name" ? "text-blue-900" : ""} title="Ordenar por estação">
                Estação{arrow("name")}
              </span>
              <span
                onClick={() => toggleSort("municipality")}
                className={`block text-[10px] font-normal sm:text-[11px] ${sortKey === "municipality" ? "text-blue-900" : "text-gray-500"}`}
                title="Ordenar por município"
              >
                Município{arrow("municipality")}
              </span>
              {resizer("estacao")}
            </th>
            {JANELAS.map((j) => (
              <th
                key={j.key}
                className={`${TH} px-1 text-right ${thOrd(j.key)} ${DESTAQUE.has(j.key) ? "font-bold text-gray-900" : ""}`}
                onClick={() => toggleSort(j.key)}
                title={j.titulo}
              >
                {j.label}
                {arrow(j.key)}
                {resizer("janela", j.key)}
              </th>
            ))}
            <th className={`${TH} px-1.5 ${thOrd("source")}`} onClick={() => toggleSort("source")}>
              Fonte{arrow("source")}
              {resizer("fonte")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("redec")}`} onClick={() => toggleSort("redec")}>
              REDEC{arrow("redec")}
              {resizer("redec")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("updated")}`} onClick={() => toggleSort("updated")} title="Data e hora da última leitura (hora de Brasília)">
              Atualizado{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th
              className={`${TH} cursor-default px-1.5`}
              title="De onde vem o valor: OFICIAL da fonte (a própria fonte informa os acumulados) ou CALCULADO (soma das leituras que gravamos). Nas linhas oficiais, os números sublinhados são os oficiais."
            >
              Origem
              {resizer("origem")}
            </th>
            <th className={`${TH} cursor-default px-1 text-center`} title="Abrir o histórico em nova aba">
              Hist.
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => {
            const atraso = getDelayStatus(s.updated_at, s.source);
            // Nível de chuva em 24 h; se a fonte só tem "hoje" (total corrido do dia), usa esse como aproximação.
            const nivel = getChuva24hNivel(s.acumulado_24h_mm ?? s.acumulado_hoje_mm);
            // Fundo da linha pela chuva na última 1 h (legenda do portal de sirenes do CEMADEN-RJ, ver getChuva1hFaixa).
            const susp = suspensaoDe(s.id, "chuva");
            const faixa1h = susp ? null : getChuva1hFaixa(s.acumulado_1h_mm, atraso.atrasado);
            const bg = susp ? LINHA_SUSPENSA.backgroundColor : (faixa1h?.bg ?? "#ffffff");
            const cor = susp ? LINHA_SUSPENSA.color : faixa1h?.text;
            const mostraMunicipio = s.municipality && normalizeMunicipioName(s.municipality) !== normalizeMunicipioName(s.name);
            return (
              <tr key={`${s.source}-${s.id}`} title={faixa1h?.label}>
                <td
                  className={`${TD_TXT} sticky z-10 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ left: 0, backgroundColor: bg, color: cor ?? "#111827" }}
                  title={`${s.name}${s.municipality ? ` — ${s.municipality}` : ""}`}
                >
                  <CampoClicavel
                    id={s.id}
                    valor={s.name}
                    onOpenStation={onOpenStation}
                    className="text-left font-semibold underline-offset-2 hover:underline"
                    title="Ver histórico desta estação"
                  />
                  {mostraMunicipio && (
                    <span className="block text-[10px] font-normal opacity-75 sm:text-[11px]">{s.municipality}</span>
                  )}
                  {susp && <SeloSuspensao s={susp} compacto />}
                </td>
                {JANELAS.map((j) => {
                  const oficial = s.campos_oficiais?.includes(j.key as string);
                  return (
                    <td
                      key={j.key}
                      className={`${TD_NUM} ${DESTAQUE.has(j.key) ? "font-bold" : ""} ${oficial && !susp ? "underline decoration-dotted decoration-1 underline-offset-2" : ""} ${susp ? "line-through" : ""}`}
                      style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                      title={oficial ? "Valor OFICIAL informado pela fonte" : undefined}
                    >
                      {j.key === "acumulado_24h_mm" && nivel ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: nivel.color }} title={nivel.label} />
                          {formatMm(s[j.key] as number | null)}
                        </span>
                      ) : (
                        formatMm(s[j.key] as number | null)
                      )}
                    </td>
                  );
                })}
                <td className={`${TD_UMA_LINHA} font-semibold`} style={{ backgroundColor: bg, color: cor ?? (SOURCE_COLORS[s.source] ?? "#374151") }} title={SOURCE_LABELS[s.source] ?? s.source}>
                  <CampoClicavel id={s.id} valor={SOURCE_LABELS[s.source] ?? s.source} onOpenStation={onOpenStation} />
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={redecOf(s.municipality)}>
                  {nomeRedec(redecOf(s.municipality))}
                </td>
                <td className={`${TD_TXT} whitespace-nowrap tabular-nums`} style={{ backgroundColor: bg, color: cor ?? atraso.color }} title={`${horaCompleta(s.updated_at)} — ${atraso.label}`}>
                  {horaCurta(s.updated_at)}
                </td>
                <td
                  className={`${TD_UMA_LINHA} text-[10px] sm:text-[11px]`}
                  style={{ backgroundColor: bg, color: cor ?? "#4b5563" }}
                  title={
                    (s.campos_oficiais?.length ?? 0) > 0
                      ? `Oficial da fonte: ${s.campos_oficiais!.map((c) => c.replace("acumulado_", "").replace("_mm", "")).join(", ")}. Os demais são a soma das leituras.`
                      : "Calculado: soma das leituras que gravamos (esta fonte não informa acumulados prontos, ou o retrato oficial está desatualizado)."
                  }
                >
                  {(s.campos_oficiais?.length ?? 0) > 0 ? "Oficial" : "Calculado"}
                  {s.qualidade && (
                    <span className={`ml-1 font-semibold ${s.qualidade === "invalido" ? "text-red-700" : "text-amber-700"}`} title={s.qualidade_motivo || s.qualidade}>
                      {s.qualidade === "invalido" ? "✖" : "⚠"}
                    </span>
                  )}
                </td>
                <td className="px-1 py-0.5 text-center align-middle" style={{ backgroundColor: bg }}>
                  {onOpenStation && <HistoricoIconLink id={s.id} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sorted.length === 0 && <div className="p-6 text-center text-sm text-gray-400">Nenhuma estação pluviométrica encontrada.</div>}
      {/* Legenda e notas no FIM da tabela (pedido de 23/09/2026): em tela pequena não ocupam espaço antes dos dados. */}
      <div className="sticky left-0 flex w-full max-w-[100vw] flex-wrap items-center gap-2 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
        <span>Fundo da linha pela chuva em 1 h:</span>
        {[
          { bg: "#BEBEBE", label: "Atrasada" },
          { bg: "#63B8FF", label: "Fraca" },
          { bg: "#FFFF66", label: "Moderada" },
          { bg: "#FFA600", label: "Forte" },
          { bg: "#CC0000", label: "Muito forte" },
        ].map((f) => (
          <span key={f.label} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: f.bg }} />
            {f.label}
          </span>
        ))}
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-amber-700 sm:text-xs">
        ⏱ <b>DCM/Wunderground</b>: atualização limitada a uma vez a cada <b>2 horas</b> (cota diária da API); a hora da leitura aparece na própria linha.
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-500 sm:text-xs">
        Ordem padrão: <b>maior chuva em 1 h</b> primeiro (clique em qualquer cabeçalho para ordenar por outra coluna).
        &ldquo;7 dias&rdquo; e &ldquo;30 dias&rdquo; são janelas CORRIDAS; &ldquo;Hoje&rdquo; (desde 00h) e &ldquo;Mês&rdquo; (desde o dia 1) são
        acumulados de CALENDÁRIO. &ldquo;Últ.&rdquo; é a leitura mais recente tal como a fonte reporta (5 min a 1 h, conforme a
        rede). <b>&ldquo;—&rdquo; = sem leitura dentro da janela</b> (não significa 0,0 mm). Números <u>sublinhados</u> são o valor
        OFICIAL da fonte (coluna Origem); os demais são a soma das leituras gravadas, ajustada para uma janela maior nunca ser
        menor que uma menor. ⚠ suspeito / ✖ inválido = qualificação automática nas últimas 24 h. A coluna Estação fica fixa
        ao rolar para o lado.
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-400 sm:text-xs">
        Arraste a borda direita de um cabeçalho para ajustar a largura da coluna (duplo clique restaura).{" "}
        <button type="button" onClick={resetAll} className="underline hover:text-gray-600">
          Restaurar larguras
        </button>
      </div>
    </div>
  );
});

export default PrecipitationTable;
