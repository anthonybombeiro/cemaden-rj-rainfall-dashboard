"use client";

import { forwardRef, useImperativeHandle, useMemo, useState } from "react";

import ColumnResizer from "@/components/ColumnResizer";
import { CampoClicavel, HistoricoIconLink, W_HISTORICO } from "@/components/EstacaoCellLinks";
import { TableExportHandle } from "@/components/tableExportHandle";
import {
  getDelayStatus,
  normalizeMunicipioName,
  READING_TYPE_LABELS,
  SOURCE_COLORS,
  SOURCE_LABELS,
  STATION_TYPE_LABELS,
  Station,
} from "@/lib/api";
import { downloadCsv } from "@/lib/csvExport";
import { horaCompleta, horaCurta, nomeRedec, TABELA, TD_NUM, TD_TXT, TD_UMA_LINHA, TH, TH_ORDENADA } from "@/lib/tabelaChuvaEstilo";
import { useColumnWidths } from "@/lib/useColumnWidths";
import SeloSuspensao, { LINHA_SUSPENSA } from "@/components/SeloSuspensao";
import { suspensasNoFim, useSuspensoes, VARIAVEL_DO_TIPO, VariavelSuspensao } from "@/lib/suspensoes";
import { corDaFaixa, FaixaCor, FAIXAS_TEMP, FAIXAS_UMID, FAIXAS_UV, HORAS_ATRASO_CLIMA } from "@/lib/climaFaixas";
import { FAIXA_ATRASADA, FAIXAS_RAJADA } from "@/lib/ventoFaixas";

// Exportado pra /estacao (página de histórico por estação) montar as abas
// de tipo de leitura na mesma ordem da tabela.
// Chaves "x:..." são colunas CALCULADAS (máx./mín. das últimas 24h, vindas de
// `Station.extremos_24h`), não tipos de leitura.
export const COLUMN_ORDER = [
  "chuva_mm",
  "nivel_m",
  "temperatura_c",
  "x:temp_max",
  "x:temp_min",
  "umidade_pct",
  "x:umid_max",
  "x:umid_min",
  "pressao_hpa",
  "pressao_nm_hpa",
  "ponto_orvalho_c",
  "sensacao_termica_c",
  "vento_ms",
  "vento_rajada_ms",
  "vento_dir_graus",
  "radiacao_wm2",
  "uv_indice",
  "mare_m",
];

/** Valor de uma coluna pra uma estação: última leitura do tipo, ou extremo de 24h. */
/** Variável de suspensão de uma coluna (extremos de 24 h incluídos). */
function variavelDaColuna(c: string): VariavelSuspensao | undefined {
  if (c.startsWith("x:temp")) return "temperatura";
  if (c.startsWith("x:umid")) return "umidade";
  return VARIAVEL_DO_TIPO[c];
}
const VARIAVEIS_METEO: VariavelSuspensao[] = ["temperatura", "umidade", "vento", "pressao", "outras"];

function valorColuna(s: Station, key: string): number | null {
  if (key.startsWith("x:")) {
    const campo = key.slice(2) as "temp_max" | "temp_min" | "umid_max" | "umid_min";
    return s.extremos_24h?.[campo] ?? null;
  }
  return s.latest_readings.find((r) => r.reading_type === key)?.value ?? null;
}

/** Tipos de leitura que aparecem na tabela de Dados Meteorológicos — chuva
 * fica de fora porque tem tela própria (com acumulados), ver PrecipitationTable. */
export const METEOROLOGICAL_READING_TYPES = [
  "temperatura_c",
  "umidade_pct",
  "pressao_hpa",
  "pressao_nm_hpa",
  "ponto_orvalho_c",
  "sensacao_termica_c",
  "radiacao_wm2",
  "uv_indice",
  "vento_ms",
  "vento_rajada_ms",
  "vento_dir_graus",
  // 02/12/2026: nível do rio e maré saíram — estação que só mede nível (hidrológica) ou maré não tem condição de tempo a mostrar e
  // já tem tela própria (Hidrologia > Estações hidrológicas / Praias e mar). Pluviométricas com temperatura, umidade, vento etc. continuam.
];

