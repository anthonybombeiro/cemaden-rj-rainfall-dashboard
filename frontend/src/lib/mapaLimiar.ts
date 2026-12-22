/**
 * Filtro "mostrar só a partir de" das bolinhas do mapa (22/12/2026): esconde as estações com valor abaixo do limiar
 * (chuva em 1 h/24 h, rajada, temperatura, umidade), para destacar só onde há algo acontecendo. Em temperatura mínima e
 * umidade mínima o limiar é "até" (mostra só os valores baixos). Com o filtro ligado, as estações sem leitura (—) também somem.
 * A escolha fica guardada no navegador, uma por modo.
 */
import type { ModoMapa } from "@/lib/mapaModos";

export type ConfigLimiar = { op: "min" | "max"; valores: number[]; un: string; casas: number };

export const LIMIARES: Partial<Record<ModoMapa, ConfigLimiar>> = {
  chuva1h: { op: "min", valores: [0.1, 1, 5, 10, 20, 30], un: "mm", casas: 0 },
  chuva24h: { op: "min", valores: [0.1, 10, 25, 50, 80, 100], un: "mm", casas: 0 },
  vento: { op: "min", valores: [20, 40, 60, 80], un: "km/h", casas: 0 },
  temperatura: { op: "min", valores: [30, 35, 38, 40], un: "°C", casas: 0 },
  tmax: { op: "min", valores: [30, 35, 38, 40], un: "°C", casas: 0 },
  tmin: { op: "max", valores: [18, 15, 12, 10], un: "°C", casas: 0 },
  umax: { op: "min", valores: [80, 90, 95], un: "%", casas: 0 },
  umin: { op: "max", valores: [40, 30, 20, 12], un: "%", casas: 0 },
};

export type Limiares = Partial<Record<ModoMapa, number | null>>;

const CHAVE = "mapa-limiar-v1";

export function lerLimiares(): Limiares {
  try {
    const v = JSON.parse(window.localStorage.getItem(CHAVE) ?? "{}");
    return v && typeof v === "object" ? (v as Limiares) : {};
  } catch {
    return {};
  }
}

export function salvarLimiares(l: Limiares): void {
  try {
    window.localStorage.setItem(CHAVE, JSON.stringify(l));
  } catch {
    /* navegação privada: vale só nesta sessão */
  }
}

/** true = a estação continua no mapa. Sem limiar, tudo passa; com limiar, valor ausente some. */
export function passaLimiar(modo: ModoMapa, limiar: number | null | undefined, valor: number | null | undefined): boolean {
  const cfg = LIMIARES[modo];
  if (!cfg || limiar == null) return true;
  if (valor == null || !Number.isFinite(valor)) return false;
  return cfg.op === "min" ? valor >= limiar - 1e-9 : valor <= limiar + 1e-9;
}

export const fmtLimiar = (v: number, cfg: ConfigLimiar) => `${v.toFixed(v < 1 ? 1 : cfg.casas).replace(".", ",")} ${cfg.un}`;
