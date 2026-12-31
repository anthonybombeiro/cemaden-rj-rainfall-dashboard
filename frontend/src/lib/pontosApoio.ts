/** Pontos de apoio e protocolo das sirenes (aba Geologia). Backend: core/pontos_apoio.py. Os dados dos municípios vêm da API, nunca do código: o repositório é público. */
import { pedir } from "@/lib/avisosRisco";

export type PontoApoio = {
  id: number; municipio: string; nome: string; endereco: string; lat: number | null; lon: number | null; capacidade: number | null; capacidade_nota: string; conferir: string; observacao: string;
  fonte: string; ativo: boolean; versao: number; atualizado_por: string; atualizado_em: string; sirenes: { id: number; nome: string }[];
};
export type PontoDetalhe = PontoApoio & { responsavel: string; responsavel_erro: string; historico: { acao: string; campos: string[]; por: string; em: string }[] };
export type SireneProtocolo = {
  id: number; municipio: string; nome: string; comunidades: string; moradores: number | null; moradores_nota: string; rota_sinalizada: string; conferir: string; fonte: string; ativa: boolean;
  versao: number; atualizado_por: string; atualizado_em: string; pontos: { id: number; nome: string }[];
};
export type Resposta = { secao: string; pergunta: string; resposta: string };
export type ProtocoloMunicipio = {
  id: number; municipio: string; respostas: Resposta[]; observacao: string; fonte: string; versao: number; atualizado_por: string; atualizado_em: string; sirenes: number; com_ponto: number;
};
export type DadosPontos = { municipios: string[]; pontos: PontoApoio[]; sirenes: SireneProtocolo[]; responsaveis_disponiveis: boolean };
export type EnvioPonto = { municipio: string; nome: string; endereco: string; lat: string; lon: string; capacidade: string; capacidade_nota: string; conferir: string; observacao: string; responsavel?: string; sirenes: number[] };
export type EnvioSirene = { municipio: string; nome: string; comunidades: string; moradores: string; moradores_nota: string; rota_sinalizada: string; conferir: string; pontos: number[] };

export const fetchPontos = () => pedir<DadosPontos>("", undefined, "GET", "/pontos-apoio/");
export const fetchPonto = (id: number) => pedir<PontoDetalhe>(`${id}/`, undefined, "GET", "/pontos-apoio/");
export const gravarPonto = (id: number | null, versao: number, d: EnvioPonto) => pedir<PontoDetalhe>(id ? `${id}/` : "", { ...d, versao }, id ? "PATCH" : "POST", "/pontos-apoio/");
export const retirarPonto = (id: number) => pedir<null>(`${id}/`, {}, "DELETE", "/pontos-apoio/");
export const gravarSirene = (id: number | null, versao: number, d: EnvioSirene) => pedir<SireneProtocolo>(id ? `${id}/` : "", { ...d, versao }, id ? "PATCH" : "POST", "/sirenes-protocolo/");
export const retirarSirene = (id: number) => pedir<null>(`${id}/`, {}, "DELETE", "/sirenes-protocolo/");
export const fetchProtocolos = () => pedir<{ municipios: ProtocoloMunicipio[] }>("", undefined, "GET", "/protocolo-sirenes/");
export const gravarProtocolo = (id: number, versao: number, d: { respostas: Resposta[]; observacao: string }) => pedir<ProtocoloMunicipio>(`${id}/`, { ...d, versao }, "PATCH", "/protocolo-sirenes/");
