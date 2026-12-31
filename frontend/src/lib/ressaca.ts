import { pedir } from "@/lib/avisosRisco";
import { distKm, Praia } from "@/lib/praias";

/** Alertas → Ressaca (backend: core/alertas_ressaca.py, `tela`; regras em docs/alertas-ressaca.md). */
export type NivelRessaca = "baixo" | "atencao" | "alto" | "sem_dado";
export type MunicipioRessaca = {
  municipio: string; nivel: NivelRessaca; onda_max: number | null; periodo: number | null; vento_max: number | null; pico: string | null;
  praias: number; ponto: [number, number] | null; motivo: string; gera_alerta: boolean;
};
export type PontoRessaca = { municipio: string; ponto: [number, number]; onda_max: number | null; nivel: NivelRessaca };
export type TelaRessaca = {
  gerado_em: string; municipios: MunicipioRessaca[]; pontos: PontoRessaca[]; limites: { atencao: number; alto: number };
  marinha: string[]; marinha_lida_em: string | null; boia: string | null; robo_ligado: boolean;
};

export const fetchRessaca = () => pedir<TelaRessaca>("", undefined, "GET", "/ressaca/");

/** O que a tela mostra: os municípios de lagoa ou fundo da baía têm categoria própria, porque o nível deles não vale. */
export type Categoria = NivelRessaca | "fora";
export const categoria = (m: MunicipioRessaca): Categoria => (m.gera_alerta ? m.nivel : "fora");
export const CATEGORIAS: Record<Categoria, { rotulo: string; cor: string; texto: string }> = {
  alto: { rotulo: "Ressaca", cor: "#dc2626", texto: "#ffffff" },
  atencao: { rotulo: "Atenção: mar agitado", cor: "#eab308", texto: "#1f2937" },
  baixo: { rotulo: "Mar calmo a moderado", cor: "#16a34a", texto: "#ffffff" },
  sem_dado: { rotulo: "Sem previsão", cor: "#6b7280", texto: "#ffffff" },
  fora: { rotulo: "Não gera alerta", cor: "#a8b3c2", texto: "#1f2937" },
};
export const ORDEM: Categoria[] = ["alto", "atencao", "baixo", "sem_dado", "fora"];

export const num = (v: number | null, casas = 1) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));
const hora = (iso: string, opcoes: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...opcoes });
export const dataHora = (iso: string) => hora(iso, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const picoTexto = (iso: string | null) => (iso ? `${hora(iso, { day: "2-digit", month: "2-digit" })}, ${hora(iso, { hour: "2-digit" })}h` : "—");

/** Nome da praia consultada no ponto da maior onda (os pontos saem da própria lista de praias). */
export function praiaDoPonto(praias: Praia[], m: MunicipioRessaca): string | null {
  if (!m.ponto) return null;
  let melhor: { n: string; km: number } | null = null;
  for (const p of praias) {
    if (p.m !== m.municipio) continue;
    const km = distKm(p.lat, p.lon, m.ponto[0], m.ponto[1]);
    if (!melhor || km < melhor.km) melhor = { n: p.n, km };
  }
  return melhor && melhor.km < 1 ? melhor.n : null;
}

const lista = (nomes: string[]) => (nomes.length <= 1 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`);
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/** Frase de abertura da tela e da imagem. */
export function resumo(municipios: MunicipioRessaca[]): { nivel: Categoria; frase: string } {
  const de = (c: Categoria) => municipios.filter((m) => categoria(m) === c).map((m) => m.municipio);
  const alto = de("alto"), atencao = de("atencao"), sem = de("sem_dado");
  const agitado = atencao.length ? ` Mar agitado, sem ressaca, em ${plural(atencao.length, "município", "municípios")}: ${lista(atencao)}.` : "";
  const falta = sem.length ? ` Sem previsão agora: ${lista(sem)}.` : "";
  if (alto.length) return { nivel: "alto", frase: `Previsão de ressaca em ${plural(alto.length, "município", "municípios")}: ${lista(alto)}.${agitado}${falta}` };
  const avaliados = municipios.filter((m) => !["fora", "sem_dado"].includes(categoria(m))).length;
  if (!avaliados) return { nivel: "sem_dado", frase: "Sem previsão de ondas agora." };
  return { nivel: atencao.length ? "atencao" : "baixo", frase: `Nenhum município com previsão de ressaca nas próximas 24 h.${agitado}${falta}` };
}