/** Cabeçalhos curtos da tabela (02/12/2026): "Temperatura (°C)" quebrava no meio da palavra no celular. O nome completo fica no
 * título (cursor) e no CSV. */
const ROTULO_CURTO: Record<string, string> = {
  temperatura_c: "Temp. (°C)",
  "x:temp_max": "Máx 24 h (°C)",
  "x:temp_min": "Mín 24 h (°C)",
  umidade_pct: "Umid. (%)",
  "x:umid_max": "Umid. máx 24 h",
  "x:umid_min": "Umid. mín 24 h",
  pressao_hpa: "Pressão (hPa)",
  pressao_nm_hpa: "Pressão NMM (hPa)",
  ponto_orvalho_c: "Orvalho (°C)",
  sensacao_termica_c: "Sensação (°C)",
  vento_ms: "Vento (km/h)",
  vento_rajada_ms: "Rajada (km/h)",
  vento_dir_graus: "Direção (°)",
  radiacao_wm2: "Radiação (W/m²)",
  uv_indice: "UV",
};

/** Cor da linha (02/12/2026, pedido do usuário): as MESMAS escalas do mapa (lib/climaFaixas.ts e lib/ventoFaixas.ts). A linha é
 * pintada pela coluna que está ordenando a tabela; colunas sem escala (pressão, orvalho, radiação, direção) mantêm a última
 * coluna com escala escolhida. Vento é guardado em m/s e as faixas são em km/h (fator 3,6). */
const FAIXAS_VENTO_KMH: FaixaCor[] = FAIXAS_RAJADA.map(({ min, faixa }) => ({ min, bg: faixa.bg, text: faixa.text, rotulo: faixa.label }));
const ESCALA_COR: Record<string, { faixas: FaixaCor[]; fator?: number; nome: string }> = {
  temperatura_c: { faixas: FAIXAS_TEMP, nome: "Temperatura (°C)" },
  "x:temp_max": { faixas: FAIXAS_TEMP, nome: "Temperatura máxima 24 h (°C)" },
  "x:temp_min": { faixas: FAIXAS_TEMP, nome: "Temperatura mínima 24 h (°C)" },
  sensacao_termica_c: { faixas: FAIXAS_TEMP, nome: "Sensação térmica (°C)" },
  umidade_pct: { faixas: FAIXAS_UMID, nome: "Umidade relativa (%)" },
  "x:umid_max": { faixas: FAIXAS_UMID, nome: "Umidade máxima 24 h (%)" },
  "x:umid_min": { faixas: FAIXAS_UMID, nome: "Umidade mínima 24 h (%)" },
  vento_rajada_ms: { faixas: FAIXAS_VENTO_KMH, fator: 3.6, nome: "Rajada (km/h)" },
  // vento médio fica SEM cor (pedido de 02/12/2026): as faixas são de rajada e o vento médio sairia quase sempre "Fraca".
  uv_indice: { faixas: FAIXAS_UV, nome: "Índice UV" },
};

// Guardamos vento em m/s (SI) no banco; exibimos em km/h a pedido do
// usuário. Conversão só de exibição — não afeta ordenação (transformação
// monotônica, a ordem relativa é a mesma nas duas unidades).
const WIND_READING_TYPES = new Set(["vento_ms", "vento_rajada_ms"]);

function formatReadingValue(readingType: string, value: number): string {
  const emKmh = WIND_READING_TYPES.has(readingType) ? value * 3.6 : value;
  return (Math.round(emKmh * 10) / 10).toString();
}

const FIXED_SORT_KEYS = new Set(["name", "municipality", "source", "updated"]);

