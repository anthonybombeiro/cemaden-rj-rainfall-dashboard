"use client";

import { Check, Clipboard, ImageOff, RefreshCw, Undo2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import {
  Acumulados as Dados, fetchAcumulados, fmtMm, foraDaPublicacao, guardarForaDaPublicacao, paraInputLocal, textoAcumulados, tituloAcumulados,
} from "@/lib/producaoMet";

/** Arte e tabela dos 10 maiores acumulados em 24 h, um por município, com a janela terminando às 06 h (padrão: a última 06 h). Dado suspeito: "Tirar da
 * publicação" deixa a estação fora só da imagem e do texto desta janela, e entra a próxima (do mesmo município ou o próximo município). Não é uma
 * suspensão: mapa, limiares, informativo e sirenes continuam usando o dado. */
const AcumuladosArte = lazy(() => import("@/components/producao/AcumuladosArte"));

export default function Acumulados() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ref, setRef] = useState<string>("");
  const [copiado, setCopiado] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [entraram, setEntraram] = useState<Set<number>>(new Set());
  const anterior = useRef<Dados | null>(null);

  /** `fora`: estações tiradas; sem informar, valem as guardadas para a janela. */
  const carregar = useCallback(async (r?: string, fora?: number[]) => {
    setCarregando(true);
    try {
      let d = await fetchAcumulados(r || undefined, fora ?? (r ? foraDaPublicacao(r) : []));
      const janela = paraInputLocal(d.ref);
      // sem `r`, a janela só é conhecida pela resposta: refaz a conta se havia estação tirada dela
      if (!r && foraDaPublicacao(janela).length) d = await fetchAcumulados(janela, foraDaPublicacao(janela));
      if (fora) guardarForaDaPublicacao(janela, fora);
      // mesma janela recalculada (tirou ou devolveu uma estação): marca quem entrou na lista
      const antes = anterior.current;
      setEntraram(new Set(antes && antes.ref === d.ref ? d.itens.map((i) => i.station_id).filter((x) => !antes.itens.some((a) => a.station_id === x)) : []));
      anterior.current = d;
      setDados(d);
      setRef((atual) => (r ? atual : janela));
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar os acumulados.");
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
  }, [carregar]);

  const idsFora = dados?.fora.map((f) => f.station_id) ?? [];
  const tirar = (id: number) => dados && carregar(paraInputLocal(dados.ref), [...idsFora, id]);
  const devolver = (id: number) => dados && carregar(paraInputLocal(dados.ref), idsFora.filter((x) => x !== id));

  const copiar = async () => {
    if (!dados) return;
    try {
      await navigator.clipboard.writeText(textoAcumulados(dados));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <h2 className="text-sm font-bold">Principais acumulados em 24 h</h2>
          <p className="text-[11px] text-gray-500">Um município por linha (a estação de maior valor). A janela termina na hora escolhida (padrão: 06 h).</p>
        </div>
        <label className="ml-auto text-xs">
          Janela termina em
          <input type="datetime-local" value={ref} onChange={(e) => setRef(e.target.value)} className="ml-1 rounded border border-gray-300 px-2 py-1" />
        </label>
        <button type="button" onClick={() => carregar(ref)} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-semibold hover:bg-gray-50" disabled={carregando}>
          <RefreshCw size={13} className={carregando ? "animate-spin" : ""} /> Calcular
        </button>
        <button type="button" onClick={copiar} disabled={!dados} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-semibold hover:bg-gray-50">
          {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
        </button>
      </div>
      {erro && <p className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-700">{erro}</p>}
      {dados?.tabela_recomendada && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
          ⚠ {dados.estacoes_acima_limiar} estações passaram de {dados.limiar_mm} mm nesta janela: a tabela de acumulados é recomendada.
        </p>
      )}
      {dados && (
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-[320px] flex-1 basis-[560px] overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm">
            <div className="border-b bg-gray-50 px-2 py-1.5 text-xs font-semibold">{tituloAcumulados(dados)} — {dados.municipios_com_chuva} município(s) com chuva</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase text-gray-500">
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">Região</th>
                  <th className="px-2 py-1">Município</th>
                  <th className="px-2 py-1 text-right">mm/24h</th>
                  <th className="px-2 py-1">Fonte</th>
                  <th className="px-2 py-1"><span className="sr-only">Dado suspeito</span></th>
                </tr>
              </thead>
              <tbody>
                {dados.itens.map((i) => (
                  <tr key={i.municipio} className={`border-t border-gray-100 ${entraram.has(i.station_id) ? "bg-emerald-50" : ""}`}>
                    <td className="px-2 py-1 text-gray-500">{i.posicao}</td>
                    <td className="px-2 py-1">{i.regiao_nome}</td>
                    <td className="px-2 py-1">
                      {i.municipio}
                      {entraram.has(i.station_id) && <span className="ml-1.5 rounded bg-emerald-600 px-1 py-0.5 text-[10px] font-semibold text-white">entrou</span>}
                      <span className="block text-[10px] text-gray-500">{i.estacao}</span>
                    </td>
                    <td className="px-2 py-1 text-right font-semibold tabular-nums">{fmtMm(i.valor)}</td>
                    <td className="px-2 py-1">{i.fonte_rotulo}</td>
                    <td className="px-2 py-1 text-right">
                      <button type="button" disabled={carregando} onClick={() => tirar(i.station_id)} title={`Dado suspeito: deixar ${i.estacao} fora desta publicação e puxar o próximo`} className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-gray-300 px-1.5 py-0.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                        <ImageOff size={12} /> Tirar da publicação
                      </button>
                    </td>
                  </tr>
                ))}
                {!dados.itens.length && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-xs text-gray-500">Nenhuma chuva registrada na janela.</td>
                  </tr>
                )}
              </tbody>
            </table>
            {dados.itens.length > 0 && dados.municipios_com_chuva < dados.itens.length && (
              <p className="border-t bg-amber-50 px-2 py-1.5 text-xs text-amber-900">Só {dados.municipios_com_chuva} município(s) tiveram chuva nesta janela: as últimas linhas estão com 0,0 mm.</p>
            )}
            {dados.fora.length > 0 && (
              <div className="border-t bg-gray-50 px-3 py-2 text-xs">
                <div className="mb-1 font-semibold">Fora desta publicação <span className="font-normal text-gray-500">(só da imagem e do texto; o painel continua usando o dado)</span></div>
                <ul className="space-y-1">
                  {dados.fora.map((s) => (
                    <li key={s.station_id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span><b>{s.municipio}</b> · {s.estacao} · <span className="tabular-nums line-through">{fmtMm(s.valor)} mm</span></span>
                      <button type="button" disabled={carregando} onClick={() => devolver(s.station_id)} className="ml-auto inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold hover:bg-gray-50 disabled:opacity-60">
                        <Undo2 size={12} /> Colocar de volta
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="border-t px-2 py-1.5 text-[10px] text-gray-500">
              Soma das leituras de cada estação (valor oficial da fonte não entra em janelas passadas). Weather Underground não entra na arte (uso interno). Municípios de fora do RJ ficam de fora.
            </p>
          </div>
          <Suspense fallback={null}>
            <AcumuladosArte dados={dados} />
          </Suspense>
        </div>
      )}
      {!dados && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
    </div>
  );
}
