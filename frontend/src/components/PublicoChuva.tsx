"use client";

import { RefreshCw, Search, Share2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import PrecipitationTable from "@/components/PrecipitationTable";
import { TableExportHandle } from "@/components/tableExportHandle";
import { fetchPublicoChuva, normalizeMunicipioName, PublicoChuva as Dados, REDECS, SOURCE_LABELS } from "@/lib/api";

const TZ = "America/Sao_Paulo";
const nomeRegiao = (r: string) => r.charAt(0) + r.slice(1).toLowerCase().replace(/ (i{1,2})$/, (_, x: string) => ` ${x.toUpperCase()}`);
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** Página pública (sem login) com a chuva de todas as estações pluviométricas (03/12/2026, pedido do usuário: link público como o da
 * hidrologia, /rios). Mesma tabela da aba Dados > Precipitação, lendo /api/publico/chuva/; filtros por REDEC, fonte e busca; botão de
 * compartilhar (imagem/texto). Atualiza sozinha a cada 5 min. Estações suspensas por dado espúrio não aparecem. */
export default function PublicoChuva() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [redecs, setRedecs] = useState<string[]>([]);
  const [fontes, setFontes] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [soComChuva, setSoComChuva] = useState(false);
  const tabela = useRef<TableExportHandle>(null);

  // Sem setState síncrono aqui (roda no efeito); o botão marca "carregando" antes de chamar.
  const carregar = useCallback(() => {
    fetchPublicoChuva()
      .then((d) => {
        setDados(d);
        setErro(null);
      })
      .catch(() => setErro("Não foi possível carregar os dados agora. Tente de novo em instantes."))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 5 * 60_000);
    return () => clearInterval(t);
  }, [carregar]);

  const municipioRedecMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const e of dados?.estacoes ?? []) if (e.redec) m[normalizeMunicipioName(e.municipality)] = e.redec;
    return m;
  }, [dados]);

  const opcoesFonte = useMemo(
    () =>
      [...new Set((dados?.estacoes ?? []).map((e) => e.source))]
        .map((s) => ({ value: s, label: SOURCE_LABELS[s] ?? s }))
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    [dados],
  );

  const estacoes = useMemo(() => {
    const q = norm(busca.trim());
    return (dados?.estacoes ?? []).filter(
      (e) =>
        (!redecs.length || redecs.includes(e.redec)) &&
        (!fontes.length || fontes.includes(e.source)) &&
        (!soComChuva || (e.acumulado_24h_mm ?? 0) > 0) &&
        (q.length < 2 || norm(`${e.name} ${e.municipality}`).includes(q)),
    );
  }, [dados, redecs, fontes, busca, soComChuva]);

  const atualizado = dados ? new Date(dados.gerado_em).toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }) : "—";

  return (
    <div className="flex h-screen flex-col bg-gray-50 text-gray-900">
      <header className="bg-[#1f3864] text-white">
        <div className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-cemadenrj.png" alt="CEMADEN-RJ" className="h-8 w-auto self-start sm:h-9" />
          <div className="min-w-0 sm:flex-1">
            <h1 className="text-sm font-extrabold leading-tight sm:text-lg">Chuva nas estações — Estado do Rio de Janeiro</h1>
            <p className="text-[11px] text-blue-100 sm:text-xs">
              CEMADEN-RJ · Defesa Civil RJ · pluviômetros do CEMADEN, INEA, Alerta Rio, INMET, ANA e Defesas Civis municipais
            </p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-gray-200 bg-white px-3 py-2 text-xs sm:px-4 sm:text-sm">
        <div className="flex min-w-[180px] flex-1 items-center gap-1.5 rounded-md border border-gray-300 px-2 py-1 sm:max-w-xs">
          <Search size={14} className="shrink-0 text-gray-400" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Estação ou município" className="w-full outline-none" />
        </div>
        <MultiSelectFilter
          inline
          label="REDEC"
          options={REDECS.map((nome, i) => ({ value: nome, label: `${i + 1} — ${nomeRegiao(nome)}` }))}
          selected={redecs}
          onChange={setRedecs}
        />
        <MultiSelectFilter inline label="Fonte" options={opcoesFonte} selected={fontes} onChange={setFontes} />
        <label className="flex items-center gap-1 text-gray-700">
          <input type="checkbox" checked={soComChuva} onChange={(e) => setSoComChuva(e.target.checked)} />
          só com chuva em 24 h
        </label>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-gray-500">
            {estacoes.length} estações · atualizado {atualizado}
          </span>
          <button
            type="button"
            onClick={() => {
              setCarregando(true);
              carregar();
            }}
            disabled={carregando}
            className="rounded border border-gray-300 p-1 text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            title="Atualizar agora (a página também atualiza sozinha a cada 5 min)"
            aria-label="Atualizar"
          >
            <RefreshCw size={14} className={carregando ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={() => tabela.current?.compartilhar?.()}
            disabled={!dados}
            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            title="Gerar imagem ou texto para WhatsApp/Telegram"
          >
            <Share2 size={14} /> Compartilhar
          </button>
        </div>
      </div>

      {erro && <div className="bg-red-50 px-4 py-2 text-xs text-red-700">{erro}</div>}

      <div className="min-h-0 flex-1">
        {!dados && !erro ? (
          <p className="p-6 text-center text-sm text-gray-500">Carregando…</p>
        ) : (
          <PrecipitationTable ref={tabela} stations={estacoes} municipioRedecMap={municipioRedecMap} />
        )}
      </div>

      <footer className="border-t border-gray-200 bg-white px-3 py-1 text-[10px] text-gray-500 sm:px-4 sm:py-1.5 sm:text-xs">
        <span className="sm:hidden">Cor = chuva em 1 h · cinza = atrasada · mm, hora de Brasília · dados automáticos, sem validação prévia.</span>
        <span className="hidden sm:inline">Linha colorida pela chuva em 1 h (azul fraca, amarelo moderada, laranja forte, vermelho muito forte; cinza = dado atrasado). Valores em
        mm, hora de Brasília. Dados automáticos, sem validação prévia; estações com defeito conhecido são retiradas pela equipe do CEMADEN-RJ.</span>
      </footer>
    </div>
  );
}
