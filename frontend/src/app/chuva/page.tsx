import type { Metadata } from "next";

import PublicoChuva from "@/components/PublicoChuva";

export const metadata: Metadata = {
  title: "Chuva nas estações — CEMADEN-RJ",
  description:
    "Chuva acumulada (15 min a 30 dias) nos pluviômetros do Estado do Rio de Janeiro, por REDEC e fonte (CEMADEN-RJ / Defesa Civil RJ). Acesso público.",
};

/** Rota pública, SEM login: só lê /api/publico/chuva/. */
export default function ChuvaPage() {
  return <PublicoChuva />;
}
