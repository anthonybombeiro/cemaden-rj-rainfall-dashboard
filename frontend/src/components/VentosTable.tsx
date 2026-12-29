"use client";

import { forwardRef, useImperativeHandle, useMemo, useState } from "react";

import ColumnResizer from "@/components/ColumnResizer";
import { CampoClicavel, HistoricoIconLink, W_HISTORICO } from "@/components/EstacaoCellLinks";
import { TableExportHandle } from "@/components/tableExportHandle";
import {
  getDelayStatus,
  normalizeMunicipioName,
  SOURCE_COLORS,
  SOURCE_LABELS,
  STATION_TYPE_LABELS,
  Station,
} from "@/lib/api";
import { FAIXA_ATRASADA, FAIXAS_RAJADA, HORAS_ATRASO_VENTO, estaAtrasadoVento, faixaDaRajada } from "@/lib/ventoFaixas";
import { downloadCsv } from "@/lib/csvExport";
import { ShareData, ShareGrupo, horaNoFuturo } from "@/lib/shareExport";
import { horaCompleta, horaCurta, nomeRedec, TABELA, TD_NUM, TD_TXT, TD_UMA_LINHA, TH as TH_PADRAO, TH_ORDENADA } from "@/lib/tabelaChuvaEstilo";
import { useColumnWidths } from "@/lib/useColumnWidths";
import SeloSuspensao, { LINHA_SUSPENSA } from "@/components/SeloSuspensao";
import { suspensasNoFim, useSuspensoes } from "@/lib/suspensoes";

/** Tabela dedicada só a vento (pedido do usuário, 2026-09-29) — separada da
 * "Dados Meteorológicos" (que mistura todos os tipos de leitura), com
 * bússola visual por linha igual à do card de vento na página de estação
 * (ver VentoGauge em Gauges.tsx, versão mini aqui pra caber numa célula).
 * Cores/legenda por RAJADA (2026-09-29, pedido do usuário, referência:
 * print do CEMADEN-RJ "Monitoramento de vento") — mesma classificação
 * Fraca/Moderada/Forte/Muito forte, aplicada como cor de fundo da linha
 * (mesmo padrão de Precipitação/Hidrológica) + coluna "Situação". */

const PONTOS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
function pontoCardeal(graus: number): string {
  return PONTOS[Math.round(graus / 45) % 8];
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return iso;
  }
}

// Só hora:minuto — usado no card de compartilhar (2026-10-01), onde o
// cabeçalho já mostra a data por extenso: repetir dd/mm em cada linha da
// coluna "Atualizado em" só ocupava espaço à toa num card de 8 colunas.
function formatHoraMinuto(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}


function formatNumeroPtBr(n: number): string {
  return n.toFixed(1).replace(".", ",").replace(/,0$/, "");
}

// Rótulo da legenda COM o intervalo (ex: "Moderada 18,6–51,9 km/h") — mesmos
// limiares de FAIXAS_RAJADA, nunca hardcoded separadamente (2026-10-01,
// pedido do usuário: a legenda do card de compartilhar só tinha o nome da
// faixa, sem dizer onde cada limiar começa e termina, igual o texto de
// ajuda que já existe embaixo da tabela principal).
function rotuloComFaixa(i: number): string {
  const atual = FAIXAS_RAJADA[i];
  if (i === 0) return `${atual.faixa.label} ≥ ${formatNumeroPtBr(atual.min)} km/h`;
  if (i === FAIXAS_RAJADA.length - 1) return `${atual.faixa.label} < ${formatNumeroPtBr(FAIXAS_RAJADA[i - 1].min)} km/h`;
  const superior = FAIXAS_RAJADA[i - 1].min - 0.1;
  return `${atual.faixa.label} ${formatNumeroPtBr(atual.min)}–${formatNumeroPtBr(superior)} km/h`;
}

