"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Info, Map as IconeMapa } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Marker, Popup, useMap } from "react-leaflet";

import CamadaFundo, { SeletorFundo } from "@/components/mapa/CamadaFundo";
import ColunaControles, { PainelColuna } from "@/components/mapa/ColunaControles";
import DetalheAgua from "@/components/mapa/DetalheAgua";
import FichaBoia, { cabecalhoBoia } from "@/components/mapa/FichaBoia";
import FichaLayout, { AjusteMapaFicha, fichaDoEndereco } from "@/components/mapa/FichaLayout";
import { num, SecaoFicha, Valores, vu } from "@/components/mapa/GraficosFicha";

import { AguasInteriores, COR_SEM_INDICE, corFaixa, FAIXAS, fetchAguasInteriores, indicePrincipal, PontoAgua } from "@/lib/aguasInteriores";
import { Boia, boiaAtrasada, fetchBoias } from "@/lib/boias";
import { avisoLeitura, Balneabilidade, fetchBalneabilidade, historico12m, pontosProximos } from "@/lib/balneabilidade";
import { cardeal, COR_RISCO, NivelRisco, ROTULO_RISCO } from "@/lib/condicoesPraia";
import { GeoJsonFeatureCollection } from "@/lib/geo";
import { distKm, fetchPraias, Praia } from "@/lib/praias";
import { fetchRiscoPraias, riscoDaPraia, RiscoPonto } from "@/lib/riscoPraias";

const nf = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d).replace(".", ","));
const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Balneabilidade em losango, para não confundir com o círculo de risco das praias. Tracejado claro = coleta antiga. */
const iconesBal = new Map<string, L.DivIcon>();
function iconeBal(propria: boolean | null, antigo: boolean): L.DivIcon {
  const k = `${propria}-${antigo}`;
  let i = iconesBal.get(k);
  if (!i) {
    const cor = propria == null ? "#94a3b8" : propria ? "#16a34a" : "#dc2626";
    i = L.divIcon({
      className: "",
      iconSize: [13, 13],
      iconAnchor: [6.5, 6.5],
      popupAnchor: [0, -6],
      html: `<div style="width:10px;height:10px;margin:1.5px;transform:rotate(45deg);background:${cor};border:1.5px ${antigo ? "dashed" : "solid"} #111827;opacity:${antigo ? 0.6 : 1}"></div>`,
    });
    iconesBal.set(k, i);
  }
  return i;
}
/** Águas interiores em quadrado, na cor da faixa do IQA. Sem índice calculado = quadrado menor e cinza. */
const iconesAgua = new Map<string, L.DivIcon>();
function iconeAgua(p: PontoAgua): L.DivIcon {
  const i = indicePrincipal(p);
  const cor = i ? corFaixa(i.faixa) : COR_SEM_INDICE;
  let icone = iconesAgua.get(cor);
  if (!icone) {
    const lado = i ? 14 : 9;
    icone = L.divIcon({
      className: "",
      iconSize: [lado, lado],
      iconAnchor: [lado / 2, lado / 2],
      popupAnchor: [0, -lado / 2],
      html: `<div style="width:${lado}px;height:${lado}px;background:${cor};border:1.5px solid ${i ? "#111827" : "#fff"};border-radius:2px"></div>`,
    });
    iconesAgua.set(cor, icone);
  }
  return icone;
}
const ORDEM: NivelRisco[] = ["sem_dado", "baixo", "atencao", "alto"];

/** Mapa do Mar (Mapa → Mar e Hidrologia → Praias e mar, 21/12/2026): praias coloridas pelo risco ao banhista nas próximas
 * 24 h (previsão), a boia do SiMCosta (medição real) e as bandeiras de balneabilidade do INEA. */
// Litoral do RJ, de Paraty a São Francisco de Itabapoana: o mapa abre enquadrando a costa inteira (celular ou PC).
const LITORAL_RJ: [[number, number], [number, number]] = [[-23.37, -44.75], [-21.3, -40.95]];

const RJ: [[number, number], [number, number]] = [[-23.37, -44.9], [-20.76, -40.95]];
type Modo = "praias" | "rios";

