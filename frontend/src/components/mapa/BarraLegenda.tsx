/** Legenda presa embaixo do mapa (24/12/2026, pedido do usuário): uma linha fina, fora do mapa, que muda com a fonte escolhida. */
export type ItemLegenda = { cor: string; rotulo: string; n?: number; forma?: "circulo" | "losango" | "quadrado" | "linha" };

const FORMA = { circulo: "h-2.5 w-2.5 rounded-full", losango: "h-2 w-2 rotate-45", quadrado: "h-2.5 w-2.5 rounded-sm", linha: "h-1 w-4 rounded-sm" };

export function ItensLegenda({ itens }: { itens: ItemLegenda[] }) {
  return itens.map((i) => (
    <span key={i.rotulo} className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`inline-block shrink-0 ring-1 ring-black/10 ${FORMA[i.forma ?? "circulo"]}`} style={{ background: i.cor }} />
      {i.rotulo}
      {i.n != null && ` (${i.n})`}
    </span>
  ));
}

export default function BarraLegenda({ titulo, itens, aviso }: { titulo: string; itens: ItemLegenda[]; aviso?: string | null }) {
  return (
    <div className="shrink-0 border-t border-gray-200 bg-white px-3 py-1 text-[11px] text-gray-700" role="note" aria-label="Legenda do mapa">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-semibold">{titulo}</span>
        <ItensLegenda itens={itens} />
        {aviso && <span className="rounded bg-amber-50 px-1.5 text-amber-800">{aviso}</span>}
      </div>
    </div>
  );
}
