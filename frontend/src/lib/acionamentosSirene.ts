/** Acionamentos das sirenes: contrato da API (backend: core/sirenes.py e api/sirenes_views.py) e textos prontos. Documentação: docs/mensagens-de-sirene.md. */
import { pedir } from "@/lib/avisosRisco";

export type TipoAcao = "aviso" | "mobilizacao" | "desligar" | "retorno" | "simulado" | "teste";
export type Ocorrencia = {
  tipo: TipoAcao | "outro"; municipio: string; inicio: string; fim: string; comandos: number; sirenes: string[]; quantidade: number;
  /** `true` = hora do portal; `false` = hora em que o painel leu o estado. */
  exata: boolean;
};
export type Acionamentos = {
  de: string; ate: string; ocorrencias: Ocorrencia[]; totais: Record<string, { ocorrencias: number; comandos: number }>; municipios: string[]; tipos: Record<string, string>;
  leitura: { em: string | null; erro: string };
};
export type Filtro = { de?: string; ate?: string; municipio?: string; tipo?: string };

export const fetchAcionamentos = (f: Filtro = {}) => {
  const q = new URLSearchParams(Object.entries(f).filter((x): x is [string, string] => !!x[1])).toString();
  return pedir<Acionamentos>(q ? `?${q}` : "", undefined, "GET", "/sirenes/acionamentos/");
};

export const chaveOcorrencia = (o: Ocorrencia) => `${o.tipo}|${o.municipio}|${o.inicio}`;
export const quantas = (n: number) => `${String(n).padStart(2, "0")} ${n === 1 ? "sirene" : "sirenes"}`;
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");

/** O teste de manutenção tem duas mensagens: a do início e a do fim. */
export type Modelo = TipoAcao | "fim_teste";
const TITULOS: Record<Modelo, string> = {
  aviso: "TOQUE DE AVISO DE CHUVA", mobilizacao: "SIRENES MOBILIZADAS", desligar: "SIRENES DESLIGADAS", retorno: "RETORNO À NORMALIDADE", simulado: "TOQUE DE AVISO DE SIMULADO",
  teste: "TESTE DE MANUTENÇÃO", fim_teste: "FIM DO TESTE DE MANUTENÇÃO",
};
export const FONTE = "Fonte: CEMADEN-RJ";

/** Mensagem de um ou mais municípios do mesmo tipo. Com horas diferentes, cada linha leva a sua. */
export function textoSirenes(modelo: Modelo, itens: Ocorrencia[]): string {
  if (!itens.length) return "";
  const quando = (o: Ocorrencia) => (modelo === "fim_teste" ? o.fim : o.inicio);
  const lista = [...itens].sort((a, b) => a.municipio.localeCompare(b.municipio, "pt-BR") || a.inicio.localeCompare(b.inicio));
  const carimbos = new Set(lista.map((o) => `${dia(quando(o))} - ${hora(quando(o))}`));
  const dias = new Set(lista.map((o) => dia(quando(o))));
  const mesma = carimbos.size === 1;
  const linhas = lista.map((o) => `${o.municipio}: ${quantas(o.quantidade)}${mesma ? "" : `, às ${hora(quando(o))}${dias.size > 1 ? ` de ${dia(quando(o)).slice(0, 5)}` : ""}`}`);
  return [`${TITULOS[modelo]} (${mesma ? [...carimbos][0] : [...dias].join(" e ")})`, "", `${new Set(lista.map((o) => o.municipio)).size === 1 ? "Município" : "Municípios"}:`, ...linhas, "", FONTE].join("\n");
}