function Bussola({ graus }: { graus: number | null }) {
  if (graus === null) return <span className="text-gray-300">—</span>;
  return (
    <span className="inline-flex items-center justify-center" title={`${Math.round(graus)}° (${pontoCardeal(graus)})`}>
      <svg viewBox="0 0 24 24" width={16} height={16}>
        <circle cx={12} cy={12} r={10} fill="none" stroke="#e5e7eb" strokeWidth={1.5} />
        <g transform={`rotate(${graus} 12 12)`}>
          <path d="M12 4 L15 13 L12 11 L9 13 Z" fill="#0369a1" />
        </g>
      </svg>
    </span>
  );
}

const COLUNAS_TEXTO = new Set(["name", "municipality", "redec", "source", "situacao", "updated"]);

// 02/12/2026 (mesmo padrão das demais tabelas): Município é a 2ª linha da célula Estação; Rajada, Vento, Direção e Situação vêm logo
// depois (no celular cabem na tela sem rolar); Fonte, Tipo, REDEC e Atualizado no fim, em uma linha só.
const W_DESKTOP: Record<string, number> = { estacao: 190, rajada: 72, vento: 72, direcao: 104, situacao: 92, fonte: 104, tipo: 100, redec: 138, atualizado: 88 };
const W_LARGO: Record<string, number> = { estacao: 220, rajada: 84, vento: 84, direcao: 116, situacao: 100, fonte: 116, tipo: 110, redec: 150, atualizado: 100 };
const W_TABLET: Record<string, number> = { estacao: 160, rajada: 64, vento: 64, direcao: 96, situacao: 86, fonte: 92, tipo: 88, redec: 128, atualizado: 78 };
const W_MOBILE: Record<string, number> = { estacao: 116, rajada: 50, vento: 50, direcao: 84, situacao: 72, fonte: 84, tipo: 80, redec: 114, atualizado: 70 };
const ORDEM_COLUNAS = ["estacao", "rajada", "vento", "direcao", "situacao", "fonte", "tipo", "redec", "atualizado"] as const;

function valorDe(s: Station, tipo: string): number | null {
  return s.latest_readings.find((r) => r.reading_type === tipo)?.value ?? null;
}

const VentosTable = forwardRef<
  TableExportHandle,
  {
    stations: Station[];
    municipioRedecMap?: Record<string, string>;
    onOpenStation: (id: number) => void;
    /** Abre o ShareModal com o resumo curado (top 20 pela ordenação atual) —
     * ver ShareModal.tsx/shareExport.ts. */
    onShare?: (data: ShareData) => void;
  }
