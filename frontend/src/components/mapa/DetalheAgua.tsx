import { corFaixa, Indice, PontoAgua } from "@/lib/aguasInteriores";

const nf = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function Nota({ nome, descricao, indice }: { nome: string; descricao: string; indice: Indice | null }) {
  return (
    <div className="flex items-center gap-2 rounded border border-gray-200 p-1.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-sm font-bold text-white" style={{ background: indice ? corFaixa(indice.faixa) : "#94a3b8" }}>
        {indice ? nf(indice.valor) : "—"}
      </span>
      <span className="leading-tight">
        <span className="block text-xs font-semibold text-gray-900">
          {nome}: {indice ? indice.faixa : "não calculado"}
        </span>
        <span className="block text-[10px] text-gray-500">{descricao}</span>
      </span>
    </div>
  );
}

/** Índices e medições de um ponto de águas interiores (ficha do mapa e aba da Hidrologia). */
export default function DetalheAgua({ p, boletim }: { p: PontoAgua; boletim: string }) {
  return (
    <div className="space-y-2 text-xs text-gray-700">
      <div>Coleta de {p.data}</div>
      {p.antigo && <div className="rounded bg-amber-50 px-2 py-1 text-amber-800">Ponto atrasado: a última coleta tem mais de 1 ano. Os valores podem não representar a situação atual.</div>}
      <div className="grid gap-1.5">
        <Nota nome="IQA NSF" descricao="Nove medições da mesma coleta" indice={p.nsf} />
        <Nota nome="IQA CCME" descricao="Resultados dos últimos 12 meses" indice={p.ccme} />
      </div>
      {p.parametros.length > 0 ? (
        <table className="w-full">
          <tbody>
            {p.parametros.map((q) => (
              <tr key={q.nome} className="border-t border-gray-100">
                <td className="py-0.5 pr-2 text-gray-500">{q.nome}</td>
                <td className="whitespace-nowrap py-0.5 text-right font-medium text-gray-900">
                  {nf(q.valor)} {q.unidade}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="text-gray-500">O INEA ainda não publicou as medições desta coleta.</div>
      )}
      <div className="text-[10px] text-gray-500">Fonte: {boletim}. O IQA não diz se a água é própria para banho.</div>
    </div>
  );
}
