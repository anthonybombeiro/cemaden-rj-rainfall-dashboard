/** Panorama meteorológico (previsão de curto prazo), briefing (06 h e 18 h) e tendência (segunda e quinta): contrato da API e textos prontos para
 * copiar. O número é o da equipe, digitado pelo técnico. Regras no backend (core/panorama.py e core/briefing.py). Documentação: docs/briefing-e-tendencia.md. */
import { getJson, RiskLevel } from "@/lib/api";
import type { ChuvaRegiao } from "@/lib/informativo";
import { enviar } from "@/lib/producaoMet";

export type Periodo = "noite" | "dia";
export type CampoPanorama =
  | "atual_temperatura" | "atual_ventos" | "atual_umidade_max" | "atual_umidade_min" | "atual_texto"
  | "atual_chuvas" | "atual_icone" | "futuro_temperatura" | "futuro_ventos" | "futuro_chuvas" | "futuro_texto" | "futuro_icone" | "chamada";
export type ConteudoPanorama = Record<CampoPanorama, string>;
export const PANORAMA_VAZIO: ConteudoPanorama = {
  atual_temperatura: "", atual_ventos: "", atual_umidade_max: "", atual_umidade_min: "", atual_texto: "", atual_chuvas: "", atual_icone: "",
  futuro_temperatura: "", futuro_ventos: "", futuro_chuvas: "", futuro_texto: "", futuro_icone: "", chamada: "",
};
/** O que o painel sabe, para usar ou não. `origem`: de onde veio cada valor (estação e município). `chuva`: região → a maior chuva de 1 h agora; nulo em panorama de outro horário ou sem leitura. */
export type SugestaoDoPanorama = { conteudo: ConteudoPanorama; origem: Partial<ConteudoPanorama>; chuva: Record<string, ChuvaRegiao> | null; faltas: string[] };
export type PanoramaResposta = {
  inicio: string; fim: string; registro: { conteudo: ConteudoPanorama; por: string; em: string } | null;
  recentes: { inicio: string; fim: string; por: string }[]; sugestao?: SugestaoDoPanorama;
};

export type Area = "met" | "hidro" | "geo";
export type CampoBriefing = "ressaca" | "aviso" | "incendio" | "severidade" | "hidrologico" | "hidro_previsao" | "transbordo" | "deslizamento" | "geo_previsao";
/** município → nível de risco */
export type MapaRisco = Record<string, RiskLevel>;
/** A parte do briefing de uma área: os textos e os mapas de risco. */
export type Parte = { conteudo: Partial<Record<CampoBriefing, string>>; mapas: Partial<Record<CampoBriefing, MapaRisco>> };
/** `por` vazio: saiu sem ninguém validar. */
export type ParteSalva = Parte & { por: string; em: string | null };
export type DiaTendencia = { data: string; texto: string; tmax: number | null; tmin: number | null; icone: string };

/** `texto_original`: só nos importados do Telegram, que são somente leitura. */
type Envio = { numero: number | null; texto_original: string; enviado_em: string | null; enviado_por: string; atualizado_por: string; atualizado_em: string };
type Saida = { data: string; periodo: Periodo | "" };
/** Número gerado pelo painel. `sem_registro`: saídas que não estão no painel e entraram na conta. `numero` nulo: não dá para saber, a pessoa digita. */
export type ProximoNumero = { numero: number | null; anterior: (Saida & { numero: number }) | null; sem_registro: Saida[] };
/** O que briefing e tendência têm em comum na resposta. `sugestao` só vem ao abrir (GET). */
export type Produto<Conteudo, Sugestao> = {
  data: string; ano: number; registro: (Envio & Conteudo) | null;
  no_checklist: { numero: number | null; em: string; por: string } | null;
  numeracao: { ultimo: number | null; repetido_em: string | null; proximo: ProximoNumero }; sugestao?: Sugestao;
};
export type CorpoTendencia = { resumo: string; dias: DiaTendencia[] };
export type BriefingResposta = Produto<{ partes: Partial<Record<Area, ParteSalva>> }, Record<Area, Parte>> & {
  periodo: Periodo; inicio: string; fim: string; panorama: { conteudo: ConteudoPanorama; validado: { por: string; em: string } | null };
};
export type TendenciaResposta = Produto<CorpoTendencia, CorpoTendencia & { sem_previsao: string[] }>;

