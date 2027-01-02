// Raios no Mapa (30/12/2026): quatro fontes à escolha, como no radar e no satélite. INPE, NOAA e RINDAT são lidas direto pelo navegador (as três liberam a
// leitura e assim não ocupam o nosso servidor); a REDEMET passa pelo servidor, porque exige a chave. Detalhes em docs/raios.md.
import { getJson } from "@/lib/api";
import { computeBBox, GeoJsonFeatureCollection } from "@/lib/geo";

type Bounds = [[number, number], [number, number]];
export type FonteRaios = "rindat" | "inpe" | "noaa" | "redemet";
export type QuadroRaios = { data: string; path: string; pontos?: [number, number][]; nota?: string };
export type RespostaRaios = { tipo: string; frames: QuadroRaios[]; bounds: Bounds; total_frames: number };

export const FONTES_RAIOS: { id: FonteRaios; nome: string; rotulo: string; credito: string; explica: string; geraImagem: boolean }[] = [
  { id: "rindat", nome: "RINDAT", rotulo: "RINDAT — rede de solo (última hora, a cada 15 min)", credito: "RINDAT (CEMIG, FURNAS, INPE e SIMEPAR)", explica: "Raios que atingiram o solo na última hora. A cor mostra há quanto tempo. A barra separa a hora em 4 faixas de 15 min.", geraImagem: false },
  { id: "inpe", nome: "GOES-19 (INPE)", rotulo: "INPE — satélite GOES-19 (a cada 5 min)", credito: "CPTEC/INPE (GOES-19, sensor GLM)", explica: "Raios vistos do espaço, no solo e dentro da nuvem. Posição aproximada, de 8 a 14 km.", geraImagem: true },
  { id: "noaa", nome: "NOAA", rotulo: "NOAA — rede de solo mundial (a cada 15 min)", credito: "NOAA nowCOAST (rede GLD360)", explica: "Densidade de raios em quadros de 8 km. Não usar em plano de segurança contra raios (aviso da NOAA).", geraImagem: true },
  { id: "redemet", nome: "REDEMET", rotulo: "REDEMET — núcleos de tempestade (STSC)", credito: "REDEMET/DECEA (STSC)", explica: "Núcleos de tempestade achados por radar, por raios ou pelos dois. Não é a posição de cada raio.", geraImagem: false },
];

export const LEGENDAS_RAIOS: Record<FonteRaios, { rotulo: string; valores: string[]; cores: string[] } | null> = {
  rindat: { rotulo: "Tempo do raio (minutos)", valores: ["0 a 15", "15 a 30", "30 a 45", "45 a 60"], cores: ["#ff0000", "#e1e100", "#008000", "#00e5e5"] },
  inpe: { rotulo: "Raios (quantidade)", valores: ["menos", "", "", "", "mais"], cores: ["#4b0fa8", "#d01050", "#ff4a00", "#ffc800", "#ffffb0"] },
  noaa: { rotulo: "Raios (quantidade)", valores: ["menos", "", "", "", "mais"], cores: ["#ffff66", "#ffb400", "#ff6400", "#e00000", "#a000a0"] },
  redemet: null,
};

const dois = (n: number) => String(n).padStart(2, "0");
/** Date -> "AAAA-MM-DD HH:MM:SS" em UTC, o formato dos quadros de radar e satélite. */
const textoUtc = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const espera = (ms: number) => AbortSignal.timeout(ms);

// ---------------------------------------------------------------- INPE (imagem do GLM a cada 5 min, JPG de 0,02°, fundo preto)
const INPE_BASE = "https://ftp.cptec.inpe.br/goes/goes19/broadcast/glm";
const INPE_PASSO = 0.02, INPE_OESTE = -95.46, INPE_NORTE = 24.46; // borda da imagem (o .jgw dá o centro do primeiro pixel)
/** Recorte usado no mapa (Sudeste e arredores): a imagem inteira cobre a América do Sul e pesaria na memória do celular. */
const INPE_RECORTE = { oeste: -56, leste: -34, sul: -32, norte: -13 };
export const INPE_BOUNDS: Bounds = [[INPE_RECORTE.sul, INPE_RECORTE.oeste], [INPE_RECORTE.norte, INPE_RECORTE.leste]];
const INPE_QUADROS = 12; // 1 h
const INPE_PROCURA = 18; // horários testados: a imagem sai de 2 a 9 min depois

