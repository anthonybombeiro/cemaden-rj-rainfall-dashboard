"use client";

import { useEffect, useState } from "react";

import FaixaFechavel from "@/components/FaixaFechavel";
import { Acompanhamento, fetchAcompanhamento, nomeRegiao } from "@/lib/informativo";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { fmtDataHora } from "@/lib/nivelMonitoramento";

const COR: Record<number, string> = { 0: "bg-gray-100 text-gray-800 border-gray-300", 1: "bg-sky-100 text-sky-900 border-sky-300", 2: "bg-sky-100 text-sky-900 border-sky-300", 3: "bg-yellow-100 text-yellow-900 border-yellow-300", 4: "bg-orange-200 text-orange-950 border-orange-400", 5: "bg-orange-200 text-orange-950 border-orange-400" };

/** F19: faixa do informativo vigente no topo do painel (número, hora, validade e regiões, com a cor da maior intensidade) e o aviso de "emitir" do plantão.
 * Só aparece com informativo vigente ou aviso de emissão; some sozinha ao fim das 6 h. */
export default function FaixaInformativo() {
  const [a, setA] = useState<Acompanhamento | null>(null);
  const [aberto, setAberto] = useState<string | null>(null); // faixa expandida no celular ("vigente" | "emitir")
  useEffect(() => {
    let vivo = true;
    const consultar = () => fetchAcompanhamento().then((r) => { if (vivo) setA(r); }).catch(() => undefined);
    consultar();
    const parar = intervaloVisivel(consultar, 120_000);
    return () => { vivo = false; parar(); };
  }, []);
  if (!a) return null;
  const v = a.vigente;
  const aviso = a.emitir?.emitir ? a.emitir : null;
  if (!v && !aviso) return null;
  const g = v ? Math.min(5, v.maior_gravidade >= 8 ? 5 : v.maior_gravidade >= 5 ? 4 : v.maior_gravidade) : 0;
  // 02/12/2026: no celular cada faixa ocupa UMA linha (cortada com "…"); tocar no texto mostra tudo. Do tablet para cima, como antes.
  const umaLinha = (chave: string) => (aberto === chave ? "" : "max-sm:truncate");
  const alternar = (chave: string) => setAberto((x) => (x === chave ? null : chave));
  return (
    <div className="space-y-px text-[11px] sm:space-y-1 sm:text-xs">
      {v && (
        <FaixaFechavel id="informativo-vigente" chave={`${v.numero}/${v.ano}`} className={`border px-3 py-1 sm:rounded sm:py-1.5 ${COR[g]}`}>
          <div className={`max-sm:cursor-pointer ${aberto === "vigente" ? "" : "max-sm:hidden"} flex flex-wrap items-center gap-x-3 gap-y-0.5`} onClick={() => alternar("vigente")}>
            <b>Informativo nº {v.numero}/{v.ano}</b>
            <span>enviado {v.enviado_em ? fmtDataHora(v.enviado_em) : ""}</span>
            <span>válido até {v.vigente_ate ? fmtDataHora(v.vigente_ate) : "—"}</span>
            <span className="min-w-0 truncate">{v.regioes.map(nomeRegiao).join(", ") || "sem regiões"}</span>
            {v.radar_atrasado && <b className="text-red-700">radar atrasado</b>}
          </div>
          {aberto !== "vigente" && (
            <div className="cursor-pointer truncate sm:hidden" onClick={() => alternar("vigente")} title="Tocar para ver tudo">
              <b>Informativo nº {v.numero}/{v.ano}</b> · até {v.vigente_ate ? fmtDataHora(v.vigente_ate) : "—"} · {v.regioes.map(nomeRegiao).join(", ") || "sem regiões"}
              {v.radar_atrasado && <b className="text-red-700"> · radar atrasado</b>}
            </div>
          )}
        </FaixaFechavel>
      )}
      {aviso && (
        // Urgência alta volta em 30 min se ainda valer; o "considere emitir" volta só se o motivo mudar.
        <FaixaFechavel
          id="informativo-emitir"
          chave={`${aviso.urgencia}|${aviso.motivo}`}
          voltaEmMin={aviso.urgencia === "alta" ? 30 : undefined}
          className={`border px-3 py-1 font-semibold sm:rounded sm:py-1.5 ${aviso.urgencia === "alta" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}
        >
          <div className={`max-sm:cursor-pointer ${umaLinha("emitir")}`} onClick={() => alternar("emitir")} title={aviso.motivo}>
            {aviso.urgencia === "alta" ? "Emitir informativo agora: " : "Considere emitir informativo: "}{aviso.motivo}
          </div>
        </FaixaFechavel>
      )}
    </div>
  );
}