/** Ao trocar entre praias e rios, enquadra o litoral ou o Estado inteiro. */
function EnquadraModo({ modo }: { modo: Modo }) {
  const map = useMap();
  const anterior = useRef(modo);
  useEffect(() => {
    if (anterior.current === modo) return;
    anterior.current = modo;
    map.fitBounds(modo === "rios" ? RJ : LITORAL_RJ, { padding: [8, 8] });
  }, [map, modo]);
  return null;
}

type SelMar = { tipo: "boia" | "praia" | "bal" | "agua"; id: string; lat: number; lon: number };
const chavePraia = (p: Praia) => `${p.n}|${p.m}|${p.lat.toFixed(4)}`;

export default function MapaMar({
  onAbrirPraia,
  onSelecionarPraia,
  praiaSelecionada = null,
  altura = "h-full",
  comFicha = false,
}: {
  /** Aba Mapa → Mar: o clique abre a ficha ao lado (PC) ou embaixo (celular), no lugar do balão (21/12/2026). */
  comFicha?: boolean;
  /** Botão "Ver previsão completa" no balão (usado no Mapa → Mar, que leva para outra aba). */
  onAbrirPraia?: (p: Praia) => void;
  /** Clique na praia já escolhe a praia (usado dentro de Praias e mar: a previsão abaixo do mapa muda na hora). */
  onSelecionarPraia?: (p: Praia) => void;
  praiaSelecionada?: Praia | null;
  altura?: string;
}) {
  const [praias, setPraias] = useState<Praia[]>([]);
  const [risco, setRisco] = useState<Map<string, RiscoPonto> | null>(null);
  const [erroRisco, setErroRisco] = useState(false);
  const [boias, setBoias] = useState<Boia[]>([]);
  const [bal, setBal] = useState<Balneabilidade | null>(null);
  const [aguas, setAguas] = useState<AguasInteriores | null>(null);
  const [municipios, setMunicipios] = useState<GeoJsonFeatureCollection | null>(null);
  const [mostrar, setMostrar] = useState({ praias: true, boias: true, bal: true });
  // no celular a legenda recolhe quando uma ficha abre (senão cobre o pedaço de mapa que sobra)
  const celular = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const [legendaAberta, setLegendaAberta] = useState(() => !(comFicha && celular() && fichaDoEndereco()));
  const [painel, setPainel] = useState<PainelColuna>(null);
  // ficha (só com `comFicha`); undefined = vale a do endereço (?ficha=boia:RJ-4), se houver
  const [selManual, setSel] = useState<SelMar | null | undefined>(undefined);
  const [chaveEndereco] = useState<string | null>(() => (comFicha ? fichaDoEndereco() : null));
  const [modo, setModo] = useState<Modo>(() => (chaveEndereco?.startsWith("agua:") ? "rios" : "praias"));

  useEffect(() => {
    let cancelado = false;
    fetchPraias()
      .then((l) => {
        if (cancelado) return;
        setPraias(l);
        fetchRiscoPraias(l)
          .then((r) => !cancelado && setRisco(r))
          .catch(() => !cancelado && setErroRisco(true));
      })
      .catch(() => {});
    fetchBoias().then((b) => !cancelado && setBoias(b)).catch(() => {});
    fetchBalneabilidade().then((b) => !cancelado && setBal(b)).catch(() => {});
    fetchAguasInteriores().then((a) => !cancelado && setAguas(a)).catch(() => {});
    fetch("/rj_municipios.geojson").then((r) => r.json()).then((g) => !cancelado && setMunicipios(g)).catch(() => {});
    return () => {
      cancelado = true;
    };
  }, []);

  const itens = useMemo(
    () =>
      praias
        .map((p) => ({ p, r: risco ? riscoDaPraia(risco, p) : null }))
        .sort((a, b) => ORDEM.indexOf(a.r?.risco ?? "sem_dado") - ORDEM.indexOf(b.r?.risco ?? "sem_dado")),
    [praias, risco],
  );
  const contagem = useMemo(() => {
    const c: Record<NivelRisco, number> = { baixo: 0, atencao: 0, alto: 0, sem_dado: 0 };
    for (const i of itens) c[i.r?.risco ?? "sem_dado"] += 1;
    return c;
  }, [itens]);

  const selEndereco = (() => {
    if (selManual !== undefined || !chaveEndereco) return null;
    const [tipo, id] = [chaveEndereco.slice(0, chaveEndereco.indexOf(":")), chaveEndereco.slice(chaveEndereco.indexOf(":") + 1)];
    if (tipo === "boia") {
      const b = boias.find((x) => x.codigo === id);
      return b ? ({ tipo, id, lat: b.lat, lon: b.lon } as SelMar) : null;
    }
    if (tipo === "praia") {
      const p = praias.find((x) => chavePraia(x) === id);
      return p ? ({ tipo, id, lat: p.lat, lon: p.lon } as SelMar) : null;
    }
    if (tipo === "bal") {
      const b = bal?.pontos.find((x) => x.codigo === id);
      return b ? ({ tipo, id, lat: b.lat, lon: b.lon } as SelMar) : null;
    }
    if (tipo === "agua") {
      const a = aguas?.pontos.find((x) => x.id === id);
      return a ? ({ tipo, id, lat: a.lat, lon: a.lon } as SelMar) : null;
    }
    return null;
  })();
  const sel = comFicha ? (selManual === undefined ? selEndereco : selManual) : null;
  const abrir = (x: SelMar) => {
    setSel(x);
    setPainel(null);
    if (celular()) setLegendaAberta(false);
  };
  const praiaMaisProxima = (lat: number, lon: number, raio = 3) => {
    let melhor: Praia | null = null;
    let dMin = raio;
    for (const p of praias) {
      const d = distKm(lat, lon, p.lat, p.lon);
      if (d < dMin) [melhor, dMin] = [p, d];
    }
    return melhor;
  };

  let fTitulo: React.ReactNode = null;
  let fSub: React.ReactNode = null;
  let fExtra: React.ReactNode = null;
  let fConteudo: React.ReactNode = null;
  const link = sel && typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}?ficha=${encodeURIComponent(`${sel.tipo}:${sel.id}`)}` : "";
  if (sel?.tipo === "boia") {
    const b = boias.find((x) => x.codigo === sel.id) ?? null;
    const c = cabecalhoBoia(b);
    [fTitulo, fSub, fExtra] = [c.titulo, c.subtitulo, c.extra];
    fConteudo = <FichaBoia key={sel.id} codigo={sel.id} link={link} />;
  } else if (sel?.tipo === "praia") {
    const p = praias.find((x) => chavePraia(x) === sel.id);
    const r = p && risco ? riscoDaPraia(risco, p) : null;
    const nivel = r?.risco ?? "sem_dado";
    const perto = p ? pontosProximos(bal, p.lat, p.lon) : [];
    const boiaPerto = p ? boias.map((b) => ({ b, km: distKm(p.lat, p.lon, b.lat, b.lon) })).sort((a, z) => a.km - z.km)[0] : undefined;
    fTitulo = p ? `🏖 ${p.n}` : "Praia";
    fSub = p?.m ?? "";
    fExtra = (
      <span className="rounded px-2 py-0.5 text-xs font-semibold text-white" style={{ background: COR_RISCO[nivel] }}>
        {ROTULO_RISCO[nivel]}
      </span>
    );
    fConteudo = p ? (
      <div>
        <SecaoFicha titulo="Previsão para as próximas 24 h">
          {r ? (
            <Valores
              itens={[
                ["Onda até", vu(r.ondaMax, "m")],
                ["Período até", vu(r.perMax, "s", 0)],
                ["Vento até", r.ventoMax == null ? "—" : `${Math.round(r.ventoMax)} km/h`],
                ["Rajada até", r.rajadaMax == null ? "—" : `${Math.round(r.rajadaMax)} km/h`],
              ]}
            />
          ) : (
            <p className="text-xs text-gray-500">{erroRisco ? "Previsão indisponível agora." : "Calculando…"}</p>
          )}
          <p className="mt-1 text-[10px] text-gray-500">Previsão de modelo (Open-Meteo), indicativa. Verde &lt; 1,5 m · amarelo 1,5–2,5 m ou vento ≥ 37 km/h · vermelho ≥ 2,5 m.</p>
        </SecaoFicha>
        <SecaoFicha titulo="Balneabilidade · INEA (até 1,5 km)">
          {perto.length ? (
            <ul className="space-y-1 text-xs">
              {perto.slice(0, 5).map((b) => (
                <li key={b.codigo}>
                  {b.propria ? "🟢 Própria" : "🔴 Imprópria"}{b.interditada && " (interditada)"} · {b.praia} <span className="text-gray-500">({num(b.km)} km · coleta {b.data || "sem data"}{b.antigo ? ", mais de 10 dias" : ""}{historico12m(b) && ` · ${historico12m(b)}`})</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gray-500">Sem ponto classificado do INEA a até 1,5 km.</p>
          )}
        </SecaoFicha>
        {boiaPerto && (
          <SecaoFicha titulo="Boia mais próxima">
            <button type="button" onClick={() => abrir({ tipo: "boia", id: boiaPerto.b.codigo, lat: boiaPerto.b.lat, lon: boiaPerto.b.lon })} className="text-left text-xs text-blue-700 hover:underline">
              🛟 {boiaPerto.b.nome} · a {Math.round(boiaPerto.km)} km — ver medição
            </button>
          </SecaoFicha>
        )}
        {onAbrirPraia && (
          <div className="sticky bottom-0 -mx-4 border-t border-gray-100 bg-white px-4 py-2">
            <button type="button" onClick={() => onAbrirPraia(p)} className="w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">
              Previsão completa (maré, 7 dias)
            </button>
          </div>
        )}
      </div>
    ) : null;
  } else if (sel?.tipo === "bal") {
    const b = bal?.pontos.find((x) => x.codigo === sel.id);
    const p = b ? praiaMaisProxima(b.lat, b.lon) : null;
    fTitulo = b ? b.praia : "Balneabilidade";
    fSub = b ? `${b.municipio} · INEA` : "";
    fExtra = b ? <span className={`rounded px-2 py-0.5 text-xs font-semibold text-white ${b.propria ? "bg-green-600" : "bg-red-600"}`}>{b.propria ? "Própria para banho" : "Imprópria para banho"}</span> : null;
    fConteudo = b ? (
      <div className="space-y-3 text-xs text-gray-700">
        <Valores itens={[["Coleta", b.data || "não informada"], ["Situação", b.interditada ? "Interditada" : b.propria ? "Própria" : "Imprópria"]]} />
        {historico12m(b) && <p>{historico12m(b)}.</p>}
        {b.antigo && <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">Coleta com mais de 10 dias.</p>}
        <p className="text-[11px] text-gray-500">Fonte: {bal?.boletim}. Ponto {b.codigo}. {avisoLeitura(bal?.lidoEm ?? "")}</p>
        {p && (
          <button type="button" onClick={() => abrir({ tipo: "praia", id: chavePraia(p), lat: p.lat, lon: p.lon })} className="text-left text-blue-700 hover:underline">
            🏖 Ver a previsão da praia {p.n}
          </button>
        )}
      </div>
    ) : null;
  } else if (sel?.tipo === "agua") {
    const a = aguas?.pontos.find((x) => x.id === sel.id);
    fTitulo = a?.corpo ?? "Águas interiores";
    fSub = a ? `${a.municipio} · ${a.tipo} · ponto ${a.codigo}` : "";
    fConteudo = a && aguas ? <DetalheAgua p={a} boletim={aguas.boletim} /> : null;
  }
  const contagemFaixas = (nomes: string[]) => (aguas?.pontos ?? []).filter((p) => nomes.includes(indicePrincipal(p)?.faixa ?? "")).length;
  const avisoInea = avisoLeitura((modo === "rios" ? aguas?.lido_em : bal?.lidoEm) ?? "");
  const trocarModo = (m: Modo) => {
    setModo(m);
    setSel(null);
  };

  const mapa = (
    <div className={`relative w-full ${comFicha ? "h-full" : altura}`}>
      <MapContainer bounds={LITORAL_RJ} boundsOptions={{ padding: [8, 8] }} className="h-full w-full" scrollWheelZoom>
        <CamadaFundo />
        <EnquadraModo modo={modo} />
        {municipios && (
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          <GeoJSON data={municipios as any} style={() => ({ color: "#64748b", weight: 1, opacity: 0.5, fillOpacity: 0, interactive: false })} />
        )}
        {modo === "praias" && mostrar.praias &&
          itens.map(({ p, r }) => {
            const nivel = r?.risco ?? "sem_dado";
            const sel = !!praiaSelecionada && praiaSelecionada.n === p.n && praiaSelecionada.m === p.m && praiaSelecionada.lat === p.lat;
            return (
              <CircleMarker
                key={`${p.n}-${p.m}-${p.lat}`}
                center={[p.lat, p.lon]}
                radius={(nivel === "alto" ? 8 : 6) + (sel ? 3 : 0)}
                pathOptions={{ color: sel ? "#1d4ed8" : "#fff", weight: sel ? 3 : 1.5, fillColor: COR_RISCO[nivel], fillOpacity: 0.95 }}
                eventHandlers={
                  comFicha
                    ? { click: () => abrir({ tipo: "praia", id: chavePraia(p), lat: p.lat, lon: p.lon }) }
                    : onSelecionarPraia
                      ? { click: () => onSelecionarPraia(p) }
                      : undefined
                }
              >
                {!comFicha && (<Popup>
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold">🏖 {p.n}</p>
                    <p className="text-gray-600">{p.m}</p>
                    <p>
                      <span className="rounded px-1.5 py-0.5 text-xs font-semibold text-white" style={{ background: COR_RISCO[nivel] }}>
                        {ROTULO_RISCO[nivel]}
                      </span>
                    </p>
                    {r && (
                      <p className="text-xs text-gray-700">
                        Próximas 24 h: onda até {nf(r.ondaMax)} m ({nf(r.perMax, 0)} s), vento até {r.ventoMax == null ? "—" : Math.round(r.ventoMax)} km/h, rajada até{" "}
                        {r.rajadaMax == null ? "—" : Math.round(r.rajadaMax)} km/h
                      </p>
                    )}
                    {onAbrirPraia && (
                      <button type="button" onClick={() => onAbrirPraia(p)} className="mt-1 rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700">
                        Ver previsão completa
                      </button>
                    )}
                    {onSelecionarPraia && <p className="text-xs font-medium text-blue-700">Previsão completa desta praia logo abaixo do mapa ↓</p>}
                    <p className="text-[10px] text-gray-400">Previsão de modelo (Open-Meteo), indicativa.</p>
                  </div>
                </Popup>)}
              </CircleMarker>
            );
          })}
        {modo === "rios" &&
          aguas?.pontos.map((a) => (
            <Marker
              key={a.id}
              position={[a.lat, a.lon]}
              icon={iconeAgua(a)}
              zIndexOffset={indicePrincipal(a) ? 500 : 0}
              eventHandlers={comFicha ? { click: () => abrir({ tipo: "agua", id: a.id, lat: a.lat, lon: a.lon }) } : undefined}
            >
              {!comFicha && (
                <Popup maxHeight={300} minWidth={270}>
                  <div className="text-sm font-semibold">{a.corpo}</div>
                  <div className="mb-1 text-xs text-gray-600">
                    {a.municipio} · {a.tipo} · ponto {a.codigo}
                  </div>
                  <DetalheAgua p={a} boletim={aguas.boletim} />
                </Popup>
              )}
            </Marker>
          ))}
        {modo === "praias" && mostrar.bal &&
          bal?.semClassificacao.map((b) => (
            <Marker key={b.codigo} position={[b.lat, b.lon]} icon={iconeBal(null, false)} zIndexOffset={400}>
              <Popup>
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold">⚪ Sem classificação do INEA</p>
                  <p>
                    {b.praia} · {b.municipio}
                  </p>
                  <p className="text-xs text-gray-500">
                    {b.amostrado ? `Houve coleta${b.data ? ` (última em ${b.data})` : ""}, mas faltam amostras para classificar.` : "Sem coleta no período."} Não quer dizer que a água esteja própria ou imprópria.
                  </p>
                </div>
              </Popup>
            </Marker>
          ))}
        {modo === "praias" && mostrar.bal &&
          bal?.pontos.map((b) => (
            <Marker
              key={b.codigo}
              position={[b.lat, b.lon]}
              icon={iconeBal(b.propria, b.antigo)}
              zIndexOffset={500}
              eventHandlers={
                comFicha
                  ? { click: () => abrir({ tipo: "bal", id: b.codigo, lat: b.lat, lon: b.lon }) }
                  : onSelecionarPraia
                  ? {
                      // No celular o toque cai às vezes no losango: seleciona também a praia mais próxima (até 3 km) para a previsão abaixo.
                      click: () => {
                        let melhor: Praia | null = null;
                        let dMin = 3;
                        for (const p of praias) {
                          const d = distKm(b.lat, b.lon, p.lat, p.lon);
                          if (d < dMin) [melhor, dMin] = [p, d];
                        }
                        if (melhor) onSelecionarPraia(melhor);
                      },
                    }
                  : undefined
              }
            >
              {!comFicha && (<Popup>
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold">{b.propria ? "🟢 Própria para banho" : "🔴 Imprópria para banho"}{b.interditada && " (interditada)"}</p>
                  <p>
                    {b.praia} · {b.municipio}
                  </p>
                  <p className="text-xs text-gray-500">
                    Coleta de {b.data || "data não informada"}
                    {b.antigo && " (mais de 10 dias)"}
                  </p>
                  {historico12m(b) && <p className="text-xs text-gray-500">{historico12m(b)}</p>}
                  <p className="text-[10px] text-gray-400">
                    Fonte: {bal.boletim}. Ponto {b.codigo}.
                  </p>
                </div>
              </Popup>)}
            </Marker>
          ))}
        {modo === "praias" && mostrar.boias &&
          boias.map((b) => {
            const d = b.ultima?.dados;
            const atrasada = boiaAtrasada(b.ultima);
            return (
              <CircleMarker
                key={b.codigo}
                center={[b.lat, b.lon]}
                radius={10}
                pathOptions={{ color: "#f59e0b", weight: 3, fillColor: atrasada ? "#9ca3af" : "#1d4ed8", fillOpacity: 1 }}
                eventHandlers={comFicha ? { click: () => abrir({ tipo: "boia", id: b.codigo, lat: b.lat, lon: b.lon }) } : undefined}
              >
                {!comFicha && (<Popup>
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold">🛟 Boia {b.nome}</p>
                    {b.ultima ? (
                      <>
                        <p className="text-xs text-gray-500">
                          Medição de {horaLocal(b.ultima.instante)} {atrasada && <span className="text-amber-700">(desatualizada)</span>}
                        </p>
                        <p>
                          Onda {nf(d?.Hsig, 2)} m (máx. {nf(d?.Hmax, 2)} m) · {nf(d?.Tp, 0)} s · {cardeal(d?.Avg_Wv_Dir_N ?? null)}
                        </p>
                        <p>
                          Vento {d?.Avg_Wnd_Sp == null ? "—" : Math.round(d.Avg_Wnd_Sp * 3.6)} km/h, rajada {d?.Gust_Sp == null ? "—" : Math.round(d.Gust_Sp * 3.6)} km/h ·{" "}
                          {cardeal(d?.Avg_Wnd_Dir_N ?? null)}
                        </p>
                        <p>Água {nf(d?.Avg_W_Tmp1)} °C</p>
                      </>
                    ) : (
                      <p className="text-gray-500">Sem medição nas últimas 48 h.</p>
                    )}
                    <p className="text-[10px] text-gray-400">Fonte: SiMCosta (FURG) — medição real.</p>
                  </div>
                </Popup>)}
              </CircleMarker>
            );
          })}
        {sel && <CircleMarker center={[sel.lat, sel.lon]} radius={17} interactive={false} pathOptions={{ color: "#1d4ed8", weight: 3, fillOpacity: 0 }} />}
        {comFicha && <AjusteMapaFicha alvo={sel ? [sel.lat, sel.lon] : null} />}
        <ColunaControles
          aberto={painel}
          onAbrir={setPainel}
          fundo={0}
          botoes={[
            { id: "fundo", rotulo: "Mapa de fundo (satélite, relevo…)", titulo: "Mapa de fundo", icone: <IconeMapa size={18} />, conteudo: <SeletorFundo /> },
            {
              id: "info",
              rotulo: "Sobre este mapa",
              titulo: "Sobre este mapa",
              icone: <Info size={18} />,
              conteudo: (
                <p className="text-gray-600">
                  Praias coloridas pelo risco ao banhista nas próximas 24 h (previsão de modelo), boia do SiMCosta (medição real) e classificação oficial de balneabilidade do INEA (losangos). Em &quot;Rios e lagoas&quot;, os quadrados mostram o Índice de Qualidade da Água (IQA) do INEA. Toque num ponto para ver os detalhes.
                </p>
              ),
            },
          ]}
        />
      </MapContainer>
      <div className="absolute bottom-2 left-2 z-[1000] max-w-[calc(100%-1rem)] rounded-lg border border-gray-200 bg-white/95 p-2 text-[11px] shadow-md">
        <div className="mb-1.5 flex gap-1" role="group" aria-label="O que mostrar no mapa">
          {([
            ["praias", "🏖 Praias"],
            ["rios", "🏞 Rios e lagoas"],
          ] as const).map(([m, l]) => (
            <button
              key={m}
              type="button"
              aria-pressed={modo === m}
              onClick={() => trocarModo(m)}
              className={`flex-1 whitespace-nowrap rounded px-2 py-1 text-xs font-medium ${modo === m ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setLegendaAberta((v) => !v)} className="mb-1 flex w-full items-center justify-between gap-2 font-semibold text-gray-700" aria-expanded={legendaAberta}>
          {modo === "rios" ? "Qualidade da água (IQA) · INEA" : "Risco ao banhista · próximas 24 h"} <span className="text-gray-400">{legendaAberta ? "▾" : "▸"}</span>
        </button>
        {avisoInea && <p className="mb-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">{avisoInea}</p>}
        {legendaAberta && modo === "rios" && (aguas ? (
          <>
            <div className="flex max-w-xs flex-wrap gap-x-2 gap-y-0.5">
              {FAIXAS.filter((f) => contagemFaixas(f.nomes) > 0).map((f) => (
                <span key={f.cor} className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: f.cor }} />
                  {f.nomes.join("/")} ({contagemFaixas(f.nomes)})
                </span>
              ))}
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: COR_SEM_INDICE }} />
                Sem índice, só medições ({aguas.pontos.filter((p) => !indicePrincipal(p)).length})
              </span>
            </div>
            <p className="mt-0.5 max-w-xs text-[10px] text-gray-500">
              Cor pelo IQA NSF; sem ele, pelo IQA CCME.{aguas.sem_coleta_recente > 0 && ` ${aguas.sem_coleta_recente} pontos sem coleta há mais de 1 ano ficam de fora.`}
            </p>
          </>
        ) : (
          <p className="text-gray-500">Dados de rios e lagoas indisponíveis no momento.</p>
        ))}
        {legendaAberta && modo === "praias" && (<>
        <div className="flex flex-wrap gap-x-2 gap-y-0.5">
          {(["baixo", "atencao", "alto"] as NivelRisco[]).map((n) => (
            <span key={n} className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COR_RISCO[n] }} />
              {ROTULO_RISCO[n]} ({contagem[n]})
            </span>
          ))}
        </div>
        <p className="mt-0.5 text-[10px] text-gray-500">Verde &lt; 1,5 m · amarelo 1,5–2,5 m ou vento ≥ 37 km/h · vermelho ≥ 2,5 m</p>
        {!risco && !erroRisco && <p className="text-[10px] text-gray-400">Calculando a previsão das praias…</p>}
        {erroRisco && <p className="text-[10px] text-red-600">Previsão das praias indisponível agora.</p>}
        <div className="mt-1 flex flex-wrap gap-x-3 border-t border-gray-100 pt-1">
          {([
            ["praias", "Praias"],
            ["boias", "Boia (medição)"],
            ["bal", bal ? `◆ Balneabilidade INEA (${bal.pontos.filter((x) => x.propria).length} próprias, ${bal.pontos.filter((x) => !x.propria).length} impróprias, ${bal.semClassificacao.length} sem classificação)` : "Balneabilidade INEA (indisponível)"],
          ] as const).map(([k, l]) => (
            <label key={k} className="inline-flex cursor-pointer items-center gap-1">
              <input type="checkbox" className="h-3 w-3" checked={mostrar[k]} onChange={(e) => setMostrar((m) => ({ ...m, [k]: e.target.checked }))} />
              {l}
            </label>
          ))}
        </div>
        </>)}
      </div>
    </div>
  );

  if (!comFicha) return mapa;
  return (
    <FichaLayout
      mapa={mapa}
      chave={sel ? `${sel.tipo}:${sel.id}` : null}
      titulo={fTitulo}
      subtitulo={fSub}
      cabecalhoExtra={fExtra}
      conteudo={fConteudo}
      onFechar={() => setSel(null)}
    />
  );
}
