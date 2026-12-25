/** Qualidade das águas interiores (rios, lagoas, reservatórios e baías) do INEA, do portal público SEIRHI.
 * Mesma coleta da balneabilidade (backend/ingestion/seirhi.py): todos os pontos com alguma coleta. Coleta de mais de
 * 1 ano = ponto "atrasado", em cinza, com opção de esconder (24/12/2026, pedido do usuário).
 * O INEA publica dois índices que não se comparam entre si: IQA NSF (uma coleta, nove parâmetros) e IQA CCME (12 meses). */
import { diasDesde } from "@/lib/balneabilidade";

export type Indice = { valor: number; faixa: string };
export type PontoAgua = {
  codigo: string;
  id: string;
  corpo: string;
  tipo: string;
  municipio: string;
  regiao: string;
  lat: number;
  lon: number;
  data: string;
  nsf: Indice | null;
  ccme: Indice | null;
  parametros: { nome: string; valor: number; unidade: string }[];
  /** Última coleta há mais de 1 ano. */
  antigo: boolean;
};
export type AguasInteriores = { boletim: string; url: string; lido_em: string; pontos: PontoAgua[]; sem_coleta: number };

const URL_AGUAS = process.env.NEXT_PUBLIC_DADOS_AGUAS_INTERIORES ?? "/aguas-interiores-inea.json";

export async function fetchAguasInteriores(): Promise<AguasInteriores | null> {
  const r = await fetch(URL_AGUAS, { cache: "no-cache" }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = (await r.json()) as AguasInteriores;
  return { ...j, pontos: j.pontos.map((p) => ({ ...p, antigo: (diasDesde(p.data) ?? Infinity) > 365 })) };
}

export const TIPOS_AGUA = [
  ["Rio", "Rios e canais"],
  ["Lagoa", "Lagoas"],
  ["Baía", "Baías"],
  ["Reservatório", "Reservatórios"],
] as const;

export const COR_SEM_INDICE = "#475569";
/** Mesmo cinza das estações atrasadas. */
export const COR_ANTIGA = "#BEBEBE";
/** Faixas oficiais, da melhor para a pior. "Média" é do NSF e "Regular" do CCME: posição equivalente na escala, réguas diferentes. */
export const FAIXAS: { cor: string; nomes: string[] }[] = [
  { cor: "#2563eb", nomes: ["Excelente"] },
  { cor: "#16a34a", nomes: ["Boa"] },
  { cor: "#eab308", nomes: ["Média", "Regular"] },
  { cor: "#dc2626", nomes: ["Ruim"] },
  { cor: "#7f1d1d", nomes: ["Muito Ruim", "Péssima"] },
];
export const corFaixa = (faixa: string) => FAIXAS.find((f) => f.nomes.some((n) => n.toLowerCase() === faixa.toLowerCase()))?.cor ?? COR_SEM_INDICE;

/** Índice que pinta o ponto no mapa: o NSF e, quando ele não foi calculado, o CCME. */
export function indicePrincipal(p: PontoAgua): (Indice & { nome: "IQA NSF" | "IQA CCME" }) | null {
  if (p.nsf) return { ...p.nsf, nome: "IQA NSF" };
  if (p.ccme) return { ...p.ccme, nome: "IQA CCME" };
  return null;
}

export const corPonto = (p: PontoAgua) => (p.antigo ? COR_ANTIGA : corFaixa(indicePrincipal(p)?.faixa ?? ""));

/** Itens da legenda, com a quantidade de pontos de cada um. */
export function legendaAguas(pontos: PontoAgua[]): { cor: string; rotulo: string; n: number }[] {
  const recentes = pontos.filter((p) => !p.antigo);
  return [
    ...FAIXAS.map((f) => ({ cor: f.cor, rotulo: f.nomes.join("/"), n: recentes.filter((p) => corPonto(p) === f.cor).length })),
    { cor: COR_SEM_INDICE, rotulo: "Sem índice, só medições", n: recentes.filter((p) => !indicePrincipal(p)).length },
    { cor: COR_ANTIGA, rotulo: "Coleta há mais de 1 ano", n: pontos.length - recentes.length },
  ].filter((i) => i.n > 0);
}
