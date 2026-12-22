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
  Tp5?: number | null;
  Avg_W_Tmp2?: number | null;
  Avg_Sal?: number | null;
  Avg_Turb?: number | null;
  Avg_Chl?: number | null;
  Avg_DO?: number | null;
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

export type BoiaHistorico = {
  codigo: string;
  nome: string;
  lat: number;
  lon: number;
  fonte: string;
  inicio: string;
  fim: string;
  primeira_medicao: string | null;
  ultima: BoiaLeitura | null;
  serie: BoiaLeitura[];
  unidades: Record<string, string>;
};

/** Medições gravadas de uma boia: `horas` recentes ou o período `inicio`–`fim` (no máximo 35 dias por consulta). */
export async function fetchBoiaHistorico(codigo: string, p: { horas?: number; inicio?: string; fim?: string }): Promise<BoiaHistorico> {
  const q = new URLSearchParams();
  if (p.horas) q.set("horas", String(p.horas));
  if (p.inicio) q.set("inicio", p.inicio);
  if (p.fim) q.set("fim", p.fim);
  const r = await fetch(`${API_BASE_URL}/publico/boias/${encodeURIComponent(codigo)}/?${q}`);
  if (!r.ok) throw new Error(`boia ${r.status}`);
  return r.json();
}

/** Variáveis da boia: rótulo, unidade de exibição e conversão a partir do valor da fonte (vento: m/s → km/h). */
export const VARIAVEIS_BOIA: { k: keyof BoiaDados; rotulo: string; un: string; casas: number; fator?: number }[] = [
  { k: "Hsig", rotulo: "Onda significativa", un: "m", casas: 2 },
  { k: "Hmax", rotulo: "Onda máxima", un: "m", casas: 2 },
  { k: "Tp", rotulo: "Período de pico", un: "s", casas: 1 },
  { k: "Tp5", rotulo: "Período de pico (Tp5)", un: "s", casas: 1 },
  { k: "Avg_Wv_Dir_N", rotulo: "Direção da onda", un: "°", casas: 0 },
  { k: "Avg_Wnd_Sp", rotulo: "Vento médio", un: "km/h", casas: 0, fator: 3.6 },
  { k: "Gust_Sp", rotulo: "Rajada", un: "km/h", casas: 0, fator: 3.6 },
  { k: "Avg_Wnd_Dir_N", rotulo: "Direção do vento", un: "°", casas: 0 },
  { k: "Avg_W_Tmp1", rotulo: "Temperatura da água", un: "°C", casas: 1 },
  { k: "Avg_W_Tmp2", rotulo: "Temperatura da água (2º sensor)", un: "°C", casas: 1 },
  { k: "Avg_Sal", rotulo: "Salinidade", un: "PSU", casas: 1 },
  { k: "Avg_Air_Tmp", rotulo: "Temperatura do ar", un: "°C", casas: 1 },
  { k: "Avg_Hmt", rotulo: "Umidade do ar", un: "%", casas: 0 },
  { k: "Avg_Air_Press", rotulo: "Pressão", un: "hPa", casas: 1 },
  { k: "Avg_Turb", rotulo: "Turbidez", un: "NTU", casas: 1 },
  { k: "Avg_Chl", rotulo: "Clorofila", un: "µg/L", casas: 2 },
  { k: "Avg_DO", rotulo: "Oxigênio dissolvido", un: "mg/L", casas: 2 },
];
