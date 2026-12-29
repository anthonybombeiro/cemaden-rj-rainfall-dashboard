"use client";

import { useEffect, useMemo, useState } from "react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import ShareModal from "@/components/ShareModal";
import { getChuva1hFaixa, REDECS_E_OUTROS, rotuloGrupoRedec } from "@/lib/api";
import { ALTURA_POR_PROPORCAO, horaNoFuturo, Proporcao, ShareData } from "@/lib/shareExport";
import { nomeRedecCurto } from "@/lib/tabelaChuvaEstilo";

// Compartilhar as tabelas de chuva como imagem/texto (03/12/2026, pedido do usuário: "como fizemos com a tabela de monitoramento de rios, em
// todas as tabelas de todas as fontes"). Um só componente para Precipitação (todas as fontes), CEMADEN Nacional e cada rede (CEMADEN-RJ, INEA,
// Alerta Rio, INMET...): cada tabela entrega as SUAS colunas de chuva e as linhas já normalizadas. Mesmo cartão das demais artes; linhas
// pintadas pela chuva de 1 h com a legenda do portal de sirenes do CEMADEN-RJ (a mesma das tabelas e das imagens que o plantão já envia).
// Estações suspensas (dado espúrio) nunca entram. A escolha (colunas, ordem, filtros) fica lembrada por tabela neste navegador.
// 05/12/2026 (pedido do usuário): na tabela de todas as fontes escolhe-se a REDE (todas ligadas; toca para tirar) e, em todas, a INTENSIDADE
// da chuva em 1 h (nenhuma marcada = qualquer). A intensidade não fica lembrada, para não esconder estações na próxima vez sem querer.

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
  { id: "muito_forte", curto: "Muito forte", min: 50.01, bg: "#CC0000", text: "#ffffff", rotulo: "Muito forte (> 50 mm/h)", emoji: "🟥" },
  { id: "forte", curto: "Forte", min: 25.1, bg: "#FFA600", text: "#1f2937", rotulo: "Forte (25,1–50)", emoji: "🟧" },
  { id: "moderada", curto: "Moderada", min: 5.1, bg: "#FFFF66", text: "#1f2937", rotulo: "Moderada (5,1–25)", emoji: "🟨" },
  { id: "fraca", curto: "Fraca", min: 0.2, bg: "#63B8FF", text: "#1f2937", rotulo: "Fraca (0,2–5)", emoji: "🟦" },
];

const fmt = (v: number | null | undefined) => (v == null ? "—" : (Math.round(v * 10) / 10).toFixed(1).replace(".", ","));
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const horaCurta = (iso: string | null) =>
  iso && !horaNoFuturo(iso) ? new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—";
/** Intensidade pela chuva de 1 h (a mesma que pinta a linha); atrasada não tem intensidade atual. */
const intensidadeDe = (l: LinhaChuva) => (l.atrasada ? null : (FAIXAS.find((f) => (l.chuva1h ?? -1) >= f.min)?.id ?? null));
const lista = (itens: string[]) => (itens.length > 1 ? `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}` : (itens[0] ?? ""));
const emojiDe = (l: LinhaChuva) => (l.atrasada ? "⬜" : (FAIXAS.find((f) => (l.chuva1h ?? -1) >= f.min)?.emoji ?? "▫️"));

