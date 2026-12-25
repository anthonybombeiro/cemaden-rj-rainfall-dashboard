"use client";

import { useEffect, useMemo, useState } from "react";

import { Station } from "@/lib/api";
import { avisoLeitura, Balneabilidade, fetchBalneabilidade, historico12m, pontosProximos } from "@/lib/balneabilidade";
import { Boia, boiaAtrasada, fetchBoias } from "@/lib/boias";
import { cardeal } from "@/lib/condicoesPraia";
import { distKm } from "@/lib/praias";

const nf = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d).replace(".", ","));
const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const kmTxt = (km: number) => (km < 10 ? km.toFixed(1).replace(".", ",") : String(Math.round(km)));

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-t border-gray-100 py-1 text-sm first:border-0">
      <span className="text-gray-500">{rotulo}</span>
      <span className="text-right font-medium text-gray-900">{children}</span>
    </div>
  );
}

type VentoInmet = { st: Station; km: number; vento: number | null; rajada: number | null; dir: number | null; quando: string };

/** Estação do INMET mais próxima do ponto com vento medido nas últimas 3 h (m/s → km/h). */
export function inmetMaisProximo(stations: Station[], lat: number, lon: number): VentoInmet | null {
  let melhor: VentoInmet | null = null;
  const limite = Date.now() - 3 * 3600_000;
  for (const st of stations) {
    if (st.source !== "inmet" || st.latitude == null || st.longitude == null) continue;
    const r = (t: string) => st.latest_readings?.find((x) => x.reading_type === t && new Date(x.timestamp).getTime() >= limite);
    const v = r("vento_ms");
    if (!v) continue;
    const km = distKm(lat, lon, st.latitude, st.longitude);
    if (melhor && km >= melhor.km) continue;
    const raj = r("vento_rajada_ms");
    const dir = r("vento_dir_graus");
    melhor = { st, km, vento: v.value * 3.6, rajada: raj ? raj.value * 3.6 : null, dir: dir ? dir.value : null, quando: v.timestamp };
  }
  return melhor;
}

