/** Cemaden Nacional em Alertas → "Avisos e alertas de outros órgãos". Leitura pelo nosso servidor (api/cemaden_nacional_views.py).
 * Documentação: docs/avisos-outros-orgaos.md. */
import { getJson, RISK_LEVEL_COLORS } from "@/lib/api";

export type AlertaCemaden = {
  codigo: number;
  tipo: "hidrologico" | "geologico" | "outro";
  evento: string;
  nivel: "moderado" | "alto" | "muito_alto" | "";
  nivel_texto: string;
  municipio: string;
  uf: string;
  codibge: string;
  latitude: number | null;
  longitude: number | null;
  /** "AAAA-MM-DD HH:MM", como no painel oficial (a fonte não informa o fuso). */
  aberto_em: string;
  atualizado_em: string;
};
export type AlertasCemaden = { ligado: boolean; atualizado: string; alertas: AlertaCemaden[] };

export type BlocoBoletim = { tipo: "titulo" | "topico" | "texto" | "figura"; texto: string; url?: string };
/** O que o boletim diz do RJ. `regioes`: região intermediária → nível; `cita` sem regiões = o texto fala do estado, mas não diz a região. */
export type ResumoRj = { encontrado: boolean; cita: boolean; regioes: Record<string, "moderado" | "alto" | "muito_alto">; textos: string[] };
export type BoletimRiscoCemaden = { item: string; titulo: string; url: string; publicado: string; atualizado: string; rj: Record<"hidrologico" | "geologico", ResumoRj>; blocos: BlocoBoletim[] };
export type PrevisaoRiscoCemaden = { boletins: { item: string; titulo: string; atualizacao: boolean }[]; boletim: BoletimRiscoCemaden };

export const PAINEL_CEMADEN = "https://painelalertas.cemaden.gov.br/";
export const TIPO_ALERTA_CEMADEN: Record<AlertaCemaden["tipo"], { letra: string; rotulo: string }> = {
  hidrologico: { letra: "H", rotulo: "Hidrológico" },
  geologico: { letra: "G", rotulo: "Geológico" },
  outro: { letra: "?", rotulo: "Outro" },
};

export const corAlertaCemaden = (a: AlertaCemaden) => (a.nivel ? RISK_LEVEL_COLORS[a.nivel] : "#6b7280");
/** Texto escuro só sobre o amarelo do moderado. */
export const corTextoAlertaCemaden = (a: AlertaCemaden) => (a.nivel === "moderado" ? "#1f2937" : "#ffffff");

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
/** A fonte manda o município em maiúsculas. */
export const nomeMunicipio = (caps: string) =>
  caps
    .toLowerCase()
    .split(" ")
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");

/** "2026-12-30 19:29" → "30/12/2026 19:29". */
export const dataHoraFonte = (s: string) => s.replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3/$2/$1") || "—";

export const fetchAlertasCemaden = () => getJson<AlertasCemaden>("/cemaden-nacional/alertas/");
export const fetchPrevisaoRiscoCemaden = (item?: string) =>
  getJson<PrevisaoRiscoCemaden>(`/cemaden-nacional/previsao/${item ? `?item=${encodeURIComponent(item)}` : ""}`);