>(function VentosTable({ stations, municipioRedecMap = {}, onOpenStation, onShare }, ref) {
  const redecOf = (municipality: string) => municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";
  const { suspensaoDe } = useSuspensoes();
  const { widths: w, setWidth, resetWidth, resetAll } = useColumnWidths("larguras-ventos-v4", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
  const [sortKey, setSortKey] = useState<string>("vento_rajada_ms");
  const [sortAsc, setSortAsc] = useState(false);

  // Só estações que reportam pelo menos vento OU rajada OU direção.
  const filtered = useMemo(
    () =>
      stations.filter(
        (s) =>
          valorDe(s, "vento_ms") !== null || valorDe(s, "vento_rajada_ms") !== null || valorDe(s, "vento_dir_graus") !== null,
      ),
    [stations],
  );

  const mostRecentUpdate = (s: Station): string | null => {
    if (s.latest_readings.length === 0) return null;
    return s.latest_readings.reduce((latest, r) => (r.timestamp > latest ? r.timestamp : latest), s.latest_readings[0].timestamp);
  };

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      // Atrasada sempre por último, em QUALQUER ordenação (pedido do
      // usuário, 2026-09-30) — não é só uma cor, é prioridade de
      // exibição: dado velho não deve competir com dado fresco em
      // nenhuma consulta, nem quando o sort escolhido é outra coluna.
      // Não inverte com sortAsc de propósito.
      const atrasoA = estaAtrasadoVento(mostRecentUpdate(a));
      const atrasoB = estaAtrasadoVento(mostRecentUpdate(b));
      if (atrasoA !== atrasoB) return atrasoA ? 1 : -1;

      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name);
      else if (sortKey === "municipality") cmp = a.municipality.localeCompare(b.municipality);
      else if (sortKey === "redec") cmp = redecOf(a.municipality).localeCompare(redecOf(b.municipality));
      else if (sortKey === "source") cmp = a.source.localeCompare(b.source);
      else if (sortKey === "updated") cmp = (mostRecentUpdate(a) ?? "").localeCompare(mostRecentUpdate(b) ?? "");
      else {
        const va = valorDe(a, sortKey);
        const vb = valorDe(b, sortKey);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        cmp = va - vb;
      }
      return sortAsc ? cmp : -cmp;
    });
    return suspensasNoFim(copy, (x) => !!suspensaoDe(x.id, "vento")); // suspensa (dado espúrio) vai para o fim
  }, [filtered, sortKey, sortAsc, municipioRedecMap, suspensaoDe]);

  const toggleSort = (key: string) => {
    if (key === sortKey) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(COLUNAS_TEXTO.has(key));
    }
  };

  const arrow = (key: string) => (key === sortKey ? (sortAsc ? " ▲" : " ▼") : "");
  const resizer = (k: string) => <ColumnResizer width={w[k]} onChange={(px) => setWidth(k, px)} onReset={() => resetWidth(k)} />;

  const exportar = () => {
    const headers = ["Estação", "Município", "Rajada (km/h)", "Vento (km/h)", "Direção (°)", "Direção", "Situação", "REDEC", "Fonte", "Tipo", "Atualizado em"];
    const rows = sorted.map((s) => {
      const vento = valorDe(s, "vento_ms");
      const rajadaMs = valorDe(s, "vento_rajada_ms");
      const rajadaKmh = rajadaMs !== null ? Math.round(rajadaMs * 3.6 * 10) / 10 : null;
      const direcao = valorDe(s, "vento_dir_graus");
      const updated = mostRecentUpdate(s);
      return [
        s.name,
        s.municipality || "",
        rajadaKmh ?? "",
        vento !== null ? (Math.round(vento * 3.6 * 10) / 10).toString() : "",
        direcao !== null ? Math.round(direcao).toString() : "",
        direcao !== null ? pontoCardeal(direcao) : "",
        faixaDaRajada(rajadaKmh, estaAtrasadoVento(updated))?.label ?? "",
        redecOf(s.municipality),
        SOURCE_LABELS[s.source] ?? s.source,
        STATION_TYPE_LABELS[s.station_type] ?? s.station_type,
        updated ? horaCompleta(updated) : "",
      ];
    });
    downloadCsv(`cemaden-rj-ventos-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const compartilhar = () => {
    if (!onShare) return;
    // A IMAGEM leva quantas linhas couberem bem no card quadrado (2026-10-01,
    // pedido do usuário: preencher o espaço em vez de sobrar card vazio) —
    // só o TEXTO (mais apertado pra ler no celular) fica limitado a 10, via
    // ShareData.limiteTexto abaixo.
    const LINHAS_IMAGEM = 24;
    const LINHAS_TEXTO = 10;
    const estacoesImagem = sorted.filter((x) => !suspensaoDe(x.id, "vento")).slice(0, LINHAS_IMAGEM);
    const linhas = estacoesImagem.map((s) => {
      const vento = valorDe(s, "vento_ms");
      const rajadaMs = valorDe(s, "vento_rajada_ms");
      const rajadaKmh = rajadaMs !== null ? Math.round(rajadaMs * 3.6 * 10) / 10 : null;
      const direcao = valorDe(s, "vento_dir_graus");
      const updated = mostRecentUpdate(s);
      const atrasado = estaAtrasadoVento(updated);
      const faixa = faixaDaRajada(rajadaKmh, atrasado);
      return {
        valores: {
          municipio: s.municipality || "—",
          estacao: s.name,
          rajada: rajadaKmh !== null ? `${rajadaKmh.toFixed(1)} km/h` : "—",
          vento: vento !== null ? `${(Math.round(vento * 3.6 * 10) / 10).toFixed(1)} km/h` : "—",
          direcao: direcao !== null ? `${Math.round(direcao)}° ${pontoCardeal(direcao)}` : "—",
          redec: redecOf(s.municipality) || "—",
          situacao: faixa?.label ?? "—",
          atualizado: updated ? formatHoraMinuto(updated) : "—",
          // Só pro texto agrupado (ShareGrupo usa isso pra filtrar, não
          // aparece como coluna visível).
          _faixaChave: faixa?.label ?? "—",
          rajadaTexto: rajadaKmh !== null ? `${rajadaKmh.toFixed(1)} km/h` : "sem dado",
        },
        bg: faixa?.bg,
        text: faixa?.text,
      };
    });

    // Data/hora real do DADO (leitura mais recente entre as estações do
    // card) — não "agora" (2026-10-01, pedido do usuário: a legenda não
    // pode sempre mostrar a hora em que alguém clicou em compartilhar).
    const timestamps = estacoesImagem.map((s) => mostRecentUpdate(s)).filter((t): t is string => t !== null && !horaNoFuturo(t));
    const maisRecente = timestamps.length > 0 ? timestamps.reduce((a, b) => (b > a ? b : a)) : null;
    const dataHora = maisRecente ? formatTimestamp(maisRecente) : "sem dado recente";

    const grupos: ShareGrupo[] = [
      ...FAIXAS_RAJADA.map(({ faixa }) => ({ chave: faixa.label, rotulo: faixa.label, emoji: faixa.emoji })),
      { chave: FAIXA_ATRASADA.label, rotulo: FAIXA_ATRASADA.label, emoji: FAIXA_ATRASADA.emoji },
    ];

    const data: ShareData = {
      titulo: "CEMADEN-RJ — Monitoramento de vento",
      dataHora,
      colunas: [
        { chave: "municipio", rotulo: "Município", larguraPct: 15 },
        { chave: "estacao", rotulo: "Estação", larguraPct: 19 },
        { chave: "rajada", rotulo: "Rajada", alinhamento: "right", larguraPct: 11 },
        { chave: "vento", rotulo: "Vento", alinhamento: "right", larguraPct: 11 },
        { chave: "direcao", rotulo: "Direção", alinhamento: "center", larguraPct: 10 },
        { chave: "redec", rotulo: "REDEC", larguraPct: 13 },
        { chave: "situacao", rotulo: "Situação", alinhamento: "center", larguraPct: 10 },
        { chave: "atualizado", rotulo: "Atualizado", alinhamento: "center", larguraPct: 11 },
      ],
      linhas,
      legenda: [
        ...FAIXAS_RAJADA.map(({ faixa }, i) => ({ cor: faixa.bg, rotulo: rotuloComFaixa(i) })).reverse(),
        { cor: FAIXA_ATRASADA.bg, rotulo: `${FAIXA_ATRASADA.label} (> ${HORAS_ATRASO_VENTO}h sem atualizar)` },
      ],
      fonteTexto: "Fonte: INMET, REDEMET, Plugfield, CEMADEN-RJ, Data provided by Weather Underground",
      telegram: { tipo: "vento" },
      nomeArquivo: `cemaden-rj-ventos-${new Date().toISOString().slice(0, 10)}`,
      agruparPor: { chave: "_faixaChave", grupos },
      colunasTexto: [
        { chave: "municipio", rotulo: "Município" },
        { chave: "estacao", rotulo: "Estação" },
        { chave: "rajadaTexto", rotulo: "Rajada" },
      ],
      limiteTexto: LINHAS_TEXTO,
    };
    onShare(data);
  };

  useImperativeHandle(ref, () => ({ exportar, compartilhar: onShare ? compartilhar : undefined }));

  const larguraTotal = ORDEM_COLUNAS.reduce((soma, k) => soma + w[k], 0) + W_HISTORICO;
  const thOrd = (key: string) => (key === sortKey ? TH_ORDENADA : "");

  return (
    <div className="h-full w-full overflow-auto bg-white">
      <table className={TABELA} style={{ tableLayout: "fixed", width: larguraTotal }}>
        <colgroup>
          {ORDEM_COLUNAS.map((k) => (
            <col key={k} style={{ width: w[k] }} />
          ))}
          <col style={{ width: W_HISTORICO }} />
        </colgroup>
        <thead className="text-left">
          <tr>
            <th className={`${TH_PADRAO} z-30 px-1.5 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)] sm:px-2`} style={{ left: 0 }}>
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
            <th className={`${TH_PADRAO} px-1 text-right ${thOrd("vento_rajada_ms")}`} onClick={() => toggleSort("vento_rajada_ms")} title="Rajada de vento, em km/h (define a cor da linha)">
              Rajada (km/h){arrow("vento_rajada_ms")}
              {resizer("rajada")}
            </th>
            <th className={`${TH_PADRAO} px-1 text-right ${thOrd("vento_ms")}`} onClick={() => toggleSort("vento_ms")} title="Velocidade média do vento, em km/h">
              Vento (km/h){arrow("vento_ms")}
              {resizer("vento")}
            </th>
            <th className={`${TH_PADRAO} px-1 text-center ${thOrd("vento_dir_graus")}`} onClick={() => toggleSort("vento_dir_graus")} title="Direção de onde vem o vento (graus e ponto cardeal)">
              Direção{arrow("vento_dir_graus")}
              {resizer("direcao")}
            </th>
            <th className={`${TH_PADRAO} px-1 text-center ${thOrd("situacao")}`} onClick={() => toggleSort("situacao")} title="Classificação pela rajada (ver legenda no rodapé)">
              Situação{arrow("situacao")}
              {resizer("situacao")}
            </th>
            <th className={`${TH_PADRAO} px-1.5 ${thOrd("source")}`} onClick={() => toggleSort("source")}>
              Fonte{arrow("source")}
              {resizer("fonte")}
            </th>
            <th className={`${TH_PADRAO} cursor-default px-1.5`}>
              Tipo
              {resizer("tipo")}
            </th>
            <th className={`${TH_PADRAO} px-1.5 ${thOrd("redec")}`} onClick={() => toggleSort("redec")}>
              REDEC{arrow("redec")}
              {resizer("redec")}
            </th>
            <th className={`${TH_PADRAO} px-1.5 ${thOrd("updated")}`} onClick={() => toggleSort("updated")} title="Data e hora da leitura mais recente (hora de Brasília)">
              Atualizado{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th className={`${TH_PADRAO} cursor-default px-1 text-center`} title="Abrir o histórico em nova aba">
              Hist.
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => {
            const updated = mostRecentUpdate(s);
            const atraso = getDelayStatus(updated, s.source);
            const vento = valorDe(s, "vento_ms");
            const rajadaMs = valorDe(s, "vento_rajada_ms");
            const rajadaKmh = rajadaMs !== null ? Math.round(rajadaMs * 3.6 * 10) / 10 : null;
            const direcao = valorDe(s, "vento_dir_graus");
            const susp = suspensaoDe(s.id, "vento");
            const faixa = susp ? null : faixaDaRajada(rajadaKmh, estaAtrasadoVento(updated));
            const bg = susp ? LINHA_SUSPENSA.backgroundColor : (faixa?.bg ?? "#ffffff");
            const cor = susp ? LINHA_SUSPENSA.color : faixa?.text;
            const mostraMunicipio = s.municipality && normalizeMunicipioName(s.municipality) !== normalizeMunicipioName(s.name);
            return (
              <tr key={`${s.source}-${s.id}`} title={faixa?.label}>
                <td
                  className={`${TD_TXT} sticky z-10 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ left: 0, backgroundColor: bg, color: cor ?? "#111827" }}
                  title={`${s.name}${s.municipality ? ` — ${s.municipality}` : ""}`}
                >
                  <CampoClicavel id={s.id} valor={s.name} onOpenStation={onOpenStation} className="text-left font-semibold underline-offset-2 hover:underline" />
                  {mostraMunicipio && <span className="block text-[10px] font-normal opacity-75 sm:text-[11px]">{s.municipality}</span>}
                  {susp && <SeloSuspensao s={susp} compacto />}
                </td>
                <td className={`${TD_NUM} font-bold ${susp ? "line-through" : ""}`} style={{ backgroundColor: bg, color: cor ?? "#111827" }}>
                  {rajadaKmh !== null ? rajadaKmh.toFixed(1) : "—"}
                </td>
                <td className={`${TD_NUM} ${susp ? "line-through" : ""}`} style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}>
                  {vento !== null ? (Math.round(vento * 3.6 * 10) / 10).toFixed(1) : "—"}
                </td>
                <td className={`${TD_NUM} text-center`} style={{ backgroundColor: bg, color: cor ?? "#374151" }}>
                  <span className="inline-flex items-center justify-center gap-1">
                    <Bussola graus={direcao} />
                    {direcao !== null && <span>{`${Math.round(direcao)}° ${pontoCardeal(direcao)}`}</span>}
                  </span>
                </td>
                <td className={`${TD_UMA_LINHA} text-center font-semibold`} style={{ backgroundColor: bg, color: cor ?? "#9ca3af" }}>
                  {faixa?.label ?? "—"}
                </td>
                <td className={`${TD_UMA_LINHA} font-semibold`} style={{ backgroundColor: bg, color: cor ?? (SOURCE_COLORS[s.source] ?? "#374151") }} title={SOURCE_LABELS[s.source] ?? s.source}>
                  <CampoClicavel id={s.id} valor={SOURCE_LABELS[s.source] ?? s.source} onOpenStation={onOpenStation} />
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={STATION_TYPE_LABELS[s.station_type] ?? s.station_type}>
                  {STATION_TYPE_LABELS[s.station_type] ?? s.station_type}
                </td>
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={redecOf(s.municipality)}>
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
      {sorted.length === 0 && (
        <div className="p-6 text-center text-sm text-gray-400">Nenhuma estação com dado de vento encontrada.</div>
      )}
      <div className="sticky left-0 flex w-full max-w-[100vw] flex-wrap items-center gap-2 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
        <span>Situação (classificação pela rajada, referência CEMADEN-RJ):</span>
        {FAIXAS_RAJADA.slice().reverse().map(({ faixa }) => (
          <span key={faixa.label} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: faixa.bg }} />
            {faixa.label}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: FAIXA_ATRASADA.bg }} />
          {FAIXA_ATRASADA.label} (&gt; {HORAS_ATRASO_VENTO}h sem atualizar)
        </span>
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-amber-700 sm:text-xs">
        ⏱ <b>Estações do Wunderground</b> (fonte “DCM/Wunderground”): atualização limitada a uma vez a cada <b>2 horas</b> (cota diária da API); a hora da leitura aparece na própria linha.
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-500 sm:text-xs">
        {FAIXAS_RAJADA.map((_, i) => rotuloComFaixa(i)).reverse().join(" · ")}. Estação sem
        leitura há mais de {HORAS_ATRASO_VENTO}h aparece cinza (&ldquo;Atrasada&rdquo;) em vez da cor da rajada — dado velho
        não deve parecer dado do momento — e vai sempre pro fim da lista, em qualquer ordenação escolhida. Só
        aparecem aqui estações que reportam velocidade, rajada ou direção do vento. Vento é guardado em m/s e
        exibido em km/h, igual ao resto do painel. Clique num cabeçalho pra ordenar; arraste a borda direita pra
        ajustar a largura da coluna.{" "}
        <button type="button" onClick={resetAll} className="underline hover:text-gray-600">
          Restaurar larguras
        </button>
      </div>
    </div>
  );
});

export default VentosTable;