const consulta = (p: Record<string, string | undefined>) => new URLSearchParams(Object.entries(p).filter((x): x is [string, string] => !!x[1])).toString();
export const fetchBriefing = (periodo: Periodo, data?: string) => getJson<BriefingResposta>(`/briefings/?${consulta({ periodo, data })}`);
export const salvarNumeroBriefing = (data: string, periodo: Periodo, numero: string) => enviar<BriefingResposta>("/briefings/", "POST", { data, periodo, numero });
export const validarParte = (data: string, periodo: Periodo, area: Area, parte: Parte) => enviar<BriefingResposta>(`/briefings/${area}/`, "POST", { data, periodo, ...parte });
export const marcarBriefing = (data: string, periodo: Periodo, enviado: boolean, tela?: { panorama: ConteudoPanorama; partes: Partial<Record<Area, Parte>> }) =>
  enviar<BriefingResposta>("/briefings/envio/", "POST", { data, periodo, enviado, ...tela });
export const fetchPanorama = (inicio: string, fim: string) => getJson<PanoramaResposta>(`/panoramas/?${consulta({ inicio, fim })}`);
export const validarPanorama = (d: { inicio: string; fim: string; conteudo: ConteudoPanorama }) => enviar<PanoramaResposta>("/panoramas/", "POST", d);
export const fetchTendencia = (data?: string) => getJson<TendenciaResposta>(`/tendencias/?${consulta({ data })}`);
export const salvarTendencia = (d: { data: string; numero: string } & CorpoTendencia) => enviar<TendenciaResposta>("/tendencias/", "POST", d);
export const marcarTendencia = (data: string, enviado: boolean) => enviar<TendenciaResposta>("/tendencias/envio/", "POST", { data, enviado });