// Mesmo padrão de largura/sticky da tabela de Precipitação (pedido do
// usuário, 2026-09-23: "faça a mesma correção... nas tabelas dados
// meteorologicos e sirenes") — colgroup + maxWidth/minWidth explícitos em
// CADA célula (table-layout:fixed sozinho não é respeitado por células
// sticky no Chrome, ver PrecipitationTable.tsx), só Estação fixa rolando
// a tabela pro lado.

// Larguras padrão (px), ajustáveis arrastando a borda direita do cabeçalho (lembradas no
// navegador). Em telas < 640px os padrões são menores. Texto quebra em várias linhas.
// 02/12/2026: larguras por tamanho de tela (celular, tablet, notebook, monitor largo) e data/hora curta (01/12 22:24).
const W_DESKTOP: Record<string, number> = { estacao: 180, municipio: 124, redec: 132, fonte: 104, tipo: 100, coluna: 84, atualizado: 88 };
const W_LARGO: Record<string, number> = { estacao: 200, municipio: 140, redec: 146, fonte: 116, tipo: 110, coluna: 96, atualizado: 100 };
const W_TABLET: Record<string, number> = { estacao: 150, municipio: 108, redec: 120, fonte: 92, tipo: 88, coluna: 74, atualizado: 78 };
const W_MOBILE: Record<string, number> = { estacao: 116, municipio: 96, redec: 110, fonte: 84, tipo: 80, coluna: 58, atualizado: 70 };

const DataTable = forwardRef<
  TableExportHandle,
  {
    stations: Station[];
    /** Restringe colunas e estações exibidas a esses tipos de leitura (default: todos). */
    readingTypes?: string[];
    /** Coluna usada pra ordenar de cara — "name"/"municipality"/"source"/"updated"
     * ou um tipo de leitura (ex: "temperatura_c"). Colunas de valor começam
     * ordenadas do maior pro menor; as demais, A→Z. */
    defaultSortKey?: string;
    /** Município (normalizado) → REDEC — pra mostrar/exportar a coluna REDEC.
     * Sem isso a coluna fica em branco, não quebra nada (ver page.tsx). */
    municipioRedecMap?: Record<string, string>;
    /** Abre o painel de histórico da estação IN-APP (sem navegar) — ver
     * Dashboard.tsx/StationHistoryPanel.tsx. */
    onOpenStation: (id: number) => void;
  }
