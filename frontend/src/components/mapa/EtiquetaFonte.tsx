"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";

/** Etiqueta no alto do mapa com a fonte atual; o toque abre a escolha (mesmo padrão do mapa de estações). */
export default function EtiquetaFonte({ texto, onAbrir }: { texto: string; onAbrir: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (ref.current) L.DomEvent.disableClickPropagation(ref.current);
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onAbrir}
      title="Trocar o que o mapa mostra"
      className="absolute z-[1000] flex max-w-[calc(100%-7.5rem)] items-center gap-1.5 rounded-full border border-gray-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-gray-700 shadow hover:bg-white"
      style={{ left: 54, top: 10 }}
    >
      <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
      <span className="truncate">{texto}</span>
    </button>
  );
}
