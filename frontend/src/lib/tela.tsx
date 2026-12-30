"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";

/** O código da tela não chegou: internet caiu ou o painel foi publicado de novo e o arquivo antigo não existe mais. Recarregar resolve os dois. */
function TelaNaoCarregou() {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center text-sm text-gray-700">
      <p>Não foi possível abrir esta tela. O painel pode ter sido atualizado ou a internet caiu.</p>
      <button type="button" onClick={() => location.reload()} className="rounded bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">Recarregar o painel</button>
    </div>
  );
}

/** Tela cujo código só é baixado quando ela é aberta: o painel abre mais leve. */
export function tela<P>(importar: () => Promise<{ default: ComponentType<P> }>) {
  return dynamic<P>(() => importar().catch(() => ({ default: TelaNaoCarregou as ComponentType<P> })), {
    ssr: false,
    loading: () => <div className="p-6 text-center text-sm text-gray-500">Carregando…</div>,
  });
}
