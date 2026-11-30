import type { Metadata } from "next";

import PublicoRios from "@/components/PublicoRios";

export const metadata: Metadata = {
  title: "Monitoramento dos rios — CEMADEN-RJ",
  description: "Nível e vazão dos rios do Estado do Rio de Janeiro por REDEC, com tendência e cotas de transbordo (CEMADEN-RJ / Defesa Civil RJ). Acesso público.",
};

/** Rota pública, SEM login: só lê /api/publico/rios/. */
export default function RiosPage() {
  return <PublicoRios />;
}
