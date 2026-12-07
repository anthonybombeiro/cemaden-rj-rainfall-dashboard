"use client";

import { createPortal } from "react-dom";
import { Send } from "lucide-react";
import GerarImagemCamada from "@/components/informativo/GerarImagemCamada";
import L from "leaflet";
import CamadaGeografica from "@/components/CamadaGeografica";
import FloodHubFicha from "@/components/FloodHubFicha";
import { EventoFH, PostoFH, EventosFHResposta, textoEventos } from "@/lib/floodhub";
import type { HidrologicaStation } from "@/lib/api";
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, GeoJSON, ImageOverlay, MapContainer, Pane, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import CamadaCalorChuva from "@/components/CamadaCalorChuva";
import PainelModeloMapa from "@/components/modelos/PainelModeloMapa";

import {
  AlertEvent,
  fetchRadarImagery,
  fetchSateliteImagery,
  CamadaRadar,
  ImageryLayer,
  PrecipitacaoStation,
  READING_TYPE_LABELS,
  SOURCE_COLORS,
  SOURCE_LABELS,
  SireneStation,
  STATION_TYPE_LABELS,
  Station,
  getDelayStatus,
  normalizeMunicipioName,
} from "@/lib/api";
import { computeBBox, GeoJsonFeatureCollection } from "@/lib/geo";
import { ModoMapa } from "@/lib/mapaModos";
import {
  CamadaChuva,
  CamadaSirenes,
  CamadaVento,
  CamadaFloodHub,
  CamadaClima,
  CamadaHidrologia,
  CamadaEventosFH,
  ConteudoLegendaModo,
  contagemModo,
  SeletorModoMapa,
} from "@/components/MapaBolhas";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

const RJ_CENTER: [number, number] = [-22.25, -42.6];

// Cor das linhas de divisão — pedido do usuário (2026-09-27): "boa cor e
// espessura". Azul forte/sólido pras REDECs (divisão mais ampla, usada
// como padrão de visualização/foco do mapa) e cinza fino pros municípios
// (divisão mais fina, some visualmente quando dá zoom out no estado
// inteiro, sem brigar com a cor das REDECs nem com as estações).
const REDEC_LINE = { color: "#1d4ed8", weight: 2.5, opacity: 0.9, fillOpacity: 0, interactive: false };
const MUNICIPIO_LINE = { color: "#64748b", weight: 1, opacity: 0.6, fillOpacity: 0, interactive: false };

function bboxToLatLngBounds(fc: GeoJsonFeatureCollection): L.LatLngBounds {
  const b = computeBBox(fc);
  return L.latLngBounds([b.minLat, b.minLon], [b.maxLat, b.maxLon]);
}

/** Sem estado visual próprio — só cuida do foco (pan/zoom) do mapa Leaflet a
 * partir dos limites das REDECs/municípios, porque isso só dá pra fazer de
 * dentro de um filho de <MapContainer> (useMap() exige o contexto do mapa). */
