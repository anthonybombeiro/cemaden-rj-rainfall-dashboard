"use client";

import { Ban, X } from "lucide-react";
import { useState } from "react";

import {
  criarSuspensao,
  DURACOES_SUSPENSAO,
  MOTIVOS_RAPIDOS,
  VARIAVEIS_SUSPENSAO,
  VariavelSuspensao,
} from "@/lib/suspensoes";

/** Formulário de suspensão de estação (02/12/2026). Variável (ou a estação inteira), prazo (24 h = um plantão; "até reativar" = lista
 * negra), início (agora ou antes, para tirar leituras espúrias já gravadas) e motivo obrigatório. */
export default function SuspenderEstacaoModal({
  alvo,
  onFechar,
  onSalvo,
}: {
  alvo: {
    id: number;
    nome: string;
    municipio?: string;
    variavel?: VariavelSuspensao;
    /** Início sugerido (ex.: o começo da janela dos acumulados), já marcado em "Desde quando". */
    inicio?: { iso: string; rotulo: string };
  };
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [variaveis, setVariaveis] = useState<VariavelSuspensao[]>([
    alvo.variavel ?? "todas",
  ]);
  const [duracao, setDuracao] = useState<number | null>(24);
  const [recuoH, setRecuoH] = useState(alvo.inicio ? -1 : 0); // -1 = início sugerido
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const alternar = (v: VariavelSuspensao) => {
    if (v === "todas") return setVariaveis(["todas"]);
    setVariaveis((atual) => {
      const sem = atual.filter((x) => x !== "todas" && x !== v);
      const nova = atual.includes(v) ? sem : [...sem, v];
      return nova.length ? nova : ["todas"];
    });
  };

  const salvar = async () => {
    if (motivo.trim().length < 3)
      return setErro("Escreva o motivo (ou toque num dos motivos prontos).");
    setSalvando(true);
    setErro(null);
    try {
      const inicio =
        recuoH < 0 && alvo.inicio
          ? new Date(alvo.inicio.iso)
          : recuoH > 0
            ? new Date(Date.now() - recuoH * 3_600_000)
            : null;
      await criarSuspensao({
        station_id: alvo.id,
        variaveis,
        duracao_h: duracao,
        motivo: motivo.trim(),
        ...(inicio ? { inicio: inicio.toISOString() } : {}),
      });
      onSalvo();
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao suspender");
    } finally {
      setSalvando(false);
    }
  };

  const chip = (ativo: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs font-medium ${ativo ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`;

  return (
    <div
      className="fixed inset-0 z-[3000] flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onFechar}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-semibold text-gray-900">
              <Ban size={18} className="text-gray-700" /> Suspender estação
            </h2>
            <p className="text-sm text-gray-600">
              <b>{alvo.nome}</b>
              {alvo.municipio ? ` — ${alvo.municipio}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="rounded p-1 text-gray-500 hover:bg-gray-100"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div>
            <div className="mb-1.5 font-medium text-gray-800">
              O que suspender
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VARIAVEIS_SUSPENSAO.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={chip(variaveis.includes(v.id))}
                  onClick={() => alternar(v.id)}
                >
                  {v.rotulo}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 font-medium text-gray-800">
              Por quanto tempo
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DURACOES_SUSPENSAO.map((d) => (
                <button
                  key={String(d.h)}
                  type="button"
                  className={chip(duracao === d.h)}
                  onClick={() => setDuracao(d.h)}
                >
                  {d.rotulo}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 font-medium text-gray-800">Desde quando</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                ...(alvo.inicio ? [[-1, alvo.inicio.rotulo]] : []),
                [0, "Agora"],
                [1, "1 h atrás"],
                [3, "3 h atrás"],
                [6, "6 h atrás"],
                [24, "24 h atrás"],
              ].map(([h, r]) => (
                <button
                  key={h}
                  type="button"
                  className={chip(recuoH === h)}
                  onClick={() => setRecuoH(h as number)}
                >
                  {r}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              Recue o início para tirar também as leituras erradas que já
              entraram (rankings, artes e mapa de calor).
            </p>
          </div>

          <div>
            <div className="mb-1.5 font-medium text-gray-800">Motivo</div>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {MOTIVOS_RAPIDOS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={chip(motivo === m)}
                  onClick={() => setMotivo(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder="Ex.: rajada de 222 km/h, sem chuva nas vizinhas"
              className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
            />
          </div>

          <p className="rounded-md bg-gray-50 p-2 text-xs text-gray-600">
            A estação continua nas tabelas, em cinza e no fim da lista. Sai do
            mapa, dos rankings e artes, dos limiares, do mapa de calor, do
            informativo e dos gatilhos de sirene. O NM automático não muda.
          </p>

          {erro && (
            <div className="rounded bg-red-50 p-2 text-xs text-red-700">
              {erro}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onFechar}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={salvar}
              disabled={salvando}
              className="rounded-md bg-gray-800 px-3 py-1.5 text-sm font-semibold text-white hover:bg-gray-900 disabled:opacity-50"
            >
              {salvando ? "Suspendendo…" : "Suspender"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
