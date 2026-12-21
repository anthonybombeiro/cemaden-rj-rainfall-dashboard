/** Condições do dia para a faixa de praia (Guarda-Vidas e banhistas): ondas, temperatura da água, vento, UV e tempo.
 * Fonte: Open-Meteo (agregador gratuito de modelos oficiais: ECMWF/WAM, DWD, NOAA/GFS), consultado direto pelo navegador
 * (CORS aberto). É previsão de modelo para o ponto do porto — não substitui aviso oficial (Marinha/INMET/Defesa Civil). */
export type HoraCondicao = {
  hora: number;
  onda: number | null;
  ondaDir: number | null;
  ondaPer: number | null;
  ondulacao: number | null;
  /** Swell (ondulação que vem de longe) e onda gerada pelo vento local, separados (Open-Meteo Marine). */
  swellPer: number | null;
  swellDir: number | null;
  mvAlt: number | null;
  mvPer: number | null;
  mvDir: number | null;
  tAgua: number | null;
  temp: number | null;
  ur: number | null;
  vento: number | null;
  rajada: number | null;
  ventoDir: number | null;
  uv: number | null;
  visib: number | null;
  pressao: number | null;
  chuvaProb: number | null;
};

type Serie = Record<string, (number | string | null)[]>;
const url = (host: string, rota: string, lat: number, lon: number, dia: string, vars: string, fim: string = dia) =>
  `https://${host}/v1/${rota}?latitude=${lat}&longitude=${lon}&hourly=${vars}&timezone=America%2FSao_Paulo&start_date=${dia}&end_date=${fim}`;

const VARS_MAR = "wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,wind_wave_height,wind_wave_period,wind_wave_direction,sea_surface_temperature";
const VARS_TEMPO = "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,visibility,pressure_msl,precipitation_probability";

