/** Boias do SiMCosta (FURG) — medição real do mar, gravada pelo backend (ingestion/simcosta.py) e servida em /api/publico/boias/. */
import { API_BASE_URL } from "@/lib/api";

export type BoiaDados = {
  Hsig?: number | null;
  Hmax?: number | null;
  Tp?: number | null;
  Avg_Wv_Dir_N?: number | null;
  Avg_Wnd_Sp?: number | null;
  Gust_Sp?: number | null;
  Avg_Wnd_Dir_N?: number | null;
  Avg_W_Tmp1?: number | null;
  Avg_Air_Tmp?: number | null;
  Avg_Air_Press?: number | null;
  Avg_Hmt?: number | null;
};
export type BoiaLeitura = { instante: string; dados: BoiaDados };
export type Boia = { codigo: string; nome: string; lat: number; lon: number; fonte: string; ultima: BoiaLeitura | null; serie: BoiaLeitura[] };

let cache: { quando: number; p: Promise<Boia[]> } | null = null;
export function fetchBoias(): Promise<Boia[]> {
  if (cache && Date.now() - cache.quando < 5 * 60_000) return cache.p;
  const p = fetch(`${API_BASE_URL}/publico/boias/?horas=48`)
    .then((r) => {
      if (!r.ok) throw new Error(`boias ${r.status}`);
      return r.json() as Promise<{ boias: Boia[] }>;
    })
    .then((j) => j.boias ?? []);
  cache = { quando: Date.now(), p };
  p.catch(() => (cache = null));
  return p;
}

/** Leitura com mais de 3 h é considerada desatualizada. */
export const boiaAtrasada = (l: BoiaLeitura | null) => !l || Date.now() - new Date(l.instante).getTime() > 3 * 3600_000;
