"use client";

import { Check, Clipboard, ImageOff, RefreshCw, Undo2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import {
  Acumulados as Dados, devolverAPublicacao, fetchAcumulados, fetchRetiradas, fmtMm, paraInputLocal, RetiradaAcumulado, textoAcumulados, tirarDaPublicacao, tituloAcumulados,
} from "@/lib/producaoMet";
import BarraDias from "@/components/producao/BarraDias";
import Historico from "@/components/producao/Historico";
import { usePode } from "@/lib/permissoes";

/** Arte e tabela dos 10 maiores acumulados em 24 h, um por município, com a janela terminando às 06 h (padrão: a última 06 h). Dado suspeito: "Tirar da
 * publicação" deixa a estação fora só da imagem e do texto desta janela, e entra a próxima (do mesmo município ou o próximo município). Não é uma
 * suspensão: mapa, limiares, informativo e sirenes continuam usando o dado. O servidor guarda quem tirou e quem devolveu. */
const AcumuladosArte = lazy(() => import("@/components/producao/AcumuladosArte"));
const diaHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Registro (90 dias) de quem tirou e devolveu dados da publicação; busca ao abrir. */
function Registro() {
  const [itens, setItens] = useState<RetiradaAcumulado[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const abrir = (aberto: boolean) => {
    if (!aberto) return;
    setFalhou(false);
    fetchRetiradas().then(setItens).catch(() => setFalhou(true));
  };
  return (
    <details className="border-t px-3 py-2 text-xs" onToggle={(e) => abrir(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Registro de dados tirados (últimos 90 dias)</summary>
      {falhou && <p className="mt-1 text-red-700">Não foi possível carregar o registro.</p>}
      {!falhou && itens === null && <p className="mt-1 text-gray-500">Carregando…</p>}
      {itens?.length === 0 && <p className="mt-1 text-gray-500">Nenhum dado foi tirado neste período.</p>}
      <ul className="mt-1 max-h-64 space-y-1.5 overflow-auto">
        {itens?.map((r) => (
          <li key={r.id} className="rounded bg-gray-50 px-2 py-1">
            <div><b>{r.municipio}</b> · {r.estacao} · <span className="tabular-nums">{fmtMm(r.valor)} mm</span> <span className="text-gray-500">(24 h até {diaHora(r.janela_fim)})</span></div>
            <div className="text-gray-600">Tirado por <b>{r.tirado_por}</b> em {diaHora(r.tirado_em)}{r.devolvido_em ? <>. Devolvido por <b>{r.devolvido_por}</b> em {diaHora(r.devolvido_em)}</> : null}.</div>
          </li>
        ))}
      </ul>
    </details>
  );
}

const BASE = "06:00"; // a tabela da equipe fecha às 06 h
/** Dia da última tabela fechada: antes das 06 h ainda é a de ontem. */
const diaDaTabela = () => new Date(Date.now() - 6 * 3_600_000).toLocaleDateString("sv-SE");
const hojeCivil = () => new Date().toLocaleDateString("sv-SE");

export default function Acumulados() {
  const edita = usePode("meteorologia");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [hora, setHora] = useState(BASE);
  const [historico, setHistorico] = useState(false);
  const hoje = diaDaTabela();
  const [dia, setDia] = useState(hoje);
  const pedido = useRef(0);
  const [copiado, setCopiado] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [entraram, setEntraram] = useState<Set<number>>(new Set());
  const anterior = useRef<Dados | null>(null);

  const [mudancas, setMudancas] = useState(0);

  const carregar = useCallback(async (r?: string) => {
    const n = ++pedido.current; // trocando de dia rápido, só vale a resposta do último
    setCarregando(true);
    try {
      const d = await fetchAcumulados(r || undefined);
      if (n !== pedido.current) return;
      // mesma janela recalculada (tirou ou devolveu uma estação): marca quem entrou na lista
      const antes = anterior.current;
      setEntraram(new Set(antes && antes.ref === d.ref ? d.itens.map((i) => i.station_id).filter((x) => !antes.itens.some((a) => a.station_id === x)) : []));
      anterior.current = d;
      setDados(d);
      const [d0, h0] = paraInputLocal(d.ref).split("T");
      setDia(d0);
      setHora(h0);
      setErro(null);
    } catch (e) {
      if (n === pedido.current) setErro(e instanceof Error ? e.message : "Falha ao carregar os acumulados.");
    } finally {
      if (n === pedido.current) setCarregando(false);
    }
  }, []);
  const irPara = (d: string | undefined) => {
    setHistorico(false);
    setDia(d ?? hoje);
    setHora(BASE);
    carregar(d && `${d}T${BASE}`);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
  }, [carregar]);

  /** Grava a retirada ou a devolução e recalcula a mesma janela. */
  const mudar = async (acao: (janela: string) => Promise<unknown>) => {
    if (!dados) return;
    const janela = paraInputLocal(dados.ref);
    setCarregando(true);
    try {
      await acao(janela);
      setMudancas((n) => n + 1);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gravar.");
      setCarregando(false);
      return;
    }
    await carregar(janela);
  };
  const tirar = (stationId: number) => mudar((janela) => tirarDaPublicacao(janela, stationId));
  const devolver = (id: number) => mudar(() => devolverAPublicacao(id));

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
      <BarraDias rotulo="Dia" dia={dia} hoje={hoje} max={hojeCivil()} onIr={irPara} historico={historico} onHistorico={setHistorico}>
        <label className="flex items-center gap-1.5">até as
          <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-9 rounded border border-gray-300 px-2 text-sm sm:h-8" />
        </label>
        <button type="button" onClick={() => carregar(`${dia}T${hora || BASE}`)} className="inline-flex h-9 items-center gap-1 rounded border border-gray-300 px-3 font-semibold hover:bg-gray-50 disabled:opacity-60 sm:h-8" disabled={carregando}>
          <RefreshCw size={13} className={carregando ? "animate-spin" : ""} /> Calcular
        </button>
      </BarraDias>
      {historico && <Historico tipo="acumulados" dica="Dias em que a tabela foi marcada no checklist. Ao abrir, o painel recalcula com as leituras guardadas. Os outros dias abrem pela data, na barra acima." onAbrir={(i) => irPara(i.ref.data)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <h2 className="text-sm font-bold">Principais acumulados em 24 h</h2>
          <p className="text-[11px] text-gray-500">Um município por linha (a estação de maior valor). São as 24 h até a hora escolhida (padrão: 06 h).</p>
        </div>
        <button type="button" onClick={copiar} disabled={!dados} className="ml-auto inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-semibold hover:bg-gray-50">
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
                      {edita && <button type="button" disabled={carregando} onClick={() => tirar(i.station_id)} title={`Dado suspeito: deixar ${i.estacao} fora desta publicação e puxar o próximo`} className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-gray-300 px-1.5 py-0.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                        <ImageOff size={12} /> Tirar da publicação
                      </button>}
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
                    <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span><b>{s.municipio}</b> · {s.estacao} · <span className="tabular-nums line-through">{fmtMm(s.valor)} mm</span> <span className="text-gray-500">tirado por {s.tirado_por} em {diaHora(s.tirado_em)}</span></span>
                      {edita && <button type="button" disabled={carregando} onClick={() => devolver(s.id)} className="ml-auto inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold hover:bg-gray-50 disabled:opacity-60">
                        <Undo2 size={12} /> Colocar de volta
                      </button>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Registro key={mudancas} />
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
    </div>
  );
}
