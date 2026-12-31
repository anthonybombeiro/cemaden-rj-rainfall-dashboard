import { useEffect, useState } from "react";

import { API_BASE_URL } from "@/lib/api";
import { pedir } from "@/lib/avisosRisco";
import { usePermissoes } from "@/lib/permissoes";

/** Telegram do painel (backend: core/difusao.py e api/telegram_views.py): que tipo de mensagem vai para quais grupos, com ou sem revisão da direção. */
export type TipoTelegram =
  | "informativo" | "previsao" | "radar" | "chuva" | "vento" | "sirenes" | "rios" | "nivel" | "recomendacao" | "risco" | "graficos"
  | "aviso" | "tendencia" | "briefing" | "boletim" | "acumulados" | "resumo" | "alerta_pedido" | "alerta_enviado";
export type Etapa = "revisao" | "divulgacao";
export type Alvo = { id: number; nome: string };
export type InfoTipo = { tipo: TipoTelegram; rotulo: string; exige_revisao: boolean; pode: boolean; revisao: Alvo[]; divulgacao: Alvo[] };
export type Tipos = { configurado: boolean; pode_aprovar: boolean; tipos: InfoTipo[] };
export type Entrega = { destino: number; nome: string; etapa: Etapa; ok: boolean; erro: string; em: string; por: string };
export type Difusao = {
  id: number; tipo: TipoTelegram; rotulo: string; titulo: string; legenda: string; imagens: number; estado: "revisao" | "aprovado" | "divulgado" | "descartado";
  entregas: Entrega[]; criado_por: string; criado_em: string; aprovado_por: string; aprovado_em: string | null; pode_enviar: boolean;
};
export type Destino = { id: number; nome: string; chat_id: string; ativo: boolean };
export type Rota = { tipo: TipoTelegram; etapa: Etapa; destino: number };
export type TelaDestinos = { configurado: boolean; destinos: Destino[]; rotas: Rota[]; tipos: { tipo: TipoTelegram; rotulo: string; exige_revisao: boolean }[] };
export type Achado = { chat_id: string; nome: string; canal: boolean };

const RAIZ = "/telegram/";
export const fetchTipos = () => pedir<Tipos>("tipos/", undefined, "GET", RAIZ);
export const fetchEnvios = () => pedir<{ abertos: Difusao[]; ultimos: Difusao[] }>("envios/", undefined, "GET", RAIZ);
export const acaoEnvio = (id: number, acao: "aprovar" | "descartar" | "divulgar" | "repetir", corpo: { destinos?: number[] } = {}) => pedir<Difusao>(`envios/${id}/${acao}/`, corpo, "POST", RAIZ);
export const urlImagemEnvio = (id: number, n: number) => `${API_BASE_URL}${RAIZ}envios/${id}/imagem/${n}/`;

export const fetchDestinos = () => pedir<TelaDestinos>("destinos/", undefined, "GET", RAIZ);
export const criarDestino = (nome: string, chat_id: string) => pedir<TelaDestinos>("destinos/", { nome, chat_id }, "POST", RAIZ);
export const mudarRota = (r: Rota, ligado: boolean) => pedir<TelaDestinos>("destinos/", { ...r, ligado }, "PUT", RAIZ);
export const mudarDestino = (id: number, corpo: { nome?: string; ativo?: boolean }) => pedir<TelaDestinos>(`destinos/${id}/`, corpo, "PATCH", RAIZ);
export const apagarDestino = (id: number) => pedir<TelaDestinos>(`destinos/${id}/`, {}, "DELETE", RAIZ);
export const conferirDestino = (id: number) => pedir<{ ok: boolean; texto: string }>(`destinos/${id}/`, undefined, "GET", RAIZ);
export const encontrarGrupos = () => pedir<Achado[]>("encontrar/", undefined, "GET", RAIZ);

/** O WhatsApp usa *negrito* e ``` nos textos do painel; o Telegram mostraria os sinais. */
export const semMarcas = (t: string) => t.replace(/```\n?/g, "").replace(/\*([^*\n]+)\*/g, "$1").trim();

export function enviarImagens(tipo: TipoTelegram, titulo: string, legenda: string, imagens: Blob[], destinos: number[], comoArquivo = false): Promise<Difusao> {
  const corpo = new FormData();
  corpo.append("tipo", tipo);
  corpo.append("titulo", titulo);
  corpo.append("legenda", semMarcas(legenda));
  corpo.append("destinos", destinos.join(","));
  if (comoArquivo) corpo.append("como_arquivo", "true");
  imagens.forEach((i, k) => corpo.append("imagens", i, `${tipo}-${k + 1}.png`));
  return pedir<Difusao>("envios/", corpo, "POST", RAIZ);
}

/** Destinos de um tipo de mensagem; null enquanto carrega, sem login, sem permissão ou sem robô (o botão não aparece). */
export function useTipoTelegram(tipo: TipoTelegram | undefined): InfoTipo | null {
  const { pode } = usePermissoes();
  const [info, setInfo] = useState<InfoTipo | null>(null);
  const envia = pode("nivel") || pode("meteorologia");
  useEffect(() => {
    if (!tipo || !envia) return;
    let vivo = true;
    fetchTipos().then((t) => { if (vivo) setInfo((t.configurado && t.tipos.find((x) => x.tipo === tipo && x.pode)) || null); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [tipo, envia]);
  return info?.tipo === tipo ? info : null;
}
