/** Histórico das abas de Produção (`/api/producao/historico/`): a mesma lista para todas. */
import { getJson } from "@/lib/api";

export type TipoHistorico = "plantao" | "panorama" | "briefing" | "tendencia" | "boletim" | "acumulados" | "aviso" | "livro" | "telegram" | "resumo" | "alertas" | "alertas_dca";
export type RefHistorico = { data?: string; periodo?: "dia" | "noite"; inicio?: string; fim?: string; id?: number };
export type ItemHistorico = {
  chave: string; dia: string; titulo: string; situacao: string; cor: "ok" | "pendente" | "neutro"; por: string; em: string | null; trecho: string; ref: RefHistorico;
};
/** `primeiro`: mês do registro mais antigo, só nos tipos com histórico de outros anos (a busca vai até ele). `total` maior que o tamanho da lista = só os mais recentes vieram. */
export type RespostaHistorico = { mes: string; primeiro?: string | null; total: number; itens: ItemHistorico[] };

export const fetchHistorico = (tipo: TipoHistorico, mes: string, busca: string, ano = "") =>
  getJson<RespostaHistorico>(`/producao/historico/?${new URLSearchParams({ tipo, mes, ...(busca ? { busca } : {}), ...(busca && ano ? { ano } : {}) })}`);

export const mesDe = (d: Date) => d.toLocaleDateString("sv-SE").slice(0, 7);
export const somarMeses = (mes: string, n: number) => {
  const [a, m] = mes.split("-").map(Number);
  return mesDe(new Date(a, m - 1 + n, 15));
};
export const mesPorExtenso = (mes: string) => new Date(`${mes}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
export const diaPorExtenso = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
