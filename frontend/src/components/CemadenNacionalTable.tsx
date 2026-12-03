"use client";

import { forwardRef, useImperativeHandle, useMemo, useState } from "react";

import ColumnResizer from "@/components/ColumnResizer";
import CompartilharChuva, { LinhaChuva } from "@/components/CompartilharChuva";
import { CampoClicavel } from "@/components/EstacaoCellLinks";
import { TableExportHandle } from "@/components/tableExportHandle";
import {
  CemadenNacionalStation,
  getChuva1hFaixa,
  getChuva24hNivel,
  getDelayFaixaSalvar,
  getDelayStatus,
  normalizeMunicipioName,
} from "@/lib/api";
import { downloadCsv } from "@/lib/csvExport";
import { horaCompleta, horaCurta, nomeRedec, TABELA, TD_NUM, TD_TXT, TD_UMA_LINHA, TH, TH_ORDENADA } from "@/lib/tabelaChuvaEstilo";
import { useColumnWidths } from "@/lib/useColumnWidths";
import SeloSuspensao, { LINHA_SUSPENSA } from "@/components/SeloSuspensao";
import { suspensasNoFim, useSuspensoes } from "@/lib/suspensoes";

// Tabela "CEMADEN Nacional" (pedido de 03/10/2026): espelha a tabela da Rede
// Salvar — acumulados OFICIAIS da fonte, linhas ordenadas pela chuva de 1 h
// (maior primeiro), sem as colunas Rede e UF; REDEC e hora da atualização
// depois dos dados e o código da estação por último.

const JANELAS = ["1", "3", "6", "12", "24", "48", "72", "96"] as const;

function formatMm(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return (Math.round(value * 10) / 10).toFixed(1);
}

const COLUNAS_TEXTO = new Set(["name", "municipality", "redec", "updated", "codigo"]);

// 02/12/2026: Município virou a 2ª linha da célula Estação (sem coluna própria) e há larguras próprias para tablet.
const W_DESKTOP: Record<string, number> = { estacao: 200, janela: 52, redec: 138, atualizado: 88, codigo: 100 };
const W_LARGO: Record<string, number> = { estacao: 240, janela: 60, redec: 150, atualizado: 100, codigo: 110 };
const W_TABLET: Record<string, number> = { estacao: 160, janela: 47, redec: 128, atualizado: 78, codigo: 88 };
const W_MOBILE: Record<string, number> = { estacao: 122, janela: 42, redec: 114, atualizado: 70, codigo: 80 };

const CemadenNacionalTable = forwardRef<
  TableExportHandle,
  {
    stations: CemadenNacionalStation[];
    municipioRedecMap?: Record<string, string>;
    onOpenStation: (id: number) => void;
  }
