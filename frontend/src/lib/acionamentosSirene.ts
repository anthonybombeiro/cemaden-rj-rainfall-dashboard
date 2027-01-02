/** Acionamentos das sirenes: contrato da API (backend: core/sirenes.py e api/sirenes_views.py) e textos prontos. Documentação: docs/mensagens-de-sirene.md. */
import { pedir } from "@/lib/avisosRisco";

export type TipoAcao = "aviso" | "mobilizacao" | "desligar" | "retorno" | "simulado" | "teste";
/** "audio" (áudio personalizado) só aparece na consulta: o log não diz o conteúdo, e não há mensagem pronta. */
export type Ocorrencia = {
  tipo: TipoAcao | "audio" | "outro"; municipio: string; inicio: string; fim: string; comandos: number; sirenes: string[]; quantidade: number;
  /** Cancelas que receberam o mesmo comando: fora da contagem de sirenes. */
  cancelas: string[]; comandos_de_cancela: number;
  /** `true` = hora do portal; `false` = hora em que o painel leu o estado. */
  exata: boolean;
};
export type Acionamentos = {
  de: string; ate: string; ocorrencias: Ocorrencia[]; totais: Record<string, { ocorrencias: number; comandos: number; comandos_de_cancela: number }>; municipios: string[]; tipos: Record<string, string>;
  leitura: { em: string | null; erro: string };
};
export type Filtro = { de?: string; ate?: string; municipio?: string; tipo?: string };

export const fetchAcionamentos = (f: Filtro = {}) => {
  const q = new URLSearchParams(Object.entries(f).filter((x): x is [string, string] => !!x[1])).toString();
  return pedir<Acionamentos>(q ? `?${q}` : "", undefined, "GET", "/sirenes/acionamentos/");
};

export const chaveOcorrencia = (o: Ocorrencia) => `${o.tipo}|${o.municipio}|${o.inicio}`;
const plural = (n: number, um: string, varios: string) => `${String(n).padStart(2, "0")} ${n === 1 ? um : varios}`;
export const quantas = (n: number) => plural(n, "sirene", "sirenes");
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");

/** O teste de manutenção pode sair em duas mensagens (início e fim) ou em uma só, com os dois quadros. */
export type Modelo = TipoAcao | "fim_teste" | "teste_completo";
const CABECALHO = "SEDEC-RJ\nCEMADEN-RJ";

/** Toques do mesmo município separados por 10 minutos ou mais: a mensagem leva a primeira e a última hora. */
const espalhado = (o: Ocorrencia) => Date.parse(o.fim) - Date.parse(o.inicio) >= 10 * 60_000;

/** Uma linha por município; `nomes` põe as sirenes embaixo. A hora vai na linha quando não está no título. */
function quadro(itens: Ocorrencia[], quando: (o: Ocorrencia) => string, { comHora, estacao, nomes, faixa }: { comHora: boolean; estacao?: boolean; nomes?: boolean; faixa?: boolean }) {
  const dias = new Set(itens.map((o) => dia(quando(o))));
  return itens.flatMap((o) => {
    const h = `${dias.size > 1 ? `${dia(quando(o)).slice(0, 5)}, ` : ""}${hora(quando(o))}${faixa && espalhado(o) ? ` a ${hora(o.fim)}` : ""}`;
    const n = estacao ? plural(o.quantidade, "estação", "estações") : quantas(o.quantidade);
    return [`${o.municipio}: ${n}${comHora ? ` (${h})` : ""}`, ...(nomes ? o.sirenes.map((s) => `- ${s}`) : [])];
  });
}

/** Mensagem de um ou mais municípios do mesmo tipo, nos modelos que a equipe usa no grupo de operações. */
export function textoSirenes(modelo: Modelo, itens: Ocorrencia[]): string {
  if (!itens.length) return "";
  const lista = [...itens].sort((a, b) => a.municipio.localeCompare(b.municipio, "pt-BR") || a.inicio.localeCompare(b.inicio));
  const inicio = (o: Ocorrencia) => o.inicio;
  const fim = (o: Ocorrencia) => o.fim;
  const datas = (q: (o: Ocorrencia) => string) => [...new Set([...lista].sort((a, b) => q(a).localeCompare(q(b))).map((o) => dia(q(o))))].join(" e ");
  const municipios = new Set(lista.map((o) => o.municipio)).size === 1 ? "Município:" : "Municípios:";
  const montar = (...partes: string[][]) => [CABECALHO, ...partes.map((p) => p.join("\n"))].join("\n\n");

  if (modelo === "teste" || modelo === "fim_teste" || modelo === "teste_completo") {
    const comeco = [`TESTE DE MANUTENÇÃO${modelo === "teste" ? " - INÍCIO DO TESTE" : ""} (${datas(inicio)})`, municipios, ...quadro(lista, inicio, { comHora: true, estacao: true })];
    const final = [`TESTE DE MANUTENÇÃO - FIM DO TESTE${modelo === "fim_teste" ? ` (${datas(fim)})` : ""}`, municipios, ...quadro(lista, fim, { comHora: true, estacao: true })];
    return montar(...(modelo === "teste" ? [comeco] : modelo === "fim_teste" ? [final] : [comeco, final]), ["Fonte: CEMADEN-RJ"]);
  }
  const mesma = !lista.some(espalhado) && new Set(lista.map((o) => `${dia(o.inicio)} ${hora(o.inicio)}`)).size === 1;
  const quando = `${datas(inicio)}${mesma ? ` - ${hora(lista[0].inicio)}` : ""}`;
  if (modelo === "aviso" || modelo === "simulado") {
    const simulado = modelo === "simulado";
    return montar([`TOQUE DE AVISO DE ${simulado ? "SIMULADO" : "CHUVA"} (${quando})`], [municipios, ...quadro(lista, inicio, { comHora: !mesma, estacao: simulado, nomes: simulado, faixa: true })], ["Fonte: CEMADEN-RJ"]);
  }
  const uma = lista.reduce((n, o) => n + o.quantidade, 0) === 1;
  const titulo = modelo === "retorno" ? "SIRENES - RETORNO À NORMALIDADE" : `${uma ? "SIRENE" : "SIRENES"} ${modelo === "mobilizacao" ? "MOBILIZADA" : "DESLIGADA"}${uma ? "" : "S"}`;
  const retorno = modelo === "retorno";
  return montar([titulo, quando], [municipios, ...quadro(lista, inicio, { comHora: !mesma, estacao: retorno, nomes: retorno, faixa: true })], ["Fonte: CEMADEN-RJ - SEDEC"]);
}
