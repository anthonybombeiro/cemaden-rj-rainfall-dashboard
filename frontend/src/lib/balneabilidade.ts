/** Balneabilidade das praias (INEA): pontos de coleta com a última classificação do boletim oficial.
 * O boletim semanal do INEA só traz mapas com alfinetes; o GitHub Actions (scripts/balneabilidade/ler_boletim.py) lê as cores
 * dos alfinetes e publica balneabilidade-inea.json no branch `dados-balneabilidade`. Ponto cuja cor não foi lida com segurança
 * fica de fora (nunca é adivinhado). Se o arquivo não existir, a camada fica indisponível. Documentação: docs/balneabilidade-inea.md. */
export type PontoBalneabilidade = {
  codigo: string;
  praia: string;
  municipio: string;
  regiao: string;
  lat: number;
  lon: number;
  propria: boolean;
  data: string;
  antigo: boolean;
};
export type Balneabilidade = {
  boletim: string;
  url: string;
  lidoEm: string;
  pontos: PontoBalneabilidade[];
  naoLidos: number;
  mapasNaoLidos: string[];
};

export const URL_BALNEABILIDADE =
  process.env.NEXT_PUBLIC_DADOS_BALNEABILIDADE ??
  "https://raw.githubusercontent.com/anthonybombeiro/cemaden-rj-rainfall-dashboard/dados-balneabilidade/balneabilidade-inea.json";

type Bruto = {
  boletim: string;
  url?: string;
  lido_em?: string;
  pontos: Omit<PontoBalneabilidade, "antigo">[];
  nao_lidos?: unknown[];
  mapas_nao_lidos?: { titulo: string }[];
};

/** Dias entre a coleta (dd/mm/aa) e agora. */
export function diasDesde(data: string, agora = Date.now()): number | null {
  const [d, m, a] = data.split("/").map(Number);
  if (!d || !m || !a) return null;
  return Math.floor((agora - Date.UTC(a < 100 ? 2000 + a : a, m - 1, d)) / 86400_000);
}

export async function fetchBalneabilidade(): Promise<Balneabilidade | null> {
  let r = await fetch(URL_BALNEABILIDADE, { cache: "no-cache" }).catch(() => null);
  if (!r || !r.ok) r = await fetch("/balneabilidade-inea.json").catch(() => null);
  if (!r || !r.ok) return null;
  const j = (await r.json()) as Bruto;
  const agora = Date.now();
  return {
    boletim: j.boletim,
    url: j.url ?? "",
    lidoEm: j.lido_em ?? "",
    naoLidos: j.nao_lidos?.length ?? 0,
    mapasNaoLidos: (j.mapas_nao_lidos ?? []).map((m) => m.titulo),
    pontos: j.pontos.map((p) => {
      const dias = diasDesde(p.data, agora);
      return { ...p, regiao: p.regiao ?? "", antigo: dias == null || dias > 10 };
    }),
  };
}

/** Pontos do INEA a até `raioKm` de uma posição, do mais perto para o mais longe. */
export function pontosProximos(b: Balneabilidade | null, lat: number, lon: number, raioKm = 1.5): (PontoBalneabilidade & { km: number })[] {
  if (!b) return [];
  const kx = Math.cos((lat * Math.PI) / 180);
  return b.pontos
    .map((p) => ({ ...p, km: Math.hypot((p.lat - lat) * 110.57, (p.lon - lon) * 111.32 * kx) }))
    .filter((p) => p.km <= raioKm)
    .sort((x, y) => x.km - y.km);
}
