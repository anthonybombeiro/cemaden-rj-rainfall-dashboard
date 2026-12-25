"use client";

import { ExternalLink, Link2 } from "lucide-react";
import { useEffect, useState } from "react";

import { BoiaDados, BoiaHistorico, boiaAtrasada, fetchBoiaHistorico, VARIAVEIS_BOIA } from "@/lib/boias";
import { cardeal } from "@/lib/condicoesPraia";
import { LinhaSerie, num, SecaoFicha, SeletorPeriodo, Valores } from "./GraficosFicha";

const TZ = "America/Sao_Paulo";
export const fmtHoraBoia = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

/** Valor da boia pronto para mostrar (com a conversão de unidade e o ponto cardeal nas direções). */
export function valorBoia(d: BoiaDados | undefined, k: keyof BoiaDados): string | null {
  const cfg = VARIAVEIS_BOIA.find((v) => v.k === k);
  const x = d?.[k];
  if (!cfg || x == null) return null;
  if (cfg.un === "°") return `${cardeal(x)} (${Math.round(x)}°)`;
  return `${num(x * (cfg.fator ?? 1), cfg.casas)} ${cfg.un}`;
}

export function serieBoia(h: BoiaHistorico | null, k: keyof BoiaDados, fator = 1) {
  return (h?.serie ?? []).filter((l) => l.dados[k] != null).map((l) => ({ t: new Date(l.instante).getTime(), v: (l.dados[k] as number) * fator }));
}

export function cabecalhoBoia(h: { nome: string; ultima: { instante: string; dados: BoiaDados } | null } | null) {
  const d = h?.ultima?.dados;
  return {
    titulo: `Boia ${h?.nome ?? ""}`,
    subtitulo: "Medição real do mar · SiMCosta (FURG)",
    extra: h?.ultima ? (
      <span className="text-xs text-gray-700">
        Onda <b>{num(d?.Hsig, 2)} m</b> · {num(d?.Tp, 0)} s · água <b>{num(d?.Avg_W_Tmp1)} °C</b> · {fmtHoraBoia(h.ultima.instante)}
        {boiaAtrasada(h.ultima) && <span className="ml-1 font-medium text-amber-700">(desatualizada)</span>}
      </span>
    ) : (
      <span className="text-xs text-gray-500">Sem medição recente.</span>
    ),
  };
}

type Periodo = "24" | "72" | "168" | "720";

/** Ficha da boia (aba Mapa → Hidrologia): valores da última medição e gráficos de onda, período, água e vento. */
export default function FichaBoia({ codigo, link, onHistorico }: { codigo: string; link: string; onHistorico?: (h: BoiaHistorico) => void }) {
  const [periodo, setPeriodo] = useState<Periodo>("72");
  const [h, setH] = useState<BoiaHistorico | null>(null);
  const [erroEm, setErroEm] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const chave = `${codigo}|${periodo}`;
  const erro = erroEm === chave;
  useEffect(() => {
    let c = false;
    fetchBoiaHistorico(codigo, { horas: Number(periodo) })
      .then((r) => {
        if (c) return;
        setH(r);
        setErroEm(null);
        onHistorico?.(r);
      })
      .catch(() => !c && setErroEm(chave));
    return () => {
      c = true;
    };
  }, [codigo, periodo, chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = h?.ultima?.dados;
  const atuais = VARIAVEIS_BOIA.map((v) => [v.rotulo, valorBoia(d, v.k)] as [string, string | null]).filter((x): x is [string, string] => x[1] != null);
  return (
    <div>
      {erro && <p className="mb-3 rounded bg-red-50 px-2 py-1 text-xs text-red-700">Não foi possível carregar a boia agora.</p>}
      <SecaoFicha titulo="Última medição">
        {h?.ultima ? (
          <>
            <p className="mb-1.5 text-[11px] text-gray-500">
              {fmtHoraBoia(h.ultima.instante)} · a boia mede de 30 em 30 min{boiaAtrasada(h.ultima) && <span className="font-medium text-amber-700"> · desatualizada</span>}
            </p>
            <Valores itens={atuais} />
          </>
        ) : (
          <p className="text-xs text-gray-400">{erro ? "—" : "Carregando…"}</p>
        )}
      </SecaoFicha>

      <div className="mb-2 flex justify-end">
        <SeletorPeriodo opcoes={[["24", "24 h"], ["72", "72 h"], ["168", "7 dias"], ["720", "30 dias"]]} valor={periodo} onValor={setPeriodo} />
      </div>
      {h && (
        <>
          <SecaoFicha titulo="Altura da onda (m)">
            <LinhaSerie pontos={serieBoia(h, "Hsig")} pontos2={serieBoia(h, "Hmax")} unidade="m" casas={2} area zeroNaBase rotulo1="significativa" rotulo2="máxima" cor="#1d4ed8" />
          </SecaoFicha>
          <SecaoFicha titulo="Período de pico (s)">
            <LinhaSerie pontos={serieBoia(h, "Tp")} unidade="s" casas={1} cor="#7c3aed" />
          </SecaoFicha>
          <SecaoFicha titulo="Temperatura da água (°C)">
            <LinhaSerie pontos={serieBoia(h, "Avg_W_Tmp1")} unidade="°C" casas={1} cor="#ea580c" />
          </SecaoFicha>
          <SecaoFicha titulo="Vento (km/h)">
            <LinhaSerie pontos={serieBoia(h, "Avg_Wnd_Sp", 3.6)} pontos2={serieBoia(h, "Gust_Sp", 3.6)} unidade="km/h" casas={0} zeroNaBase rotulo1="médio" rotulo2="rajada" cor="#0d9488" />
          </SecaoFicha>
          {serieBoia(h, "Avg_Sal").length > 1 && (
            <SecaoFicha titulo="Salinidade (PSU)">
              <LinhaSerie pontos={serieBoia(h, "Avg_Sal")} unidade="PSU" casas={1} cor="#0891b2" />
            </SecaoFicha>
          )}
          <p className="mb-3 text-[10px] text-gray-500">
            Valores como o SiMCosta publica (vento convertido de m/s para km/h). Direções: de onde vem a onda e o vento (graus verdadeiros). Posição: {h.lat.toFixed(4)}, {h.lon.toFixed(4)}.
            {h.primeira_medicao && ` Histórico no painel desde ${new Date(h.primeira_medicao).toLocaleDateString("pt-BR", { timeZone: TZ })}.`}
          </p>
        </>
      )}

      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-gray-100 bg-white px-4 py-2">
        <a href={`/boia?codigo=${encodeURIComponent(codigo)}`} target="_blank" rel="noopener" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">
          <ExternalLink size={15} /> Página completa
        </a>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(link).then(() => {
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            });
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <Link2 size={15} /> {copiado ? "Link copiado" : "Copiar link"}
        </button>
      </div>
    </div>
  );
}
