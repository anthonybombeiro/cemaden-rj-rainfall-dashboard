/** Qualidade das águas interiores (rios, lagoas, reservatórios e baías) do INEA, do portal público SEIRHI.
 * Mesma coleta da balneabilidade (backend/ingestion/seirhi.py): só pontos com coleta nos últimos 12 meses.
 * O INEA publica dois índices que não se comparam entre si: IQA NSF (uma coleta, nove parâmetros) e IQA CCME (12 meses). */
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
};
export type AguasInteriores = { boletim: string; url: string; lido_em: string; pontos: PontoAgua[]; sem_coleta_recente: number };

const URL_AGUAS = process.env.NEXT_PUBLIC_DADOS_AGUAS_INTERIORES ?? "/aguas-interiores-inea.json";

export async function fetchAguasInteriores(): Promise<AguasInteriores | null> {
  const r = await fetch(URL_AGUAS, { cache: "no-cache" }).catch(() => null);
  return r && r.ok ? ((await r.json()) as AguasInteriores) : null;
}

export const COR_SEM_INDICE = "#94a3b8";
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
