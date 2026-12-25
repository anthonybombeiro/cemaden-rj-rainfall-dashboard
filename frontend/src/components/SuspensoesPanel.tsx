"use client";

import {
  Ban,
  Check,
  ClipboardCopy,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { SOURCE_LABELS } from "@/lib/api";
import {
  fetchSuspensoes,
  prazoSuspensao,
  prorrogarSuspensao,
  reativarSuspensao,
  Suspensao,
  useSuspensoes,
} from "@/lib/suspensoes";

type EstacaoBusca = {
  id: number;
  name: string;
  municipality: string;
  source: string;
};

function dataHora(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Lista de estações suspensas (02/12/2026): as que valem agora, com prorrogar/reativar, o histórico dos últimos 30 dias, a busca para
 * suspender uma estação nova e o texto pronto para o plantão ("Copiar lista"). */
export default function SuspensoesPanel({
  estacoes,
}: {
  estacoes: EstacaoBusca[];
}) {
  const {
    recarregar: recarregarContexto,
    abrirSuspender,
    ativas: ativasCtx,
    disponivel: edita,
  } = useSuspensoes();
  const [todas, setTodas] = useState<Suspensao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    fetchSuspensoes(true, 30)
      .then((l) => vivo && (setTodas(l), setErro(null)))
      .catch(
        (e) =>
          vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar"),
      )
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [versao, ativasCtx]);

  const recarregar = () => {
    setVersao((v) => v + 1);
    recarregarContexto();
  };

  const ativas = todas.filter((s) => s.ativa);
  const encerradas = todas.filter((s) => !s.ativa);

  const resultados = useMemo(() => {
    const q = busca
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "");
    if (q.length < 2) return [];
    const norm = (t: string) =>
      t
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "");
    return estacoes
      .filter((e) => norm(`${e.name} ${e.municipality}`).includes(q))
      .slice(0, 12);
  }, [busca, estacoes]);

  const acao = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      recarregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha");
    }
  };

  const copiarLista = async () => {
    const agora = new Date();
    const linhas = [
      `ESTAÇÕES SUSPENSAS — ${agora.toLocaleDateString("pt-BR")} ${agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
      ...(ativas.length
        ? ativas.map(
            (s) =>
              `• ${s.estacao} (${s.municipio || "sem município"}, ${SOURCE_LABELS[s.fonte] ?? s.fonte}) — ${s.variavel_rotulo}, ${prazoSuspensao(s)}. Motivo: ${s.motivo}${s.criado_por ? ` (${s.criado_por})` : ""}`,
          )
        : ["Nenhuma estação suspensa."]),
    ];
    await navigator.clipboard.writeText(linhas.join("\n"));
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  const btn =
    "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium";

  const botoes = (s: Suspensao) => !edita ? null : (
    <div className="flex flex-wrap justify-end gap-1">
      <button
        type="button"
        onClick={() => acao(() => prorrogarSuspensao(s.id, 24))}
        className={`${btn} border-gray-300 text-gray-700 hover:bg-gray-50`}
        title="Novo prazo: 24 h a partir de agora"
      >
        +24 h
      </button>
      <button
        type="button"
        onClick={() => acao(() => reativarSuspensao(s.id))}
        className={`${btn} border-green-600 text-green-700 hover:bg-green-50`}
        title="Volta agora; o período suspenso continua fora dos cálculos"
      >
        <RotateCcw size={12} /> Reativar
      </button>
      <button
        type="button"
        onClick={() => acao(() => reativarSuspensao(s.id, true))}
        className={`${btn} border-blue-600 text-blue-700 hover:bg-blue-50`}
        title="Os dados eram reais: volta agora e o período suspenso volta a contar nos rankings e artes"
      >
        Dados eram reais
      </button>
    </div>
  );

  return (
    <div className="h-full overflow-auto bg-gray-50 p-2 sm:p-4">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-base font-semibold text-gray-900">
              <Ban size={18} /> Estações suspensas agora ({ativas.length})
            </h2>
            <button
              type="button"
              onClick={copiarLista}
              className={`${btn} border-gray-300 bg-white text-gray-700 hover:bg-gray-50`}
            >
              {copiado ? <Check size={14} /> : <ClipboardCopy size={14} />}{" "}
              {copiado ? "Copiado" : "Copiar lista para o plantão"}
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Suspensa = continua nas tabelas (em cinza, no fim da lista), mas sai
            do mapa, dos rankings e artes, dos limiares, do mapa de calor, do
            informativo e dos gatilhos de sirene. O NM automático não muda.
            Vence sozinha no prazo.
          </p>

          {edita && <div className="relative mt-3">
            <div className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-2 py-1.5">
              <Search size={14} className="text-gray-400" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Suspender outra estação: digite o nome ou o município"
                className="w-full text-sm outline-none"
              />
            </div>
            {resultados.length > 0 && (
              <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
                {resultados.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => {
                        abrirSuspender({
                          id: e.id,
                          nome: e.name,
                          municipio: e.municipality,
                        });
                        setBusca("");
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50"
                    >
                      <span>
                        <b>{e.name}</b>{" "}
                        <span className="text-gray-500">
                          — {e.municipality || "sem município"}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs text-gray-500">
                        {SOURCE_LABELS[e.source] ?? e.source} <Plus size={12} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>}

          {erro && (
            <div className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">
              {erro}
            </div>
          )}

          <div className="mt-3 overflow-x-auto">
            {carregando && !todas.length ? (
              <p className="py-4 text-center text-sm text-gray-400">
                Carregando…
              </p>
            ) : ativas.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                Nenhuma estação suspensa agora.
              </p>
            ) : (
              <>
                <ul className="space-y-2 sm:hidden">
                  {ativas.map((s) => (
                    <li
                      key={s.id}
                      className="rounded-md border border-gray-200 p-2 text-xs"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <b className="text-sm">{s.estacao}</b>
                        <span className="shrink-0 rounded bg-gray-700 px-1.5 py-px text-[10px] font-semibold text-white">
                          {s.variavel_rotulo}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {s.municipio} · {SOURCE_LABELS[s.fonte] ?? s.fonte}
                      </div>
                      <div className="mt-1">
                        {s.indefinida ? <b>Lista negra</b> : prazoSuspensao(s)}{" "}
                        · desde {dataHora(s.inicio)}
                      </div>
                      <div className="mt-0.5 text-gray-700">
                        {s.motivo}
                        {s.criado_por && (
                          <span className="text-gray-500">
                            {" "}
                            · por {s.criado_por}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5">{botoes(s)}</div>
                    </li>
                  ))}
                </ul>
                <table className="hidden w-full min-w-[640px] text-left text-xs sm:table sm:text-sm">
                  <thead className="border-b border-gray-200 text-[11px] uppercase text-gray-500">
                    <tr>
                      <th className="py-1.5 pr-2">Estação</th>
                      <th className="py-1.5 pr-2">O quê</th>
                      <th className="py-1.5 pr-2">Desde</th>
                      <th className="py-1.5 pr-2">Prazo</th>
                      <th className="py-1.5 pr-2">Motivo</th>
                      <th className="py-1.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ativas.map((s) => (
                      <tr
                        key={s.id}
                        className="border-b border-gray-100 align-top"
                      >
                        <td className="py-1.5 pr-2">
                          <b>{s.estacao}</b>
                          <div className="text-[11px] text-gray-500">
                            {s.municipio} · {SOURCE_LABELS[s.fonte] ?? s.fonte}
                          </div>
                        </td>
                        <td className="py-1.5 pr-2">{s.variavel_rotulo}</td>
                        <td className="py-1.5 pr-2 tabular-nums">
                          {dataHora(s.inicio)}
                        </td>
                        <td
                          className={`py-1.5 pr-2 ${s.indefinida ? "font-semibold text-gray-900" : ""}`}
                        >
                          {s.indefinida ? "Lista negra" : prazoSuspensao(s)}
                        </td>
                        <td className="py-1.5 pr-2">
                          {s.motivo}
                          {s.criado_por && (
                            <div className="text-[11px] text-gray-500">
                              por {s.criado_por}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 text-right">{botoes(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <h3 className="text-sm font-semibold text-gray-800">
            Histórico (últimos 30 dias)
          </h3>
          {encerradas.length === 0 ? (
            <p className="py-3 text-sm text-gray-400">
              Nenhuma suspensão encerrada.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-gray-100 text-xs sm:text-sm">
              {encerradas.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5"
                >
                  <span>
                    <b>{s.estacao}</b>{" "}
                    <span className="text-gray-500">({s.municipio})</span> ·{" "}
                    {s.variavel_rotulo} · {s.motivo}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {dataHora(s.inicio)} → {dataHora(s.fim_efetivo)}
                    {s.encerrado_por
                      ? ` · reativada por ${s.encerrado_por}`
                      : " · venceu"}
                    {s.dados_reais ? " · dados eram reais" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
