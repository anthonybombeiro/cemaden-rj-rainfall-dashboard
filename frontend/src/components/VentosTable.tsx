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
import { ShareData, ShareGrupo } from "@/lib/shareExport";
import { horaCompleta, horaCurta } from "@/lib/tabelaChuvaEstilo";
import { useColumnWidths } from "@/lib/useColumnWidths";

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
      <svg viewBox="0 0 24 24" width={18} height={18}>
        <circle cx={12} cy={12} r={10} fill="none" stroke="#e5e7eb" strokeWidth={1.5} />
        <g transform={`rotate(${graus} 12 12)`}>
          <path d="M12 4 L15 13 L12 11 L9 13 Z" fill="#0369a1" />
        </g>
      </svg>
    </span>
  );
}

const COLUNAS_TEXTO = new Set(["name", "municipality", "redec", "source", "situacao", "updated"]);

// Grade completa (mesmo padrão de Sirenes, pedido do usuário 2026-09-29) —
// border em toda célula, não só border-bottom.
const TH = "sticky top-0 z-20 border border-gray-300 bg-gray-100 px-1.5 py-1 align-bottom leading-tight sm:py-1.5 text-[10px] font-semibold text-gray-700 sm:text-[11px] lg:text-xs 2xl:text-[13px]";
const TH_ORDENAVEL = `${TH} cursor-pointer select-none whitespace-normal break-words`;
const TD = "border border-gray-200 px-1 py-0.5 align-middle tabular-nums sm:px-1.5 sm:py-1";

