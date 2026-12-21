/** Balneabilidade das praias (INEA): pontos de coleta com a última classificação do boletim oficial.
 * Arquivo estático /balneabilidade-inea.json, gerado a partir do boletim semanal do INEA (ver docs). Se o arquivo não
 * existir ainda, a camada fica indisponível (sem dado inventado). */
export type PontoBalneabilidade = { codigo: string; praia: string; municipio: string; lat: number; lon: number; propria: boolean; data: string; antigo: boolean };
export type Balneabilidade = { boletim: string; pontos: PontoBalneabilidade[] };

export async function fetchBalneabilidade(): Promise<Balneabilidade | null> {
  const r = await fetch("/balneabilidade-inea.json");
  if (!r.ok) return null;
  const j = (await r.json()) as { boletim: string; pontos: Omit<PontoBalneabilidade, "antigo">[] };
  const hoje = Date.now();
  return {
    boletim: j.boletim,
    pontos: j.pontos.map((p) => {
      const [d, m, a] = p.data.split("/").map(Number);
      const ms = Date.UTC(a < 100 ? 2000 + a : a, m - 1, d);
      return { ...p, antigo: hoje - ms > 10 * 86400_000 };
    }),
  };
}
