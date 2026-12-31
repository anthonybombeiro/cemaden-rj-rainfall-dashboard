/** Resumo das condições observadas, das 06h30 (`/api/resumo-observado/`). Regras em core/resumo_observado.py; documentação: docs/resumo-das-06h30.md. */
import { getJson } from "@/lib/api";
import { enviar } from "@/lib/producaoMet";
import type { Difusao } from "@/lib/telegram";

export type ChuvaDoPeriodo = {
  regiao: string; classe: string; rotulo: string; mm: number; estacao: string; municipio: string; max_1h_mm: number; estacao_1h: string; municipio_1h: string; estacoes: number;
};
export type PeriodoResumo = {
  chave: "noite" | "madrugada" | "manha"; nome: string; inicio: string; fim: string; estacoes: number; frase: string;
  chuva: ChuvaDoPeriodo[]; rajadas: { regiao: string; kmh: number; classe: string; estacao: string; municipio: string }[];
};
export type SugestaoResumo = { periodos: PeriodoResumo[]; texto: string; avisos: string[] };
export type RespostaResumo = {
  dia: string; pode_enviar: boolean;
  registro: { texto: string; hora: string; texto_enviado: string; enviado_em: string | null; enviado_por: string; importado: boolean; atualizado_por: string; atualizado_em: string } | null;
  no_checklist: { em: string; por: string } | null; sugestao?: SugestaoResumo;
};
type Corpo = { dia: string; hora: string; texto: string };

export const HORA_PADRAO = "06:30";
export const fetchResumo = (dia: string) => getJson<RespostaResumo>(`/resumo-observado/?dia=${dia}`);
export const salvarResumo = (d: Corpo) => enviar<RespostaResumo>("/resumo-observado/", "POST", d);
export const enviarResumo = (d: Corpo & { destinos: number[] }) => enviar<RespostaResumo & { envio: Difusao }>("/resumo-observado/envio/", "POST", d);

/** O que vai antes do texto, igual a `mensagem` em core/resumo_observado.py. */
export const cabecalhoResumo = (dia: string, hora: string) =>
  `CEMADEN-RJ\n\nRESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS\n\nData: ${dia.split("-").reverse().join("/")}\nHora: ${hora.replace(":", "h")}`;
