/** Briefing (18 h e 06 h) e tendência (segunda e quinta) do plantão: contrato da API e textos prontos para copiar.
 * O número é o da equipe, digitado pelo técnico. Regras no backend (core/briefing.py). Documentação: docs/briefing-e-tendencia.md. */
import { getJson } from "@/lib/api";
import { enviar } from "@/lib/producaoMet";

export type Periodo = "noite" | "dia";
export type CampoBriefing =
  | "atual_temperatura" | "atual_ventos" | "atual_umidade_max" | "atual_umidade_min" | "atual_texto"
  | "futuro_temperatura" | "futuro_ventos" | "futuro_chuvas" | "futuro_texto"
  | "aviso" | "ressaca" | "severidade" | "incendio" | "hidrologico" | "deslizamento";
export type ConteudoBriefing = Record<CampoBriefing, string>;
export type DiaTendencia = { data: string; texto: string; tmax: number | null; tmin: number | null; icone: string };

type Envio = { numero: number | null; enviado_em: string | null; enviado_por: string; atualizado_por: string; atualizado_em: string };
/** O que briefing e tendência têm em comum na resposta. `sugestao` só vem ao abrir (GET). */
export type Produto<Conteudo, Sugestao> = {
  data: string; ano: number; registro: (Envio & Conteudo) | null;
  no_checklist: { numero: number | null; em: string; por: string } | null;
  numeracao: { ultimo: number | null; repetido_em: string | null }; sugestao?: Sugestao;
};
export type CorpoTendencia = { resumo: string; dias: DiaTendencia[] };
export type BriefingResposta = Produto<{ conteudo: ConteudoBriefing }, { conteudo: ConteudoBriefing; faltas: string[] }> & { periodo: Periodo };
export type TendenciaResposta = Produto<CorpoTendencia, CorpoTendencia & { sem_previsao: string[] }>;

const consulta = (p: Record<string, string | undefined>) => new URLSearchParams(Object.entries(p).filter((x): x is [string, string] => !!x[1])).toString();
export const fetchBriefing = (periodo: Periodo, data?: string) => getJson<BriefingResposta>(`/briefings/?${consulta({ periodo, data })}`);
export const salvarBriefing = (d: { data: string; periodo: Periodo; numero: string; conteudo: ConteudoBriefing }) => enviar<BriefingResposta>("/briefings/", "POST", d);
export const marcarBriefing = (data: string, periodo: Periodo, enviado: boolean) => enviar<BriefingResposta>("/briefings/envio/", "POST", { data, periodo, enviado });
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
/** Seções que só entram quando têm texto, na ordem da arte. */
export const SECOES: { campo: CampoBriefing; titulo: string }[] = [
  { campo: "aviso", titulo: "Aviso meteorológico" },
  { campo: "ressaca", titulo: "Aviso de ressaca (Marinha)" },
  { campo: "severidade", titulo: "Severidade meteorológica" },
  { campo: "incendio", titulo: "Risco de incêndio florestal" },
  { campo: "hidrologico", titulo: "Risco hidrológico" },
  { campo: "deslizamento", titulo: "Risco de deslizamento" },
];
const RODAPE = [
  "Em caso de mudança de cenário, a Defesa Civil Estadual atualizará as informações e emitirá os alertas necessários pelas equipes de monitoramento do CEMADEN-RJ.",
  "", "Fiquem atentos aos informativos e alertas emitidos por nossas fontes oficiais.", "", "Sigam o perfil defesacivil_rj para informações atualizadas.",
];
const numeroAno = (numero: string, ano: number) => `${numero.trim() || "___"}/${ano}`;
const linha = (rotulo: string, valor: string) => (valor.trim() ? [`${rotulo}: ${valor.trim().replace(/\.$/, "")}.`] : []);
const paragrafos = (blocos: string[]) => blocos.map((b) => b.trim()).filter(Boolean).join("\n\n");

/** À noite o cenário atual traz a máxima do dia e o futuro, a mínima da madrugada; de manhã é o contrário. */
export const extremosDoPeriodo = (p: Periodo) => (p === "noite" ? { atual: "máxima", futuro: "mínima" } : { atual: "mínima", futuro: "máxima" });
export const umidade = (c: ConteudoBriefing) => [c.atual_umidade_max && `máxima de ${c.atual_umidade_max}`, c.atual_umidade_min && `mínima de ${c.atual_umidade_min}`].filter(Boolean).join(" e ");

export function textoBriefing(data: string, periodo: Periodo, ano: number, numero: string, c: ConteudoBriefing): string {
  const ext = extremosDoPeriodo(periodo);
  const medidos = [...linha(`Temperatura ${ext.atual} registrada`, c.atual_temperatura), ...linha("Ventos", c.atual_ventos), ...linha("Umidade relativa do ar", umidade(c))];
  const previstos = [...linha(`Temperatura ${ext.futuro} prevista`, c.futuro_temperatura), ...linha("Ventos", c.futuro_ventos), ...linha("Chuvas", c.futuro_chuvas.replace(/^Chuva /, ""))];
  return [
    "*SEDEC-RJ*", "_CEMADEN-RJ_", "", `BRIEFING DAS CONDIÇÕES METEOROLÓGICAS n° ${numeroAno(numero, ano)}`, `Data: ${dataLonga(diaDoBriefing(data, periodo))}`,
    `Rodada: ${periodo === "noite" ? "19h às 07h" : "07h às 19h"}`, "", "DEFESA CIVIL ESTADUAL INFORMA:", "",
    "*CENÁRIO ATUAL*", paragrafos([c.atual_texto, medidos.join("\n")]), "",
    ...SECOES.filter((s) => c[s.campo].trim()).flatMap((s) => [`*${s.titulo.toUpperCase()}*`, c[s.campo].trim(), ""]),
    "*CENÁRIO FUTURO*", "PANORAMA METEOROLÓGICO", paragrafos([c.futuro_texto, previstos.join("\n")]), "", ...RODAPE,
  ].join("\n");
}

const faixaTemperatura = (d: DiaTendencia) =>
  d.tmin !== null && d.tmax !== null ? `As temperaturas irão variar de ${d.tmin} a ${d.tmax}°C.`
  : d.tmax !== null ? `Temperatura máxima de ${d.tmax}°C.` : d.tmin !== null ? `Temperatura mínima de ${d.tmin}°C.` : "";

export function textoTendencia(ano: number, numero: string, resumo: string, dias: DiaTendencia[]): string {
  return [
    `PREVISÃO E TENDÊNCIA METEOROLÓGICA PARA OS PRÓXIMOS DIAS N°${numeroAno(numero, ano)}`, "", ...(resumo.trim() ? [resumo.trim(), ""] : []),
    ...dias.flatMap((d) => [`${diaSemana(d.data)} (${diaMes(d.data)}) – ${[d.texto.trim(), faixaTemperatura(d)].filter(Boolean).join(" ")}`, ""]), ...RODAPE,
  ].join("\n");
}

/** Período que o técnico está produzindo agora: das 00 h às 07 h o da manhã; no resto do dia, o da noite. */
export const periodoDeAgora = (): Periodo => (new Date().getHours() < 7 ? "dia" : "noite");
