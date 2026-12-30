"use client";

import { Check, Clipboard, Send } from "lucide-react";
import { useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { dataLonga, Produto } from "@/lib/briefing";
import { usePode } from "@/lib/permissoes";
import { hhmm } from "@/lib/producaoMet";

type Props = {
  titulo: string; resposta: Produto<unknown, unknown>; numero: string; texto: string; ocupado: boolean; sujo: boolean; rotuloSalvar?: string;
  onNumero: (n: string) => void; onSalvar: () => void; onEnviar: () => void; onDesfazer: () => void;
};

/** Cabeçalho de briefing e tendência: número digitado pelo técnico (com o último usado ao lado), copiar, salvar e marcar como enviado. */
export default function BarraProduto({ titulo, resposta, numero, texto, ocupado, sujo, rotuloSalvar = "Salvar", onNumero, onSalvar, onEnviar, onDesfazer }: Props) {
  const edita = usePode("meteorologia"); // número e envio são da Meteorologia
  const [copiado, setCopiado] = useState(false);
  const { registro, no_checklist, numeracao, ano } = resposta;
  const enviado = registro ? registro.enviado_em && { em: registro.enviado_em, por: registro.enviado_por } : no_checklist;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  const botao = "inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-semibold disabled:opacity-60";
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold">{titulo}</h2>
        <label className="flex items-center gap-1 text-sm">nº
          <input
            value={numero} onChange={(e) => onNumero(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={5} disabled={!edita} aria-label="Número"
            className={`w-20 rounded border px-2 py-1 text-sm font-bold ${numero ? "border-gray-300" : "border-amber-500"}`}
          />
          /{ano}
        </label>
        <span className="text-xs text-gray-600">{numeracao.ultimo ? `maior número já usado em ${ano}: ${numeracao.ultimo}` : `nenhum número registrado em ${ano}`}</span>
        <BarraDeslizante className="sm:ml-auto" linha="gap-1.5">
          <button type="button" onClick={copiar} className={`${botao} border hover:bg-gray-50`}>
            {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
          </button>
          {edita && <button type="button" onClick={onSalvar} disabled={ocupado} className={`${botao} ${enviado ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-blue-600 text-blue-700 hover:bg-blue-50"}`}>{rotuloSalvar}</button>}
          {edita && !enviado && (
            <button type="button" onClick={onEnviar} disabled={ocupado || !numero} title={numero ? undefined : "Digite o número primeiro"} className={`${botao} bg-blue-600 text-white hover:bg-blue-700`}>
              <Send size={13} /> Marcar como enviado
            </button>
          )}
        </BarraDeslizante>
      </div>
      {numeracao.repetido_em && !sujo && (
        <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">O número {registro?.numero} já foi usado em {dataLonga(numeracao.repetido_em)}. Confira antes de enviar.</p>
      )}
      <p className="text-xs text-gray-600">
        {enviado ? (
          <>
            <b className="text-emerald-700">Enviado às {hhmm(enviado.em)} por {enviado.por}.</b> Já está no checklist e no livro de ocorrências.{" "}
            {edita && registro && <button type="button" onClick={onDesfazer} disabled={ocupado} className="underline hover:text-gray-900">Desfazer</button>}
          </>
        ) : (
          "Depois de publicar e enviar aos grupos, marque aqui. A marca vai para o checklist e para o livro de ocorrências."
        )}
        {sujo && <b className="ml-1 text-amber-700">Alterações não salvas.</b>}
      </p>
    </div>
  );
}
