import { API_BASE_URL, RiskLevel } from "@/lib/api";
import { ErrosRegistro } from "@/lib/nivelMonitoramento";

/** Avisos e alertas de risco: área própria de inserção, EM TESTE (backend: api/avisos_risco_views.py; docs/avisos-alertas-modelagem.md). */
export type TipoAviso = "hidrologico" | "geologico";
export type TipoBoletim = "meteorologico" | "incendio";

export type SituacaoMunicipio = { municipio: string; risco: RiskLevel; desde: string | null };
export type SituacaoRedec = {
  redec: string;
  aviso: { id: number; numero: number; criado_em: string; ultima_sequencia: number; ultimo_risco: RiskLevel; atualizado_em: string; atualizado_por: string } | null;
  risco_maximo: RiskLevel;
  municipios: SituacaoMunicipio[];
};
/** O que o painel antigo informa hoje, para comparar (só leitura). */
export type Oficial = { redecs: Record<string, RiskLevel>; municipios: Record<string, RiskLevel>; atualizado_em: string | null };
export type Boletim = { id: number; numero: number; ativo: boolean; riscos: Record<string, RiskLevel>; registrado_por: string; registrado_em: string };
export type Situacao = {
  modo: string;
  gerado_em: string;
  avisos: Record<TipoAviso, { redecs: SituacaoRedec[]; oficial: Oficial }>;
  boletins: Record<TipoBoletim, { vigente: Boletim | null; oficial: Oficial }>;
};
export type AtualizacaoAviso = { sequencia: number; risco: RiskLevel; municipios: string[]; registrado_por: string; registrado_em: string; texto: string };
export type Aviso = { id: number; tipo: TipoAviso; numero: number; redec: string; criado_em: string; encerrado_em: string | null; atualizacoes: AtualizacaoAviso[] };
export type EnvioTelegram = { id: number; redec: string; tipo: string; texto: string; situacao: "simulado" | "enviado" | "falhou" | "sem_canal"; detalhe: string; criado_em: string };
export type CanalTelegram = { id: number; redec: string; chat_id: string; link: string; ativo: boolean; atualizado_por: string; atualizado_em: string };
export type TelegramConfig = { modo: string; token_configurado: boolean; canais: CanalTelegram[]; envios: EnvioTelegram[] };
export type Usuario = { id: number; username: string; nome: string; email: string; tipo: string; ativo: boolean; ultimo_acesso: string | null; trocar_senha: boolean; aguardando_confirmacao: boolean };
export type EnvioConvite = { enviado: boolean; erro: string; email: string };
export type UsuariosResposta = {
  eu: number;
  tipos: Record<string, string>;
  /** Área → nome, e tipo de acesso → áreas que ele edita (tabela do servidor). */
  areas: Record<string, string>;
  areas_do_tipo: Record<string, string[]>;
  usuarios: Usuario[];
  log: { id: number; acao: string; usuario: string; detalhe: string; autor: string; criado_em: string }[];
};
type DadosUsuario = { nome: string; email: string; tipo: string; ativo: boolean };
export type Pagina<T> = { total: number; pagina: number; por_pagina: number; resultados: T[] };

export async function pedir<T>(caminho: string, corpo?: unknown, metodo = "POST", raiz = "/avisos-risco/"): Promise<T> {
  const token = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)?.[1];
  const res = await fetch(`${API_BASE_URL}${raiz}${caminho}`, {
    credentials: "include",
    cache: "no-store",
    ...(corpo === undefined
      ? {}
      : { method: metodo, headers: { ...(corpo instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(token ? { "X-CSRFToken": decodeURIComponent(token) } : {}) }, body: corpo instanceof FormData ? corpo : JSON.stringify(corpo) }),
  });
  const dados = await res.json().catch(() => null);
  if (!res.ok) throw new ErrosRegistro(Array.isArray(dados?.erros) ? dados.erros : [dados?.detail ?? `Falha na requisição: HTTP ${res.status}`]);
  return dados as T;
}

export const fetchSituacao = () => pedir<Situacao>("");
export const fetchAvisos = (tipo: TipoAviso, redec: string, pagina: number) =>
  pedir<Pagina<Aviso>>(`avisos/?${new URLSearchParams({ tipo, pagina: String(pagina), ...(redec ? { redec } : {}) })}`);
export const fetchBoletins = (tipo: TipoBoletim, pagina: number) => pedir<Pagina<Boletim>>(`boletins/?${new URLSearchParams({ tipo, pagina: String(pagina) })}`);
export const abrirAviso = (d: { tipo: TipoAviso; redec: string; risco: RiskLevel; municipios: string[] }) => pedir<Aviso & { telegram: EnvioTelegram[] }>("avisos/", d);
export const atualizarAviso = (id: number, d: { risco: RiskLevel; municipios: string[]; esperada: number }) => pedir<Aviso & { telegram: EnvioTelegram[] }>(`avisos/${id}/atualizar/`, d);
export const emitirBoletim = (d: { tipo: TipoBoletim; riscos: Record<string, RiskLevel>; esperado: number }) => pedir<Boletim & { telegram: EnvioTelegram[] }>("boletins/", d);

export const fetchTelegram = () => pedir<TelegramConfig>("telegram/");
export const salvarCanal = (id: number, d: { chat_id: string; link: string; ativo: boolean }) => pedir<CanalTelegram>(`telegram/${id}/`, d, "PATCH");

/** Contas do painel (só administrador; backend: api/usuarios_views.py). */
export const fetchUsuarios = () => pedir<UsuariosResposta>("", undefined, "GET", "/usuarios/");
export const criarUsuario = (d: DadosUsuario & { username: string }) => pedir<Usuario & { senha_provisoria?: string; convite?: EnvioConvite }>("", d, "POST", "/usuarios/");
export const reenviarConvite = (id: number) => pedir<{ convite: EnvioConvite }>(`${id}/convite/`, {}, "POST", "/usuarios/");
export const editarUsuario = (id: number, d: DadosUsuario) => pedir<Usuario>(`${id}/`, d, "PATCH", "/usuarios/");
export const redefinirSenha = (id: number) => pedir<{ senha_provisoria: string }>(`${id}/redefinir-senha/`, {}, "POST", "/usuarios/");
