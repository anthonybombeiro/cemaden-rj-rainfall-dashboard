"use client";

import { useEffect, useMemo, useState } from "react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import ShareModal from "@/components/ShareModal";
import { getChuva1hFaixa, REDECS } from "@/lib/api";
import { ALTURA_POR_PROPORCAO, Proporcao, ShareData } from "@/lib/shareExport";
import { nomeRedec } from "@/lib/tabelaChuvaEstilo";

// Compartilhar as tabelas de chuva como imagem/texto (03/12/2026, pedido do usuário: "como fizemos com a tabela de monitoramento de rios, em
// todas as tabelas de todas as fontes"). Um só componente para Precipitação (todas as fontes), CEMADEN Nacional e cada rede (CEMADEN-RJ, INEA,
// Alerta Rio, INMET...): cada tabela entrega as SUAS colunas de chuva e as linhas já normalizadas. Mesmo cartão das demais artes; linhas
// pintadas pela chuva de 1 h com a legenda do portal de sirenes do CEMADEN-RJ (a mesma das tabelas e das imagens que o plantão já envia).
// Estações suspensas (dado espúrio) nunca entram. A escolha (colunas, ordem, filtros) fica lembrada por tabela neste navegador.

export type ColunaChuva = { key: string; label: string };
export type LinhaChuva = {
  id: number;
  nome: string;
  municipio: string;
  /** Nome da REDEC em maiúsculas (ex.: "METROPOLITANA"); "" quando não há. */
  redec: string;
  /** ISO da última leitura. */
  hora: string | null;
  atrasada: boolean;
  /** Chuva de 1 h que pinta a linha (a mesma coluna que pinta a tabela). */
  chuva1h: number | null;
  /** Fonte, para a tabela de todas as fontes (ex.: "INEA"). */
  fonte?: string;
  v: Record<string, number | null | undefined>;
};

const TZ = "America/Sao_Paulo";
const ORCAMENTO_LINHAS: Record<Proporcao, number> = { "3:4": 45, "1:1": 32, "4:3": 22 };
const LIMITE_TEXTO = 30;
const FAIXAS = [
  { min: 50.01, bg: "#CC0000", text: "#ffffff", rotulo: "Muito forte (> 50 mm/h)", emoji: "🟥" },
  { min: 25.1, bg: "#FFA600", text: "#1f2937", rotulo: "Forte (25,1–50)", emoji: "🟧" },
  { min: 5.1, bg: "#FFFF66", text: "#1f2937", rotulo: "Moderada (5,1–25)", emoji: "🟨" },
  { min: 0.2, bg: "#63B8FF", text: "#1f2937", rotulo: "Fraca (0,2–5)", emoji: "🟦" },
];

const fmt = (v: number | null | undefined) => (v == null ? "—" : (Math.round(v * 10) / 10).toFixed(1).replace(".", ","));
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const nomeRegiao = (r: string) => r.charAt(0) + r.slice(1).toLowerCase().replace(/ (i{1,2})$/, (_, x: string) => ` ${x.toUpperCase()}`);
const horaCurta = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—";
const emojiDe = (l: LinhaChuva) => (l.atrasada ? "⬜" : (FAIXAS.find((f) => (l.chuva1h ?? -1) >= f.min)?.emoji ?? "▫️"));

type Escolha = { colunas: string[]; ordem: string; soComChuva: boolean; semAtrasadas: boolean; redecs: string[]; municipios: string[]; estacoes: string[]; maximo: number };

