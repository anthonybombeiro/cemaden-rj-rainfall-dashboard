"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import PaginaBoia from "@/components/PaginaBoia";

/** Página pública da boia (/boia?codigo=RJ-4), aberta pelo botão "Página completa" da ficha da boia no mapa. */
function Conteudo() {
  const codigo = (useSearchParams().get("codigo") ?? "RJ-4").toUpperCase();
  return <PaginaBoia codigo={codigo} />;
}

export default function BoiaPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-gray-400">Carregando…</div>}>
      <Conteudo />
    </Suspense>
  );
}
