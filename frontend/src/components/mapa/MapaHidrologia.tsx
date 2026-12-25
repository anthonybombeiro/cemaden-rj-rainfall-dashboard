"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Droplets, Info, Layers, Map as IconeMapa } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Marker, Popup, useMap } from "react-leaflet";

import BarraLegenda, { ItemLegenda, ItensLegenda } from "@/components/mapa/BarraLegenda";
import CamadaAguas, { AnelSelecao } from "@/components/mapa/CamadaAguas";
import CamadaFundo, { SeletorFundo } from "@/components/mapa/CamadaFundo";
import ColunaControles, { BotaoColuna, PainelColuna } from "@/components/mapa/ColunaControles";
import DetalheAgua from "@/components/mapa/DetalheAgua";
import FichaBoia, { cabecalhoBoia } from "@/components/mapa/FichaBoia";
import FichaLayout, { AjusteMapaFicha, fichaDoEndereco } from "@/components/mapa/FichaLayout";
import { num, SecaoFicha, Valores, vu } from "@/components/mapa/GraficosFicha";
import {
  CamadaBacias,
  CamadaEstacoesRio,
  CAMADAS_BACIA,
  CamadasBacia,
  DetalheBacia,
  EnquadrarBacia,
  FontesBacias,
  INICIO_BACIAS,
  nivelAtrasado,
  subtituloEstacaoRio,
  useBacias,
} from "@/components/mapa/PartesBacias";

import { AguasInteriores, fetchAguasInteriores, legendaAguas, TIPOS_AGUA } from "@/lib/aguasInteriores";
import { COTA_ESTILOS, CotaClasse } from "@/lib/api";
import { Boia, boiaAtrasada, fetchBoias } from "@/lib/boias";
import { avisoLeitura, Balneabilidade, fetchBalneabilidade, historico12m, pontosProximos } from "@/lib/balneabilidade";
import { cardeal, COR_RISCO, NivelRisco, ROTULO_RISCO } from "@/lib/condicoesPraia";
import { GeoJsonFeatureCollection } from "@/lib/geo";
import { distKm, fetchPraias, Praia } from "@/lib/praias";
import { fetchRiscoPraias, riscoDaPraia, RiscoPonto } from "@/lib/riscoPraias";
import { useMedia } from "@/lib/useMedia";
import { FAIXA_ATRASADA } from "@/lib/ventoFaixas";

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
const ORDEM: NivelRisco[] = ["sem_dado", "baixo", "atencao", "alto"];

/** Mapa da Hidrologia (Mapa → Hidrologia e, só com as praias, Hidrologia → Praias e mar). Nasceu em 21/12/2026 como "Mapa do Mar"; em
 * 24/12/2026 ganhou rios e lagoas e as bacias, com a escolha na coluna de botões, como no mapa de estações (pedido do usuário). */
// Litoral do RJ, de Paraty a São Francisco de Itabapoana: o mapa abre enquadrando a costa inteira (celular ou PC).
const LITORAL_RJ: [[number, number], [number, number]] = [[-23.37, -44.75], [-21.3, -40.95]];

const RJ: [[number, number], [number, number]] = [[-23.37, -44.9], [-20.76, -40.95]];
const CONTORNOS: CamadasBacia = { rh: false, bacias: true, fora: false, rios: true };
type Modo = "praias" | "aguas" | "bacias";
const LIMITES: Record<Modo, [[number, number], [number, number]]> = { praias: LITORAL_RJ, aguas: RJ, bacias: INICIO_BACIAS };
const MODOS: { id: Modo; rotulo: string; descricao: string; legenda: string }[] = [
  { id: "praias", rotulo: "Praias e mar", descricao: "Risco ao banhista nas próximas 24 h, balneabilidade do INEA e boia", legenda: "Risco ao banhista · 24 h" },
  { id: "aguas", rotulo: "Rios, lagoas e reservatórios", descricao: "Qualidade da água (IQA) medida pelo INEA, também nas baías", legenda: "Qualidade da água (IQA) · INEA" },
  { id: "bacias", rotulo: "Bacias e rios", descricao: "Bacias, rios principais e nível das estações hidrológicas", legenda: "Nível dos rios" },
];

