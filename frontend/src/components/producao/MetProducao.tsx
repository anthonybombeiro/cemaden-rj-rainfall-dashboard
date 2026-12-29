"use client";

import { lazy, Suspense, useState } from "react";

import InformativoPanel from "@/components/informativo/InformativoPanel";
import Acumulados from "@/components/producao/Acumulados";
import Aviso from "@/components/producao/Aviso";
import Briefing from "@/components/producao/Briefing";
import Livro from "@/components/producao/Livro";
import Panorama from "@/components/producao/Panorama";
import Plantao, { OrigemChecklist, SubMet } from "@/components/producao/Plantao";
import Tendencia from "@/components/producao/Tendencia";

/** Produção → Meteorologia: balcão do plantão da meteorologia. O Suporte (IDAP, Cell Broadcast, severidade) só aparece com
 * `NEXT_PUBLIC_MET_EXPERIMENTAL=1` (feito localmente, ainda não publicado). */
const EXPERIMENTAL = process.env.NEXT_PUBLIC_MET_EXPERIMENTAL === "1";
// Import condicional: sem a flag o bundle de produção nem inclui o código do Suporte.
const SuporteMeteorologia = EXPERIMENTAL ? lazy(() => import("@/components/producao/SuporteMeteorologia")) : null;
const SUBS: { key: SubMet; rotulo: string }[] = [
  { key: "plantao", rotulo: "Plantão" },
  { key: "informativo", rotulo: "Informativo" },
  { key: "panorama", rotulo: "Panorama" },
  { key: "briefing", rotulo: "Briefing" },
  { key: "tendencia", rotulo: "Tendência" },
  { key: "acumulados", rotulo: "Acumulados" },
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
      <div className="flex shrink-0 flex-wrap gap-1.5 px-4 pt-2 text-xs">
        {SUBS.map((s) => (
          <button key={s.key} type="button" onClick={() => abrir(s.key)} className={`rounded-full px-3 py-1 font-semibold ${sub === s.key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
            {s.rotulo}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {sub === "plantao" && <Plantao onAbrir={abrir} />}
        {sub === "informativo" && <InformativoPanel />}
        {sub === "panorama" && <Panorama origem={origem} />}
        {sub === "briefing" && <Briefing origem={origem} onAbrir={abrir} />}
        {sub === "tendencia" && <Tendencia origem={origem} />}
        {sub === "acumulados" && <Acumulados />}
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
