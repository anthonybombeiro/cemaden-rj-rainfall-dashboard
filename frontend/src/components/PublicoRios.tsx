"use client";

import MonitoramentoRios from "@/components/MonitoramentoRios";

/** Página pública (sem login) com a tabela "Monitoramento dos rios" (INEA e ANA): nível e vazão por REDEC e rio, com tendência e cota de transbordo.
 * É a mesma tabela da aba Hidrologia do painel, lendo o endpoint público; atualiza sozinha a cada 5 min. */
export default function PublicoRios() {
  return (
    <div className="flex h-screen flex-col bg-gray-50 text-gray-900">
      <header className="bg-[#1f3864] text-white">
        <div className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-cemadenrj-leve.webp" alt="CEMADEN-RJ" className="h-8 w-auto self-start sm:h-9" />
          <div className="min-w-0 sm:flex-1">
            <h1 className="text-sm font-extrabold leading-tight sm:text-lg">Monitoramento dos rios — Estado do Rio de Janeiro</h1>
            <p className="text-[11px] text-blue-100 sm:text-xs">CEMADEN-RJ · Defesa Civil RJ · estações automáticas do INEA e da ANA</p>
          </div>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <MonitoramentoRios publico />
      </div>
    </div>
  );
}
