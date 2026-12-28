import { pedir } from "@/lib/avisosRisco";

/** Contatos das Defesas Civis (backend: api/contatos_views.py). A lista não traz dado pessoal; a ficha vem do servidor, já decifrada, uma por vez
 * e só com login. NUNCA escrever nome, telefone ou e-mail neste repositório nem guardar a ficha no navegador. */
type Situacao = { conferido_em: string | null; conferido_por: string; versao: number; tem_dados: boolean };
export type MunicipioContato = Situacao & { id: number; municipio: string; redec: number; autonomo_sms: boolean; autonomo_dca: boolean };
export type RedecContato = Situacao & { redec: number; nome: string; sede: string };
export type ListaContatos = { prazo_dias: number; disponivel: boolean; redecs: RedecContato[]; municipios: MunicipioContato[] };

export type Prefeito = { nome: string; telefones: string[]; emails: string[]; gabinete: string; telefones_gabinete: string[]; endereco: string };
export type Gestor = { nome: string; cargo: string; telefones: string[]; emails: string[]; endereco: string };
export type Coordenador = { nome: string; posto: string; telefones: string[]; emails: string[] };
export type FichaMunicipio = MunicipioContato & { contato: { prefeito?: Partial<Prefeito>; gestores?: Gestor[] } };
export type FichaRedec = Situacao & { redec: number; contato: Partial<Coordenador> };
export type LogContato = { id: number; alvo: string; acao: string; campos: string; autor: string; criado_em: string };

const RAIZ = "/contatos/";
export const fetchContatos = () => pedir<ListaContatos>("", undefined, "GET", RAIZ);
export const fetchLogContatos = () => pedir<LogContato[]>("registro/", undefined, "GET", RAIZ);
export const fetchFichaMunicipio = (id: number) => pedir<FichaMunicipio>(`municipios/${id}/`, undefined, "GET", RAIZ);
export const fetchFichaRedec = (redec: number) => pedir<FichaRedec>(`redecs/${redec}/`, undefined, "GET", RAIZ);
export const salvarMunicipio = (id: number, corpo: { versao: number; contato: { prefeito: Prefeito; gestores: Gestor[] }; autonomo_sms: boolean; autonomo_dca: boolean }) =>
  pedir<FichaMunicipio>(`municipios/${id}/`, corpo, "PATCH", RAIZ);
export const salvarRedec = (redec: number, corpo: { versao: number; contato: Coordenador }) => pedir<FichaRedec>(`redecs/${redec}/`, corpo, "PATCH", RAIZ);
export const conferirMunicipio = (id: number, versao: number) => pedir<FichaMunicipio>(`municipios/${id}/`, { versao }, "POST", RAIZ);
export const conferirRedec = (redec: number, versao: number) => pedir<FichaRedec>(`redecs/${redec}/`, { versao }, "POST", RAIZ);

export const CORES_REDEC: Record<number, string> = {
  1: "#013584", 2: "#FFB84D", 3: "#9C27B0", 4: "#00aeef", 5: "#fd631f", 6: "#8D6E63", 7: "#1976D2", 8: "#00A651", 9: "#00838F", 10: "#D32F2F", 11: "#E91E63",
};

export type Conferencia = "em_dia" | "vencido" | "nunca";
export const CONFERENCIA: Record<Conferencia, { rotulo: string; cor: string }> = {
  em_dia: { rotulo: "Em dia", cor: "#16a34a" },
  vencido: { rotulo: "Conferência vencida", cor: "#f59e0b" },
  nunca: { rotulo: "Nunca conferido", cor: "#dc2626" },
};
/** Em dia = salvo ou confirmado dentro do prazo (90 dias). */
export function conferencia(s: { conferido_em: string | null }, prazoDias: number): Conferencia {
  if (!s.conferido_em) return "nunca";
  return Date.now() - new Date(s.conferido_em).getTime() <= prazoDias * 86_400_000 ? "em_dia" : "vencido";
}