// ---------------------------------------------------------------- datas
const meioDia = (iso: string) => new Date(`${iso}T12:00:00`);
export const somarDias = (iso: string, n: number) => {
  const d = meioDia(iso);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("sv-SE");
};
/** Dia civil em que o briefing sai: o da manhã pertence ao turno que começou na véspera. */
export const diaDoBriefing = (data: string, periodo: Periodo) => (periodo === "dia" ? somarDias(data, 1) : data);
export const dataLonga = (iso: string) => meioDia(iso).toLocaleDateString("pt-BR");
export const diaMes = (iso: string) => dataLonga(iso).slice(0, 5);
export const numeroGravado = (r: Produto<unknown, unknown>) => r.registro?.numero ?? r.no_checklist?.numero ?? null;
/** O gravado ou, sem ele, o gerado pelo painel. */
export const numeroDoProduto = (r: Produto<unknown, unknown>) => String(numeroGravado(r) ?? r.numeracao.proximo.numero ?? "");
export const diaSemana = (iso: string) => {
  const s = meioDia(iso).toLocaleDateString("pt-BR", { weekday: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const mes = (iso: string) => meioDia(iso).toLocaleDateString("pt-BR", { month: "long" });
export const mesMaiusculo = (iso: string) => mes(iso).toUpperCase();
/** "22 A 25 DE DEZEMBRO DE 2026" | "30 DE DEZEMBRO DE 2026 A 02 DE JANEIRO DE 2027" */
export function intervaloDias(dias: DiaTendencia[]): string {
  const [a, b] = [dias[0].data, dias[dias.length - 1].data];
  const fim = `${b.slice(8)} DE ${mesMaiusculo(b)} DE ${b.slice(0, 4)}`;
  if (a === b) return fim;
  if (a.slice(0, 7) === b.slice(0, 7)) return `${a.slice(8)} A ${fim}`;
  return `${a.slice(8)} DE ${mesMaiusculo(a)}${a.slice(0, 4) === b.slice(0, 4) ? "" : ` DE ${a.slice(0, 4)}`} A ${fim}`;
}

// ---------------------------------------------------------------- textos
/** Folhas do carrossel depois do panorama, na ordem definida pelo usuário em 25/12/2026. Só entram quando têm texto. `mapa`: a folha leva o mapa do risco. */
export const SECOES: { campo: CampoBriefing; area: Area; titulo: string; mapa?: boolean; max: number }[] = [
  { campo: "ressaca", area: "met", titulo: "Aviso de ressaca", max: 1000 },
  { campo: "aviso", area: "met", titulo: "Aviso meteorológico", max: 1500 },
  { campo: "incendio", area: "met", titulo: "Risco de incêndio florestal", mapa: true, max: 700 },
  { campo: "severidade", area: "met", titulo: "Severidade meteorológica", mapa: true, max: 700 },
  { campo: "hidrologico", area: "hidro", titulo: "Risco hidrológico", mapa: true, max: 2000 },
  { campo: "hidro_previsao", area: "hidro", titulo: "Hidrologia: próximas horas", max: 800 },
  { campo: "transbordo", area: "hidro", titulo: "Rios com transbordo", max: 4000 },
  { campo: "deslizamento", area: "geo", titulo: "Risco geológico", mapa: true, max: 2000 },
  { campo: "geo_previsao", area: "geo", titulo: "Geologia: próximas horas", max: 800 },
];
export const AREAS: { area: Area; titulo: string; quem: string }[] = [
  { area: "met", titulo: "Meteorologia", quem: "meteorologista" },
  { area: "hidro", titulo: "Hidrologia", quem: "hidrólogo" },
  { area: "geo", titulo: "Geologia", quem: "geólogo" },
];
const RODAPE = [
  "Em caso de mudança de cenário, a Defesa Civil Estadual atualizará as informações e emitirá os alertas necessários pelas equipes de monitoramento do CEMADEN-RJ.",
  "", "Fiquem atentos aos informativos e alertas emitidos por nossas fontes oficiais.", "", "Sigam os perfis cemadenrj e defesacivil_rj para informações atualizadas.",
];
const numeroAno = (numero: string, ano: number) => `${numero.trim() || "___"}/${ano}`;
const linha = (rotulo: string, valor: string) => (valor.trim() ? [`${rotulo}: ${valor.trim().replace(/\.$/, "")}.`] : []);
const paragrafos = (blocos: string[]) => blocos.map((b) => b.trim()).filter(Boolean).join("\n\n");

/** Antes do meio-dia o cenário atual traz a mínima registrada; depois, a máxima. O futuro traz a mínima quando a validade vira a noite. */
export const extremosDoPeriodo = (inicio: string, fim: string) => {
  const [a, b] = [new Date(inicio), new Date(new Date(fim).getTime() - 60_000)];
  return { atual: a.getHours() < 12 ? "mínima" : "máxima", futuro: a.toDateString() === b.toDateString() ? "máxima" : "mínima" };
};
const horaCurta = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, "0") : ""}`;
};
/** "18h às 06h" */
export const faixaHoras = (inicio: string, fim: string) => `${horaCurta(inicio)} às ${horaCurta(fim)}`;
export const umidade = (c: ConteudoPanorama) => [c.atual_umidade_max && `máxima de ${c.atual_umidade_max}`, c.atual_umidade_min && `mínima de ${c.atual_umidade_min}`].filter(Boolean).join(" e ");

function cenarios(inicio: string, fim: string, c: ConteudoPanorama): string[] {
  const ext = extremosDoPeriodo(inicio, fim);
  const medidos = [...linha(`Temperatura ${ext.atual} registrada`, c.atual_temperatura), ...linha("Ventos", c.atual_ventos), ...linha("Umidade relativa do ar", umidade(c)), ...linha("Chuvas", (c.atual_chuvas ?? "").replace(/^Chuva /, ""))];
  const previstos = [...linha(`Temperatura ${ext.futuro} prevista`, c.futuro_temperatura), ...linha("Ventos", c.futuro_ventos), ...linha("Chuvas", c.futuro_chuvas.replace(/^Chuva /, ""))];
  // sem panorama validado os campos vêm vazios: o título sozinho não sai
  const secao = (titulo: string, texto: string, linhas: string[]) => (texto.trim() || linhas.length ? [titulo, paragrafos([texto, linhas.join("\n")]), ""] : []);
  return [...secao("*CENÁRIO ATUAL*", c.atual_texto, medidos), ...secao("*CENÁRIO FUTURO*", c.futuro_texto, previstos)];
}

export function textoPanorama(inicio: string, fim: string, c: ConteudoPanorama): string {
  return ["*SEDEC-RJ*", "_CEMADEN-RJ_", "", "PANORAMA METEOROLÓGICO", `Data: ${new Date(inicio).toLocaleDateString("pt-BR")}`, `Validade: ${faixaHoras(inicio, fim)}`, "", ...cenarios(inicio, fim, c), ...RODAPE].join("\n");
}

export function textoBriefing(r: Pick<BriefingResposta, "ano" | "inicio" | "fim">, numero: string, c: ConteudoPanorama, textos: Parte["conteudo"]): string {
  return [
    "*SEDEC-RJ*", "_CEMADEN-RJ_", "", `BRIEFING DAS CONDIÇÕES METEOROLÓGICAS n° ${numeroAno(numero, r.ano)}`, `Data: ${new Date(r.inicio).toLocaleDateString("pt-BR")}`,
    `Rodada: ${faixaHoras(r.inicio, r.fim)}`, "", "DEFESA CIVIL ESTADUAL INFORMA:", "", ...cenarios(r.inicio, r.fim, c),
    ...SECOES.filter((s) => textos[s.campo]?.trim()).flatMap((s) => [`*${s.titulo.toUpperCase()}*`, textos[s.campo]!.trim(), ""]), ...RODAPE,
  ].join("\n");
}

const faixaTemperatura = (d: DiaTendencia) =>
  d.tmin !== null && d.tmax !== null ? `As temperaturas vão variar entre ${d.tmin} e ${d.tmax}°C.`
  : d.tmax !== null ? `Temperatura máxima de ${d.tmax}°C.` : d.tmin !== null ? `Temperatura mínima de ${d.tmin}°C.` : "";

/** Como a equipe escreve: céu e chuva, temperaturas, umidade e ventos. A frase das temperaturas entra antes da umidade ou dos ventos; se quem digitou já
 * escreveu as temperaturas em graus, não se repete. */
function textoDoDia(d: DiaTendencia): string {
  const texto = d.texto.trim(), faixa = faixaTemperatura(d);
  if (!faixa || /\d ?°/.test(texto)) return texto;
  const m = texto.match(/(?:^|[.;]\s+)(?=(?:A umidade|Umidade|Os ventos|Ventos?)\b)/);
  if (!m) return [texto, faixa].filter(Boolean).join(" ");
  const corte = m.index! + m[0].length;
  return [texto.slice(0, corte).trim(), faixa, texto.slice(corte)].filter(Boolean).join(" ");
}
/** Dias ainda sem texto: não entram na mensagem e a tela avisa. */
export const diasSemTexto = (dias: DiaTendencia[]) => dias.filter((d) => !d.texto.trim());
// fechamento da tendência nº 104/2026, enviada pelo usuário como modelo em 29/12/2026, com os dois perfis
const RODAPE_TENDENCIA = [
  "Em caso de mudança de cenário, a Defesa Civil Estadual, por meio das equipes de monitoramento do CEMADEN-RJ, atualizará as informações e emitirá os alertas necessários.",
  "", "Fiquem atentos aos informativos e alertas emitidos por nossas fontes oficiais.", "", "Sigam os perfis @cemadenrj e @defesacivil_rj (https://t.me/defesacivil_rj) para informações atualizadas.",
];

export function textoTendencia(ano: number, numero: string, resumo: string, dias: DiaTendencia[]): string {
  return [
    "SEDEC-RJ", "CEMADEN-RJ", "", `PREVISÃO E TENDÊNCIA METEOROLÓGICA PARA OS PRÓXIMOS DIAS N°${numeroAno(numero, ano)}`, "", ...(resumo.trim() ? [resumo.trim(), ""] : []),
    ...dias.filter((d) => d.texto.trim()).flatMap((d) => [`${diaSemana(d.data)} (${diaMes(d.data)}) – ${textoDoDia(d)}`, ""]), ...RODAPE_TENDENCIA,
  ].join("\n");
}

/** Período que o técnico está produzindo agora: das 00 h às 07 h o da manhã; no resto do dia, o da noite. */
export const periodoDeAgora = (): Periodo => (new Date().getHours() < 7 ? "dia" : "noite");

/** Horários fixos do panorama: 06 h às 18 h ou 18 h às 06 h de um dia. */
export function horarioFixo(dia: string, manha: boolean): { inicio: string; fim: string } {
  const inicio = new Date(`${dia}T${manha ? "06" : "18"}:00:00`);
  return { inicio: inicio.toISOString(), fim: new Date(inicio.getTime() + 12 * 3_600_000).toISOString() };
}