function MapaFocusController({
  redecGeo,
  municipioGeo,
  redecFilter,
  municipalityFilter,
}: {
  redecGeo: GeoJsonFeatureCollection | null;
  municipioGeo: GeoJsonFeatureCollection | null;
  redecFilter: string[];
  municipalityFilter: string[];
}) {
  const map = useMap();

  // Pedido do usuário (item 1): abrir a aba Mapa com foco na divisão das
  // REDECs (== extensão do estado inteiro, já que as 11 REDECs cobrem o RJ
  // todo) em vez do center/zoom fixo chutado. Item 2/4: trocar o foco
  // quando o filtro de REDEC/Município muda. Município é mais específico
  // que REDEC — se os dois estiverem preenchidos, vence o de município.
  // Os dois filtros vazios de novo = volta pro estado inteiro (mesmo
  // comportamento do foco inicial, sem duplicar lógica).
  useEffect(() => {
    if (municipalityFilter.length > 0 && municipioGeo) {
      const chaves = new Set(municipalityFilter.map(normalizeMunicipioName));
      const selecionados = municipioGeo.features.filter((f) => chaves.has(f.properties.nomeNormalizado));
      if (selecionados.length > 0) {
        const bounds = bboxToLatLngBounds({ type: "FeatureCollection", features: selecionados });
        if (bounds.isValid()) {
          map.flyToBounds(bounds, { padding: [32, 32], maxZoom: 13 });
          return;
        }
      }
    }
    if (redecFilter.length > 0 && redecGeo) {
      const nomes = new Set(redecFilter);
      const selecionadas = redecGeo.features.filter((f) => nomes.has(f.properties.redec));
      if (selecionadas.length > 0) {
        const bounds = bboxToLatLngBounds({ type: "FeatureCollection", features: selecionadas });
        if (bounds.isValid()) {
          map.flyToBounds(bounds, { padding: [24, 24] });
          return;
        }
      }
    }
    if (redecGeo) {
      const bounds = bboxToLatLngBounds(redecGeo);
      if (bounds.isValid()) map.flyToBounds(bounds, { padding: [16, 16] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redecGeo, municipioGeo, redecFilter, municipalityFilter]);

  return null;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return iso;
  }
}

// Guardamos vento em m/s (SI) no banco; exibimos em km/h a pedido do usuário.
const WIND_READING_TYPES = new Set(["vento_ms", "vento_rajada_ms"]);

function formatReadingValue(readingType: string, value: number): number {
  const emKmh = WIND_READING_TYPES.has(readingType) ? value * 3.6 : value;
  return Math.round(emKmh * 10) / 10;
}

/** Botão flutuante com a legenda de cor por fonte/rede — pedido do usuário
 * (item 5), mesmo padrão visual do botão "Filtros" já existente no mapa
 * (Dashboard.tsx), só que no canto oposto pra não brigar com ele. */
function LegendaFlutuante({ sourcesPresentes, modo, legendaRadar }: { sourcesPresentes: string[]; modo: ModoMapa; legendaRadar?: { rotulo: string; valores: string[]; cores: string[] } | null }) {
  const [aberta, setAberta] = useState(false);
  return (
    <div className="absolute bottom-3 right-3 z-[1000] max-w-[calc(100vw-1.5rem)]">
      {aberta && (
        <div className="mb-2 max-h-[60vh] w-56 overflow-y-auto rounded-md border border-gray-200 bg-white p-3 text-xs shadow-lg sm:w-64">
          {legendaRadar && (
            <div className="mb-3 border-b border-gray-100 pb-3">
              <p className="mb-1 font-semibold text-gray-700">{legendaRadar.rotulo}</p>
              <div className="flex">
                {legendaRadar.cores.map((cor, i) => (
                  <div key={i} className="flex-1 text-center">
                    <span className="block h-3" style={{ backgroundColor: cor }} />
                    <span className="block text-[8px] leading-tight text-gray-500">{legendaRadar.valores[i]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {modo !== "redes" && <ConteudoLegendaModo modo={modo} />}
          {modo === "redes" && <p className="mb-2 font-semibold text-gray-700">Estações por rede</p>}
          <ul className={`space-y-1.5 ${modo !== "redes" ? "hidden" : ""}`}>
            {sourcesPresentes.map((slug) => (
              <li key={slug} className="flex items-center gap-2">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-full border border-black/10"
                  style={{ backgroundColor: SOURCE_COLORS[slug] ?? "#6b7280" }}
                />
                <span className="text-gray-700">{SOURCE_LABELS[slug] ?? slug}</span>
              </li>
            ))}
            <li className="flex items-center gap-2 border-t border-gray-100 pt-1.5">
              <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/10 bg-red-600" />
              <span className="font-medium text-gray-700">Sirene tocando agora</span>
            </li>
          </ul>
          <p className="mt-3 border-t border-gray-100 pt-2 text-[11px] text-gray-400">
            Linhas: <span className="font-medium" style={{ color: REDEC_LINE.color }}>azul</span> = REDEC,{" "}
            <span className="font-medium" style={{ color: MUNICIPIO_LINE.color }}>cinza</span> = município.
          </p>
        </div>
      )}
      <button
        type="button"
        onClick={() => setAberta((v) => !v)}
        className="flex w-full items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-md hover:bg-gray-50"
      >
        <span
          className="inline-block h-3 w-3 rounded-full"
          style={{ background: "conic-gradient(from 0deg, #817C13, #0047F6, #A91D3A, #FF6500, #007261, #dc2626)" }}
        />
        {aberta ? "Ocultar legenda" : "Legenda"}
      </button>
    </div>
  );
}

type CamadaImagem = "nenhuma" | "satelite" | "radar";
type TipoSatelite = "truecolor" | "dsat_realcada" | "dsat_ch13" | "dsat_ch02" | "realcada" | "ir" | "vis";
const eDsat = (t: TipoSatelite) => t === "truecolor" || t.startsWith("dsat_");
type RadarId = "pc" | "st" | "mosaico-sudeste" | "inea-mosaic" | "inea-gua" | "inea-mac" | "inea-mdn" | "inea-sumare" | "niteroi" | "petropolis";
type ProdutoRadar = { id: string; rotulo: string };

// Produtos de cada fonte (verificados em 25/10/2026): REDEMET = MAXCAPPI e CAPPI de 3/5/7/10 km (também no mosaico); INEA (Radar Tool) =
// refletividade, precipitação e velocidade radial, mas o mosaico não tem velocidade e Sumaré só publica refletividade; Niterói = MAXDISPLAY da
// Prefeitura (única opção pública da API deles) e os 3 produtos do INEA.
const PRODUTOS_REDEMET: ProdutoRadar[] = [
  { id: "maxcappi", rotulo: "MAXCAPPI (máximo da coluna)" },
  { id: "03km", rotulo: "CAPPI 3 km" },
  { id: "05km", rotulo: "CAPPI 5 km" },
  { id: "07km", rotulo: "CAPPI 7 km" },
  { id: "10km", rotulo: "CAPPI 10 km" },
];
const P_ZH: ProdutoRadar = { id: "zh", rotulo: "Refletividade (dBZ)" };
const P_RR: ProdutoRadar = { id: "rr", rotulo: "Precipitação (mm/h)" };
const P_VEL: ProdutoRadar = { id: "vel", rotulo: "Velocidade radial (m/s)" };
const RADARES_CAT: { id: RadarId; rotulo: string; produtos: ProdutoRadar[] }[] = [
  { id: "pc", rotulo: "REDEMET — Pico do Couto/RJ (raio 400 km, ~20 min)", produtos: PRODUTOS_REDEMET },
  { id: "st", rotulo: "REDEMET — Santa Teresa (raio 400 km, ~20 min)", produtos: PRODUTOS_REDEMET },
  { id: "mosaico-sudeste", rotulo: "REDEMET — Mosaico Sudeste (RJ, SP, MG, ES)", produtos: PRODUTOS_REDEMET },
  { id: "inea-mosaic", rotulo: "INEA — Mosaico dos radares do RJ", produtos: [P_ZH, P_RR] },
  { id: "inea-gua", rotulo: "INEA — Guaratiba (5 min)", produtos: [P_ZH, P_RR, P_VEL] },
  { id: "inea-mac", rotulo: "INEA — Macaé (5 min)", produtos: [P_ZH, P_RR, P_VEL] },
  { id: "inea-mdn", rotulo: "INEA — Mendanha (5 min)", produtos: [P_ZH, P_RR, P_VEL] },
  { id: "inea-sumare", rotulo: "INEA — Sumaré (2 min)", produtos: [P_ZH] },
  { id: "petropolis", rotulo: "CEMADEN-RJ — Petrópolis (5 min, raio 100 km)", produtos: [{ id: "max", rotulo: "Refletividade máxima (dBZ)" }] },
  { id: "niteroi", rotulo: "Niterói (5 min)", produtos: [{ id: "maxdisplay", rotulo: "MAXDISPLAY (Prefeitura de Niterói)" }, { id: "zh", rotulo: "Refletividade (dBZ) — via INEA" }, { id: "rr", rotulo: "Precipitação (mm/h) — via INEA" }, { id: "vel", rotulo: "Velocidade radial (m/s) — via INEA" }] },
];

// Legendas dos produtos do INEA (cores e valores da legenda do próprio Radar Tool do INEA).
const LEGENDAS_INEA: Record<string, { rotulo: string; valores: string[]; cores: string[] }> = {
  zh: { rotulo: "Refletividade (dBZ)", valores: ["-31", "-10", "10", "13", "18", "23", "28", "33", "38", "43", "48", "53", "58", "63", "68", "73", "78"], cores: ["#0000ff", "#00ffff", "#00ff80", "#00ff00", "#00af00", "#009632", "#ffff00", "#ffc800", "#ffaa00", "#ff5500", "#ff0000", "#ff0064", "#ff00ff", "#ff80ff", "#ffc8ff", "#ffe1ff", "#ffffff"] },
  rr: { rotulo: "Precipitação (mm/h)", valores: ["0,1", "0,5", "1", "2", "3", "4", "5", "6", "7", "8,5", "10", "12", "15", "20", "25", "30", "40", "50", "70", "90"], cores: ["#00ffff", "#00e5ff", "#00ccff", "#0099ff", "#0000ff", "#0000cc", "#330099", "#00ff00", "#33cc00", "#66cc00", "#99cc00", "#ffff00", "#ffcc00", "#ff9900", "#ff6600", "#ff0000", "#cc0000", "#ff00ff", "#cc00cc", "#ffffff"] },
  vel: { rotulo: "Velocidade radial (m/s; negativa = aproximando)", valores: ["-28", "-24", "-20", "-16", "-12", "-8", "-4", "-1", "+1", "+4", "+8", "+12", "+16", "+20", "+24", "+28"], cores: ["#2b83ba", "#3f9fd0", "#63b8d8", "#86d1e6", "#a9e3f2", "#cfeffc", "#e8f6ff", "#f7fbff", "#fff5f0", "#fee0d2", "#fcbba1", "#fc9272", "#fb6a4a", "#ef3b2c", "#cb181d", "#99000d"] },
};
// Radar de Petrópolis (radar-morin, CEMADEN-RJ): escala de dBZ do próprio software do radar (cores amostradas da barra enviada em 07/12/2026).
LEGENDAS_INEA.max = {
  rotulo: "Refletividade máxima (dBZ) — radar de Petrópolis",
  valores: ["2", "7", "12", "18", "21", "23", "28", "34", "37", "39", "44", "50", "55", "60", "66", ">72"],
  cores: ["#2749ab", "#0abfc6", "#04a09f", "#098259", "#05a332", "#05cb1e", "#15ee17", "#91f928", "#fbf20f", "#fdce04", "#fda305", "#ff6e07", "#f3210a", "#c2032f", "#f104e6", "#ab2fa9"],
};
const usaProdutoIneaNaLegenda = (radar: RadarId, produto: string) => (radar.startsWith("inea-") || radar === "niteroi" || radar === "petropolis") && produto in LEGENDAS_INEA;

interface ConfigCamada {
  tipo: CamadaImagem;
  tipoSatelite: TipoSatelite;
  radar: RadarId;
  /** Produto do radar escolhido (ver RADARES_CAT): maxcappi/03km/05km/07km/10km, zh/rr/vel ou maxdisplay. */
  produtoRadar: string;
  animacao: boolean;
  mostrarEstacoes: boolean;
  /** Desmarcado: esconde só as estações atrasadas (mesma regra de atraso das tabelas), em qualquer modo do mapa. */
  mostrarAtrasadas: boolean;
  /** Modo "Rios e Cotas": contorno da bacia e rios do Muriaé (dados do SGB/CPRM, SACE). */
  mostrarBacias: boolean;
  /** Opacidade da imagem de satélite/radar (0,1–1), escolhida pelo usuário e lembrada no navegador. */
  opacidade: number;
}

interface AnimacaoFrame {
  data: string;
  path: string;
  /** Mosaico: as imagens de cada radar deste instante (horários já alinhados pelo servidor). */
  camadas?: CamadaRadar[];
  nota?: string;
}

/** Resposta de /api/imagery/radar-mosaico/ -> quadros no formato da animação (um quadro = várias imagens). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mosaicoParaFrames(j: any): { frames: AnimacaoFrame[]; bounds: [[number, number], [number, number]]; tipo: string; total_frames: number } {
  if (!j || !Array.isArray(j.quadros) || !j.quadros.length) return j;
  const radares: { codigo: string; nome: string; bounds: [[number, number], [number, number]] | null }[] = j.radares ?? [];
  const por: Record<string, (typeof radares)[number]> = Object.fromEntries(radares.map((r) => [r.codigo, r]));
  // radares mais afastados do RJ primeiro: o do Pico do Couto (RJ) fica por cima onde há sobreposição
  const dist = (r: (typeof radares)[number]) => {
    const b = r.bounds;
    return b ? Math.hypot((b[0][0] + b[1][0]) / 2 + 22.3, (b[0][1] + b[1][1]) / 2 + 42.6) : 0;
  };
  const ordem = [...radares].sort((a, b) => dist(b) - dist(a)).map((r) => r.codigo);
  let minLat = 90, minLon = 180, maxLat = -90, maxLon = -180;
  for (const r of radares) {
    if (!r.bounds) continue;
    minLat = Math.min(minLat, r.bounds[0][0]);
    minLon = Math.min(minLon, r.bounds[0][1]);
    maxLat = Math.max(maxLat, r.bounds[1][0]);
    maxLon = Math.max(maxLon, r.bounds[1][1]);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const frames: AnimacaoFrame[] = j.quadros.map((q: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const imgs: any[] = [...q.imagens].sort((a, b) => ordem.indexOf(a.radar) - ordem.indexOf(b.radar));
    const ref = new Date(`${q.data.replace(" ", "T")}Z`).getTime();
    const desvioMin = Math.max(...imgs.map((i) => Math.abs(new Date(`${i.data.replace(" ", "T")}Z`).getTime() - ref) / 60000));
    return {
      data: q.data,
      path: q.data,
      camadas: imgs.filter((i) => por[i.radar]?.bounds).map((i) => ({ radar: i.radar, url: i.path, bounds: por[i.radar].bounds as [[number, number], [number, number]] })),
      nota: `${imgs.length} radares: ${imgs.map((i) => por[i.radar]?.nome ?? i.radar).join(", ")} · horários alinhados (diferença máx. ${Math.round(desvioMin)} min)${j.excluidos?.length ? ` · fora do ar: ${j.excluidos.map((e: { nome: string }) => e.nome).join(", ")}` : ""}`,
    };
  });
  return { tipo: "radar-mosaico", bounds: [[minLat, minLon], [maxLat, maxLon]], frames, total_frames: frames.length };
}

interface AnimacaoState {
  frames: AnimacaoFrame[];
  frameAtual: number;
  isPlaying: boolean;
}

// A API-REDEMET só gera imagem nova a cada ~10-15min (satélite) / ~5min
// (radar) — pedido do usuário (02/10/2026): reconsultar a cada 3min era
// desperdício de requisição sem ganho real (a maioria vinha batendo no
// mesmo quadro). 10min cobre a cadência real; quem quiser algo mais fresco
// na hora usa o botão "atualizar agora" ao lado do play/pause.
const INTERVALO_ATUALIZACAO_CAMADA_MS = 10 * 60 * 1000;
// Radar (pedido do usuário, 25/10/2026): o site oficial da REDEMET publica a cada 10 min; consultando a cada 10 o quadro
// podia ficar quase uma imagem inteira atrás. A cada 5 min a defasagem máxima cai para ~5 min (satélite segue em 10).
const INTERVALO_ATUALIZACAO_RADAR_MS = 5 * 60 * 1000;
// 500ms piscava a cada troca de quadro (ImageOverlay remontando no DOM a
// cada frame) — 1.2s dá tempo do PNG (até ~1,3MB) carregar antes de trocar
// de novo, e fica num ritmo visualmente mais lento/legível.
const INTERVALO_FRAME_ANIMACAO_MS = 1200;

// Radar próprio da Prefeitura de Niterói (radar.niteroi.rj.gov.br) —
// pedido do usuário (02/10/2026). API pública sem autenticação, achada
// inspecionando o bundle JS do site oficial (sem doc publicada). Chamada
// DIRETO do navegador (não pelo nosso backend): o CORS da API permite
// (`fetch` cross-origin funciona, testado), mas o nosso servidor
// (hospedagem compartilhada) não consegue abrir conexão de saída pra essa
// porta não-padrão (3337) — tentativa via backend voltava 502. IDs fixos
// porque só existe 1 radar e 1 tipo de produto público (MAXDISPLAY).
const NITEROI_RADAR_API_BASE = "https://radar.niteroi.rj.gov.br:3337";
const NITEROI_RADAR_ID = "b35bf5fe-a016-4516-81bb-681088e72ce7";
const NITEROI_RADAR_TYPE_ID = "a57c0a09-e9f0-461c-84b9-65ea856cc90c"; // MAXDISPLAY
// Bounds fixos do radar (raio 100km a partir de Niterói, devolvidos por
// `GET /radars`) — formato Leaflet [[lat_min, lon_min], [lat_max, lon_max]].
const NITEROI_RADAR_BOUNDS: [[number, number], [number, number]] = [
  [-23.828487624961028, -44.063540906953534],
  [-22.029734127406552, -42.11079267870416],
];

interface NiteroiRadarProduto {
  datetime: string;
  images: { path: string }[];
}

/** Busca os produtos de radar de Niterói e devolve no mesmo formato que o
 * backend já devolve pra REDEMET (`{frames}` quando animado, `{image_url,
 * timestamp}` quando não) — assim o resto do hook trata as duas fontes sem
 * precisar saber de onde vieram. */
async function buscarRadarNiteroi(numFrames: number) {
  const params = new URLSearchParams({
    type_id: NITEROI_RADAR_TYPE_ID,
    cutoff_datetime: String(Date.now()),
    amount: String(numFrames),
  });
  const produtos: NiteroiRadarProduto[] = await fetch(
    `${NITEROI_RADAR_API_BASE}/radars/${NITEROI_RADAR_ID}/products?${params}`,
  ).then((r) => r.json());

  // A API devolve do mais recente pro mais antigo — inverte pra ficar igual
  // ao padrão já usado pro satélite/radar da REDEMET (mais antigo primeiro).
  const frames: AnimacaoFrame[] = [...produtos]
    .reverse()
    .filter((p) => p.images && p.images.length > 0)
    .map((p) => ({
      data: new Date(Number(p.datetime)).toISOString().slice(0, 19).replace("T", " "),
      path: `${NITEROI_RADAR_API_BASE}${p.images[0].path}`,
    }));

  if (numFrames > 1) {
    return { tipo: "niteroi", frames, bounds: NITEROI_RADAR_BOUNDS, total_frames: frames.length };
  }
  const ultimo = frames[frames.length - 1];
  return { tipo: "niteroi", timestamp: ultimo?.data, image_url: ultimo?.path, bounds: NITEROI_RADAR_BOUNDS };
}

/** Busca (e reconsulta periodicamente) a imagem de satélite/radar
 * selecionada com suporte a animação — estado fica aqui, em vez de dentro
 * do `<ImageOverlay>`, porque tanto o overlay no mapa quanto o seletor
 * flutuante precisam do mesmo dado. */
function useCamadaMeteorologica(
  config: ConfigCamada,
  isPlaying: boolean = true,
): { imagem: ImageryLayer | null; animacao: AnimacaoState | null; atualizando: boolean; erro: boolean; atualizarAgora: () => void; irParaFrame: (i: number) => void } {
  const [imagem, setImagem] = useState<ImageryLayer | null>(null);
  const [animacao, setAnimacao] = useState<AnimacaoState | null>(null);
  const [frameAtual, setFrameAtual] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState(false);
  // Incrementado pelo botão "atualizar agora" (item 4 do pedido do usuário:
  // além da atualização automática, dar um jeito de forçar na hora) — como
  // entra nas deps do efeito de busca, qualquer mudança reexecuta `buscar`
  // imediatamente sem esperar o próximo tick do setInterval.
  const [forcarAtualizacaoEm, setForcarAtualizacaoEm] = useState(0);
  // Quadro escolhido pelo usuário: nas reconsultas automáticas ele não volta sozinho para o último, a menos que já estivesse nele.
  const selecaoRef = useRef<{ path: string | null; noFim: boolean }>({ path: null, noFim: true });

  // Limpa o quadro/animação anterior IMEDIATAMENTE ao trocar satélite↔radar
  // (ou de tipo de satélite/radar) — pedido do usuário (02/10/2026): trocar
  // de satélite pra radar quebrava a página. Causa raiz: sem isso, a
  // animação antiga (do tipo anterior) continuava rodando seu próprio
  // intervalo e sobrescrevendo `imagem` por cima da troca de tipo até a
  // nova busca terminar, deixando o `<ImageOverlay>` remontando com dados
  // de fontes misturadas enquanto o Leaflet ainda processava a remoção da
  // camada antiga — essa corrida que derrubava o layer do Leaflet.
  useEffect(() => {
    setImagem(null);
    setAnimacao(null);
    setFrameAtual(0);
    setErro(false);
    selecaoRef.current = { path: null, noFim: true };
  }, [config.tipo, config.tipoSatelite, config.radar, config.produtoRadar]);

  useEffect(() => {
    if (config.tipo === "nenhuma") {
      return;
    }

    let cancelado = false;
    const buscar = () => {
      setAtualizando(true);
      // Niterói é buscado DIRETO do navegador (ver `buscarRadarNiteroi`),
      // não pelo nosso backend — o resto é `fetch` pro nosso `/api/imagery/`
      // de sempre. Uniformiza os dois em `Promise<any>` já com o JSON
      // resolvido, pra cair no mesmo `.then(data => ...)` abaixo.
      const promessa: Promise<ImageryLayer | { frames: AnimacaoFrame[]; bounds: unknown; tipo: string; total_frames: number }> =
        config.tipo === "satelite"
          ? eDsat(config.tipoSatelite)
            ? // DSAT/CPTEC (GOES-19): quadros de ~4 MB, animação limitada a 6 (1 h)
              fetch(`/api/imagery/dsat/?tipo=${config.tipoSatelite}${config.animacao ? "&anima=6" : ""}`).then((r) => r.json())
            : fetch(`/api/imagery/satelite/?tipo=${config.tipoSatelite}${config.animacao ? "&anima=15" : ""}`).then((r) => r.json())
          : config.radar === "petropolis"
            ? // Radar de Petrópolis (CEMADEN-RJ): PNGs que o próprio radar envia ao servidor; o aviso de atraso vira a nota do quadro
              fetch("/api/imagery/radar-petropolis/?anima=15")
                .then((r) => r.json())
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                .then((j: any) => (j?.frames ? { ...j, frames: j.frames.map((f: AnimacaoFrame) => ({ ...f, nota: j.aviso })) } : j))
          : config.radar === "mosaico-sudeste"
            ? fetch(`/api/imagery/radar-mosaico/?tipo=${config.produtoRadar}&anima=15`).then((r) => r.json()).then(mosaicoParaFrames)
            : config.radar === "niteroi" && config.produtoRadar === "maxdisplay"
              ? // Radar da Prefeitura de Niterói (MAXDISPLAY, 5 min): direto do navegador, 15 quadros
                buscarRadarNiteroi(15)
              : config.radar === "niteroi" || config.radar.startsWith("inea-")
                ? // Radar Tool do INEA (passa pelo nosso backend: o CORS do frames.php bloqueia o navegador). Niterói também
                  // existe lá (código "nit") com refletividade, precipitação e velocidade.
                  fetch(
                    `/api/imagery/radar-inea/?tipo=${config.radar === "niteroi" ? "nit" : config.radar.replace("inea-", "")}&produto=${config.produtoRadar}&anima=15`,
                  ).then((r) => r.json())
                : // Radar REDEMET (Pico do Couto = pc, Santa Teresa = st): pede o máximo (15). A API devolve quadros a cada ~20 min e
                  // repete o último para completar a conta (o código abaixo remove as repetições).
                  fetch(`/api/imagery/radar/?tipo=${config.produtoRadar}&area=${config.radar}&anima=15`).then((r) => r.json());

      promessa
        .then((data: any) => {
          if (cancelado) return;
          // Resposta de erro do backend ({detail}) ou sem imagem: mostra "sem imagem" em vez de
          // ficar em "Carregando…" para sempre.
          if (!data || (!data.image_url && !(Array.isArray(data.frames) && data.frames.length > 0))) {
            setImagem(null);
            setAnimacao(null);
            setErro(true);
            return;
          }
          setErro(false);

          if (config.animacao && data.frames && Array.isArray(data.frames) && data.frames.length > 0) {
            // A REDEMET completa o pedido de N quadros repetindo o último
            // disponível quando não há histórico suficiente ainda (comum
            // pro radar, que só acumula ~20min de quadros novos por vez) —
            // sem isso a animação "trava" visualmente nos últimos quadros
            // repetidos. Remove repetições consecutivas (preserva a ordem).
            const framesArray: AnimacaoFrame[] = data.frames.filter(
              (f: AnimacaoFrame, i: number, arr: AnimacaoFrame[]) => i === 0 || f.path !== arr[i - 1].path,
            );
            setAnimacao({
              frames: framesArray,
              frameAtual: framesArray.length - 1,
              isPlaying: true,
            });
            // Mostrar o quadro mais recente como padrão (não o mais antigo).
            const ultimoFrame = framesArray[framesArray.length - 1];
            if (ultimoFrame && data.bounds) {
              setImagem({
                tipo: data.tipo,
                image_url: ultimoFrame.path,
                timestamp: ultimoFrame.data,
                bounds: data.bounds,
                camadas: ultimoFrame.camadas,
                nota: ultimoFrame.nota,
              });
              // mosaico: carrega antes as imagens de todos os quadros, para a animação não piscar
              for (const f of framesArray) for (const c of f.camadas ?? []) new Image().src = c.url;
            }
            const sel = selecaoRef.current;
            const idxSel = sel.noFim ? -1 : framesArray.findIndex((f) => f.path === sel.path);
            setFrameAtual(idxSel >= 0 ? idxSel : framesArray.length - 1);
          } else {
            // Sem animação: exibição simples
            setImagem(data);
            setAnimacao(null);
          }
        })
        .catch(() => {
          if (!cancelado) {
            setImagem(null);
            setAnimacao(null);
            setErro(true);
          }
        })
        .finally(() => {
          if (!cancelado) setAtualizando(false);
        });
    };

    buscar();
    const id = intervaloVisivel(buscar, config.tipo === "radar" ? INTERVALO_ATUALIZACAO_RADAR_MS : INTERVALO_ATUALIZACAO_CAMADA_MS);
    return () => {
      cancelado = true;
      id();
    };
  }, [config.tipo, config.tipoSatelite, config.radar, config.produtoRadar, config.animacao, forcarAtualizacaoEm]);

  // Player de animação
  useEffect(() => {
    if (!animacao || !isPlaying || animacao.frames.length === 0) return;

    const id = setInterval(() => {
      setFrameAtual((prev) => (prev + 1) % animacao.frames.length);
    }, INTERVALO_FRAME_ANIMACAO_MS);

    return () => clearInterval(id);
  }, [animacao, isPlaying, animacao?.frames.length]);

  // Atualizar imagem exibida durante animação
  useEffect(() => {
    if (!animacao || animacao.frames.length === 0) return;
    const frame = animacao.frames[frameAtual];
    if (!frame) return;
    selecaoRef.current = { path: frame.path, noFim: frameAtual === animacao.frames.length - 1 };
    setImagem((prev) =>
      prev
        ? {
            ...prev,
            image_url: frame.path,
            timestamp: frame.data,
            camadas: frame.camadas,
            nota: frame.nota,
          }
        : null,
    );
  }, [frameAtual, animacao]);

  return {
    imagem,
    animacao: animacao ? { ...animacao, frameAtual, isPlaying } : null,
    atualizando,
    erro,
    atualizarAgora: () => setForcarAtualizacaoEm((v) => v + 1),
    irParaFrame: (i: number) => setFrameAtual(i),
  };
}

/** A REDEMET devolve o timestamp como "AAAA-MM-DD HH:MM:SS" em UTC, sem
 * indicação de fuso (confirmado comparando com o horário real no teste de
 * 02/10/2026) — sem o "Z", `new Date(...)` interpretaria como hora local
 * do navegador, errando o horário exibido. */
function isoUtcFromRedemetTimestamp(timestamp: string): string {
  return `${timestamp.replace(" ", "T")}Z`;
}

/** Camada opcional de satélite (REDEMET/DECEA) ou radar meteorológico —
 * pedido do usuário (01/10/2026): mostrar imagem de satélite/radar no
 * mapa, do jeito que a maioria dos painéis de monitoramento faz. A
 * REDEMET devolve a imagem (PNG, servida direto por um host estático
 * público, sem precisar da nossa chave) e os limites geográficos dela —
 * `ImageOverlay` do Leaflet desenha a imagem exatamente nesses limites,
 * sem precisar calcular nada aqui. */
function CamadaMeteorologica({ imagem, opacidade }: { imagem: ImageryLayer | null; opacidade: number }) {
  if (!imagem || !imagem.bounds) return null;
  if (imagem.camadas?.length) {
    return (
      <Pane name="imagensMeteo" style={{ zIndex: 650, pointerEvents: "none" }}>
        {imagem.camadas.map((c) => (
          <ImageOverlay key={c.radar} url={c.url} bounds={c.bounds} opacity={opacidade} zIndex={400} />
        ))}
      </Pane>
    );
  }
  // `key` fixo (por tipo) em vez de `imagem.image_url` — chavear pela URL
  // forçava o React a desmontar e remontar o `<ImageOverlay>` do zero a
  // CADA quadro da animação (o Leaflet larga a imagem antiga e cria outra
  // do nada), o que piscava a tela e, combinado com a troca de tipo, podia
  // derrubar o layer no meio do processo (item 2/6 do pedido do usuário,
  // 02/10/2026). Mantendo a mesma instância, o react-leaflet só chama
  // `setUrl`/`setBounds` na camada já existente — troca suave, sem piscar,
  // e só remonta de verdade quando a fonte muda de fato (satélite↔radar).
  // Imagens do DSAT/CPTEC são em graus lineares de lat/lon: o ImageOverlay (esticado em Mercator) as
  // desalinharia do mapa; a CamadaGeografica reprojeta linha a linha (09/10/2026).
  if (eDsat(imagem.tipo as TipoSatelite)) {
    return (
      <Pane name="imagensMeteo" style={{ zIndex: 650, pointerEvents: "none" }}>
        <CamadaGeografica key="dsat" url={imagem.image_url} bounds={imagem.bounds as [[number, number], [number, number]]} opacity={opacidade} zIndex={400} pane="imagensMeteo" />
      </Pane>
    );
  }
  // Pane acima das estações (CircleMarker = 400, marcadores = 600): a imagem cobre as estações e a opacidade controla o quanto
  // se vê delas por baixo; `pointerEvents: none` deixa o clique passar para a estação.
  return (
    <Pane name="imagensMeteo" style={{ zIndex: 650, pointerEvents: "none" }}>
      <ImageOverlay key={imagem.tipo} url={imagem.image_url} bounds={imagem.bounds} opacity={opacidade} zIndex={400} />
    </Pane>
  );
}

/** Botão flutuante pra alternar a camada de satélite/radar. Canto inferior
 * esquerdo — os outros 3 cantos já têm controle fixo: topo esquerdo é o
 * zoom nativo do Leaflet, topo direito é o painel "Filtros" do
 * Dashboard.tsx (vem ABERTO por padrão, confirmado visualmente — colidia
 * com este seletor quando os dois tentavam ocupar o mesmo canto), e
 * inferior direito já é a `LegendaFlutuante`. Recolhido por padrão (mesmo
 * padrão de botão único que a `LegendaFlutuante` já usa) pra ocupar pouco
 * espaço quando a camada está desligada (caso mais comum). */
function SeletorCamadaMeteorologica({
  config,
  onConfigChange,
  timestamp,
  notaMosaico,
  animacao,
  onPlayPause,
  onFrame,
  atualizando,
  erro,
  onAtualizarAgora,
}: {
  config: ConfigCamada;
  onConfigChange: (c: ConfigCamada) => void;
  timestamp: string | null;
  notaMosaico?: string | null;
  animacao: AnimacaoState | null;
  onPlayPause?: (play: boolean) => void;
  onFrame?: (i: number) => void;
  atualizando: boolean;
  erro: boolean;
  onAtualizarAgora: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [tipoAbertoSatelite, setTipoAbertoSatelite] = useState(false);
  // "Gerar imagem": recorte do estado do RJ da camada escolhida (radar ou satélite), para enviar nos grupos
  const [gerandoImagem, setGerandoImagem] = useState(false);
  // O painel fica DENTRO do mapa: sem isto, rolar a lista (roda do mouse/toque) ou arrastar nela
  // movia/zoomava o mapa ao fundo. Os eventos de scroll/clique/toque param no painel.
  const painelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = painelRef.current;
    if (!el) return;
    L.DomEvent.disableScrollPropagation(el);
    L.DomEvent.disableClickPropagation(el);
  }, []);

  const opcoes: { valor: CamadaImagem; label: string }[] = [
    { valor: "nenhuma", label: "Nenhuma" },
    { valor: "satelite", label: "Satélite" },
    { valor: "radar", label: "Radar" },
  ];

  const tiposSatelite: { valor: TipoSatelite; label: string }[] = [
    { valor: "truecolor", label: "Cor verdadeira — True Color (DSAT/INPE)" },
    { valor: "dsat_realcada", label: "IR realçado (DSAT/INPE)" },
    { valor: "dsat_ch13", label: "IR canal 13 (DSAT/INPE)" },
    { valor: "dsat_ch02", label: "Visível canal 02 (DSAT/INPE)" },
    { valor: "realcada", label: "Realçada (REDEMET)" },
    { valor: "ir", label: "Infravermelho (REDEMET)" },
    { valor: "vis", label: "Visível (REDEMET)" },
  ];

  return (
    <div ref={painelRef} className="absolute bottom-3 left-3 z-[1000] max-w-[calc(100vw-1.5rem)]">
      {gerandoImagem && typeof document !== "undefined" && createPortal(
        <GerarImagemCamada inicial={{ tipo: config.tipo === "satelite" ? "satelite" : "radar", radar: config.radar === "petropolis" ? "pc" : config.radar, produto: config.radar === "petropolis" ? "maxcappi" : config.produtoRadar, satelite: config.tipoSatelite }} onClose={() => setGerandoImagem(false)} />,
        document.body,
      )}
      {aberto && (
        <div className="mb-2 w-72 max-h-[60vh] overflow-y-auto overscroll-contain rounded-md border border-gray-200 bg-white p-3 text-xs shadow-lg">
          <p className="mb-2 font-semibold text-gray-700">Camada de imagem</p>

          {/* Seleção principal: Nenhuma / Satélite / Radar */}
          <div className="flex flex-wrap items-center gap-1 mb-3">
            {opcoes.map((o) => (
              <button
                key={o.valor}
                type="button"
                onClick={() => {
                  onConfigChange({ ...config, tipo: o.valor });
                  setTipoAbertoSatelite(false);
                }}
                className={`rounded px-2 py-1 font-medium text-xs ${
                  config.tipo === o.valor ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {o.label}
              </button>
            ))}
            {config.tipo !== "nenhuma" && !(config.tipo === "radar" && config.radar === "petropolis") && ( // o gerador de imagem ainda não conhece o radar de Petrópolis
              <button type="button" onClick={() => setGerandoImagem(true)} title="Gerar a imagem desta camada, recortada no estado do RJ, para enviar" aria-label="Gerar imagem" className="ml-auto rounded p-1.5 text-emerald-600 hover:bg-emerald-50"><Send size={16} /></button>
            )}
          </div>

          {/* Dropdown de tipo para Satélite */}
          {config.tipo === "satelite" && (
            <div className="mb-3 pb-3 border-b border-gray-100">
              <button
                type="button"
                onClick={() => setTipoAbertoSatelite(!tipoAbertoSatelite)}
                className="w-full text-left px-2 py-1.5 rounded border border-gray-300 bg-gray-50 hover:bg-gray-100 font-medium text-xs text-gray-700 flex items-center justify-between"
              >
                {tiposSatelite.find((t) => t.valor === config.tipoSatelite)?.label || "Selecionar"}
                <span className={`transform transition-transform ${tipoAbertoSatelite ? "rotate-180" : ""}`}>▾</span>
              </button>
              {tipoAbertoSatelite && (
                <div className="mt-1 max-h-[9.5rem] overflow-y-auto overscroll-contain rounded border border-gray-200 bg-white shadow">
                  {tiposSatelite.map((t) => (
                    <button
                      key={t.valor}
                      type="button"
                      onClick={() => {
                        onConfigChange({ ...config, tipoSatelite: t.valor });
                        setTipoAbertoSatelite(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-xs ${
                        config.tipoSatelite === t.valor
                          ? "bg-blue-100 text-blue-700 font-medium"
                          : "text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Radar: escolhe o radar e, separado, o produto (as opções de produto dependem do radar) */}
          {config.tipo === "radar" && (
            <div className="mb-3 pb-3 border-b border-gray-100 space-y-2">
              <label className="block">
                <span className="mb-1 block font-medium text-gray-600">Radar</span>
                <select
                  value={config.radar}
                  onChange={(e) => {
                    const radar = e.target.value as RadarId;
                    const produtos = RADARES_CAT.find((r) => r.id === radar)?.produtos ?? [];
                    const produtoRadar = produtos.some((p) => p.id === config.produtoRadar) ? config.produtoRadar : (produtos[0]?.id ?? "");
                    onConfigChange({ ...config, radar, produtoRadar });
                  }}
                  className="w-full rounded border border-gray-300 bg-gray-50 px-2 py-1.5 text-xs font-medium text-gray-700"
                  aria-label="Radar"
                >
                  {RADARES_CAT.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-medium text-gray-600">Produto</span>
                <select
                  value={config.produtoRadar}
                  onChange={(e) => onConfigChange({ ...config, produtoRadar: e.target.value })}
                  className="w-full rounded border border-gray-300 bg-gray-50 px-2 py-1.5 text-xs font-medium text-gray-700"
                  aria-label="Produto do radar"
                >
                  {(RADARES_CAT.find((r) => r.id === config.radar)?.produtos ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.rotulo}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Opacidade da imagem (satélite/radar) — fica acima do player de animação (pedido 16/10/2026) */}
          {config.tipo !== "nenhuma" && (
            <div className="mb-3 pb-3 border-b border-gray-100">
              <label className="flex items-center justify-between gap-2 mb-1 font-medium text-gray-600" htmlFor="opacidade-imagem">
                <span>Opacidade da imagem</span>
                <span className="tabular-nums text-gray-500">{Math.round(config.opacidade * 100)}%</span>
              </label>
              <input
                id="opacidade-imagem"
                type="range"
                min={10}
                max={100}
                step={5}
                value={Math.round(config.opacidade * 100)}
                onChange={(e) => onConfigChange({ ...config, opacidade: Number(e.target.value) / 100 })}
                className="w-full accent-blue-600"
              />
            </div>
          )}

          {/* Animação com player play/pause + atualizar agora — botão de
              atualizar é só o ícone (mesmo tamanho do play/pause), colado
              ao lado dele, pra não aumentar a altura do painel (pedido do
              usuário, 02/10/2026). */}
          {config.tipo !== "nenhuma" && (
            <div className="mb-3 pb-3 border-b border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <span className="font-medium text-gray-600">Histórico de imagens</span>
                <button
                  type="button"
                  onClick={onAtualizarAgora}
                  disabled={atualizando}
                  title="Atualizar imagens agora"
                  className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  <span className={atualizando ? "animate-spin inline-block" : "inline-block"}>⟳</span>
                </button>
              </div>
              {animacao && animacao.frames.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onPlayPause?.(false);
                        onFrame?.(Math.max(0, animacao.frameAtual - 1));
                      }}
                      disabled={animacao.frameAtual <= 0}
                      className="px-2 py-1.5 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 text-xs flex-shrink-0"
                      title="Imagem anterior"
                      aria-label="Imagem anterior"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlayPause?.(!animacao.isPlaying)}
                      className="px-2.5 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 font-medium text-xs flex-shrink-0"
                      title={animacao.isPlaying ? "Pausar" : "Reproduzir"}
                    >
                      {animacao.isPlaying ? "⏸" : "▶"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onPlayPause?.(false);
                        onFrame?.(Math.min(animacao.frames.length - 1, animacao.frameAtual + 1));
                      }}
                      disabled={animacao.frameAtual >= animacao.frames.length - 1}
                      className="px-2 py-1.5 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 text-xs flex-shrink-0"
                      title="Próxima imagem"
                      aria-label="Próxima imagem"
                    >
                      ▶
                    </button>
                    <span className="ml-auto text-gray-600 text-xs whitespace-nowrap">
                      {animacao.frameAtual + 1}/{animacao.frames.length}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={animacao.frames.length - 1}
                    step={1}
                    value={animacao.frameAtual}
                    onChange={(e) => {
                      onPlayPause?.(false);
                      onFrame?.(Number(e.target.value));
                    }}
                    className="mt-2 w-full accent-blue-600"
                    aria-label="Escolher a imagem do histórico"
                    disabled={animacao.frames.length < 2}
                  />
                  <div className="flex justify-between text-[10px] text-gray-400">
                    <span>{formatTimestamp(isoUtcFromRedemetTimestamp(animacao.frames[0].data))}</span>
                    <span>{formatTimestamp(isoUtcFromRedemetTimestamp(animacao.frames[animacao.frames.length - 1].data))}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Info timestamp — fonte muda conforme a camada: Niterói e INEA
              têm radar próprio, o resto (satélite e demais radares) vem
              da REDEMET/DECEA. */}
          {config.tipo !== "nenhuma" && (
            <p className="text-[11px] text-gray-400">
              {timestamp
                ? `${formatTimestamp(isoUtcFromRedemetTimestamp(timestamp))} · ${
                    config.tipo === "radar" && config.radar === "petropolis"
                      ? "CEMADEN-RJ (radar de Petrópolis)"
                      : config.tipo === "radar" && config.radar === "niteroi" && config.produtoRadar === "maxdisplay"
                      ? "Niterói (Prefeitura)"
                      : config.tipo === "radar" && (config.radar.startsWith("inea-") || config.radar === "niteroi")
                        ? "INEA"
                        : config.tipo === "satelite" && eDsat(config.tipoSatelite)
                          ? "DSAT/CPTEC-INPE (GOES-19)"
                          : "REDEMET"
                  }`
                : erro
                  ? "Sem imagem disponível agora (a fonte não respondeu ou ainda não publicou). Tente atualizar."
                  : "Carregando…"}
            </p>
          )}
          {config.tipo === "radar" && (config.radar === "mosaico-sudeste" || config.radar === "petropolis") && notaMosaico && <p className="mt-1 text-[10px] leading-snug text-gray-500">{notaMosaico}</p>}
          {config.tipo === "radar" && usaProdutoIneaNaLegenda(config.radar, config.produtoRadar) && (
            <div className="mt-2">
              <p className="mb-1 text-[10px] font-medium text-gray-600">{LEGENDAS_INEA[config.produtoRadar].rotulo}</p>
              <div className="flex">
                {LEGENDAS_INEA[config.produtoRadar].cores.map((cor, i) => (
                  <div key={i} className="flex-1 text-center">
                    <div className="h-2.5" style={{ background: cor }} />
                    <span className="block text-[8px] leading-tight text-gray-500">{LEGENDAS_INEA[config.produtoRadar].valores[i]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Camada das estações — separada da camada de imagem; item 5 do
              pedido do usuário (02/10/2026): estava sem referência dentro
              do painel de imagem e sem efeito real no mapa. */}
          <div className="mt-3 pt-3 border-t border-gray-200">
            <p className="mb-2 font-semibold text-gray-700">Camada das estações</p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.mostrarEstacoes}
                onChange={(e) => onConfigChange({ ...config, mostrarEstacoes: e.target.checked })}
                className="w-3 h-3"
              />
              <span className="font-medium text-gray-600">Mostrar estações no mapa</span>
            </label>
            <label className="mt-1.5 flex items-center gap-2 cursor-pointer" title="Desmarque para esconder do mapa só as estações atrasadas (as em dia continuam)">
              <input
                type="checkbox"
                checked={config.mostrarAtrasadas}
                onChange={(e) => onConfigChange({ ...config, mostrarAtrasadas: e.target.checked })}
                disabled={!config.mostrarEstacoes}
                className="w-3 h-3"
              />
              <span className="font-medium text-gray-600">Mostrar estações atrasadas</span>
            </label>
            <label className="mt-1.5 flex items-center gap-2 cursor-pointer" title="Modo Rios e Cotas: contorno da bacia do Rio Muriaé e seus rios (SGB/CPRM)">
              <input
                type="checkbox"
                checked={config.mostrarBacias}
                onChange={(e) => onConfigChange({ ...config, mostrarBacias: e.target.checked })}
                className="w-3 h-3"
              />
              <span className="font-medium text-gray-600">Mostrar bacia e rios (Muriaé)</span>
            </label>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-md hover:bg-gray-50"
      >
        {aberto ? "Ocultar" : "Opções"}
      </button>
    </div>
  );
}

export default function MapView({
  stations,
  activeAlertEvents = [],
  redecFilter = [],
  municipalityFilter = [],
  modo = "redes",
  floodhub = [],
  hidrologicas = [],
  floodhubTodos = false,
  onFloodhubTodos,
  floodhubEventos = null,
  onModoChange,
  precipitacao = [],
  sirenes = [],
  carregandoModo = false,
  onOpenStation,
}: {
  /** Modo de visualização das bolinhas (botão "Estações", 08/10/2026). */
  modo?: ModoMapa;
  onModoChange?: (m: ModoMapa) => void;
  /** Estações com chuva acumulada (1 h/24 h, já com o valor oficial) — modos "Chuva em 1 h/24 h". */
  precipitacao?: PrecipitacaoStation[];
  /** Sirenes (tocando/não tocando) — modo "Sirenes". */
  sirenes?: SireneStation[];
  floodhub?: PostoFH[];
  hidrologicas?: HidrologicaStation[];
  floodhubTodos?: boolean;
  onFloodhubTodos?: (v: boolean) => void;
  floodhubEventos?: EventosFHResposta | null;
  carregandoModo?: boolean;
  onOpenStation?: (id: number) => void;
  stations: Station[];
  /** Sirenes tocando agora (AlertEvent sem resolved_at) — cruzado com
   * `station.id` pra destacar no mapa. Opcional: quem não passa (outras
   * telas que reusam o MapView) simplesmente não vê o destaque. */
  activeAlertEvents?: AlertEvent[];
  /** Filtros ativos (Dashboard.tsx) — só usados pra focar o mapa na
   * divisão selecionada (item 2/4 do pedido do usuário); a filtragem em
   * si das estações já acontece antes, em `stations`. */
  redecFilter?: string[];
  municipalityFilter?: string[];
}) {
  const estacoesTocandoIds = new Set(activeAlertEvents.map((e) => e.station));
  const [fichaFH, setFichaFH] = useState<PostoFH | null>(null);

  const [config, setConfig] = useState<ConfigCamada>({
    tipo: "nenhuma",
    tipoSatelite: "truecolor",
    radar: "pc",
    produtoRadar: "maxcappi",
    animacao: true, // 25/10/2026: o histórico sempre é carregado; abre na última imagem e só anima ao apertar o play
    mostrarEstacoes: true,
    mostrarAtrasadas: true,
    mostrarBacias: true,
    opacidade: 0.7,
  });
  // lembra a opacidade escolhida (por navegador); falha silenciosa se o armazenamento estiver bloqueado
  useEffect(() => {
    try {
      const v = parseFloat(localStorage.getItem("mapa-opacidade-imagem-v1") ?? "");
      if (v >= 0.1 && v <= 1) setConfig((c) => ({ ...c, opacidade: v }));
    } catch {
      /* ignora */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("mapa-opacidade-imagem-v1", String(config.opacidade));
    } catch {
      /* ignora */
    }
  }, [config.opacidade]);
  const [animacaoPlaying, setAnimacaoPlaying] = useState(false);

  const {
    imagem: imagemAtual,
    animacao,
    atualizando,
    erro: erroCamada,
    atualizarAgora,
    irParaFrame,
  } = useCamadaMeteorologica(config, animacaoPlaying);

  const [baciaMuriae, setBaciaMuriae] = useState<GeoJsonFeatureCollection | null>(null);
  const [riosMuriae, setRiosMuriae] = useState<GeoJsonFeatureCollection | null>(null);
  const [redecGeo, setRedecGeo] = useState<GeoJsonFeatureCollection | null>(null);
  const [municipioGeo, setMunicipioGeo] = useState<GeoJsonFeatureCollection | null>(null);

  useEffect(() => {
    let cancelado = false;
    fetch("/redecs.geojson")
      .then((r) => r.json())
      .then((d: GeoJsonFeatureCollection) => {
        if (!cancelado) setRedecGeo(d);
      })
      .catch(() => {});
    fetch("/rj_municipios.geojson")
      .then((r) => r.json())
      .then((d: GeoJsonFeatureCollection) => {
        if (!cancelado) setMunicipioGeo(d);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, []);

  // Contorno da bacia e rios (SGB/CPRM): só baixa quando o modo "Rios e Cotas" é aberto pela primeira vez.
  useEffect(() => {
    if ((modo !== "hidrologia" && modo !== "vazao") || baciaMuriae) return;
    let cancelado = false;
    fetch("/geo/muriae_bacia.geojson").then((r) => r.json()).then((d: GeoJsonFeatureCollection) => !cancelado && setBaciaMuriae(d)).catch(() => {});
    fetch("/geo/muriae_hidrografia.geojson").then((r) => r.json()).then((d: GeoJsonFeatureCollection) => !cancelado && setRiosMuriae(d)).catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [modo, baciaMuriae]);

  const sourcesPresentes = useMemo(
    () => Array.from(new Set(stations.map((s) => s.source))).sort(),
    [stations],
  );

  // "Mostrar estações atrasadas" desmarcado: cada camada recebe só as estações em dia (regra de getDelayStatus, por fonte).
  const { mostrarAtrasadas } = config;
  const mantem = (iso: string | null | undefined, source?: string | null) => mostrarAtrasadas || !getDelayStatus(iso ?? null, source).atrasado;
  const ultimaLeitura = (s: Station) => s.latest_readings.reduce<string | null>((m, r) => (m === null || r.timestamp > m ? r.timestamp : m), null);
  const stationsVisiveis = useMemo(() => stations.filter((s) => mantem(ultimaLeitura(s), s.source)), [stations, mostrarAtrasadas]); // eslint-disable-line react-hooks/exhaustive-deps
  const precipitacaoVisivel = useMemo(() => precipitacao?.filter((e) => mantem(e.updated_at, e.source)), [precipitacao, mostrarAtrasadas]); // eslint-disable-line react-hooks/exhaustive-deps
  const hidrologicasVisiveis = useMemo(
    () => hidrologicas?.filter((e) => mantem([e.updated_at, e.nivel_atualizado_em].filter(Boolean).sort().pop() ?? null, e.source)),
    [hidrologicas, mostrarAtrasadas], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sirenesVisiveis = useMemo(() => sirenes?.filter((s) => mostrarAtrasadas || s.status_estacao !== "inativa"), [sirenes, mostrarAtrasadas]);

  return (
    <>
    <MapContainer center={RJ_CENTER} zoom={8} className="h-full w-full" scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <CamadaMeteorologica imagem={imagemAtual} opacidade={config.opacidade} />
      {/* Mapa de calor da chuva (25/11/2026): vem ANTES das linhas de município/REDEC para elas ficarem por cima do preenchimento */}
      {modo === "calor" && <CamadaCalorChuva municipioGeo={municipioGeo} />}
      {/* Divisões administrativas (pedido do usuário, 2026-09-27): municípios
          primeiro (mais fino, fica por baixo) e REDECs por cima (mais
          grosso) — nenhuma das duas intercepta clique (`interactive:
          false`), só a estação embaixo é clicável. */}
      {municipioGeo && (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <GeoJSON key="municipios" data={municipioGeo as any} style={() => MUNICIPIO_LINE} />
      )}
      {redecGeo && (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <GeoJSON key="redecs" data={redecGeo as any} style={() => REDEC_LINE} />
      )}
      {(modo === "hidrologia" || modo === "vazao") && config.mostrarBacias && baciaMuriae && (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <GeoJSON key="bacia-muriae" data={baciaMuriae as any} style={() => ({ color: "#3388ff", weight: 2, fillColor: "#3388ff", fillOpacity: 0.08, interactive: false })} />
      )}
      {(modo === "hidrologia" || modo === "vazao") && config.mostrarBacias && riosMuriae && (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <GeoJSON key="rios-muriae" data={riosMuriae as any} style={() => ({ color: "#1d4ed8", weight: 1, fillOpacity: 0, interactive: false })} />
      )}
      <MapaFocusController
        redecGeo={redecGeo}
        municipioGeo={municipioGeo}
        redecFilter={redecFilter}
        municipalityFilter={municipalityFilter}
      />
      {config.mostrarEstacoes && modo === "sirenes" && <CamadaSirenes sirenes={sirenesVisiveis} onOpenStation={onOpenStation} />}
      {config.mostrarEstacoes && modo === "chuva1h" && <CamadaChuva janela="1h" estacoes={precipitacaoVisivel} onOpenStation={onOpenStation} />}
      {config.mostrarEstacoes && modo === "chuva24h" && <CamadaChuva janela="24h" estacoes={precipitacaoVisivel} onOpenStation={onOpenStation} />}
      {config.mostrarEstacoes && (modo === "hidrologia" || modo === "vazao") && <CamadaHidrologia grandeza={modo === "vazao" ? "vazao" : "nivel"} estacoes={hidrologicasVisiveis} onOpenStation={onOpenStation} />}
      {config.mostrarEstacoes && (modo === "temperatura" || modo === "tmax" || modo === "tmin" || modo === "umax" || modo === "umin") && (
        <CamadaClima modo={modo} estacoes={stationsVisiveis} onOpenStation={onOpenStation} />
      )}
      {config.mostrarEstacoes && modo === "vento" && <CamadaVento estacoes={stationsVisiveis} onOpenStation={onOpenStation} />}
      {modo === "floodhub" && floodhubEventos && <CamadaEventosFH eventos={floodhubEventos.no_rj as EventoFH[]} />}
      {config.mostrarEstacoes && modo === "floodhub" && <CamadaFloodHub postos={floodhub} onAbrirFicha={setFichaFH} />}
      {config.mostrarEstacoes && modo === "redes" && stationsVisiveis.map((station) => {
        const tocando = estacoesTocandoIds.has(station.id);
        const cor = SOURCE_COLORS[station.source] ?? "#6b7280";
        return (
          <CircleMarker
            key={`${station.source}-${station.id}`}
            center={[station.latitude, station.longitude]}
            radius={tocando ? 12 : 7}
            pathOptions={{
              color: tocando ? "#dc2626" : cor,
              fillColor: tocando ? "#dc2626" : cor,
              fillOpacity: tocando ? 0.9 : 0.85,
              weight: tocando ? 3 : 2,
              className: tocando ? "sirene-tocando" : undefined,
            }}
          >
            <Popup>
              <div className="space-y-1 text-sm">
                {tocando && (
                  <p className="rounded bg-red-600 px-2 py-1 text-center font-bold text-white">
                    🔊 SIRENE TOCANDO AGORA
                  </p>
                )}
                <p className="font-semibold">{station.name}</p>
                <p className="text-gray-600">
                  {station.municipality || "Município não informado"} ·{" "}
                  {STATION_TYPE_LABELS[station.station_type] ?? station.station_type}
                </p>
                <p className="text-xs uppercase tracking-wide text-gray-400">
                  Fonte: {SOURCE_LABELS[station.source] ?? station.source} · código {station.external_id}
                </p>
                {station.latest_readings.length > 0 ? (
                  <ul className="mt-2 space-y-0.5">
                    {station.latest_readings.map((r) => (
                      <li key={r.reading_type}>
                        <span className="font-medium">
                          {READING_TYPE_LABELS[r.reading_type] ?? r.reading_type}:
                        </span>{" "}
                        {formatReadingValue(r.reading_type, r.value)}{" "}
                        <span className="text-gray-400">({formatTimestamp(r.timestamp)})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-gray-400">Sem leituras recentes.</p>
                )}
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
      {modo !== "calor" && <LegendaFlutuante sourcesPresentes={sourcesPresentes} modo={modo} legendaRadar={config.tipo === "radar" && usaProdutoIneaNaLegenda(config.radar, config.produtoRadar) ? LEGENDAS_INEA[config.produtoRadar] : null} />}
      {onModoChange && (
        <SeletorModoMapa
          modo={modo}
          onModoChange={onModoChange}
          carregando={carregandoModo}
          contagem={carregandoModo || modo === "calor" ? null : contagemModo(modo, { estacoes: stations, precipitacao, sirenes, floodhub, hidrologicas })}
          floodhubTodos={floodhubTodos}
          onFloodhubTodos={onFloodhubTodos}
          eventosTexto={textoEventos(floodhubEventos)}
        />
      )}
      <PainelModeloMapa />
      <SeletorCamadaMeteorologica
        config={config}
        onConfigChange={setConfig}
        timestamp={imagemAtual?.timestamp ?? null}
        notaMosaico={imagemAtual?.nota ?? null}
        animacao={config.animacao ? animacao : null}
        onPlayPause={setAnimacaoPlaying}
        onFrame={irParaFrame}
        atualizando={atualizando}
        erro={erroCamada}
        onAtualizarAgora={atualizarAgora}
      />
    </MapContainer>
      {fichaFH && <FloodHubFicha posto={fichaFH} onClose={() => setFichaFH(null)} onOpenStation={onOpenStation} />}
    </>
  );
}
