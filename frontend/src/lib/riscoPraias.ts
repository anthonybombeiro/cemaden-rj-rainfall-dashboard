/** Risco ao banhista nas praias do RJ (mapa da Hidrologia, 21/12/2026): máximo de onda e de vento das próximas 24 h de cada praia,
 * da previsão Open-Meteo (Marine + Forecast) consultada em lote. Para gastar menos consultas, praias muito próximas usam o
 * mesmo ponto (coordenadas arredondadas em ~0,08°, menor que a grade do modelo de ondas). Resultado guardado 1 h na sessão. */
import { NivelRisco, riscoPraia } from "@/lib/condicoesPraia";
import { Praia } from "@/lib/praias";

export type RiscoPonto = { ondaMax: number | null; perMax: number | null; ventoMax: number | null; rajadaMax: number | null; risco: NivelRisco };

const PASSO = 0.08;
const chavePonto = (lat: number, lon: number) => `${(Math.round(lat / PASSO) * PASSO).toFixed(2)},${(Math.round(lon / PASSO) * PASSO).toFixed(2)}`;
const LOTE = 60;
const CHAVE_CACHE = "risco-praias-v1";

type Serie = Record<string, (number | null)[]>;
async function lote(host: string, rota: string, pontos: [number, number][], vars: string): Promise<Serie[]> {
  const lat = pontos.map((p) => p[0].toFixed(3)).join(",");
  const lon = pontos.map((p) => p[1].toFixed(3)).join(",");
  const r = await fetch(`https://${host}/v1/${rota}?latitude=${lat}&longitude=${lon}&hourly=${vars}&timezone=America%2FSao_Paulo&forecast_days=2`);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  const lista = Array.isArray(j) ? j : [j];
  return lista.map((x: { hourly?: Serie }) => x.hourly ?? {});
}

/** Máximo nas próximas 24 h a partir da hora atual (série horária local de 2 dias). */
function max24(serie: (number | null)[] | undefined, inicio: number): number | null {
  if (!serie) return null;
  let m: number | null = null;
  for (let i = inicio; i < Math.min(serie.length, inicio + 24); i++) {
    const v = serie[i];
    if (typeof v === "number" && (m === null || v > m)) m = v;
  }
  return m;
}

export async function fetchRiscoPraias(praias: Praia[]): Promise<Map<string, RiscoPonto>> {
  try {
    const c = JSON.parse(sessionStorage.getItem(CHAVE_CACHE) ?? "null") as { em: number; dados: [string, RiscoPonto][] } | null;
    if (c && Date.now() - c.em < 3600_000) return new Map(c.dados);
  } catch {
    /* sem cache */
  }
  const unicos = new Map<string, [number, number]>();
  for (const p of praias) {
    const k = chavePonto(p.lat, p.lon);
    if (!unicos.has(k)) unicos.set(k, [p.lat, p.lon]);
  }
  const chaves = [...unicos.keys()];
  const horaAgora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  const saida = new Map<string, RiscoPonto>();
  for (let i = 0; i < chaves.length; i += LOTE) {
    const ks = chaves.slice(i, i + LOTE);
    const pts = ks.map((k) => unicos.get(k)!);
    const [mar, tempo] = await Promise.allSettled([
      lote("marine-api.open-meteo.com", "marine", pts, "wave_height,wave_period"),
      lote("api.open-meteo.com", "forecast", pts, "wind_speed_10m,wind_gusts_10m"),
    ]);
    ks.forEach((k, j) => {
      const m = mar.status === "fulfilled" ? mar.value[j] : undefined;
      const t = tempo.status === "fulfilled" ? tempo.value[j] : undefined;
      const ondaMax = max24(m?.wave_height, horaAgora);
      const ventoMax = max24(t?.wind_speed_10m, horaAgora);
      saida.set(k, { ondaMax, perMax: max24(m?.wave_period, horaAgora), ventoMax, rajadaMax: max24(t?.wind_gusts_10m, horaAgora), risco: riscoPraia(ondaMax, ventoMax) });
    });
  }
  try {
    sessionStorage.setItem(CHAVE_CACHE, JSON.stringify({ em: Date.now(), dados: [...saida] }));
  } catch {
    /* ignora */
  }
  return saida;
}

export const riscoDaPraia = (mapa: Map<string, RiscoPonto>, p: Praia) => mapa.get(chavePonto(p.lat, p.lon)) ?? null;