type Escolha = { colunas: string[]; ordem: string; soComChuva: boolean; semAtrasadas: boolean; redecs: string[]; municipios: string[]; estacoes: string[]; maximo: number; redesFora: string[]; intensidades: string[] };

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
      redesFora: s.redesFora ?? [],
      intensidades: [],
    };
  });
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ ...escolha, intensidades: undefined }));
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

  const redes = useMemo(
    () => (comFonte ? [...new Set(linhas.map((l) => l.fonte ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")) : []),
    [linhas, comFonte],
  );
  const redesTiradas = redes.filter((r) => escolha.redesFora.includes(r));
  const redesLigadas = redes.filter((r) => !escolha.redesFora.includes(r));

  // Funil: rede → REDEC → município → estação (vazio = todos). Depois atrasadas, "só com chuva" (na coluna que ordena), intensidade e o máximo.
  const { opcoesMunicipios, opcoesEstacoes, porIntensidade, finais, totalAntesDoMaximo } = useMemo(() => {
    const porRede = comFonte && escolha.redesFora.length ? linhas.filter((l) => !escolha.redesFora.includes(l.fonte ?? "")) : linhas;
    const porRedec = escolha.redecs.length ? porRede.filter((l) => escolha.redecs.includes(l.redec)) : porRede;
    const opcoesMunicipios = [...new Set(porRedec.map((l) => l.municipio).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const muns = escolha.municipios.filter((m) => opcoesMunicipios.includes(m));
    const porMun = muns.length ? porRedec.filter((l) => muns.includes(l.municipio)) : porRedec;
    const ids = escolha.estacoes.filter((id) => porMun.some((l) => String(l.id) === id));
    let base = ids.length ? porMun.filter((l) => ids.includes(String(l.id))) : porMun;
    if (escolha.semAtrasadas) base = base.filter((l) => !l.atrasada);
    const porIntensidade = Object.fromEntries(FAIXAS.map((f) => [f.id, base.filter((l) => intensidadeDe(l) === f.id).length]));
    if (escolha.intensidades.length) base = base.filter((l) => escolha.intensidades.includes(intensidadeDe(l) ?? ""));
    else if (escolha.soComChuva && !ids.length) base = base.filter((l) => (l.v[escolha.ordem] ?? 0) > 0);
    const ordenadas = [...base].sort((a, b) => (b.v[escolha.ordem] ?? -1) - (a.v[escolha.ordem] ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
    return {
      opcoesMunicipios,
      opcoesEstacoes: porMun,
      porIntensidade,
      totalAntesDoMaximo: ordenadas.length,
      finais: escolha.maximo > 0 ? ordenadas.slice(0, escolha.maximo) : ordenadas,
    };
  }, [linhas, escolha, comFonte]);

  // O que foi filtrado aparece escrito na imagem e no texto, para quem recebe não achar que é a lista completa.
  const tituloUsado = redesTiradas.length ? "redes selecionadas" : titulo;
  const notaRedes = !redesTiradas.length
    ? ""
    : redesLigadas.length <= 3
      ? `só ${lista(redesLigadas) || "nenhuma rede"}`
      : redesTiradas.length <= 3
        ? `sem ${lista(redesTiradas)}`
        : `${redesLigadas.length} de ${redes.length} redes`;
  const notaIntensidade = escolha.intensidades.length
    ? `só chuva ${lista([...FAIXAS].reverse().filter((f) => escolha.intensidades.includes(f.id)).map((f) => f.curto.toLowerCase()))} em 1 h`
    : "";
  const notas = [notaIntensidade, notaRedes].filter(Boolean).join(" · ");
  const vazio = escolha.intensidades.length ? "Nenhuma estação com essa intensidade de chuva agora." : "Nenhuma estação com chuva neste filtro.";

  const ultima = finais.reduce<number>((m, l) => {
    const t = horaNoFuturo(l.hora) ? NaN : Date.parse(l.hora ?? "");
    return Number.isFinite(t) && t > m ? t : m;
  }, 0);
  const dataHora = ultima ? new Date(ultima).toLocaleString("pt-BR", { timeZone: TZ }) : new Date().toLocaleString("pt-BR", { timeZone: TZ });
  const mostrarRedec = comMunicipio;

  const texto = useMemo(() => {
    const L = [`*Chuva — ${tituloUsado}*`, `Dados de: ${dataHora} · ordenado por ${rotuloOrdem} (mm)`, ...(notas ? [`Filtro: ${notas}`] : []), ""];
    if (!finais.length) L.push(vazio);
    for (const l of finais.slice(0, LIMITE_TEXTO)) {
      const onde = comMunicipio && l.municipio ? ` (${l.municipio})` : "";
      const vals = colsTexto.map((c) => `${c.label} ${fmt(l.v[c.key])}`).join(" · ");
      L.push(`${emojiDe(l)} ${l.nome}${onde}: ${vals}${l.atrasada ? " 🕒" : ""}`);
    }
    if (finais.length > LIMITE_TEXTO) L.push(`… e mais ${finais.length - LIMITE_TEXTO} estações`);
    L.push("", "🟦 fraca · 🟨 moderada · 🟧 forte · 🟥 muito forte (chuva em 1 h) · 🕒 atrasada");
    return L.join("\n");
  }, [finais, colsTexto, tituloUsado, notas, vazio, dataHora, rotuloOrdem, comMunicipio]);

  // Texto curto (12/12/2026, pedido do usuário): o mesmo estilo das mensagens do plantão — "Acumulados pluviométricos em 1 hora. (47,2mm/1h).
  // Registro de chuva FORTE em Varre-Sai. Fonte: ..." — para usar só texto, sem imagem. É um SEGUNDO texto: o texto atual não muda.
  // A janela é a da coluna que ordena; a intensidade usa as mesmas faixas da legenda (como no modelo do plantão, que aplica 5,1–25 a 9,6 mm/15 min).
  const textoCurto = useMemo(() => {
    const colunaOrdem = colunas.find((c) => c.key === escolha.ordem);
    const m = /(\d+)\s*(min|h)/i.exec(colunaOrdem?.label ?? "");
    const janela = m ? (m[2].toLowerCase() === "min" ? `${m[1]} minutos` : Number(m[1]) === 1 ? "1 hora" : `${m[1]} horas`) : (colunaOrdem?.label ?? "o período");
    const curta = m ? `${m[1]}${m[2].toLowerCase()}` : "";
    const faixaDe = (v: number | null | undefined) => FAIXAS.find((f) => (v ?? -1) >= f.min);
    const ativas = finais.filter((l) => !l.atrasada && faixaDe(l.v[escolha.ordem]));
    // 12/12/2026 (pedido do usuário): a 1ª linha é sempre o Painel (a imagem vem de várias abas e fontes) e o rodapé diz a fonte DA TABELA, não a da 1ª estação:
    // rede única → o nome dela ("DCM/Plugfield"); tabela com todas as fontes → "Todas as fontes", e "menos X" para as redes tiradas (ou "só X" se sobraram poucas).
    const cabecalho = "*Painel Integrado de Monitoramento - CEMADEN-RJ/SEDEC*";
    const rodape = () => {
      if (!comFonte) return `Fonte: ${titulo}`;
      if (!redesTiradas.length) return "Fonte: Todas as fontes";
      return redesLigadas.length <= 3 ? `Fonte: ${lista(redesLigadas) || "nenhuma rede"}` : `Fonte: Todas as fontes, menos ${lista(redesTiradas)}`;
    };
    if (!ativas.length) return `${cabecalho}\nAcumulados pluviométricos em ${janela}. Sem registro de chuva nas estações selecionadas.\n\n${rodape()}`;
    const topo = ativas[0];
    const faixa = faixaDe(topo.v[escolha.ordem])!;
    const nomeDe = (l: LinhaChuva) => (comMunicipio && l.municipio ? l.municipio : l.nome);
    const mesmos = ativas.filter((l) => faixaDe(l.v[escolha.ordem])?.id === faixa.id);
    const locais = [...new Set(mesmos.map(nomeDe))].slice(0, 4);
    const classe = faixa.id === "forte" || faixa.id === "muito_forte" ? faixa.curto.toUpperCase() : faixa.curto.toLowerCase();
    const valor = `${fmt(topo.v[escolha.ordem])}mm${curta ? `/${curta}` : ""}`;
    const maior = locais.length > 1 ? ` (maior valor: ${valor} em ${nomeDe(topo)})` : ` (${valor})`;
    const maisLocais = new Set(mesmos.map(nomeDe)).size > locais.length;
    const onde = maisLocais ? `${locais.join(", ")} e outras` : lista(locais);
    return `${cabecalho}\nAcumulados pluviométricos em ${janela}.${maior}. Registro de chuva ${classe} em ${onde}.\n\n${rodape()}`;
  }, [finais, colunas, escolha.ordem, comMunicipio, comFonte, titulo, redesTiradas, redesLigadas]);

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
                    {mostrarRedec && <td className={`${td} truncate text-center text-[0.85em]`}>{l.redec ? nomeRedecCurto(l.redec) : "—"}</td>}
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
                    {vazio}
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
          {finais.some((l) => horaNoFuturo(l.hora)) && <span>· hora “—” = a fonte informou um horário adiantado</span>}
        </div>
      </div>
    );
  };

  const opcoesRedec = REDECS_E_OUTROS.map((nome) => ({ value: nome, label: rotuloGrupoRedec(nome) }));
  const dadosShare: ShareData = {
    titulo: `CEMADEN-RJ - Chuva - ${tituloUsado}`,
    dataHora,
    cabecalho: [`Chuva — ${tituloUsado}`, `Dados de: ${dataHora} · ordem: ${rotuloOrdem}${notas ? ` · ${notas}` : ""}`],
    colunas: [],
    linhas: [],
    fonteTexto,
    telegram: { tipo: "chuva" },
    nomeArquivo: `cemaden-rj-chuva-${norm(chave).replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
    proporcoes: ["3:4", "1:1", "4:3"],
    semRolagem: true,
    textoComImagem: true,
    corpoPor: corpo,
    textoPronto: texto,
    textoCurto,
    topo: (
      <div className="max-h-[34vh] space-y-2 overflow-y-auto sm:max-h-none sm:overflow-visible">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {redes.length > 1 && (
            <MultiSelectFilter
              inline
              flutuante
              label="Redes"
              options={redes.map((r) => ({ value: r, label: r }))}
              selected={redesLigadas} // todas marcadas por padrão: para tirar uma rede basta desmarcá-la
              onChange={(lig) => mudar({ redesFora: lig.length && lig.length < redes.length ? redes.filter((r) => !lig.includes(r)) : [] })}
            />
          )}
          <MultiSelectFilter
            inline
            flutuante
            label="Chuva em 1 h"
            options={[...FAIXAS].reverse().map((f) => ({ value: f.id, label: `${f.curto} (${porIntensidade[f.id]})` }))}
            selected={escolha.intensidades}
            onChange={(intensidades) => mudar({ intensidades })}
          />
          {comMunicipio && <MultiSelectFilter inline flutuante label="REDEC" options={opcoesRedec} selected={escolha.redecs} onChange={(redecs) => mudar({ redecs })} />}
          {comMunicipio && (
            <MultiSelectFilter
              inline
              flutuante
              label="Municípios"
              options={opcoesMunicipios.map((m) => ({ value: m, label: m }))}
              selected={escolha.municipios.filter((m) => opcoesMunicipios.includes(m))}
              onChange={(municipios) => mudar({ municipios })}
            />
          )}
          <MultiSelectFilter
            inline
            flutuante
            label="Estações"
            options={opcoesEstacoes.map((l) => ({ value: String(l.id), label: comMunicipio ? `${l.nome} (${l.municipio})` : l.nome }))}
            selected={escolha.estacoes.filter((id) => opcoesEstacoes.some((l) => String(l.id) === id))}
            onChange={(estacoes) => mudar({ estacoes })}
          />
          <MultiSelectFilter
            inline
            flutuante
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
            <input type="checkbox" disabled={escolha.intensidades.length > 0} checked={escolha.soComChuva || escolha.intensidades.length > 0} onChange={(e) => mudar({ soComChuva: e.target.checked })} />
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
            onClick={() => mudar({ redesFora: [], intensidades: [], redecs: [], municipios: [], estacoes: [], soComChuva: true, semAtrasadas: false, maximo: 0, ordem: ordemPadrao, colunas: colunasPadrao ?? colunas.map((c) => c.key) })}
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
