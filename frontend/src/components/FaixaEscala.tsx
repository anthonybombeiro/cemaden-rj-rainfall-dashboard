"use client";

import { useEffect, useState } from "react";

import { ESCALA_SALVA, fetchEscala } from "@/lib/escala";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

/** Aviso a quem preenche: passou das 7h30 e a escala do dia não foi feita. Some ao salvar; não dá para fechar. */
export default function FaixaEscala({ onAbrir }: { onAbrir: () => void }) {
  const [atrasada, setAtrasada] = useState(false);
  useEffect(() => {
    let vivo = true;
    const ler = () => fetchEscala().then((x) => vivo && setAtrasada(x.atrasada)).catch(() => {}); // é só um lembrete
    ler();
    const parar = intervaloVisivel(ler, 300_000);
    window.addEventListener(ESCALA_SALVA, ler);
    return () => {
      vivo = false;
      parar();
      window.removeEventListener(ESCALA_SALVA, ler);
    };
  }, []);
  if (!atrasada) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-amber-500 px-3 py-1 text-[11px] font-bold leading-tight text-black sm:gap-3 sm:px-4 sm:text-sm">
      <span className="min-w-0 flex-1 truncate">⏰ A escala do dia ainda não foi feita<span className="hidden sm:inline"> (prazo: 7h30)</span></span>
      <button type="button" onClick={onAbrir} className="shrink-0 rounded bg-black px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-gray-800 sm:px-2.5 sm:text-xs">Fazer a escala</button>
    </div>
  );
}