>(function DataTable({ stations, readingTypes, defaultSortKey = "municipality", municipioRedecMap = {}, onOpenStation }, ref) {
  const redecOf = (municipality: string) => municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";
  const { suspensaoDe } = useSuspensoes();
  const { widths: w, setWidth, resetWidth, resetAll, colW } = useColumnWidths("larguras-meteorologico-v2", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
  const [sortKey, setSortKey] = useState<string>(defaultSortKey);
  const [sortAsc, setSortAsc] = useState(!FIXED_SORT_KEYS.has(defaultSortKey) ? false : true);

  const allowedTypes = useMemo(() => (readingTypes ? new Set(readingTypes) : null), [readingTypes]);

  const filteredStations = useMemo(() => {
    if (!allowedTypes) return stations;
    return stations.filter((s) => s.latest_readings.some((r) => allowedTypes.has(r.reading_type)));
  }, [stations, allowedTypes]);

  const columns = useMemo(() => {
    const present = new Set<string>();
    filteredStations.forEach((s) => s.latest_readings.forEach((r) => present.add(r.reading_type)));
    const temExtremos = (campo: string) => filteredStations.some((s) => (s.extremos_24h as Record<string, number | null> | null | undefined)?.[campo] != null);
    return COLUMN_ORDER.filter((c) => {
      if (c.startsWith("x:")) return temExtremos(c.slice(2));
      return present.has(c) && (!allowedTypes || allowedTypes.has(c));
    });
  }, [filteredStations, allowedTypes]);

  const mostRecentUpdate = (s: Station): string | null => {
    if (s.latest_readings.length === 0) return null;
    return s.latest_readings.reduce((latest, r) => (r.timestamp > latest ? r.timestamp : latest), s.latest_readings[0].timestamp);
  };

  const sorted = useMemo(() => {
    const copy = [...filteredStations];
    copy.sort((a, b) => {
      if (sortKey === "name") return sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
      if (sortKey === "municipality")
        return sortAsc ? a.municipality.localeCompare(b.municipality) : b.municipality.localeCompare(a.municipality);
      if (sortKey === "source") return sortAsc ? a.source.localeCompare(b.source) : b.source.localeCompare(a.source);
      if (sortKey === "updated") {
        const ua = mostRecentUpdate(a) ?? "";
        const ub = mostRecentUpdate(b) ?? "";
        return sortAsc ? ua.localeCompare(ub) : ub.localeCompare(ua);
      }
      // Coluna de valor (ex: temperatura_c) — quem não tem leitura desse
      // tipo vai sempre pro fim, não importa a direção.
      const va = valorColuna(a, sortKey);
      const vb = valorColuna(b, sortKey);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return sortAsc ? va - vb : vb - va;
    });
    return copy;
  }, [filteredStations, sortKey, sortAsc]);

  // Coluna que pinta as linhas: a ordenada, se tiver escala; senão a última com escala (começa pela ordem padrão, temperatura).
  const [corKey, setCorKey] = useState<string>(ESCALA_COR[defaultSortKey] ? defaultSortKey : "temperatura_c");
  const escala = ESCALA_COR[corKey];
  // Suspensão (02/12/2026): a linha fica cinza e vai para o fim quando a variável que pinta a tabela está suspensa; as células de
  // qualquer variável suspensa ficam riscadas.
  const variavelDaLinha = variavelDaColuna(corKey) ?? "temperatura";
  const ordenadas = useMemo(() => suspensasNoFim(sorted, (x) => !!suspensaoDe(x.id, variavelDaLinha)), [sorted, suspensaoDe, variavelDaLinha]);
  const corDaLinha = (s: Station): { bg: string; text: string; rotulo: string } | null => {
    if (!escala || !columns.includes(corKey)) return null;
    const v = valorColuna(s, corKey);
    if (v == null) return null;
    // atraso pela hora da própria leitura (extremos de 24 h: pela leitura mais recente da estação)
    const ts = corKey.startsWith("x:") ? mostRecentUpdate(s) : (s.latest_readings.find((r) => r.reading_type === corKey)?.timestamp ?? null);
    if (!ts || Date.now() - new Date(ts).getTime() > HORAS_ATRASO_CLIMA * 3_600_000) return { bg: FAIXA_ATRASADA.bg, text: FAIXA_ATRASADA.text, rotulo: "Atrasada" };
    return corDaFaixa(escala.faixas, v * (escala.fator ?? 1));
  };

  const toggleSort = (key: string) => {
    if (ESCALA_COR[key]) setCorKey(key);
    if (key === sortKey) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(!FIXED_SORT_KEYS.has(key) ? false : true);
    }
  };

  const arrow = (key: string) => (key === sortKey ? (sortAsc ? " ▲" : " ▼") : "");
  // `coluna` (opcional): ajusta só aquela coluna do grupo `k` (ex.: uma janela de chuva), não o grupo inteiro.
  const resizer = (k: string, coluna?: string) => {
    const chave = coluna ? `${k}:${coluna}` : k;
    return <ColumnResizer width={coluna ? colW(k, coluna) : w[k]} onChange={(px) => setWidth(chave, px)} onReset={() => resetWidth(chave)} />;
  };

  const exportar = () => {
    const headers = [
      "Estação",
      "Município",
      "REDEC",
      "Fonte",
      "Tipo",
      ...columns.map((c) => READING_TYPE_LABELS[c] ?? c),
      "Atualizado em",
    ];
    const rows = sorted.map((s) => {
      const updated = mostRecentUpdate(s);
      return [
        s.name,
        s.municipality || "",
        redecOf(s.municipality),
        SOURCE_LABELS[s.source] ?? s.source,
        STATION_TYPE_LABELS[s.station_type] ?? s.station_type,
        ...columns.map((c) => {
          const v = valorColuna(s, c);
          return v != null ? formatReadingValue(c, v) : "";
        }),
        updated ? horaCompleta(updated) : "",
      ];
    });
    downloadCsv(`cemaden-rj-estacoes-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  // Botão "Exportar CSV" vive na barra de filtro flutuante fora desta
  // tabela (ver FilterToggleBar.tsx/Dashboard.tsx, pedido do usuário
  // 2026-09-23: economizar altura).
  useImperativeHandle(ref, () => ({ exportar }));

  const thOrd = (key: string) => (key === sortKey ? TH_ORDENADA : "");
  // 02/12/2026 (mesmo padrão das tabelas de chuva): Município é a 2ª linha da célula Estação e os VALORES vêm logo depois;
  // Fonte, Tipo, REDEC e Atualizado no fim, em uma linha só. Antes, no celular, só as colunas de texto apareciam.
  const larguraTotal = w.estacao + columns.reduce((soma, c) => soma + colW("coluna", c), 0) + w.fonte + w.tipo + w.redec + w.atualizado + W_HISTORICO;

  return (
    <div className="h-full w-full overflow-auto bg-white">
      <table className={TABELA} style={{ tableLayout: "fixed", width: larguraTotal }}>
        <colgroup>
          <col style={{ width: w.estacao }} />
          {columns.map((c) => (
            <col key={c} style={{ width: colW("coluna", c) }} />
          ))}
          <col style={{ width: w.fonte }} />
          <col style={{ width: w.tipo }} />
          <col style={{ width: w.redec }} />
          <col style={{ width: w.atualizado }} />
          <col style={{ width: W_HISTORICO }} />
        </colgroup>
        <thead className="text-left">
          <tr>
            <th className={`${TH} z-30 px-1.5 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)] sm:px-2`} style={{ left: 0 }}>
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
            {columns.map((c) => (
              <th key={c} className={`${TH} px-1 text-right ${thOrd(c)}`} onClick={() => toggleSort(c)} title={READING_TYPE_LABELS[c] ?? c}>
                {ROTULO_CURTO[c] ?? READING_TYPE_LABELS[c] ?? c}
                {arrow(c)}
                {resizer("coluna", c)}
              </th>
            ))}
            <th className={`${TH} px-1.5 ${thOrd("source")}`} onClick={() => toggleSort("source")}>
              Fonte{arrow("source")}
              {resizer("fonte")}
            </th>
            <th className={`${TH} cursor-default px-1.5`}>
              Tipo
              {resizer("tipo")}
            </th>
            <th className={`${TH} cursor-default px-1.5`}>
              REDEC
              {resizer("redec")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("updated")}`} onClick={() => toggleSort("updated")} title="Data e hora da leitura mais recente (hora de Brasília)">
              Atualizado{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th className={`${TH} cursor-default px-1 text-center`} title="Abrir o histórico em nova aba">
              Hist.
            </th>
          </tr>
        </thead>
        <tbody>
          {ordenadas.map((s) => {
            const updated = mostRecentUpdate(s);
            const atraso = getDelayStatus(updated, s.source);
            const mostraMunicipio = s.municipality && normalizeMunicipioName(s.municipality) !== normalizeMunicipioName(s.name);
            const susp = suspensaoDe(s.id, variavelDaLinha);
            const seloSusp = susp ?? suspensaoDe(s.id, VARIAVEIS_METEO);
            const faixa = susp ? null : corDaLinha(s);
            const bg = susp ? LINHA_SUSPENSA.backgroundColor : (faixa?.bg ?? "#ffffff");
            const cor = susp ? LINHA_SUSPENSA.color : faixa?.text;
            return (
              <tr key={`${s.source}-${s.id}`} title={faixa ? `${escala?.nome}: ${faixa.rotulo}` : undefined}>
                <td
                  className={`${TD_TXT} sticky z-10 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ left: 0, backgroundColor: bg, color: cor }}
                  title={`${s.name}${s.municipality ? ` — ${s.municipality}` : ""}`}
                >
                  <CampoClicavel id={s.id} valor={s.name} onOpenStation={onOpenStation} className={`text-left font-semibold underline-offset-2 hover:underline ${faixa ? "" : "text-sedec-600"}`} />
                  {mostraMunicipio && <span className={`block text-[10px] font-normal sm:text-[11px] ${faixa ? "opacity-75" : "text-gray-500"}`}>{s.municipality}</span>}
                  {seloSusp && <SeloSuspensao s={seloSusp} compacto />}
                </td>
                {columns.map((c) => (
                  <td
                    key={c}
                    className={`${TD_NUM} ${c === corKey && faixa ? "font-bold" : ""} ${variavelDaColuna(c) && suspensaoDe(s.id, variavelDaColuna(c)!) ? "line-through opacity-60" : ""}`}
                    style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                  >
                    {(() => {
                      const v = valorColuna(s, c);
                      return v != null ? formatReadingValue(c, v) : "—";
                    })()}
                  </td>
                ))}
                <td className={`${TD_UMA_LINHA} font-semibold`} style={{ backgroundColor: bg, color: cor ?? SOURCE_COLORS[s.source] ?? "#374151" }} title={SOURCE_LABELS[s.source] ?? s.source}>
                  <CampoClicavel id={s.id} valor={SOURCE_LABELS[s.source] ?? s.source} onOpenStation={onOpenStation} />
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={STATION_TYPE_LABELS[s.station_type] ?? s.station_type}>
                  {STATION_TYPE_LABELS[s.station_type] ?? s.station_type}
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#6b7280" }} title={redecOf(s.municipality)}>
                  {nomeRedec(redecOf(s.municipality))}
                </td>
                <td className={`${TD_UMA_LINHA} tabular-nums`} style={{ backgroundColor: bg, color: cor ?? atraso.color }} title={`${updated ? horaCompleta(updated) : "sem leitura"} — ${atraso.label}`}>
                  {updated ? horaCurta(updated) : "—"}
                </td>
                <td className="px-1 py-0.5 text-center align-middle" style={{ backgroundColor: bg }}>
                  <HistoricoIconLink id={s.id} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sorted.length === 0 && <div className="p-6 text-center text-sm text-gray-400">Nenhuma estação encontrada com os filtros atuais.</div>}
      {escala && columns.includes(corKey) && (
        <div className="sticky left-0 flex w-full max-w-[100vw] flex-wrap items-center gap-2 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
          <span>Fundo da linha por <b>{escala.nome}</b> (a coluna que ordena a tabela; mesma escala do mapa):</span>
          {escala.faixas.map((f) => (
            <span key={f.rotulo} className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: f.bg }} />
              {f.rotulo}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: FAIXA_ATRASADA.bg }} />
            Atrasada (&gt; {HORAS_ATRASO_CLIMA} h)
          </span>
        </div>
      )}
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-amber-700 sm:text-xs">
        ⏱ <b>DCM/Wunderground</b>: atualização limitada a uma vez a cada <b>2 horas</b> (cota diária da API); a hora da leitura aparece na própria linha.
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-400 sm:text-xs">
        Clique num cabeçalho para ordenar; a coluna Estação fica fixa ao rolar para o lado. Arraste a borda direita de um cabeçalho para
        ajustar a largura da coluna (duplo clique restaura).{" "}
        <button type="button" onClick={resetAll} className="underline hover:text-gray-600">
          Restaurar larguras
        </button>
      </div>
    </div>
  );
});

export default DataTable;
