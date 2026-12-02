"use client";

import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { forwardRef, useImperativeHandle, useMemo, useState } from "react";

import ColumnResizer from "@/components/ColumnResizer";
import { CampoClicavel, HistoricoIconLink, W_HISTORICO } from "@/components/EstacaoCellLinks";
import { TableExportHandle } from "@/components/tableExportHandle";
import {
  COTA_DEFINICOES,
  COTA_ESTILOS,
  CotaClasse,
  getChuva1hFaixa,
  getDelayStatus,
  HidrologicaStation,
  normalizeMunicipioName,
  SOURCE_COLORS,
  SOURCE_LABELS,
  TendenciaNivel,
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

function formatMetros(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toFixed(2);
}

const TENDENCIA_ESTILO: Record<TendenciaNivel, { cor: string; titulo: string }> = {
  subindo: { cor: "#DC2626", titulo: "Subindo nas últimas 3 leituras" },
  estavel: { cor: "#6B7280", titulo: "Estável nas últimas 3 leituras" },
  descendo: { cor: "#16A34A", titulo: "Descendo nas últimas 3 leituras" },
};
const TENDENCIA_ORDEM: Record<string, number> = { subindo: 2, estavel: 1, descendo: 0 };

function SetaSituacao({ tendencia }: { tendencia: TendenciaNivel | null }) {
  if (!tendencia) return <span className="text-gray-400">—</span>;
  const { cor, titulo } = TENDENCIA_ESTILO[tendencia];
  const Icone = tendencia === "subindo" ? ArrowUp : tendencia === "descendo" ? ArrowDown : ArrowRight;
  return (
    <span title={titulo} aria-label={titulo} className="inline-flex justify-center" style={{ color: cor }}>
      <Icone size={16} strokeWidth={3} />
    </span>
  );
}

function cotaTitulo(s: HidrologicaStation): string {
  const c = s.cota;
  if (!c || (c.atencao_cm == null && c.alerta_cm == null && c.inundacao_cm == null)) {
    return "Sem cotas definidas para esta estação";
  }
  const f = (v: number | null) => (v == null ? "—" : `${Math.round(v)} cm`);
  return `Atenção ${f(c.atencao_cm)} · Alerta ${f(c.alerta_cm)} · Transbordo ${f(c.inundacao_cm)} · Extrema ${f(c.extrema_cm)}`;
}

/** Janelas de chuva (as mesmas da Precipitação, sem Últ., 5/10 min, 36 h, 72 h, 7 dias, Hoje e Pico — retiradas a pedido em 25/09/2026). */
const JANELAS_CHUVA: { key: keyof HidrologicaStation; label: string; titulo: string }[] = [
  { key: "acumulado_15min_mm", label: "15 min", titulo: "Acumulado nos últimos 15 minutos" },
  { key: "acumulado_30min_mm", label: "30 min", titulo: "Acumulado nos últimos 30 minutos" },
  { key: "acumulado_1h_mm", label: "1 h", titulo: "Acumulado na última 1 hora (define a cor da linha)" },
  { key: "acumulado_2h_mm", label: "2 h", titulo: "Acumulado nas últimas 2 horas" },
  { key: "acumulado_3h_mm", label: "3 h", titulo: "Acumulado nas últimas 3 horas" },
  { key: "acumulado_4h_mm", label: "4 h", titulo: "Acumulado nas últimas 4 horas" },
  { key: "acumulado_6h_mm", label: "6 h", titulo: "Acumulado nas últimas 6 horas" },
  { key: "acumulado_12h_mm", label: "12 h", titulo: "Acumulado nas últimas 12 horas" },
  { key: "acumulado_24h_mm", label: "24 h", titulo: "Acumulado nas últimas 24 horas" },
  { key: "acumulado_48h_mm", label: "48 h", titulo: "Acumulado nas últimas 48 horas" },
  { key: "acumulado_96h_mm", label: "96 h", titulo: "Acumulado nas últimas 96 horas" },
  { key: "acumulado_1mes_mm", label: "30 dias", titulo: "Acumulado nos últimos 30 dias corridos (janela móvel)" },
  { key: "acumulado_mes_mm", label: "Mês", titulo: "Acumulado calendário: desde o dia 1 do mês corrente." },
];

const COLUNAS_TEXTO = new Set(["name", "municipality", "redec", "rio", "bacia", "regiao", "source", "updated"]);

// 02/12/2026 (mesmo padrão das tabelas de chuva): Município é a 2ª linha da célula Estação; logo depois vêm Rio, Nível, Tendência e
// Vazão (o que importa numa tabela de cheias), depois a chuva; REDEC, Bacia, Região, Fonte e Atualizado no fim, em uma linha só.
// Larguras por tamanho de tela, ajustáveis arrastando a borda do cabeçalho (lembradas no navegador).
const W_DESKTOP: Record<string, number> = { estacao: 180, rio: 120, nivel: 62, tend: 44, vazao: 66, janela: 50, redec: 138, bacia: 130, regiao: 130, fonte: 96, atualizado: 88 };
const W_LARGO: Record<string, number> = { estacao: 210, rio: 140, nivel: 70, tend: 48, vazao: 74, janela: 56, redec: 150, bacia: 150, regiao: 150, fonte: 104, atualizado: 100 };
const W_TABLET: Record<string, number> = { estacao: 166, rio: 104, nivel: 56, tend: 40, vazao: 60, janela: 46, redec: 128, bacia: 116, regiao: 116, fonte: 88, atualizado: 78 };
const W_MOBILE: Record<string, number> = { estacao: 118, rio: 86, nivel: 50, tend: 34, vazao: 54, janela: 42, redec: 114, bacia: 104, regiao: 104, fonte: 80, atualizado: 70 };

const HidrologicaTable = forwardRef<
  TableExportHandle,
  {
    stations: HidrologicaStation[];
    municipioRedecMap?: Record<string, string>;
    /** Abre o painel de histórico da estação IN-APP (sem navegar). */
    onOpenStation: (id: number) => void;
  }
>(function HidrologicaTable({ stations, municipioRedecMap = {}, onOpenStation }, ref) {
  // Padrão: maior nível ATUAL primeiro (monitoramento de cheias).
  const [sortKey, setSortKey] = useState<string>("nivel_atual_m");
  const [sortAsc, setSortAsc] = useState(false);
  const { widths: w, setWidth, resetWidth, resetAll, colW } = useColumnWidths("larguras-hidrologica-v4", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
  const redecOf = (municipality: string) => municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";
  const { suspensaoDe } = useSuspensoes();

  const sorted = useMemo(() => {
    const copy = [...stations];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name);
      else if (sortKey === "municipality") cmp = a.municipality.localeCompare(b.municipality);
      else if (sortKey === "redec") cmp = redecOf(a.municipality).localeCompare(redecOf(b.municipality));
      else if (sortKey === "rio") cmp = (a.rio_monitorado || "").localeCompare(b.rio_monitorado || "");
      else if (sortKey === "bacia") cmp = (a.bacia || "").localeCompare(b.bacia || "");
      else if (sortKey === "regiao") cmp = (a.regiao_hidrografica || "").localeCompare(b.regiao_hidrografica || "");
      else if (sortKey === "situacao") {
        cmp = (TENDENCIA_ORDEM[a.tendencia ?? ""] ?? -1) - (TENDENCIA_ORDEM[b.tendencia ?? ""] ?? -1);
      } else if (sortKey === "source") cmp = a.source.localeCompare(b.source);
      else if (sortKey === "updated") cmp = (a.updated_at ?? "").localeCompare(b.updated_at ?? "");
      else {
        const va = a[sortKey as keyof HidrologicaStation] as number | null;
        const vb = b[sortKey as keyof HidrologicaStation] as number | null;
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        cmp = va - vb;
      }
      return sortAsc ? cmp : -cmp;
    });
    return suspensasNoFim(copy, (x) => !!suspensaoDe(x.id, ["nivel", "chuva"])); // suspensa (dado espúrio) vai para o fim
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations, sortKey, sortAsc, municipioRedecMap, suspensaoDe]);

  const toggleSort = (key: string) => {
    if (key === sortKey) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(COLUNAS_TEXTO.has(key));
    }
  };

  const arrow = (key: string) => (key === sortKey ? (sortAsc ? " ▲" : " ▼") : "");
  const thOrd = (key: string) => (key === sortKey ? TH_ORDENADA : "");

  const exportar = () => {
    const headers = [
      "REDEC", "Município", "Estação", "Rio Monitorado", "Nível Atual (m)", "Vazão (m³/s)", "Cota (classe)", "Situação",
      ...JANELAS_CHUVA.map((j) => `${j.label} (mm)`),
      "Bacia", "Região Hidrográfica", "Código ANA (plu)", "Código ANA (flu)", "Fonte", "Atualizado em",
    ];
    const rows = sorted.map((s) => [
      redecOf(s.municipality),
      s.municipality || "",
      s.name,
      s.rio_monitorado || "",
      s.nivel_atual_m ?? "",
      s.vazao_atual_m3s ?? "",
      s.cota_classe ? COTA_ESTILOS[s.cota_classe].label : "",
      s.tendencia ? TENDENCIA_ESTILO[s.tendencia].titulo : "",
      ...JANELAS_CHUVA.map((j) => (s[j.key] as number | null) ?? ""),
      s.bacia || "",
      s.regiao_hidrografica || "",
      s.ana_codigo_plu || "",
      s.ana_codigo_flu || "",
      SOURCE_LABELS[s.source] ?? s.source,
      horaCompleta(s.updated_at),
    ]);
    downloadCsv(`cemaden-rj-hidrologicas-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  // O botão "Exportar CSV" vive na barra de filtros (FilterToggleBar/Dashboard); aqui só expomos a ação.
  useImperativeHandle(ref, () => ({ exportar }));

  // `coluna` (opcional): ajusta só aquela coluna do grupo `k` (ex.: uma janela de chuva), não o grupo inteiro.
  const resizer = (k: string, coluna?: string) => {
    const chave = coluna ? `${k}:${coluna}` : k;
    return <ColumnResizer width={coluna ? colW(k, coluna) : w[k]} onChange={(px) => setWidth(chave, px)} onReset={() => resetWidth(chave)} />;
  };
  const larguraTotal =
    w.estacao + w.rio + w.nivel + w.tend + w.vazao + JANELAS_CHUVA.reduce((soma, j) => soma + colW("janela", j.key), 0) + w.redec + w.bacia + w.regiao + w.fonte + w.atualizado + W_HISTORICO;
  const TH_HIDRO = "bg-sky-100 text-sky-950"; // cabeçalho das colunas do rio (nível, tendência, vazão)

  return (
    <div className="h-full w-full overflow-auto bg-white">
      <table className={TABELA} style={{ tableLayout: "fixed", width: larguraTotal }}>
        <colgroup>
          <col style={{ width: w.estacao }} />
          <col style={{ width: w.rio }} />
          <col style={{ width: w.nivel }} />
          <col style={{ width: w.tend }} />
          <col style={{ width: w.vazao }} />
          {JANELAS_CHUVA.map((j) => (
            <col key={j.key} style={{ width: colW("janela", j.key) }} />
          ))}
          <col style={{ width: w.redec }} />
          <col style={{ width: w.bacia }} />
          <col style={{ width: w.regiao }} />
          <col style={{ width: w.fonte }} />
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
            <th className={`${TH} px-1.5 ${thOrd("rio")}`} onClick={() => toggleSort("rio")} title="Rio monitorado">
              Rio{arrow("rio")}
              {resizer("rio")}
            </th>
            <th
              className={`${TH} px-1 text-center ${sortKey === "nivel_atual_m" ? TH_ORDENADA : TH_HIDRO}`}
              onClick={() => toggleSort("nivel_atual_m")}
              title="Última leitura de nível do rio, em metros; a cor da célula é a cota do rio (ver legenda)"
            >
              Nível (m){arrow("nivel_atual_m")}
              {resizer("nivel")}
            </th>
            <th
              className={`${TH} px-0.5 text-center ${sortKey === "situacao" ? TH_ORDENADA : TH_HIDRO}`}
              onClick={() => toggleSort("situacao")}
              title="Tendência do nível do rio nas últimas 3 leituras (sobe / estável / desce)"
            >
              Tend.{arrow("situacao")}
              {resizer("tend")}
            </th>
            <th
              className={`${TH} px-1 text-center ${sortKey === "vazao_atual_m3s" ? TH_ORDENADA : TH_HIDRO}`}
              onClick={() => toggleSort("vazao_atual_m3s")}
              title="Vazão do rio em m³/s (última leitura; hoje só as estações da ANA informam)"
            >
              Vazão (m³/s){arrow("vazao_atual_m3s")}
              {resizer("vazao")}
            </th>
            {JANELAS_CHUVA.map((j) => (
              <th
                key={j.key}
                className={`${TH} px-1 text-right ${thOrd(j.key)} ${j.key === "acumulado_1h_mm" ? "font-bold text-gray-900" : ""}`}
                onClick={() => toggleSort(j.key)}
                title={j.titulo}
              >
                {j.label}
                {arrow(j.key)}
                {resizer("janela", j.key)}
              </th>
            ))}
            <th className={`${TH} px-1.5 ${thOrd("redec")}`} onClick={() => toggleSort("redec")}>
              REDEC{arrow("redec")}
              {resizer("redec")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("bacia")}`} onClick={() => toggleSort("bacia")}>
              Bacia{arrow("bacia")}
              {resizer("bacia")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("regiao")}`} onClick={() => toggleSort("regiao")} title="Região hidrográfica">
              Região hidrográfica{arrow("regiao")}
              {resizer("regiao")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("source")}`} onClick={() => toggleSort("source")}>
              Fonte{arrow("source")}
              {resizer("fonte")}
            </th>
            <th className={`${TH} px-1.5 ${thOrd("updated")}`} onClick={() => toggleSort("updated")} title="Data e hora da última leitura (hora de Brasília)">
              Atualizado{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th className={`${TH} cursor-default px-1 text-center`} title="Abrir o histórico em nova aba">
              Hist.
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => {
            const atraso = getDelayStatus(s.updated_at, s.source);
            const susp = suspensaoDe(s.id, ["nivel", "chuva"]);
            const faixa1h = susp ? null : getChuva1hFaixa(s.acumulado_1h_mm, atraso.atrasado);
            const bg = susp ? LINHA_SUSPENSA.backgroundColor : (faixa1h?.bg ?? "#ffffff");
            const cor = susp ? LINHA_SUSPENSA.color : faixa1h?.text;
            const cotaEstilo = s.cota_classe ? COTA_ESTILOS[s.cota_classe as CotaClasse] : undefined;
            const mostraMunicipio = s.municipality && normalizeMunicipioName(s.municipality) !== normalizeMunicipioName(s.name);
            return (
              <tr key={`${s.source}-${s.id}`} title={faixa1h?.label}>
                <td
                  className={`${TD_TXT} sticky z-10 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ left: 0, backgroundColor: bg, color: cor ?? "#111827" }}
                  title={`${s.name}${s.municipality ? ` — ${s.municipality}` : ""}`}
                >
                  <CampoClicavel id={s.id} valor={s.name} onOpenStation={onOpenStation} className="text-left font-semibold underline-offset-2 hover:underline" />
                  {mostraMunicipio && <span className="block text-[10px] font-normal opacity-75 sm:text-[11px]">{s.municipality}</span>}
                  {susp && <SeloSuspensao s={susp} compacto />}
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#374151" }} title={s.rio_monitorado}>
                  {s.rio_monitorado || "—"}
                </td>
                <td
                  className={`${susp ? "line-through " : ""}${TD_NUM} text-center font-bold`}
                  style={{ backgroundColor: cotaEstilo?.bg ?? "#ffffff", color: cotaEstilo?.text ?? "#1f3864" }}
                  title={`${cotaEstilo ? cotaEstilo.label + " — " : ""}${cotaTitulo(s)}`}
                >
                  {formatMetros(s.nivel_atual_m)}
                </td>
                <td className="px-0.5 text-center align-middle" style={{ backgroundColor: bg }}>
                  <SetaSituacao tendencia={s.tendencia} />
                </td>
                <td
                  className={`${susp ? "line-through " : ""}${TD_NUM} text-center`}
                  style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                  title={s.vazao_max_24h_m3s != null ? `Máxima nas últimas 24 h: ${s.vazao_max_24h_m3s.toFixed(1).replace(".", ",")} m³/s` : "Sem vazão informada"}
                >
                  {s.vazao_atual_m3s == null ? "—" : s.vazao_atual_m3s.toFixed(1).replace(".", ",")}
                </td>
                {JANELAS_CHUVA.map((j) => (
                  <td
                    key={j.key}
                    className={`${susp ? "line-through " : ""}${TD_NUM} ${j.key === "acumulado_1h_mm" ? "font-bold" : ""}`}
                    style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                  >
                    {formatMm(s[j.key] as number | null)}
                  </td>
                ))}
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={redecOf(s.municipality)}>
                  {nomeRedec(redecOf(s.municipality))}
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={s.bacia}>
                  {s.bacia || "—"}
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={s.regiao_hidrografica}>
                  {s.regiao_hidrografica || "—"}
                </td>
                <td
                  className={`${TD_UMA_LINHA} font-semibold`}
                  style={{ backgroundColor: bg, color: cor ?? (SOURCE_COLORS[s.source] ?? "#374151") }}
                  title={SOURCE_LABELS[s.source] ?? s.source}
                >
                  <CampoClicavel id={s.id} valor={SOURCE_LABELS[s.source] ?? s.source} onOpenStation={onOpenStation} />
                </td>
                <td
                  className={`${TD_UMA_LINHA} tabular-nums`}
                  style={{ backgroundColor: bg, color: cor ?? atraso.color }}
                  title={`${horaCompleta(s.updated_at)} — ${atraso.label}`}
                >
                  {horaCurta(s.updated_at)}
                </td>
                <td className="px-1 py-0.5 text-center align-middle" style={{ backgroundColor: bg }}>
                  <HistoricoIconLink id={s.id} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sorted.length === 0 && <div className="p-6 text-center text-sm text-gray-400">Nenhuma estação hidrológica encontrada.</div>}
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
      <div className="sticky left-0 flex w-full max-w-[100vw] flex-wrap items-center gap-2 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
        <span>Cor da célula Nível pela cota do rio:</span>
        {(["normal", "atencao", "alerta", "transbordo", "extrema", "sem_cota"] as CotaClasse[]).map((k) => (
          <span key={k} className="flex items-center gap-1" title={COTA_DEFINICOES[k]}>
            <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: COTA_ESTILOS[k].bg }} />
            {COTA_ESTILOS[k].label}
            {k === "extrema" ? " (20% acima do transbordo)" : ""}
          </span>
        ))}
        <span className="ml-2 flex items-center gap-1">
          Tend.:
          <ArrowUp size={13} strokeWidth={3} style={{ color: TENDENCIA_ESTILO.subindo.cor }} /> sobe
          <ArrowRight size={13} strokeWidth={3} style={{ color: TENDENCIA_ESTILO.estavel.cor }} /> estável
          <ArrowDown size={13} strokeWidth={3} style={{ color: TENDENCIA_ESTILO.descendo.cor }} /> desce (3 últimas leituras)
        </span>
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-500 sm:text-xs">
        Nível de rio é uma leitura de ESTADO (metros), não uma taxa acumulável. As cotas (Atenção, Alerta, Transbordo) vêm da tabela de
        cotas hidrológicas (editável no Admin); Extrema = 20% acima do Transbordo; abaixo da Atenção é Cota Normal. As colunas de chuva
        seguem a lógica da tabela de Precipitação e só aparecem preenchidas nas estações que também têm pluviômetro. Ordem padrão: maior
        nível atual primeiro; clique num cabeçalho para ordenar. A coluna Estação fica fixa ao rolar para o lado.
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

export default HidrologicaTable;
