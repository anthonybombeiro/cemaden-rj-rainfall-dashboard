/** Escala do dia (`/api/escala/`): quem está de serviço das 07 h às 07 h. Regras em core/escala.py; documentação: docs/escala-do-dia.md. */
import { getJson } from "@/lib/api";
import { enviar } from "@/lib/producaoMet";
import type { Difusao } from "@/lib/telegram";

export type CampoEscala = "operador_dia" | "operador_noite" | "meteorologista" | "hidrologo" | "geologo" | "tecnico_dia" | "tecnico_noite";
export type GrupoEscala = "operador" | "meteorologista" | "hidrologo" | "geologo" | "tecnico";
export type NomesEscala = Record<CampoEscala, string>;
export type EscalaDeOutroDia = { dia: string; nomes: NomesEscala };
export type Cadastrado = { nome: string; tipo: string };
export type RespostaEscala = {
  dia: string; atual: string; atrasada: boolean;
  registro: { nomes: NomesEscala; faltam: string[]; enviado_em: string | null; enviado_por: string; texto_enviado: string; atualizado_por: string; atualizado_em: string } | null;
  /** Só para quem edita. `turma`: o último plantão da mesma turma. */
  turma?: EscalaDeOutroDia | null; anteriores?: EscalaDeOutroDia[]; cadastrados?: Cadastrado[];
};
type Corpo = { dia: string; nomes: NomesEscala };

export const DIA = "07h às 19h";
export const NOITE = "19h às 07h";
export const ADIANTE = 31;
/** Evento da janela disparado ao salvar: a faixa de aviso some na hora. */
export const ESCALA_SALVA = "escala-salva";
export const ESCALA_VAZIA: NomesEscala = { operador_dia: "", operador_noite: "", meteorologista: "", hidrologo: "", geologo: "", tecnico_dia: "", tecnico_noite: "" };

export const fetchEscala = (dia?: string) => getJson<RespostaEscala>(`/escala/${dia ? `?dia=${dia}` : ""}`);
export const salvarEscala = (d: Corpo) => enviar<RespostaEscala>("/escala/", "POST", d);
export const enviarEscala = (d: Corpo & { destinos: number[] }) => enviar<RespostaEscala & { envio: Difusao }>("/escala/envio/", "POST", d);

/** Data da escala que vale agora: antes das 07 h, ainda a de ontem. */
export const diaDeServico = () => new Date(Date.now() - 7 * 3600_000).toLocaleDateString("sv-SE");

export const dataDaEscala = (dia: string) => {
  const d = new Date(`${dia}T12:00:00`);
  const semana = d.toLocaleDateString("pt-BR", { weekday: "long" });
  return `${semana[0].toUpperCase()}${semana.slice(1)}, ${dia.slice(8)} de ${d.toLocaleDateString("pt-BR", { month: "long" })} de ${dia.slice(0, 4)}.`;
};

/** Igual a `mensagem` em core/escala.py. */
export const mensagemEscala = (dia: string, nomes: NomesEscala) => {
  const n = (c: CampoEscala) => nomes[c].trim().replace(/\s+/g, " ") || "a definir";
  return [
    dataDaEscala(dia), "", `Operador: ${n("operador_dia")}  ${DIA}`, `Operador: ${n("operador_noite")}  ${NOITE}`, "",
    `Meteorologista: ${n("meteorologista")}`, `Hidrólogo: ${n("hidrologo")}`, `Geólogo: ${n("geologo")}`, "",
    "Téc. Meteorologia:", "", `${n("tecnico_dia")}  ${DIA}`, `${n("tecnico_noite")}  ${NOITE}`,
  ].join("\n");
};