>(function CemadenNacionalTable({ stations, municipioRedecMap = {}, onOpenStation }, ref) {
  const { widths: w, setWidth, resetWidth, resetAll, colW } = useColumnWidths("larguras-cemaden-nacional-v2", W_DESKTOP, W_MOBILE, W_TABLET, W_LARGO);
  // Padrão pedido: chuva de 1 h, da maior para a menor.
  const [sortKey, setSortKey] = useState<string>("1");
  const [sortAsc, setSortAsc] = useState(false);
  const redecOf = (municipality: string) => municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";
  const { suspensaoDe } = useSuspensoes();
  const nomeCompleto = (s: CemadenNacionalStation) => (s.tipo_cemaden ? `${s.name} [${s.tipo_cemaden}]` : s.name);

  const sorted = useMemo(() => {
    const copy = [...stations];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name);
      else if (sortKey === "municipality") cmp = a.municipality.localeCompare(b.municipality);
      else if (sortKey === "redec") cmp = redecOf(a.municipality).localeCompare(redecOf(b.municipality));
      else if (sortKey === "updated") cmp = (a.referencia ?? "").localeCompare(b.referencia ?? "");
      else if (sortKey === "codigo") cmp = (a.codigo || "").localeCompare(b.codigo || "");
      else {
        const va = sortKey === "ultimo" ? a.ultimo_mm : a.oficial[sortKey];
        const vb = sortKey === "ultimo" ? b.ultimo_mm : b.oficial[sortKey];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        cmp = va - vb;
      }
      return sortAsc ? cmp : -cmp;
    });
    return suspensasNoFim(copy, (x) => !!suspensaoDe(x.id, "chuva")); // suspensa (dado espúrio) vai para o fim
  }, [stations, sortKey, sortAsc, municipioRedecMap, suspensaoDe]);

  const toggleSort = (key: string) => {
    if (key === sortKey) setSortAsc((v) => !v);
    else {
      setSortKey(key);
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
    const headers = [
      "Estação",
      "Tipo",
      "Município",
      "Últ. (mm)",
      ...JANELAS.map((j) => `${j}h (mm)`),
      "REDEC",
      "Atualizado em",
      "Qualidade",
      "Código",
    ];
    const rows = sorted.map((s) => [
      s.name,
      s.tipo_cemaden,
      s.municipality || "",
      s.ultimo_mm ?? "",
      ...JANELAS.map((j) => s.oficial[j] ?? ""),
      redecOf(s.municipality),
      horaCompleta(s.referencia),
      s.qualidade ?? "",
      s.codigo || "",
    ]);
    downloadCsv(`cemaden-nacional-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };
  // Compartilhar (03/12/2026): acumulados oficiais da fonte; suspensas nunca entram.
  const [compartilhando, setCompartilhando] = useState(false);
  const linhasChuva = (): LinhaChuva[] =>
    stations
      .filter((s) => !suspensaoDe(s.id, "chuva"))
      .map((s) => ({
        id: s.id,
        nome: s.name,
        municipio: s.municipality,
        redec: redecOf(s.municipality).toUpperCase(),
        hora: s.referencia,
        atrasada: getDelayStatus(s.referencia).atrasado,
        chuva1h: s.oficial["1"] ?? null,
        v: Object.fromEntries(JANELAS.map((j) => [j, s.oficial[j] ?? null])),
      }));
  useImperativeHandle(ref, () => ({ exportar, compartilhar: () => setCompartilhando(true) }));

  const thBase = TH;
  const totalW = w.estacao + colW("janela", "ult") + JANELAS.reduce((soma, j) => soma + colW("janela", j), 0) + w.redec + w.atualizado + w.codigo;

  return (
    <div className="h-full w-full overflow-auto bg-white">
      {compartilhando && (
        <CompartilharChuva
          chave="cemaden-nacional"
          titulo="CEMADEN"
          fonteTexto="Fonte: CEMADEN (MCTI) · CEMADEN-RJ - SEDEC · hora de Brasília"
          colunas={JANELAS.map((j) => ({ key: j, label: `${j} h` }))}
          ordemPadrao="1"
          linhas={linhasChuva()}
          onClose={() => setCompartilhando(false)}
        />
      )}
      <table
        className={TABELA}
        style={{ tableLayout: "fixed", width: totalW }}
      >
        <colgroup>
          <col style={{ width: w.estacao }} />
          <col style={{ width: colW("janela", "ult") }} />
          {JANELAS.map((j) => (
            <col key={j} style={{ width: colW("janela", j) }} />
          ))}
          <col style={{ width: w.redec }} />
          <col style={{ width: w.atualizado }} />
          <col style={{ width: w.codigo }} />
        </colgroup>
        <thead className="text-left">
          <tr>
            <th
              className={`${thBase} z-30 px-1.5 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)] sm:px-2`}
              style={{ left: 0 }}
            >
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
            <th
              className={`${thBase} px-1 text-right ${thOrd("ultimo")}`}
              onClick={() => toggleSort("ultimo")}
              title="Última leitura (10 min) informada pela estação"
            >
              Últ.{arrow("ultimo")}
              {resizer("janela", "ult")}
            </th>
            {JANELAS.map((j) => (
              <th
                key={j}
                className={`${thBase} px-1 text-right ${thOrd(j)} ${j === "1" ? "font-bold text-gray-900" : ""}`}
                onClick={() => toggleSort(j)}
                title={`Acumulado oficial nas últimas ${j} h (valor da própria fonte)${j === "1" ? " — define a cor da linha e a ordem padrão" : ""}`}
              >
                {j} h{arrow(j)}
                {resizer("janela", j)}
              </th>
            ))}
            <th className={`${thBase} px-1.5 ${thOrd("redec")}`} onClick={() => toggleSort("redec")}>
              REDEC{arrow("redec")}
              {resizer("redec")}
            </th>
            <th className={`${thBase} px-1.5 ${thOrd("updated")}`} onClick={() => toggleSort("updated")} title="Data e hora da última leitura (hora de Brasília)">
              Atualizado{arrow("updated")}
              {resizer("atualizado")}
            </th>
            <th className={`${thBase} px-1.5 ${thOrd("codigo")}`} onClick={() => toggleSort("codigo")}>
              Código{arrow("codigo")}
              {resizer("codigo")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => {
            const atraso = getDelayStatus(s.referencia);
            const faixaAtraso = getDelayFaixaSalvar(s.referencia);
            const mostraRelogio = faixaAtraso.faixa !== "ok" && faixaAtraso.faixa !== "sem";
            const susp = suspensaoDe(s.id, "chuva");
            const faixa1h = susp ? null : getChuva1hFaixa(s.oficial["1"], atraso.atrasado);
            const bg = susp ? LINHA_SUSPENSA.backgroundColor : (faixa1h?.bg ?? "#ffffff");
            const cor = susp ? LINHA_SUSPENSA.color : faixa1h?.text;
            const nivel = getChuva24hNivel(s.oficial["24"]);
            const invalido = s.qualidade === "invalido";
            const suspeito = s.qualidade === "suspeito";
            return (
              <tr key={s.id} title={faixa1h?.label}>
                <td
                  className={`${TD_TXT} sticky z-10 shadow-[2px_0_3px_-1px_rgba(0,0,0,0.15)]`}
                  style={{ left: 0, backgroundColor: bg, color: cor ?? "#111827" }}
                  title={`${nomeCompleto(s)}${s.municipality ? ` — ${s.municipality}` : ""}`}
                >
                  <CampoClicavel
                    id={s.id}
                    valor={nomeCompleto(s)}
                    onOpenStation={onOpenStation}
                    className="text-left font-semibold underline-offset-2 hover:underline"
                    title="Ver histórico desta estação"
                  />
                  {s.municipality && <span className="block text-[10px] font-normal opacity-75 sm:text-[11px]">{s.municipality}</span>}
                  {susp && <SeloSuspensao s={susp} compacto />}
                </td>
                <td
                  className={TD_NUM}
                  style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                  title={
                    invalido || suspeito
                      ? `Leitura ${invalido ? "inválida" : "suspeita"}: ${s.qualidade_motivo}`
                      : undefined
                  }
                >
                  <span className={invalido ? "line-through" : undefined}>
                    {(invalido || suspeito) && <span className="mr-0.5">⚠</span>}
                    {formatMm(s.ultimo_mm)}
                  </span>
                </td>
                {JANELAS.map((j) => (
                  <td
                    key={j}
                    className={`${susp ? "line-through " : ""}${TD_NUM} ${j === "1" ? "font-bold" : ""}`}
                    style={{ backgroundColor: bg, color: cor ?? "#1f2937" }}
                  >
                    {j === "24" ? (
                      <span className="inline-flex items-center justify-end gap-1">
                        {nivel && (
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: nivel.color }}
                            title={nivel.label}
                          />
                        )}
                        {formatMm(s.oficial[j])}
                      </span>
                    ) : (
                      formatMm(s.oficial[j])
                    )}
                  </td>
                ))}
                <td className={TD_UMA_LINHA} style={{ backgroundColor: bg, color: cor ?? "#4b5563" }} title={redecOf(s.municipality)}>
                  {nomeRedec(redecOf(s.municipality))}
                </td>
                <td
                  className={`${TD_UMA_LINHA} tabular-nums`}
                  style={{
                    backgroundColor: bg,
                    color: mostraRelogio ? faixaAtraso.color : (cor ?? faixaAtraso.color),
                    fontWeight: mostraRelogio ? 700 : undefined,
                  }}
                  title={`${horaCompleta(s.referencia)} — ${faixaAtraso.label}`}
                >
                  {mostraRelogio && <span className="mr-0.5">🕒</span>}
                  {horaCurta(s.referencia)}
                </td>
                <td
                  className={`${TD_UMA_LINHA} font-mono text-[10px] sm:text-[11px]`}
                  style={{ backgroundColor: bg, color: cor ?? "#374151" }}
                >
                  {s.codigo || (s.idestacao != null ? `id ${s.idestacao}` : "—")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sorted.length === 0 && (
        <div className="p-6 text-center text-sm text-gray-400">Nenhuma estação do CEMADEN Nacional encontrada.</div>
      )}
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
      <div className="sticky left-0 flex w-full max-w-[100vw] flex-wrap items-center gap-3 border-t border-gray-100 bg-white px-3 py-2 text-[10px] text-gray-500 sm:text-[11px]">
        <span>Hora da atualização (🕒 = dado atrasado):</span>
        {[
          { c: "#1e3a8a", l: "mais de 4 h e menos de 120 h" },
          { c: "#808000", l: "mais de 120 h e menos de 30 dias" },
          { c: "#7e22ce", l: "mais de 30 dias" },
          { c: "#dc2626", l: "data/hora no futuro" },
        ].map((f) => (
          <span key={f.l} className="flex items-center gap-1 font-semibold" style={{ color: f.c }}>
            🕒 <span className="font-normal text-gray-500">{f.l}</span>
          </span>
        ))}
        <span>⚠ = leitura suspeita/inválida (barrada na qualificação).</span>
      </div>
      <div className="sticky left-0 w-full max-w-[100vw] border-t border-gray-100 p-2 text-[11px] text-gray-500 sm:text-xs">
        Valores <strong>oficiais</strong> do CEMADEN Nacional (acumulados calculados pela própria fonte, os mesmos da
        Rede Salvar), ordenados pela chuva de 1 h. Estações [A/B] pluviométricas, [H] hidrológicas e [G] geotécnicas
        (H e G também medem chuva). A fonte não informa o nível do rio nem a umidade do solo neste serviço. O código
        da estação é preenchido aos poucos (consulta ao mapa do CEMADEN a cada coleta). Clique em qualquer cabeçalho
        para ordenar.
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

export default CemadenNacionalTable;