// 02/12/2026: larguras por tamanho de tela (celular, tablet, notebook, monitor largo) e data/hora curta (01/12 22:24).
const W_DESKTOP: Record<string, number> = {
  estacao: 170, municipio: 124, rajada: 84, vento: 80, direcao: 116, situacao: 96,
  redec: 132, fonte: 104, tipo: 100, atualizado: 88,
};
const W_LARGO: Record<string, number> = {
  estacao: 200, municipio: 140, rajada: 96, vento: 92, direcao: 130, situacao: 104,
  redec: 146, fonte: 116, tipo: 110, atualizado: 100,
};
const W_TABLET: Record<string, number> = {
  estacao: 140, municipio: 108, rajada: 74, vento: 70, direcao: 104, situacao: 88,
  redec: 120, fonte: 92, tipo: 88, atualizado: 78,
};
const W_MOBILE: Record<string, number> = {
  estacao: 112, municipio: 96, rajada: 66, vento: 62, direcao: 96, situacao: 82,
  redec: 110, fonte: 84, tipo: 80, atualizado: 70,
};
const ORDEM_COLUNAS = ["estacao", "municipio", "rajada", "vento", "direcao", "situacao", "redec", "fonte", "tipo", "atualizado"] as const;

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
  const { widths: w, setWidth, resetWidth, resetAll } = useColumnWidths("larguras-ventos-v3", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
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
    return copy;
  }, [filtered, sortKey, sortAsc, municipioRedecMap]);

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
    const estacoesImagem = sorted.slice(0, LINHAS_IMAGEM);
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
    const timestamps = estacoesImagem.map((s) => mostRecentUpdate(s)).filter((t): t is string => t !== null);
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

  return (
    <div className="h-full w-full overflow-auto bg-white">
      <table className="border-collapse text-[11px] leading-tight sm:text-xs lg:text-[13px] 2xl:text-sm" style={{ tableLayout: "fixed", width: larguraTotal }}>
        <colgroup>
          {ORDEM_COLUNAS.map((k) => (
            <col key={k} style={{ width: w[k] }} />
          ))}
          <col style={{ width: W_HISTORICO }} />
        </colgroup>
        <thead className="text-left">
          <tr>
            <th
              className={`${TH_ORDENAVEL} left-0 z-30 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
              style={{ width: w.estacao, maxWidth: w.estacao, minWidth: w.estacao }}
              onClick={() => toggleSort("name")}
            >
              Estação{arrow("name")}
              {resizer("estacao")}
            </th>
            <th className={TH_ORDENAVEL} style={{ width: w.municipio, maxWidth: w.municipio, minWidth: w.municipio }} onClick={() => toggleSort("municipality")}>
              Município{arrow("municipality")}
              {resizer("municipio")}
            </th>
            <th
              className={`${TH_ORDENAVEL} text-right`}
              style={{ width: w.rajada, maxWidth: w.rajada, minWidth: w.rajada }}
              onClick={() => toggleSort("vento_rajada_ms")}
              title="Rajada de vento"
            >
              Rajada (km/h){arrow("vento_rajada_ms")}
              {resizer("rajada")}
            </th>
            <th
              className={`${TH_ORDENAVEL} text-right`}
              style={{ width: w.vento, maxWidth: w.vento, minWidth: w.vento }}
              onClick={() => toggleSort("vento_ms")}
              title="Velocidade do vento"
            >
              Vento (km/h){arrow("vento_ms")}
              {resizer("vento")}
            </th>
            <th
              className={`${TH_ORDENAVEL} text-center`}
              style={{ width: w.direcao, maxWidth: w.direcao, minWidth: w.direcao }}
              onClick={() => toggleSort("vento_dir_graus")}
              title="Direção do vento (° e posição na roda dos ventos)"
            >
              Direção (°){arrow("vento_dir_graus")}
              {resizer("direcao")}
            </th>
            <th
              className={`${TH_ORDENAVEL} text-center`}
              style={{ width: w.situacao, maxWidth: w.situacao, minWidth: w.situacao }}
              onClick={() => toggleSort("situacao")}
              title="Classificação pela rajada (ver legenda no rodapé)"
            >
              Situação{arrow("situacao")}
              {resizer("situacao")}
            </th>
            <th className={TH_ORDENAVEL} style={{ width: w.redec, maxWidth: w.redec, minWidth: w.redec }} onClick={() => toggleSort("redec")}>
              REDEC{arrow("redec")}
              {resizer("redec")}
            </th>
            <th className={TH_ORDENAVEL} style={{ width: w.fonte, maxWidth: w.fonte, minWidth: w.fonte }} onClick={() => toggleSort("source")}>
              Fonte{arrow("source")}
              {resizer("fonte")}
            </th>
            <th className={TH} style={{ width: w.tipo, maxWidth: w.tipo, minWidth: w.tipo }}>
              Tipo
              {resizer("tipo")}
            </th>
            <th className={TH_ORDENAVEL} style={{ width: w.atualizado, maxWidth: w.atualizado, minWidth: w.atualizado }} onClick={() => toggleSort("updated")}>
              Atualizado em{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th className={`${TH} text-center`} style={{ width: W_HISTORICO, maxWidth: W_HISTORICO, minWidth: W_HISTORICO }} title="Abrir em nova aba">
              Histórico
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
            const faixa = faixaDaRajada(rajadaKmh, estaAtrasadoVento(updated));
            const bgFundo = faixa?.bg ?? "#ffffff";
            const corTexto = faixa?.text;
            return (
              <tr key={`${s.source}-${s.id}`} title={faixa?.label}>
                <td
                  className={`${TD} sticky left-0 z-10 font-medium shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ width: w.estacao, maxWidth: w.estacao, minWidth: w.estacao, backgroundColor: bgFundo, color: corTexto ?? "#111827" }}
                >
                  <CampoClicavel id={s.id} valor={s.name} onOpenStation={onOpenStation} className="text-left text-sedec-600 underline-offset-2 hover:underline" />
                </td>
                <td className={TD} style={{ width: w.municipio, maxWidth: w.municipio, minWidth: w.municipio, backgroundColor: bgFundo, color: corTexto ?? "#4b5563" }}>
                  <CampoClicavel id={s.id} valor={s.municipality || "—"} onOpenStation={onOpenStation} />
                </td>
                <td className={`${TD} text-right font-semibold`} style={{ backgroundColor: bgFundo, color: corTexto ?? "#111827" }}>
                  {rajadaKmh !== null ? rajadaKmh.toFixed(1) : "—"}
                </td>
                <td className={`${TD} text-right`} style={{ backgroundColor: bgFundo, color: corTexto ?? "#1f2937" }}>
                  {vento !== null ? (Math.round(vento * 3.6 * 10) / 10).toFixed(1) : "—"}
                </td>
                <td className={TD} style={{ backgroundColor: bgFundo }}>
                  <div className="flex items-center justify-center gap-1.5">
                    <Bussola graus={direcao} />
                    <span style={{ color: corTexto ?? "#374151" }}>{direcao !== null ? `${Math.round(direcao)}° ${pontoCardeal(direcao)}` : "—"}</span>
                  </div>
                </td>
                <td className={`${TD} text-center font-semibold`} style={{ backgroundColor: bgFundo, color: corTexto ?? "#9ca3af" }}>
                  {faixa?.label ?? "—"}
                </td>
                <td className={TD} style={{ backgroundColor: bgFundo, color: corTexto ?? "#6b7280" }}>
                  <CampoClicavel id={s.id} valor={redecOf(s.municipality) || "—"} onOpenStation={onOpenStation} />
                </td>
                <td
                  className={`${TD} font-semibold`}
                  style={{ backgroundColor: bgFundo, color: corTexto ?? (SOURCE_COLORS[s.source] ?? "#374151") }}
                  title={s.source}
                >
                  <CampoClicavel id={s.id} valor={SOURCE_LABELS[s.source] ?? s.source} onOpenStation={onOpenStation} />
                </td>
                <td className={TD} style={{ backgroundColor: bgFundo, color: corTexto ?? "#4b5563" }}>
                  <CampoClicavel id={s.id} valor={STATION_TYPE_LABELS[s.station_type] ?? s.station_type} onOpenStation={onOpenStation} />
                </td>
                <td className={TD} style={{ backgroundColor: bgFundo, color: corTexto ?? atraso.color }} title={atraso.label}>
                  {updated ? horaCurta(updated) : "—"}
                </td>
                <td className={`${TD} text-center`} style={{ backgroundColor: bgFundo }}>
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
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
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
      <div className="border-t border-gray-100 p-2 text-xs text-amber-700">
        ⏱ <b>Estações do Wunderground</b> (fonte “DCM/Wunderground”): atualização limitada a uma vez a cada <b>2 horas</b> (cota diária da API); a hora da leitura aparece na própria linha.
      </div>
      <div className="border-t border-gray-100 p-2 text-xs text-gray-400">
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