/** Medições reais perto da praia: boia do SiMCosta e vento da estação do INMET mais próxima. */
export default function PraiaMedicoes({ lat, lon, stations }: { lat: number; lon: number; stations: Station[] }) {
  const [boias, setBoias] = useState<Boia[] | null>(null);
  const [erro, setErro] = useState(false);
  const [bal, setBal] = useState<Balneabilidade | null | undefined>(undefined);
  useEffect(() => {
    let cancelado = false;
    fetchBalneabilidade()
      .then((b) => !cancelado && setBal(b))
      .catch(() => !cancelado && setBal(null));
    fetchBoias()
      .then((b) => !cancelado && setBoias(b))
      .catch(() => !cancelado && setErro(true));
    return () => {
      cancelado = true;
    };
  }, []);
  const balPerto = useMemo(() => pontosProximos(bal ?? null, lat, lon, 1.5).slice(0, 4), [bal, lat, lon]);
  const inmet = useMemo(() => inmetMaisProximo(stations, lat, lon), [stations, lat, lon]);
  const boia = boias?.map((b) => ({ b, km: distKm(lat, lon, b.lat, b.lon) })).sort((a, c) => a.km - c.km)[0];
  const d = boia?.b.ultima?.dados;
  const ms = (v: number | null | undefined) => (v == null ? null : v * 3.6);

  return (
    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
      <section className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
        <h3 className="mb-1.5 text-sm font-bold text-gray-700">🛟 Boia {boia ? boia.b.codigo : ""} · medição real do mar</h3>
        {erro ? (
          <p className="text-sm text-gray-500">Boias indisponíveis no momento.</p>
        ) : !boias ? (
          <p className="text-sm text-gray-400">Carregando…</p>
        ) : !boia || !boia.b.ultima ? (
          <p className="text-sm text-gray-500">A boia não enviou medição nas últimas 48 h.</p>
        ) : (
          <>
            <p className="mb-1 text-xs text-gray-500">
              {boia.b.nome} · a {kmTxt(boia.km)} km deste ponto · {horaLocal(boia.b.ultima.instante)}
              {boiaAtrasada(boia.b.ultima) && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">desatualizada</span>}
            </p>
            <Linha rotulo="🌊 Onda (significativa / máxima)">
              {nf(d?.Hsig, 2)} / {nf(d?.Hmax, 2)} m
            </Linha>
            <Linha rotulo="Período / direção">
              {nf(d?.Tp, 0)} s · {cardeal(d?.Avg_Wv_Dir_N ?? null)}
            </Linha>
            <Linha rotulo="💨 Vento / rajada">
              {nf(ms(d?.Avg_Wnd_Sp), 0)} / {nf(ms(d?.Gust_Sp), 0)} km/h · {cardeal(d?.Avg_Wnd_Dir_N ?? null)}
            </Linha>
            <Linha rotulo="🌡 Temperatura da água">{d?.Avg_W_Tmp1 != null ? `${nf(d.Avg_W_Tmp1)} °C` : "—"}</Linha>
            {boia.km > 40 && <p className="mt-1 text-[11px] text-amber-700">A boia fica longe desta praia: serve só como referência do mar na entrada da Baía de Guanabara.</p>}
            <p className="mt-1 text-[11px] text-gray-400">Fonte: SiMCosta (FURG), dado público. Medição a cada 30 min, publicada com cerca de 1 h de atraso.</p>
          </>
        )}
      </section>
      <section className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
        <h3 className="mb-1.5 text-sm font-bold text-gray-700">💨 Vento medido · INMET mais próximo</h3>
        {!inmet ? (
          <p className="text-sm text-gray-500">{stations.length ? "Nenhuma estação do INMET com vento nas últimas 3 h." : "Carregando estações…"}</p>
        ) : (
          <>
            <p className="mb-1 text-xs text-gray-500">
              {inmet.st.name} ({inmet.st.municipality}) · a {kmTxt(inmet.km)} km · {horaLocal(inmet.quando)}
            </p>
            <Linha rotulo="Vento médio">{nf(inmet.vento, 0)} km/h</Linha>
            <Linha rotulo="Rajada">{nf(inmet.rajada, 0)} km/h</Linha>
            <Linha rotulo="Direção">{inmet.dir != null ? `${cardeal(inmet.dir)} (${Math.round(inmet.dir)}°)` : "—"}</Linha>
            {inmet.km > 25 && <p className="mt-1 text-[11px] text-amber-700">Estação a mais de 25 km: o vento na praia pode ser bem diferente.</p>}
            <p className="mt-1 text-[11px] text-gray-400">Fonte: INMET (estação automática), mesma leitura da aba Ventos.</p>
          </>
        )}
      </section>
      <section className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm md:col-span-2">
        <h3 className="mb-1.5 text-sm font-bold text-gray-700">🏖 Balneabilidade · INEA</h3>
        {bal === undefined ? (
          <p className="text-sm text-gray-400">Carregando…</p>
        ) : bal === null ? (
          <p className="text-sm text-gray-500">Balneabilidade do INEA indisponível no momento.</p>
        ) : balPerto.length === 0 ? (
          <p className="text-sm text-gray-500">O INEA não tem ponto de coleta classificado a até 1,5 km deste local.</p>
        ) : (
          <>
            {balPerto.map((b) => (
              <Linha key={b.codigo} rotulo={`${b.praia} (a ${kmTxt(b.km)} km)`}>
                <span className={b.propria ? "text-green-700" : "text-red-700"}>{b.propria ? "🟢 Própria" : "🔴 Imprópria"}{b.interditada && " (interditada)"}</span>
                <span className="ml-1 text-xs font-normal text-gray-500">
                  coleta {b.data}
                  {b.antigo && " · mais de 10 dias"}
                </span>
                {historico12m(b) && <span className="block text-xs font-normal text-gray-500">{historico12m(b)}</span>}
              </Linha>
            ))}
            <p className="mt-1 text-[11px] text-gray-400">Fonte: {bal.boletim}. {avisoLeitura(bal.lidoEm)}</p>
          </>
        )}
      </section>
    </div>
  );
}
