import { ChuvaRegiao, nomeRegiao } from "@/lib/informativo";

export const COR_CLASSE: Record<string, string> = { fraca: "bg-sky-100 text-sky-900", moderada: "bg-yellow-100 text-yellow-900", forte: "bg-orange-200 text-orange-950", muito_forte: "bg-red-200 text-red-950" };

/** A maior chuva de 1 h de cada região agora, da maior para a menor. Usado nas sugestões do informativo e do panorama. */
export default function ChipsChuva({ chuva }: { chuva: Record<string, ChuvaRegiao> }) {
  const regioes = Object.entries(chuva).sort((x, y) => y[1].max_1h_mm - x[1].max_1h_mm);
  if (!regioes.length) return <p>Nenhuma estação com chuva nos últimos 90 min.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {regioes.map(([r, c]) => (
        <span key={r} className={`rounded px-2 py-1 ${COR_CLASSE[c.classe]}`} title={`${c.estacao} (${c.municipio})`}>{nomeRegiao(r)}: <b>{c.rotulo}</b> {c.max_1h_mm} mm/h</span>
      ))}
    </div>
  );
}
