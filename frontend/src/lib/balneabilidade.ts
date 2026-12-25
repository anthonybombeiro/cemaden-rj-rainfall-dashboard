/** Balneabilidade das praias (INEA): classificação oficial de cada ponto de coleta, do portal público SEIRHI.
 * O servidor do painel lê o portal a cada 3 h (backend/ingestion/seirhi.py) e grava o arquivo na pasta do site.
 * Ponto sem classificação no INEA aparece como "sem classificação" (nunca como própria ou imprópria).
 * Se o arquivo não existir, a camada fica indisponível. Documentação: docs/balneabilidade-inea.md. */
type PontoColeta = {
  codigo: string;
  praia: string;
  municipio: string;
  regiao: string;
  lat: number;
  lon: number;
  data: string;
};
export type PontoBalneabilidade = PontoColeta & {
  propria: boolean;
  antigo: boolean;
  interditada: boolean;
  /** Boletins com classificação nos últimos 12 meses e quantos % deles foram "própria". */
  boletins12m: number;
  proprias12m: number | null;
};
export type PontoSemClassificacao = PontoColeta & { amostrado: boolean };
export type Balneabilidade = {
  boletim: string;
  url: string;
  lidoEm: string;
  pontos: PontoBalneabilidade[];
  semClassificacao: PontoSemClassificacao[];
};

export const URL_BALNEABILIDADE = process.env.NEXT_PUBLIC_DADOS_BALNEABILIDADE ?? "/balneabilidade-inea.json";

type Bruto = {
  boletim: string;
  url?: string;
  lido_em?: string;
  pontos: (PontoColeta & { propria: boolean; interditada?: boolean; boletins12m?: number; proprias12m?: number | null })[];
  sem_classificacao?: PontoSemClassificacao[];
};

/** Dias entre a coleta (dd/mm/aa ou dd/mm/aaaa) e agora. */
export function diasDesde(data: string, agora = Date.now()): number | null {
  const [d, m, a] = data.split("/").map(Number);
  if (!d || !m || !a) return null;
  return Math.floor((agora - Date.UTC(a < 100 ? 2000 + a : a, m - 1, d)) / 86400_000);
}

/** Aviso quando o servidor do painel está há mais de 2 dias sem conseguir ler o INEA. */
export function avisoLeitura(lidoEm: string, agora = Date.now()): string | null {
  const t = Date.parse(lidoEm);
  if (!Number.isFinite(t) || agora - t < 2 * 86400_000) return null;
  return `Sem atualização do INEA desde ${new Date(t).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`;
}

export async function fetchBalneabilidade(): Promise<Balneabilidade | null> {
  const r = await fetch(URL_BALNEABILIDADE, { cache: "no-cache" }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = (await r.json()) as Bruto;
  const agora = Date.now();
  return {
    boletim: j.boletim,
    url: j.url ?? "",
    lidoEm: j.lido_em ?? "",
    semClassificacao: j.sem_classificacao ?? [],
    pontos: j.pontos.map((p) => {
      const dias = diasDesde(p.data, agora);
      return {
        ...p,
        regiao: p.regiao ?? "",
        interditada: p.interditada ?? false,
        boletins12m: p.boletins12m ?? 0,
        proprias12m: p.proprias12m ?? null,
        antigo: dias == null || dias > 10,
      };
    }),
  };
}

/** "Própria em 43% de 14 boletins em 12 meses"; vazio quando o INEA não tem histórico do ponto. */
export function historico12m(p: PontoBalneabilidade): string {
  return p.proprias12m == null || !p.boletins12m ? "" : `Própria em ${p.proprias12m}% de ${p.boletins12m} boletins em 12 meses`;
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
