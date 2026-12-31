"use client";

import { Check, Clipboard } from "lucide-react";
import { useState } from "react";

import { dataLonga } from "@/lib/briefing";
import { hhmm } from "@/lib/producaoMet";

/** O texto sem as marcas do Telegram: `*negrito*` vira negrito e `_itálico_` perde os traços (sem mexer em @defesacivil_rj). O "Copiar texto" leva o original. */
function semMarcas(texto: string) {
  const limpo = texto.replace(/_+(?![\p{L}\d_])/gu, "").replace(/(^|[^\p{L}\d])_+/gu, "$1"); // sobra só o que está no meio da palavra
  return limpo.split(/\*([^*\n]+)\*/).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t.replaceAll("*", "")));
}

/** Briefing ou tendência anterior ao painel, trazido do grupo do Telegram: o texto como saiu, só para consulta. */
export default function TextoImportado({ titulo, numero, ano, em, texto, repetidoEm }: { titulo: string; numero: number | null; ano: number; em: string | null; texto: string; repetidoEm: string | null }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  return (
    <article className="mx-auto max-w-3xl space-y-3 rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold">{titulo} {numero ? `nº ${numero}/${ano}` : `sem número (${ano})`}</h2>
        <span className="rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-700">Importado do Telegram</span>
        <button type="button" onClick={copiar} className="ml-auto inline-flex items-center gap-1 rounded border px-3 py-1.5 text-xs font-semibold hover:bg-gray-50">
          {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
        </button>
      </div>
      <p className="text-xs text-gray-600">{em && <>Postado no grupo em {dataLonga(em.slice(0, 10))}, às {hhmm(em)}. </>}Anterior ao painel: só para consulta.</p>
      {repetidoEm && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">O número {numero} também saiu em {dataLonga(repetidoEm)}. Os dois ficaram como estavam no grupo.</p>}
      <pre className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 font-sans text-sm leading-relaxed">{semMarcas(texto)}</pre>
    </article>
  );
}