async function buscarInpe(): Promise<RespostaRaios> {
  const base = Math.floor(Date.now() / 300_000) * 300_000;
  const horarios = Array.from({ length: INPE_PROCURA }, (_, i) => new Date(base - i * 300_000));
  const achados = await Promise.all(horarios.map(async (d) => {
    const nome = `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}`;
    const url = `${INPE_BASE}/GLM_${nome}.jpg`;
    const ok = await fetch(url, { method: "HEAD", signal: espera(15_000) }).then((r) => r.ok).catch(() => false);
    return ok ? { data: textoUtc(d), path: url } : null;
  }));
  const frames = achados.filter((f) => f !== null).slice(0, INPE_QUADROS).reverse();
  return { tipo: "raios-inpe", frames, bounds: INPE_BOUNDS, total_frames: frames.length };
}

const prontas = new Map<string, Promise<string>>();
/** Baixa a imagem do INPE, recorta o Sudeste e troca o fundo preto por transparente. Devolve um PNG (data URL), guardado para a animação. */
export function prepararInpe(url: string): Promise<string> {
  const guardada = prontas.get(url);
  if (guardada) return guardada;
  const nova = new Promise<string>((ok, falha) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => falha(new Error("Não foi possível baixar a imagem do INPE."));
    img.onload = () => {
      const r = INPE_RECORTE;
      const L = Math.round((r.leste - r.oeste) / INPE_PASSO), A = Math.round((r.norte - r.sul) / INPE_PASSO);
      const c = document.createElement("canvas");
      c.width = L; c.height = A;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(img, Math.round((r.oeste - INPE_OESTE) / INPE_PASSO), Math.round((INPE_NORTE - r.norte) / INPE_PASSO), L, A, 0, 0, L, A);
      const px = g.getImageData(0, 0, L, A);
      for (let i = 0; i < px.data.length; i += 4) {
        // o JPG suja o preto com tons quase pretos: abaixo de 25 é fundo, e a borda da mancha fica suave
        px.data[i + 3] = Math.max(0, Math.min(255, (Math.max(px.data[i], px.data[i + 1], px.data[i + 2]) - 25) * 4));
      }
      g.putImageData(px, 0, 0);
      ok(c.toDataURL("image/png"));
    };
    img.src = url;
  });
  nova.catch(() => prontas.delete(url));
  if (prontas.size >= 24) prontas.delete(prontas.keys().next().value as string);
  prontas.set(url, nova);
  return nova;
}

// ---------------------------------------------------------------- NOAA nowCOAST (WMS, densidade de raios em 15 min)
const NOAA_BASE = "https://nowcoast.noaa.gov/geoserver/observations/lightning_detection/ows";
const NOAA_CAMADA = "ldn_lightning_strike_density";
export const NOAA_BOUNDS: Bounds = [[-25, -50], [-18, -38]]; // o produto acaba em 25°S
const NOAA_QUADROS = 12; // 3 h

function urlNoaa(iso: string): string {
  const R = 6378137, x = (lon: number) => (R * lon * Math.PI) / 180, y = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const [[sul, oeste], [norte, leste]] = NOAA_BOUNDS;
  const bbox = [x(oeste), y(sul), x(leste), y(norte)];
  const largura = 1200, altura = Math.round((largura * (bbox[3] - bbox[1])) / (bbox[2] - bbox[0]));
  return `${NOAA_BASE}?${new URLSearchParams({ service: "WMS", version: "1.1.1", request: "GetMap", layers: NOAA_CAMADA, styles: "", srs: "EPSG:3857", bbox: bbox.join(","), width: String(largura), height: String(altura), format: "image/png", transparent: "true", time: iso })}`;
}

async function buscarNoaa(): Promise<RespostaRaios> {
  const r = await fetch(`${NOAA_BASE}?service=WMS&version=1.3.0&request=GetCapabilities`, { signal: espera(25_000) });
  if (!r.ok) throw new Error("A NOAA não respondeu.");
  const xml = new DOMParser().parseFromString(await r.text(), "text/xml");
  const dim = Array.from(xml.getElementsByTagName("Dimension")).find((d) => d.getAttribute("name") === "time");
  const horarios = (dim?.textContent ?? "").split(",").map((t) => t.trim()).filter((t) => !Number.isNaN(Date.parse(t))).slice(-NOAA_QUADROS);
  const frames = horarios.map((t) => ({ data: textoUtc(new Date(t)), path: urlNoaa(t) }));
  return { tipo: "raios-noaa", frames, bounds: NOAA_BOUNDS, total_frames: frames.length };
}

// ---------------------------------------------------------------- RINDAT (blocos do mapa público, uma camada por faixa de 15 min)
const RINDAT_BASE = "https://rindat.com.br";
/** Da faixa mais antiga para a mais nova: a mais nova fica por cima. */
export const RINDAT_FAIXAS = ["raios0060", "raios0045", "raios0030", "raios0015"];
export const urlRindat = (faixa: string, versao: string) => `${RINDAT_BASE}/tms/1.0.0/${faixa}/{z}/{x}/{y}.png?t=${encodeURIComponent(versao)}`;