/** Ao trocar a fonte, enquadra a área dela. */
function EnquadraModo({ modo }: { modo: Modo }) {
  const map = useMap();
  const anterior = useRef(modo);
  useEffect(() => {
    if (anterior.current === modo) return;
    anterior.current = modo;
    map.invalidateSize({ pan: false });
    map.fitBounds(LIMITES[modo], { padding: [8, 8] });
  }, [map, modo]);
  return null;
}

/** Etiqueta no alto do mapa com a fonte atual; o toque abre a escolha (mesmo padrão do mapa de estações). */
function EtiquetaFonte({ texto, onAbrir }: { texto: string; onAbrir: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (ref.current) L.DomEvent.disableClickPropagation(ref.current);
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onAbrir}
      title="Trocar o que o mapa mostra"
      className="absolute z-[1000] flex max-w-[calc(100%-7.5rem)] items-center gap-1.5 rounded-full border border-gray-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-gray-700 shadow hover:bg-white"
      style={{ left: 54, top: 10 }}
    >
      <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
      <span className="truncate">{texto}</span>
    </button>
  );
}

function Opcao({ rotulo, cor, valor, onMudar }: { rotulo: string; cor?: string; valor: boolean; onMudar: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 py-0.5">
      <input type="checkbox" className="h-3 w-3" checked={valor} onChange={(e) => onMudar(e.target.checked)} />
      {cor && <span className="inline-block h-2 w-4 shrink-0 rounded-sm" style={{ background: cor }} />}
      <span className="font-medium text-gray-600">{rotulo}</span>
    </label>
  );
}

type SelMar = { tipo: "boia" | "praia" | "bal" | "agua" | "rio"; id: string; lat: number; lon: number };
const chavePraia = (p: Praia) => `${p.n}|${p.m}|${p.lat.toFixed(4)}`;

