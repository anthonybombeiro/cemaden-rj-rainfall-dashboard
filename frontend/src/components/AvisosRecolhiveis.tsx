"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";

/** Faixas de aviso do topo recolhidas numa linha só ("3 avisos ▾") quando `recolher` (aba Mapa, 21/12/2026), para o mapa
 * ganhar altura. Conta as faixas que de fato aparecem (cada filho renderizado). As faixas das SIRENES (tocando e status
 * desatualizado) não entram aqui: continuam sempre visíveis (segurança). */
export default function AvisosRecolhiveis({ recolher, children }: { recolher: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [n, setN] = useState(0);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const conta = () => setN(el.children.length);
    conta();
    const mo = new MutationObserver(conta);
    mo.observe(el, { childList: true });
    return () => mo.disconnect();
  }, []);
  const mostrarLinha = recolher && n > 0;
  return (
    <>
      {mostrarLinha && (
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          className="flex w-full items-center gap-2 bg-amber-100 px-3 py-0.5 text-left text-[11px] font-semibold text-amber-950 hover:bg-amber-200 sm:px-4 sm:text-xs"
          aria-expanded={aberto}
        >
          ⚠ {n === 1 ? "1 aviso" : `${n} avisos`}
          <span className="font-normal text-amber-800">{aberto ? "ocultar" : "ver"}</span>
          {aberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}
      <div ref={ref} className={recolher && !aberto ? "hidden" : ""}>
        {children}
      </div>
    </>
  );
}
