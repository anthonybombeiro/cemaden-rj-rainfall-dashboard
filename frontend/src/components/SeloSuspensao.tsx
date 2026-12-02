"use client";

import { Ban } from "lucide-react";

import { prazoSuspensao, Suspensao } from "@/lib/suspensoes";

/** Selo "Suspensa" na célula da estação (02/12/2026). O título traz variável, motivo, prazo e quem suspendeu. */
export default function SeloSuspensao({
  s,
  compacto = false,
}: {
  s: Suspensao;
  compacto?: boolean;
}) {
  const titulo = `Suspensa (${s.variavel_rotulo.toLowerCase()}) ${prazoSuspensao(s)} — ${s.motivo}${s.criado_por ? ` · por ${s.criado_por}` : ""}. Fora dos rankings, artes, mapa e gatilhos.`;
  return (
    <span
      className="mt-0.5 inline-flex max-w-full items-center gap-0.5 truncate rounded bg-gray-700 px-1 py-px text-[9px] font-semibold uppercase leading-tight tracking-wide text-white sm:text-[10px]"
      title={titulo}
    >
      <Ban size={10} className="shrink-0" />
      <span className="truncate">
        Suspensa{s.variavel !== "todas" ? ` · ${s.variavel_rotulo}` : ""}
        {!compacto && ` · ${prazoSuspensao(s)}`}
      </span>
    </span>
  );
}

/** Estilo da linha suspensa: cinza e esmaecida (vale para fundo e texto). */
export const LINHA_SUSPENSA = {
  backgroundColor: "#f3f4f6",
  color: "#9ca3af",
} as const;