export default function MapaHidrologia({
  onAbrirPraia,
  onOpenStation,
  onSelecionarPraia,
  praiaSelecionada = null,
  altura = "h-full",
  comFicha = false,
}: {
  /** Aba Mapa → Hidrologia: escolha entre as três fontes, e o clique abre a ficha ao lado (PC) ou embaixo (celular), no lugar do balão (21/12/2026). */
  comFicha?: boolean;
  /** Botão "Ver previsão completa" no balão (usado no Mapa → Hidrologia, que leva para outra aba). */
  onAbrirPraia?: (p: Praia) => void;
  onOpenStation?: (id: number) => void;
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
  const [mostrar, setMostrar] = useState({ praias: true, boias: true, bal: true, semClasse: true, balAntigas: true, aguasAntigas: true, contornos: false, estacoes: true, estAtrasadas: true });
  const mudar = (k: keyof typeof mostrar) => (v: boolean) => setMostrar((m) => ({ ...m, [k]: v }));
  const [tiposAgua, setTiposAgua] = useState<Record<string, boolean>>(() => Object.fromEntries(TIPOS_AGUA.map(([t]) => [t, true])));
  const [camadasBacia, setCamadasBacia] = useState<CamadasBacia>({ rh: true, bacias: true, fora: true, rios: true });
  // no celular a ficha sobe de baixo e ocupa o lugar da legenda
  const celular = useMedia("(max-width: 767px)");
  const [painel, setPainel] = useState<PainelColuna>(null);
  // ficha (só com `comFicha`); undefined = vale a do endereço (?ficha=boia:RJ-4), se houver
  const [selManual, setSel] = useState<SelMar | null | undefined>(undefined);
  const [chaveEndereco] = useState<string | null>(() => (comFicha ? fichaDoEndereco() : null));
  const [modo, setModo] = useState<Modo>(() => (chaveEndereco?.startsWith("agua:") ? "aguas" : chaveEndereco?.startsWith("rio:") ? "bacias" : "praias"));
  // estação hidrológica escolhida (modo Bacias e rios); as bacias só são baixadas quando aparecem no mapa
  const chaveRio = selManual === undefined ? chaveEndereco : selManual ? `${selManual.tipo}:${selManual.id}` : null;
  const rioSel = chaveRio?.startsWith("rio:") ? Number(chaveRio.slice(4)) : null;
  const bacias = useBacias(rioSel, comFicha && (modo === "bacias" || (modo === "aguas" && mostrar.contornos)));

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
    if (tipo === "rio") {
      const e = bacias.estacoes.find((x) => String(x.id) === id);
      return e ? ({ tipo, id, lat: e.latitude, lon: e.longitude } as SelMar) : null;
    }
    return null;
  })();
  const sel = comFicha ? (selManual === undefined ? selEndereco : selManual) : null;
  const abrir = (x: SelMar) => {
    setSel(x);
    setPainel(null);
  };
  const abrirRio = (id: number | null) => {
    const e = bacias.estacoes.find((x) => x.id === id);
    if (e) abrir({ tipo: "rio", id: String(e.id), lat: e.latitude, lon: e.longitude });
    else setSel(null);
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
  } else if (sel?.tipo === "rio") {
    const e = bacias.estacoes.find((x) => x.id === rioSel);
    fTitulo = e?.name ?? "Estação hidrológica";
    fSub = e ? subtituloEstacaoRio(e) : "";
    fExtra = e && nivelAtrasado(e) ? <span className="text-xs font-medium text-amber-700">Atrasada: {e.atual_em ? `última leitura em ${horaLocal(e.atual_em)}` : "sem leitura"}</span> : null;
    fConteudo = bacias.analise ? <DetalheBacia analise={bacias.analise} onSel={abrirRio} onOpenStation={onOpenStation} /> : <p className="text-sm text-gray-500">Calculando a área a montante…</p>;
  }
  const trocarModo = (m: Modo) => {
    setModo(m);
    setSel(null);
    setPainel(null);
  };

  // o que cada fonte mostra agora, já com as opções do botão Camadas
  const balVisiveis = mostrar.bal ? (bal?.pontos ?? []).filter((b) => mostrar.balAntigas || !b.antigo) : [];
  const semClasseVisiveis = mostrar.bal && mostrar.semClasse ? (bal?.semClassificacao ?? []) : [];
  const aguasVisiveis = (aguas?.pontos ?? []).filter((p) => (tiposAgua[p.tipo] ?? true) && (mostrar.aguasAntigas || !p.antigo));
  const estacoesVisiveis = mostrar.estacoes ? bacias.estacoes.filter((e) => mostrar.estAtrasadas || !nivelAtrasado(e)) : [];
  const atual = MODOS.find((m) => m.id === modo) ?? MODOS[0];
  const legenda: ItemLegenda[] =
    modo === "aguas"
      ? legendaAguas(aguasVisiveis).map((i) => ({ ...i, forma: "quadrado" as const }))
      : modo === "bacias"
        ? [
            ...(Object.keys(COTA_ESTILOS) as CotaClasse[]).map((k) => ({ cor: COTA_ESTILOS[k].bg, rotulo: COTA_ESTILOS[k].label, n: estacoesVisiveis.filter((e) => !nivelAtrasado(e) && (e.atual_classe ?? "sem_cota") === k).length })),
            { cor: FAIXA_ATRASADA.bg, rotulo: "Atrasada (> 6 h)", n: estacoesVisiveis.filter(nivelAtrasado).length },
          ].filter((i) => i.n > 0)
        : [
            ...(mostrar.praias ? (["baixo", "atencao", "alto"] as NivelRisco[]).map((n) => ({ cor: COR_RISCO[n], rotulo: ROTULO_RISCO[n], n: risco ? contagem[n] : undefined })) : []),
            ...(balVisiveis.length
              ? [
                  { cor: "#16a34a", rotulo: "Própria para banho", n: balVisiveis.filter((b) => b.propria).length, forma: "losango" as const },
                  { cor: "#dc2626", rotulo: "Imprópria para banho", n: balVisiveis.filter((b) => !b.propria).length, forma: "losango" as const },
                ]
              : []),
            ...(semClasseVisiveis.length ? [{ cor: "#94a3b8", rotulo: "Sem classificação", n: semClasseVisiveis.length, forma: "losango" as const }] : []),
            ...(mostrar.boias ? [{ cor: "#1d4ed8", rotulo: "Boia" }] : []),
          ];
  const aviso =
    modo === "bacias"
      ? bacias.erroGeo ? `Não foi possível carregar as bacias (${bacias.erroGeo}).` : bacias.geo ? null : "Carregando bacias e rios…"
      : modo === "aguas"
        ? aguas ? avisoLeitura(aguas.lido_em) : "Dados de rios e lagoas indisponíveis no momento."
        : erroRisco ? "Previsão das praias indisponível agora." : avisoLeitura(bal?.lidoEm ?? "");
  const totalAtual = modo === "aguas" ? aguasVisiveis.length : modo === "bacias" ? estacoesVisiveis.length : null;
  const subtitulo = "mb-1 mt-3 font-semibold text-gray-700 first:mt-0";

  const botoes: BotaoColuna[] = [
    ...(comFicha
      ? [
          {
            id: "fonte",
            rotulo: "O que mostrar: praias, rios e lagoas ou bacias",
            titulo: "O que mostrar",
            icone: <Droplets size={18} />,
            conteudo: (
              <div className="space-y-0.5">
                {MODOS.map((m) => (
                  <button key={m.id} type="button" onClick={() => trocarModo(m.id)} aria-pressed={m.id === modo} className={`block w-full rounded px-2 py-1.5 text-left hover:bg-gray-50 ${m.id === modo ? "bg-sky-50 ring-1 ring-sky-300" : ""}`}>
                    <span className="text-sm font-medium text-gray-800">
                      {m.id === modo ? "● " : "○ "}
                      {m.rotulo}
                    </span>
                    <span className="block text-[11px] leading-snug text-gray-500">{m.descricao}</span>
                  </button>
                ))}
              </div>
            ),
          },
        ]
      : []),
    {
      id: "camadas",
      rotulo: "Camadas e dados atrasados",
      titulo: "Camadas",
      icone: <Layers size={18} />,
      conteudo:
        modo === "aguas" ? (
          <div>
            <p className={subtitulo}>Pontos do INEA</p>
            {TIPOS_AGUA.map(([t, l]) => (
              <Opcao key={t} rotulo={l} valor={tiposAgua[t]} onMudar={(v) => setTiposAgua((x) => ({ ...x, [t]: v }))} />
            ))}
            <p className={subtitulo}>Dados atrasados</p>
            <Opcao rotulo="Mostrar pontos sem coleta há mais de 1 ano" valor={mostrar.aguasAntigas} onMudar={mudar("aguasAntigas")} />
            <p className={subtitulo}>Contornos</p>
            <Opcao rotulo="Mostrar bacias e rios principais" valor={mostrar.contornos} onMudar={mudar("contornos")} />
          </div>
        ) : modo === "bacias" ? (
          <div>
            <p className={subtitulo}>Bacias e rios</p>
            {CAMADAS_BACIA.map(([k, l, cor]) => (
              <Opcao key={k} rotulo={l} cor={cor} valor={camadasBacia[k]} onMudar={(v) => setCamadasBacia((c) => ({ ...c, [k]: v }))} />
            ))}
            <p className={subtitulo}>Estações hidrológicas</p>
            <Opcao rotulo="Mostrar estações no mapa" valor={mostrar.estacoes} onMudar={mudar("estacoes")} />
            <Opcao rotulo="Mostrar estações atrasadas" valor={mostrar.estAtrasadas} onMudar={mudar("estAtrasadas")} />
          </div>
        ) : (
          <div>
            <p className={subtitulo}>Praias e mar</p>
            <Opcao rotulo="Risco ao banhista nas praias" valor={mostrar.praias} onMudar={mudar("praias")} />
            <Opcao rotulo="Balneabilidade do INEA" valor={mostrar.bal} onMudar={mudar("bal")} />
            <Opcao rotulo="Boia (medição)" valor={mostrar.boias} onMudar={mudar("boias")} />
            <p className={subtitulo}>Dados atrasados ou incompletos</p>
            <Opcao rotulo="Mostrar coletas com mais de 10 dias" valor={mostrar.balAntigas} onMudar={mudar("balAntigas")} />
            <Opcao rotulo="Mostrar praias sem classificação" valor={mostrar.semClasse} onMudar={mudar("semClasse")} />
          </div>
        ),
    },
    { id: "fundo", rotulo: "Mapa de fundo (satélite, relevo…)", titulo: "Mapa de fundo", icone: <IconeMapa size={18} />, conteudo: <SeletorFundo /> },
    {
      id: "legenda",
      rotulo: "Legenda",
      titulo: "Legenda",
      icone: <Info size={18} />,
      conteudo: (
        <div className="space-y-2 text-gray-600">
          <p className="font-semibold text-gray-700">{atual.legenda}</p>
          <div className="flex flex-col gap-1">
            <ItensLegenda itens={legenda} />
          </div>
          {modo === "praias" ? (
            <>
              <p>Círculos: previsão de modelo para 24 h. Verde &lt; 1,5 m · amarelo 1,5–2,5 m ou vento ≥ 37 km/h · vermelho ≥ 2,5 m.</p>
              <p>Losangos: classificação oficial do INEA. Tracejado e mais claro = coleta com mais de 10 dias.</p>
              {!risco && !erroRisco && <p>Calculando a previsão das praias…</p>}
            </>
          ) : modo === "aguas" ? (
            <>
              <p>Cor pelo IQA NSF; sem ele, pelo IQA CCME. O IQA não diz se a água é própria para banho.</p>
              {!!aguas?.sem_coleta && <p>Outros {aguas.sem_coleta} pontos do cadastro do INEA nunca tiveram coleta e não aparecem.</p>}
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <ItensLegenda itens={CAMADAS_BACIA.filter(([k]) => camadasBacia[k]).map(([, rotulo, cor]) => ({ cor, rotulo, forma: "linha" }))} />
              </div>
              <p>Toque numa estação para ver a área de drenagem acima dela e a chuva média nessa área.</p>
              <FontesBacias />
            </>
          )}
        </div>
      ),
    },
  ];

  const mapa = (
    <div className={`flex w-full flex-col ${comFicha ? "h-full" : altura}`}>
      <div className="relative min-h-0 flex-1">
      <MapContainer bounds={LIMITES[modo]} boundsOptions={{ padding: [8, 8] }} className="h-full w-full" scrollWheelZoom>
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
        {modo === "aguas" && mostrar.contornos && <CamadaBacias geo={bacias.geo} camadas={CONTORNOS} />}
        {modo === "aguas" && <CamadaAguas pontos={aguasVisiveis} onSel={(p) => abrir({ tipo: "agua", id: p.id, lat: p.lat, lon: p.lon })} />}
        {modo === "bacias" && (
          <>
            <CamadaBacias geo={bacias.geo} camadas={camadasBacia} montanteFc={bacias.montanteFc} sel={rioSel} />
            <CamadaEstacoesRio estacoes={estacoesVisiveis} sel={rioSel} idsAcima={bacias.idsAcima} onSel={abrirRio} marcarAtrasadas />
            <EnquadrarBacia alvo={bacias.analise?.montante ?? null} />
          </>
        )}
        {modo === "praias" &&
          semClasseVisiveis.map((b) => (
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
        {modo === "praias" &&
          balVisiveis.map((b) => (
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
                    Fonte: {bal?.boletim}. Ponto {b.codigo}.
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
        {sel && sel.tipo !== "rio" && <AnelSelecao lat={sel.lat} lon={sel.lon} />}
        {/* na estação de rio quem enquadra é a área a montante */}
        <AjusteMapaFicha alvo={sel && !(sel.tipo === "rio" && bacias.analise?.montante) ? [sel.lat, sel.lon] : null} />
        {comFicha && <EtiquetaFonte texto={`${atual.rotulo}${totalAtual ? ` · ${totalAtual}` : ""}`} onAbrir={() => setPainel((p) => (p === "fonte" ? null : "fonte"))} />}
        <ColunaControles aberto={painel} onAbrir={setPainel} fundo={0} botoes={botoes} />
      </MapContainer>
      </div>
      {!(celular && sel) && <BarraLegenda titulo={atual.legenda} itens={legenda} aviso={aviso} />}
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
