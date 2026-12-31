/** Alertas à população pela Idap: contrato da API (backend: core/alertas_idap.py e api/alertas_views.py). O painel prepara, aprova e registra; quem envia é o
 * especialista, no portal. Documentação: docs/alertas-idap.md. */
import { pedir } from "@/lib/avisosRisco";

export type EstadoAlerta = "rascunho" | "aprovacao" | "devolvido" | "aprovado" | "enviado" | "encerrado" | "cancelado";
export type CanalAlerta = "sms" | "tv" | "dca";
export type Criterios = { antecedencia?: string; gatilho?: string; populacao_exposta?: boolean; comdec_em?: string; redec_em?: string; aviso_motivo?: string };
export type ResumoAlerta = {
  id: number; estado: EstadoAlerta; estado_rotulo: string; origem: "painel" | "idap" | "dca" | "telegram"; origem_rotulo: string; orgao: string; categoria: string; nivel: number | null; severidade: string;
  canais: string[]; municipios: string[]; para_quem: string; area: string; inicio: string | null; fim: string | null; enviado_em: string | null; enviado_por: string; id_idap: string;
  texto_sms: string; texto_tv: string; simulado: boolean; criado_por: string; atualizado_em: string; tipo_dca: string; vencido?: boolean;
};
/** Campos que a pessoa preenche, na ordem do portal. */
export type CamposAlerta = {
  categoria: string; nivel: number | null; severidade: string; urgencia: string; confianca: string; acao: string; inicio: string | null; inicio_agora: boolean; fim: string | null;
  regioes: string[]; municipios: string[]; area: string; area_segura: string; descricao: string; recomendacoes: string; sms: boolean; tv: boolean; dca: boolean; texto_sms: string; texto_tv: string;
  simulado: boolean; criterios: Criterios; observacao: string;
};
export type CamposSugeridos = Partial<Pick<CamposAlerta, "severidade" | "urgencia" | "confianca" | "acao" | "sms" | "tv" | "dca" | "descricao" | "recomendacoes" | "texto_sms" | "texto_tv">>;
export type SugestaoAlerta = {
  nivel: number | null; campos: CamposSugeridos; modelo: number | null; nome: string; validado: boolean; modelos: { id: number; nome: string; nivel: number; validado: boolean }[];
};
export type Alerta = ResumoAlerta & CamposAlerta & {
  versao: number; editavel: boolean; pode_aprovar: boolean; referencia: { tipo?: string; id?: string; titulo?: string; modelo?: number | null; rio?: string }; anterior: number | null;
  aprovado_por: string; aprovado_em: string | null; aprovado_via: string; encerrado_em: string | null; encerrado_por: string; historico: { acao: string; por: string; em: string; nota: string }[];
  /** Ausentes nos que vieram das planilhas e do Telegram. */
  erros?: string[]; avisos?: string[]; gera_dca?: boolean; sugestao?: SugestaoAlerta | null; texto_aprovacao?: string; texto_enviado?: string; frase_livro?: string;
  pontos?: { municipio: string; sirene: string; ponto: string; endereco: string; conferir: boolean; perto: boolean }[]; copia?: { campo: string; valor: string; copiar: boolean }[];
};
export type MudancaAlerta = Partial<CamposAlerta> & { modelo?: number | null; rio?: string };
export type Situacao = { tipo: string; id: string; titulo: string; detalhe: string; campos: Partial<CamposAlerta>; alerta: number | null };
export type EmAndamento = { itens: ResumoAlerta[]; situacoes: Situacao[]; pode_aprovar: boolean };
export type OpcoesAlerta = {
  categorias: string[]; principais: number; severidades: string[]; urgencias: string[]; confiancas: string[]; acoes: string[]; lentas: string[]; limite_sms: number; limite_tv: number;
  niveis: { nivel: number; sigla: string; nome: string; cor: string; severidade: string; urgencia: string; confianca: string; acao: string }[]; antecedencias: { valor: string; rotulo: string }[];
  regioes: { regiao: string; nome: string }[]; municipios: { nome: string; regiao: string; autonomo_sms: boolean; autonomo_dca: boolean }[]; pode_aprovar: boolean; campos_modelo: Record<string, string>;
};
export type Contagem = { nome: string; total: number };
export type ConsultaAlertas = {
  de: string; ate: string; total: number; contam: number; fora: number; pagina: number; paginas: number; itens: ResumoAlerta[]; cortado: boolean;
  totais: { meses: Contagem[]; categorias: Contagem[]; municipios: Contagem[]; canais: Contagem[]; niveis: Contagem[] };
};
export type FiltroAlertas = { de: string; ate: string; municipio: string; canal: string; categoria: string; orgao: string; q: string };
export type ModeloAlerta = {
  id: number; nome: string; categoria: string; nivel: number; acao: string; descricao: string; recomendacoes: string; texto_sms: string; texto_tv: string; com_sirene: boolean; validado: boolean;
  atualizado_por: string; atualizado_em: string;
};