async function buscarRindat(): Promise<RespostaRaios> {
  const texto = await fetch(`${RINDAT_BASE}/riak/rindat/dataatualizacao/`, { cache: "no-store", signal: espera(20_000) }).then((r) => (r.ok ? r.text() : ""));
  const m = texto.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2})h(\d{2})/); // "30/12/2026 22h00min", hora de Brasília
  if (!m) throw new Error("A RINDAT não informou o horário do mapa.");
  const data = textoUtc(new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-03:00`));
  // A fonte só publica a última hora, em 4 faixas: um quadro por faixa, da mais antiga à mais nova, e por fim a hora toda. O `path` leva a versão dos
  // blocos e as faixas a desenhar.
  const fim = Date.parse(`${data.replace(" ", "T")}Z`);
  const frames = RINDAT_FAIXAS.map((faixa, i) => {
    const ate = (RINDAT_FAIXAS.length - 1 - i) * 15;
    return { data: textoUtc(new Date(fim - ate * 60_000)), path: `${data}|${faixa}`, nota: ate ? `Só os raios de ${ate} a ${ate + 15} min antes da última leitura.` : "Só os raios dos últimos 15 min." };
  });
  frames.push({ data, path: `${data}|${RINDAT_FAIXAS.join(",")}`, nota: "Todos os raios da última hora." });
  return { tipo: "raios-rindat", frames, bounds: [[-26, -49], [-18, -38]], total_frames: frames.length };
}

const PERTO_KM = 20;
const contagem = (n: number) => (n ? `${n} núcleo${n > 1 ? "s" : ""} de tempestade no estado do Rio ou a até ${PERTO_KM} km dele neste horário.` : `Nenhum núcleo de tempestade no estado do Rio nem a até ${PERTO_KM} km dele neste horário.`);

let estado: Promise<(lat: number, lon: number) => boolean> | null = null;
function pertoDoEstado() {
  estado ??= fetch("/rj_municipios.geojson")
    .then((r) => {
      if (!r.ok) throw new Error("sem o contorno do estado");
      return r.json();
    })
    .then(testeDeProximidade);
  estado.catch(() => (estado = null));
  return estado;
}

/** Ponto dentro de algum município, ou a até `PERTO_KM` de uma divisa ou da costa. */
export function testeDeProximidade(fc: GeoJsonFeatureCollection) {
  const aneis = fc.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates as number[][][]] : (f.geometry.coordinates as number[][][][]))).map((poligono) => poligono[0]);
  const caixa = computeBBox(fc), folga = PERTO_KM / 100;
  const KM_LAT = 111.2, kmLon = KM_LAT * Math.cos((22 * Math.PI) / 180);
  return (lat: number, lon: number) => {
    if (lat < caixa.minLat - folga || lat > caixa.maxLat + folga || lon < caixa.minLon - folga || lon > caixa.maxLon + folga) return false;
    return aneis.some((anel) => {
      let dentro = false;
      for (let i = 1; i < anel.length; i++) {
        const ax = (anel[i - 1][0] - lon) * kmLon, ay = (anel[i - 1][1] - lat) * KM_LAT;
        const bx = (anel[i][0] - lon) * kmLon, by = (anel[i][1] - lat) * KM_LAT;
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(ax + t * dx, ay + t * dy) <= PERTO_KM) return true;
        if (ay > 0 !== by > 0 && ax - (ay * dx) / dy > 0) dentro = !dentro;
      }
      return dentro;
    });
  };
}

async function buscarRedemet(): Promise<RespostaRaios> {
  const j = await getJson<{ frames: { data: string; pontos: [number, number][] }[]; bounds: Bounds }>("/imagery/raios-redemet/");
  // o mapa desenha todos os núcleos do recorte, mas a contagem é só a do estado e bem perto dele
  const perto = await pertoDoEstado().catch(() => null);
  const frames = j.frames.map((f) => ({ ...f, path: f.data, nota: perto ? contagem(f.pontos.filter(([la, lo]) => perto(la, lo)).length) : undefined }));
  return { tipo: "raios-redemet", frames, bounds: j.bounds, total_frames: frames.length };
}

export function buscarRaios(fonte: FonteRaios): Promise<RespostaRaios> {
  return { inpe: buscarInpe, noaa: buscarNoaa, rindat: buscarRindat, redemet: buscarRedemet }[fonte]();
}
