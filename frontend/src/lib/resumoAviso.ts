/** Rascunho do resumo da arte do aviso, montado a partir do texto original. Só reaproveita frases do próprio texto (inteiras, nunca cortadas) e, em
 * "O que fazer", as orientações do Protocolo de Meteorologia 2026 (tabela de severidade). Quem emite o aviso confere e ajusta. */
import { AvisoMet, LIMITES_RESUMO, ResumoAviso } from "@/lib/producaoMet";

const ORIENTACOES: Record<AvisoMet["icones"][number], ResumoAviso["fazer"]> = {
  calor: [{ icone: "agua", texto: "Beba água com frequência" }, { icone: "roupa", texto: "Use roupas leves e protetor solar" }, { icone: "sombra", texto: "Evite o sol nos períodos mais quentes" }],
  chuva: [{ icone: "arvore", texto: "Não se abrigue sob árvores, placas ou fiação" }, { icone: "casa", texto: "Com raios, saia de áreas abertas e procure abrigo" }, { icone: "alerta", texto: "Siga os avisos da Defesa Civil do seu município" }],
  vento: [{ icone: "arvore", texto: "Não fique sob árvores, placas ou fiação" }, { icone: "casa", texto: "Abrigue-se em local coberto e seguro" }, { icone: "alerta", texto: "Siga os avisos da Defesa Civil do seu município" }],
};
const PERIODO = /\b(a partir d[aeo] (?:madrugada|manhã|tarde|noite))\b/i;
const ATE = /\bentre [^.,]*? e ((?:segunda|terça|quarta|quinta|sexta)-feira|sábado|domingo)\b/i;
const DIA = /\b((?:segunda|terça|quarta|quinta|sexta)-feira|sábado|domingo)\b(?:\s*\((\d{1,2}(?:\/\d{1,2})?)\))?/i;
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const limpo = (s: string) => s.replace(/\*\*/g, "");
const frases = (p: string) => p.match(/[^.!?]+(?:[.!?](?=\d)[^.!?]*)*[.!?]*/g)?.map((f) => f.trim()).filter(Boolean) ?? [];

function titulo(a: AvisoMet, t: string): string {
  if (a.icones.includes("calor") || (!a.icones.length && /calor/i.test(t))) return /calor extremo/i.test(t) ? "Calor extremo" : /onda de calor/i.test(t) ? "Onda de calor" : "Calor intenso";
  const partes: string[] = [];
  if (a.icones.includes("chuva")) partes.push(/chuvas?[^.]*\bfortes?\b/i.test(t) ? "Chuva forte" : "Chuva");
  if (/\braios\b/i.test(t) && partes.length) partes.push("raios");
  if (a.icones.includes("vento")) partes.push(partes.length ? "vento" : /rajadas/i.test(t) ? "Rajadas de vento" : "Vento forte");
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}` : (partes[0] ?? "");
}

/** "Quarta-feira (02/12), a partir da tarde", "Quarta-feira a domingo" ou o assunto do parágrafo. */
function tituloItem(t: string): string {
  const dia = t.match(DIA);
  if (!dia) return /temperatura|calor/i.test(t) ? "Temperatura" : "Previsão";
  const ate = t.match(ATE)?.[1].toLowerCase();
  const periodo = t.match(PERIODO)?.[1].toLowerCase();
  return maiuscula(dia[1].toLowerCase()) + (dia[2] ? ` (${dia[2]})` : "") + (ate && ate !== dia[1].toLowerCase() ? ` a ${ate}` : periodo ? `, ${periodo}` : "");
}

function icone(t: string): string {
  if (/calor extremo|onda de calor/i.test(t)) return "calor";
  if (/\braios\b/i.test(t)) return "raio";
  if (/chuva|pancadas/i.test(t)) return "chuva";
  if (/rajadas|\bventos?\b/i.test(t)) return "vento";
  if (/umidade relativa/i.test(t)) return "umidade";
  if (/ressaca|\bondas\b|\bmar\b/i.test(t)) return "mar";
  if (/temperatura|calor|frio/i.test(t)) return "temperatura";
  return "data";
}

export function sugerirResumo(a: AvisoMet): ResumoAviso {
  const L = LIMITES_RESUMO;
  const paragrafos = a.texto.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const esperar = paragrafos
    .filter((p) => !/\b(orienta|recomenda)/i.test(p))
    .slice(0, L.esperarN)
    .map((p) => {
      const t = limpo(p);
      const texto = frases(p).reduce((s, f) => (!s ? f : limpo(`${s} ${f}`).length <= L.esperarTexto ? `${s} ${f}` : s), "");
      return {
        icone: icone(limpo(texto)),
        titulo: tituloItem(t),
        // negrito aberto e não fechado (frase recortada no meio de um trecho) vira texto comum
        texto: (texto.split("**").length - 1) % 2 ? limpo(texto) : texto,
      };
    });
  return { titulo: titulo(a, a.texto), linha: "", esperar, fazer: ORIENTACOES[a.icones[0]] ?? [] };
}