function lerEscolha(chave: string): Partial<Escolha> {
  try {
    return JSON.parse(localStorage.getItem(chave) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export default function CompartilharChuva({
  chave,
  titulo,
  fonteTexto,
  colunas,
  colunasPadrao,
  ordemPadrao,
  linhas,
  comMunicipio = true,
  comFonte = false,
  onClose,
}: {
  /** Identifica a tabela (lembra a escolha por tabela). */
  chave: string;
  /** Ex.: "Precipitação — todas as fontes", "CEMADEN-RJ", "Alerta Rio". */
  titulo: string;
  fonteTexto: string;
  colunas: ColunaChuva[];
  colunasPadrao?: string[];
  ordemPadrao: string;
  linhas: LinhaChuva[];
  /** Redes de uma cidade só (Alerta Rio, Niterói, Macaé) não repetem município e REDEC. */
  comMunicipio?: boolean;
  comFonte?: boolean;
  onClose: () => void;
}) {
  const CHAVE = `cemaden.chuva.compartilhar.${chave}`;
  const [escolha, setEscolha] = useState<Escolha>(() => {
    const s = lerEscolha(CHAVE);
    const validas = (s.colunas ?? []).filter((k) => colunas.some((c) => c.key === k));
    return {
      colunas: validas.length ? validas : (colunasPadrao ?? colunas.map((c) => c.key)).filter((k) => colunas.some((c) => c.key === k)),
      ordem: s.ordem && colunas.some((c) => c.key === s.ordem) ? s.ordem : ordemPadrao,
      soComChuva: s.soComChuva ?? true,
      semAtrasadas: s.semAtrasadas ?? false,
      redecs: s.redecs ?? [],
      municipios: s.municipios ?? [],
      estacoes: s.estacoes ?? [],
      maximo: s.maximo ?? 0,
    };
  });
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(escolha));
    } catch {
      /* sem armazenamento: segue sem lembrar */
    }
  }, [CHAVE, escolha]);
  const mudar = (p: Partial<Escolha>) => setEscolha((e) => ({ ...e, ...p }));

  const cols = colunas.filter((c) => escolha.colunas.includes(c.key));
  const rotuloOrdem = colunas.find((c) => c.key === escolha.ordem)?.label ?? "";
  // No texto (WhatsApp/Telegram) só cabem poucas janelas por linha: a da ordem + 1 h, 24 h e 96 h (as que o plantão mais cita).
  const colsTexto = useMemo(() => {
    const curtas = colunas.filter((c) => c.key === escolha.ordem || ["1 h", "24 h", "96 h"].includes(c.label));
    return curtas.length ? curtas : colunas.slice(0, 3);
  }, [colunas, escolha.ordem]);

  // Funil: REDEC → município → estação; vazio = todos. Depois "só com chuva" (na coluna que ordena), atrasadas e o máximo de linhas.
  const { opcoesMunicipios, opcoesEstacoes, finais, totalAntesDoMaximo } = useMemo(() => {
    const porRedec = escolha.redecs.length ? linhas.filter((l) => escolha.redecs.includes(l.redec)) : linhas;
    const opcoesMunicipios = [...new Set(porRedec.map((l) => l.municipio).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const muns = escolha.municipios.filter((m) => opcoesMunicipios.includes(m));
    const porMun = muns.length ? porRedec.filter((l) => muns.includes(l.municipio)) : porRedec;
    const ids = escolha.estacoes.filter((id) => porMun.some((l) => String(l.id) === id));
    let base = ids.length ? porMun.filter((l) => ids.includes(String(l.id))) : porMun;
    if (escolha.semAtrasadas) base = base.filter((l) => !l.atrasada);
    if (escolha.soComChuva && !ids.length) base = base.filter((l) => (l.v[escolha.ordem] ?? 0) > 0);
    const ordenadas = [...base].sort((a, b) => (b.v[escolha.ordem] ?? -1) - (a.v[escolha.ordem] ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
    return {
      opcoesMunicipios,
      opcoesEstacoes: porMun,
      totalAntesDoMaximo: ordenadas.length,
      finais: escolha.maximo > 0 ? ordenadas.slice(0, escolha.maximo) : ordenadas,
    };
  }, [linhas, escolha]);

  const ultima = finais.reduce<number>((m, l) => {
    const t = Date.parse(l.hora ?? "");
    return Number.isFinite(t) && t > m ? t : m;
  }, 0);
  const dataHora = ultima ? new Date(ultima).toLocaleString("pt-BR", { timeZone: TZ }) : new Date().toLocaleString("pt-BR", { timeZone: TZ });
  const mostrarRedec = comMunicipio;

  const texto = useMemo(() => {
    const L = [`*Chuva — ${titulo}*`, `Dados de: ${dataHora} · ordenado por ${rotuloOrdem} (mm)`, ""];
    if (!finais.length) L.push("Nenhuma estação com chuva neste filtro.");
    for (const l of finais.slice(0, LIMITE_TEXTO)) {
      const onde = comMunicipio && l.municipio ? ` (${l.municipio})` : "";
      const vals = colsTexto.map((c) => `${c.label} ${fmt(l.v[c.key])}`).join(" · ");
      L.push(`${emojiDe(l)} ${l.nome}${onde}: ${vals}${l.atrasada ? " 🕒" : ""}`);
    }
    if (finais.length > LIMITE_TEXTO) L.push(`… e mais ${finais.length - LIMITE_TEXTO} estações`);
    L.push("", "🟦 fraca · 🟨 moderada · 🟧 forte · 🟥 muito forte (chuva em 1 h) · 🕒 atrasada");
    return L.join("\n");
  }, [finais, colsTexto, titulo, dataHora, rotuloOrdem, comMunicipio]);

  const corpo = (p: Proporcao) => {
    const area = ALTURA_POR_PROPORCAO[p] - 150;
    const linhaH = Math.max(11, Math.min(32, Math.floor(area / (finais.length + 1.6))));
    const fonte = Math.max(7.5, Math.min(14, Math.round(linhaH * 0.55 * 10) / 10));
    // Números dividem no máximo 50% da largura; o nome (município — estação) fica com o que sobra (o mais importante de ler).
    const wNum = cols.length ? Math.min(8, 50 / cols.length) : 8;
    const wRedec = 11;
    const wFonte = 10;
    const wTexto = 100 - wNum * cols.length - 6 - (mostrarRedec ? wRedec : 0) - (comFonte ? wFonte : 0);
    const th = "border border-gray-300 px-0.5 font-semibold";
    return (
      <div className="flex h-full flex-col" style={{ fontSize: fonte }}>
        <div className="min-h-0 flex-1 overflow-hidden">
          <table className="w-full border-collapse" style={{ tableLayout: "fixed" }}>
            <colgroup>
              {mostrarRedec && <col style={{ width: `${wRedec}%` }} />}
              <col style={{ width: `${wTexto}%` }} />
              {comFonte && <col style={{ width: `${wFonte}%` }} />}
              <col style={{ width: "6%" }} />
              {cols.map((c) => <col key={c.key} style={{ width: `${wNum}%` }} />)}
            </colgroup>
            <thead>
              <tr className="bg-blue-200 text-gray-800" style={{ height: linhaH * 1.3 }}>
                {mostrarRedec && <th className={th}>REDEC</th>}
                <th className={`${th} text-left`}>{comMunicipio ? "Município — Estação" : "Estação"}</th>
                {comFonte && <th className={th}>Fonte</th>}
                <th className={th}>Hora</th>
                {cols.map((c) => (
                  <th key={c.key} className={`${th} ${c.key === escolha.ordem ? "bg-blue-300" : ""}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {finais.map((l) => {
                const f = getChuva1hFaixa(l.chuva1h, l.atrasada);
                const td = "border border-gray-300 px-0.5 whitespace-nowrap overflow-hidden";
                return (
                  <tr key={l.id} style={{ height: linhaH, backgroundColor: f?.bg ?? "#ffffff", color: f?.text ?? "#111827" }}>
                    {mostrarRedec && <td className={`${td} truncate text-center text-[0.85em]`}>{l.redec ? nomeRedec(l.redec) : "—"}</td>}
                    <td className={`${td} truncate text-left`}>
                      {comMunicipio && l.municipio ? <b>{l.municipio}</b> : null}
                      {comMunicipio && l.municipio ? <span className="opacity-80"> — {l.nome}</span> : <b>{l.nome}</b>}
                    </td>
                    {comFonte && <td className={`${td} truncate text-center text-[0.8em]`}>{l.fonte ?? ""}</td>}
                    <td className={`${td} text-center tabular-nums`}>{horaCurta(l.hora)}</td>
                    {cols.map((c) => (
                      <td key={c.key} className={`${td} text-center tabular-nums ${c.key === escolha.ordem ? "font-bold" : ""}`}>{fmt(l.v[c.key])}</td>
                    ))}
                  </tr>
                );
              })}
              {!finais.length && (
                <tr>
                  <td colSpan={cols.length + 2 + (mostrarRedec ? 1 : 0) + (comFonte ? 1 : 0)} className="py-6 text-center text-gray-500">
                    Nenhuma estação com chuva neste filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 pt-1.5 text-[10px] text-gray-600">
          <span className="font-semibold text-gray-700">Chuva em 1 h:</span>
          {[...FAIXAS].reverse().map((f) => (
            <span key={f.rotulo} className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/10" style={{ backgroundColor: f.bg }} />
              {f.rotulo}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/10" style={{ backgroundColor: "#BEBEBE" }} />
            Atrasada (sem dado recente)
          </span>
          <span>· valores em mm · colunas = acumulado nas últimas horas</span>
        </div>
      </div>
    );
  };

  const opcoesRedec = REDECS.map((nome, i) => ({ value: nome, label: `${i + 1} — ${nomeRegiao(nome)}` }));
  const dadosShare: ShareData = {
    titulo: `CEMADEN-RJ - Chuva - ${titulo}`,
    dataHora,
    cabecalho: [`Chuva — ${titulo}`, `Dados de: ${dataHora} · ordem: ${rotuloOrdem}`],
    colunas: [],
    linhas: [],
    fonteTexto,
    nomeArquivo: `cemaden-rj-chuva-${norm(chave).replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
    proporcoes: ["3:4", "1:1", "4:3"],
    semRolagem: true,
    textoComImagem: true,
    corpoPor: corpo,
    textoPronto: texto,
    topo: (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {comMunicipio && <MultiSelectFilter inline label="REDEC" options={opcoesRedec} selected={escolha.redecs} onChange={(redecs) => mudar({ redecs })} />}
          {comMunicipio && (
            <MultiSelectFilter
              inline
              label="Municípios"
              options={opcoesMunicipios.map((m) => ({ value: m, label: m }))}
              selected={escolha.municipios.filter((m) => opcoesMunicipios.includes(m))}
              onChange={(municipios) => mudar({ municipios })}
            />
          )}
          <MultiSelectFilter
            inline
            label="Estações"
            options={opcoesEstacoes.map((l) => ({ value: String(l.id), label: comMunicipio ? `${l.nome} (${l.municipio})` : l.nome }))}
            selected={escolha.estacoes.filter((id) => opcoesEstacoes.some((l) => String(l.id) === id))}
            onChange={(estacoes) => mudar({ estacoes })}
          />
          <MultiSelectFilter
            inline
            label="Colunas"
            options={colunas.map((c) => ({ value: c.key, label: c.label }))}
            selected={escolha.colunas}
            onChange={(cs) => mudar({ colunas: colunas.map((c) => c.key).filter((k) => cs.includes(k)) })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label className="flex items-center gap-1 text-gray-700">
            Ordenar por
            <select value={escolha.ordem} onChange={(e) => mudar({ ordem: e.target.value })} className="rounded border border-gray-300 px-1 py-0.5">
              {colunas.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-gray-700">
            Máximo
            <select value={escolha.maximo} onChange={(e) => mudar({ maximo: Number(e.target.value) })} className="rounded border border-gray-300 px-1 py-0.5">
              {[0, 10, 15, 20, 30, 45].map((n) => (
                <option key={n} value={n}>{n ? `${n} estações` : "todas"}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-gray-700">
            <input type="checkbox" checked={escolha.soComChuva} onChange={(e) => mudar({ soComChuva: e.target.checked })} />
            só com chuva na coluna da ordem
          </label>
          <label className="flex items-center gap-1 text-gray-700">
            <input type="checkbox" checked={escolha.semAtrasadas} onChange={(e) => mudar({ semAtrasadas: e.target.checked })} />
            sem as atrasadas
          </label>
          <span className={finais.length > ORCAMENTO_LINHAS["3:4"] ? "font-semibold text-red-600" : "text-gray-500"}>
            {finais.length}
            {totalAntesDoMaximo > finais.length ? ` de ${totalAntesDoMaximo}` : ""} estações · cabem legíveis: 3:4 ≈ {ORCAMENTO_LINHAS["3:4"]}, 1:1 ≈ {ORCAMENTO_LINHAS["1:1"]}, 4:3 ≈ {ORCAMENTO_LINHAS["4:3"]}
          </span>
          <button
            type="button"
            onClick={() => mudar({ redecs: [], municipios: [], estacoes: [], soComChuva: true, semAtrasadas: false, maximo: 0, ordem: ordemPadrao, colunas: colunasPadrao ?? colunas.map((c) => c.key) })}
            className="text-sedec-600 underline"
          >
            limpar escolhas
          </button>
        </div>
      </div>
    ),
  };

  return <ShareModal data={dadosShare} onClose={onClose} />;
}