const RAIZ = "/alertas/";
export const fetchEmAndamento = () => pedir<EmAndamento>("?aberto=1", undefined, "GET", RAIZ);
export const fetchOpcoes = () => pedir<OpcoesAlerta>("opcoes/", undefined, "GET", RAIZ);
export const fetchAlerta = (id: number) => pedir<Alerta>(`${id}/`, undefined, "GET", RAIZ);
export const criarAlerta = (d: Partial<CamposAlerta> & { referencia?: { tipo: string; id: string; titulo: string } } = {}) => pedir<Alerta>("", d, "POST", RAIZ);
export const mudarAlerta = (id: number, versao: number, d: MudancaAlerta) => pedir<Alerta>(`${id}/`, { ...d, versao }, "PATCH", RAIZ);
export const descartarAlerta = (id: number) => pedir<null>(`${id}/`, {}, "DELETE", RAIZ);
export type AcaoAlerta = "pedir" | "aprovar" | "devolver" | "enviar" | "desfazer" | "encerrar" | "cancelar" | "duplicar" | "atualizar";
export const acaoAlerta = (id: number, acao: AcaoAlerta, d: { via?: "grupo"; por?: string; motivo?: string; enviado_em?: string; id_idap?: string; municipios?: string[] } = {}) => pedir<Alerta>(`${id}/${acao}/`, d, "POST", RAIZ);
export const fetchLista = (data: string) => pedir<{ data: string; texto: string; total: number }>(`lista/?data=${data}`, undefined, "GET", RAIZ);
export const consultar = (f: FiltroAlertas, extra: Record<string, string> = {}) =>
  pedir<ConsultaAlertas>(`?${new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v))}`, undefined, "GET", RAIZ);
export const fetchModelos = () => pedir<{ modelos: ModeloAlerta[]; campos: Record<string, string> }>("modelos/", undefined, "GET", RAIZ);
export const gravarModelo = (id: number | null, d: Partial<ModeloAlerta>) => pedir<ModeloAlerta>(id ? `modelos/${id}/` : "modelos/", d, id ? "PATCH" : "POST", RAIZ);
export const retirarModelo = (id: number) => pedir<null>(`modelos/${id}/`, {}, "DELETE", RAIZ);

export const PORTAL_IDAP = "https://idap.mdr.gov.br/";
export const hoje = () => new Date().toLocaleDateString("sv-SE");
export const linkIdap = (id: string) => `${PORTAL_IDAP}#/alerta/visualizar/${id}`;
export const quando = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "");
export const mensagemErro = (e: unknown) => (e instanceof Error ? e.message : "Falha na requisição.");

/** Classes comuns das telas de alerta. */
export const SIMPLES = "inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60";
export const AZUL = "inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60";
export const QUADRO = "space-y-2 rounded-lg border border-gray-200 bg-white p-3 text-xs";
export const CAMPO = "w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-sm disabled:bg-gray-50 disabled:text-gray-600";
export const COR_ESTADO: Record<EstadoAlerta, string> = {
  rascunho: "bg-gray-100 text-gray-700", aprovacao: "bg-amber-100 text-amber-900", devolvido: "bg-red-100 text-red-800", aprovado: "bg-blue-100 text-blue-900", enviado: "bg-emerald-100 text-emerald-900",
  encerrado: "bg-gray-100 text-gray-600", cancelado: "bg-gray-100 text-gray-500",
};
