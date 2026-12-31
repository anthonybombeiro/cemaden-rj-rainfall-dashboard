"use client";

import { lazy, Suspense, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import type { OrigemChecklist, SubMet } from "@/components/producao/Plantao";
import { tela } from "@/lib/tela";

/** Produção → Meteorologia: balcão do plantão da meteorologia. O Suporte (IDAP, Cell Broadcast, severidade) só aparece com
 * `NEXT_PUBLIC_MET_EXPERIMENTAL=1` (feito localmente, ainda não publicado). */
const EXPERIMENTAL = process.env.NEXT_PUBLIC_MET_EXPERIMENTAL === "1";
// Import condicional: sem a flag o bundle de produção nem inclui o código do Suporte.
const SuporteMeteorologia = EXPERIMENTAL ? lazy(() => import("@/components/producao/SuporteMeteorologia")) : null;
/** Cada aba só baixa o seu código quando é aberta (ou quando o mouse passa por ela, para abrir na hora). */
const CARREGAR = {
  plantao: () => import("@/components/producao/Plantao"),
  informativo: () => import("@/components/informativo/InformativoPanel"),
  panorama: () => import("@/components/producao/Panorama"),
  briefing: () => import("@/components/producao/Briefing"),
  tendencia: () => import("@/components/producao/Tendencia"),
  boletim: () => import("@/components/producao/Boletim"),
  acumulados: () => import("@/components/producao/Acumulados"),
  resumo: () => import("@/components/producao/Resumo0630"),
  aviso: () => import("@/components/producao/Aviso"),
  livro: () => import("@/components/producao/Livro"),
};
const Plantao = tela(CARREGAR.plantao);
const InformativoPanel = tela(CARREGAR.informativo);
const Panorama = tela(CARREGAR.panorama);
const Briefing = tela(CARREGAR.briefing);
const Tendencia = tela(CARREGAR.tendencia);
const Boletim = tela(CARREGAR.boletim);
const Acumulados = tela(CARREGAR.acumulados);
const Resumo0630 = tela(CARREGAR.resumo);
const Aviso = tela(CARREGAR.aviso);
const Livro = tela(CARREGAR.livro);
const SUBS: { key: SubMet; rotulo: string }[] = [
  { key: "plantao", rotulo: "Plantão" },
  { key: "informativo", rotulo: "Informativo" },
  { key: "panorama", rotulo: "Panorama" },
  { key: "briefing", rotulo: "Briefing" },
  { key: "tendencia", rotulo: "Tendência" },
  { key: "boletim", rotulo: "Boletim extraordinário" },
  { key: "acumulados", rotulo: "Acumulados" },
  { key: "resumo", rotulo: "Condições observadas" },
  { key: "aviso", rotulo: "Aviso" },
  { key: "livro", rotulo: "Livro de ocorrências" },
  ...(EXPERIMENTAL ? [{ key: "suporte" as SubMet, rotulo: "Suporte" }] : []),
];

export default function MetProducao() {
  const [sub, setSub] = useState<SubMet>("plantao");
  const [origem, setOrigem] = useState<OrigemChecklist | undefined>();
  const abrir = (s: SubMet, o?: OrigemChecklist) => {
    setOrigem(o);
    setSub(s);
  };
  return (
    <div className="flex h-full w-full flex-col">
      <BarraDeslizante ativo={sub} className="shrink-0" linha="gap-1.5 px-4 pt-2 text-xs" rotulo="Meteorologia">
        {SUBS.map((s) => (
          <button key={s.key} type="button" data-ativo={sub === s.key} onPointerEnter={() => s.key !== "suporte" && void CARREGAR[s.key]().catch(() => {})} onClick={() => abrir(s.key)} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 sm:py-1 font-semibold ${sub === s.key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
            {s.rotulo}
          </button>
        ))}
      </BarraDeslizante>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {sub === "plantao" && <Plantao onAbrir={abrir} />}
        {sub === "informativo" && <InformativoPanel />}
        {sub === "panorama" && <Panorama origem={origem} />}
        {sub === "briefing" && <Briefing origem={origem} onAbrir={abrir} />}
        {sub === "tendencia" && <Tendencia origem={origem} />}
        {sub === "boletim" && <Boletim onAbrir={abrir} />}
        {sub === "acumulados" && <Acumulados />}
        {sub === "resumo" && <Resumo0630 origem={origem} />}
        {sub === "aviso" && <Aviso />}
        {sub === "livro" && <Livro />}
        {sub === "suporte" && SuporteMeteorologia && (
          <Suspense fallback={<p className="text-xs text-gray-500">Carregando…</p>}>
            <SuporteMeteorologia />
          </Suspense>
        )}
      </div>
    </div>
  );
}