async function get(u: string): Promise<Serie> {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Open-Meteo respondeu ${r.status}`);
  const j = (await r.json()) as { hourly?: Serie };
  return j.hourly ?? {};
}

export type HoraPrevisao = HoraCondicao & { dia: string };

/** Previsão hora a hora de `inicio` até `fim` (datas locais AAAA-MM-DD). */
export async function fetchCondicoesPeriodo(lat: number, lon: number, inicio: string, fim: string): Promise<HoraPrevisao[]> {
  const [mar, tempo] = await Promise.allSettled([
    get(url("marine-api.open-meteo.com", "marine", lat, lon, inicio, VARS_MAR, fim)),
    get(url("api.open-meteo.com", "forecast", lat, lon, inicio, VARS_TEMPO, fim)),
  ]);
  if (mar.status === "rejected" && tempo.status === "rejected") throw new Error("Condições do mar e do tempo indisponíveis.");
  const m: Serie = mar.status === "fulfilled" ? mar.value : {};
  const t: Serie = tempo.status === "fulfilled" ? tempo.value : {};
  const n = (s: Serie, k: string, i: number) => {
    const v = s[k]?.[i];
    return typeof v === "number" ? v : null;
  };
  const tempos = (m.time ?? t.time ?? []) as string[];
  return tempos.map((iso, i) => ({
    dia: String(iso).slice(0, 10),
    hora: Number(String(iso).slice(11, 13)),
    onda: n(m, "wave_height", i),
    ondaDir: n(m, "wave_direction", i),
    ondaPer: n(m, "wave_period", i),
    ondulacao: n(m, "swell_wave_height", i),
    swellPer: n(m, "swell_wave_period", i),
    swellDir: n(m, "swell_wave_direction", i),
    mvAlt: n(m, "wind_wave_height", i),
    mvPer: n(m, "wind_wave_period", i),
    mvDir: n(m, "wind_wave_direction", i),
    tAgua: n(m, "sea_surface_temperature", i),
    temp: n(t, "temperature_2m", i),
    ur: n(t, "relative_humidity_2m", i),
    vento: n(t, "wind_speed_10m", i),
    rajada: n(t, "wind_gusts_10m", i),
    ventoDir: n(t, "wind_direction_10m", i),
    uv: n(t, "uv_index", i),
    visib: n(t, "visibility", i),
    pressao: n(t, "pressure_msl", i),
    chuvaProb: n(t, "precipitation_probability", i),
  }));
}

export async function fetchCondicoes(lat: number, lon: number, dia: string): Promise<HoraCondicao[]> {
  const horas = await fetchCondicoesPeriodo(lat, lon, dia, dia);
  return Array.from({ length: 24 }, (_, h) => horas.find((x) => x.hora === h) ?? { ...VAZIA, hora: h });
}

const VAZIA: HoraCondicao = {
  hora: 0, onda: null, ondaDir: null, ondaPer: null, ondulacao: null, swellPer: null, swellDir: null, mvAlt: null, mvPer: null, mvDir: null,
  tAgua: null, temp: null, ur: null, vento: null, rajada: null, ventoDir: null, uv: null, visib: null, pressao: null, chuvaProb: null,
};

/** Risco ao banhista pela previsão (mesmos limiares dos alertas): verde < 1,5 m; amarelo 1,5–2,5 m ou vento ≥ 37 km/h (20 nós); vermelho ≥ 2,5 m. */
export type NivelRisco = "baixo" | "atencao" | "alto" | "sem_dado";
export function riscoPraia(ondaMax: number | null, ventoMaxKmh: number | null): NivelRisco {
  if (ondaMax == null) return "sem_dado";
  if (ondaMax >= 2.5) return "alto";
  if (ondaMax >= 1.5 || (ventoMaxKmh != null && ventoMaxKmh >= 37)) return "atencao";
  return "baixo";
}
export const COR_RISCO: Record<NivelRisco, string> = { baixo: "#16a34a", atencao: "#eab308", alto: "#dc2626", sem_dado: "#9ca3af" };
export const ROTULO_RISCO: Record<NivelRisco, string> = { baixo: "Mar calmo a moderado", atencao: "Atenção", alto: "Ressaca / risco alto", sem_dado: "Sem previsão" };

/** Cor por faixa de período da onda (quanto maior o período, mais energia na arrebentação). */
export function corPeriodo(per: number | null | undefined): string {
  if (per == null) return "#cbd5e1";
  if (per < 6) return "#93c5fd";
  if (per < 8) return "#34d399";
  if (per < 10) return "#facc15";
  if (per < 12) return "#fb923c";
  return "#ef4444";
}
export const FAIXAS_PERIODO = [
  { rotulo: "< 6 s", cor: "#93c5fd" },
  { rotulo: "6–8 s", cor: "#34d399" },
  { rotulo: "8–10 s", cor: "#facc15" },
  { rotulo: "10–12 s", cor: "#fb923c" },
  { rotulo: "≥ 12 s", cor: "#ef4444" },
];

export const PONTOS_CARDEAIS = ["N", "NNE", "NE", "ENE", "L", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
export const cardeal = (g: number | null | undefined) => (g == null ? "—" : PONTOS_CARDEAIS[Math.round(g / 22.5) % 16]);

/** Classe do índice UV (escala da OMS). */
export function classeUv(uv: number | null | undefined): { rotulo: string; cor: string } {
  if (uv == null) return { rotulo: "—", cor: "#9ca3af" };
  if (uv < 3) return { rotulo: "Baixo", cor: "#16a34a" };
  if (uv < 6) return { rotulo: "Moderado", cor: "#ca8a04" };
  if (uv < 8) return { rotulo: "Alto", cor: "#ea580c" };
  if (uv < 11) return { rotulo: "Muito alto", cor: "#dc2626" };
  return { rotulo: "Extremo", cor: "#7c3aed" };
}

/** Alertas indicativos para o banho de mar (limiares operacionais simples sobre a previsão de modelo). */
export function alertasPraia(horas: HoraCondicao[]): string[] {
  const max = (k: keyof HoraCondicao) => Math.max(...horas.map((h) => (typeof h[k] === "number" ? (h[k] as number) : -Infinity)));
  const out: string[] = [];
  const onda = max("onda");
  if (onda >= 2.5) out.push(`Ondas de até ${onda.toFixed(1).replace(".", ",")} m: possível ressaca — risco alto para banhistas.`);
  else if (onda >= 1.5) out.push(`Ondas de até ${onda.toFixed(1).replace(".", ",")} m: mar agitado, atenção a correntes de retorno.`);
  const raj = max("rajada");
  if (raj >= 50) out.push(`Rajadas de até ${Math.round(raj)} km/h: vento forte.`);
  const uv = max("uv");
  if (uv >= 8) out.push(`Índice UV até ${Math.round(uv)} (${classeUv(uv).rotulo.toLowerCase()}): evitar exposição entre 10h e 16h.`);
  return out;
}
