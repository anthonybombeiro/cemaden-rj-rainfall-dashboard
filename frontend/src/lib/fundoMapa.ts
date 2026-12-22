/** Mapas de fundo da aba Mapa (pedido do usuário, 21/12/2026). A escolha vale para todos os mapas que usam `CamadaFundo`
 * e fica guardada no navegador.
 *
 * Fontes e termos (conferidos em 21/12/2026):
 * - OpenStreetMap: dados ODbL, crédito obrigatório; servidor de blocos com política de uso justo.
 * - Esri (cinza, escuro, topográfico, satélite): serviços públicos do ArcGIS Online; uso sujeito aos termos da Esri,
 *   crédito obrigatório à Esri e aos fornecedores de dados.
 * - OpenTopoMap: CC-BY-SA, crédito obrigatório; servidor de voluntários (uso leve).
 * - EOX Sentinel-2 cloudless 2024: CC BY-NC-SA 4.0 (uso não comercial), crédito obrigatório e sempre visível.
 * - CARTO (Positron/Dark Matter) ficou de fora: desde 2026 o servidor exige chave de API. */

export type FundoId = "osm" | "cinza" | "escuro" | "topo" | "relevo" | "satelite" | "sentinel";

export type CamadaTiles = { url: string; atribuicao: string; maxNativeZoom?: number; maxZoom?: number };

export type FundoMapa = {
  id: FundoId;
  rotulo: string;
  descricao: string;
  base: CamadaTiles;
  /** Camada de nomes e limites por cima (fundos sem rótulos). */
  rotulos?: CamadaTiles;
  /** Fundo escuro: linhas e textos claros ficam melhores. */
  escuro?: boolean;
};

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const ATRIB_OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ATRIB_ESRI_CANVAS = "Blocos &copy; Esri — Esri, HERE, Garmin, &copy; OpenStreetMap";
const ROTULOS_ESRI: CamadaTiles = {
  url: `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`,
  atribuicao: "Nomes &copy; Esri",
};

export const FUNDOS_MAPA: FundoMapa[] = [
  { id: "osm", rotulo: "Padrão", descricao: "OpenStreetMap: ruas, cidades e rios", base: { url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", atribuicao: ATRIB_OSM, maxZoom: 19 } },
  {
    id: "cinza",
    rotulo: "Cinza claro",
    descricao: "Fundo neutro: destaca as cores das estações",
    base: { url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, atribuicao: ATRIB_ESRI_CANVAS, maxNativeZoom: 16 },
    rotulos: { url: `${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, atribuicao: "", maxNativeZoom: 16 },
  },
  {
    id: "escuro",
    rotulo: "Escuro",
    descricao: "Bom para ver o radar e o satélite",
    base: { url: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, atribuicao: ATRIB_ESRI_CANVAS, maxNativeZoom: 16 },
    rotulos: { url: `${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, atribuicao: "", maxNativeZoom: 16 },
    escuro: true,
  },
  {
    id: "topo",
    rotulo: "Topográfico",
    descricao: "Esri: relevo sombreado, estradas e nomes",
    base: { url: `${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, atribuicao: "Blocos &copy; Esri — Esri, HERE, Garmin, USGS, NGA, &copy; OpenStreetMap" },
  },
  {
    id: "relevo",
    rotulo: "Relevo (curvas de nível)",
    descricao: "OpenTopoMap: curvas de nível e altitude; carrega mais devagar",
    base: {
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      atribuicao: `${ATRIB_OSM}, SRTM · estilo &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
      maxNativeZoom: 17,
    },
  },
  {
    id: "satelite",
    rotulo: "Satélite",
    descricao: "Esri World Imagery: imagem detalhada, com nomes",
    base: { url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, atribuicao: "Imagem &copy; Esri — Esri, Maxar, Earthstar Geographics e comunidade de usuários GIS" },
    rotulos: ROTULOS_ESRI,
    escuro: true,
  },
  {
    id: "sentinel",
    rotulo: "Satélite aberto (Sentinel-2)",
    descricao: "EOX, licença aberta não comercial; 10 m de resolução (menos detalhe)",
    base: {
      url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg",
      atribuicao:
        '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024) · CC BY-NC-SA 4.0',
      maxNativeZoom: 15,
    },
    escuro: true,
  },
];

const CHAVE = "mapa-fundo-v1";
const EVENTO = "mapa-fundo-mudou";

export function fundoSalvo(): FundoId {
  try {
    const v = localStorage.getItem(CHAVE) as FundoId | null;
    if (v && FUNDOS_MAPA.some((f) => f.id === v)) return v;
  } catch {
    /* armazenamento bloqueado */
  }
  return "osm";
}

export function salvarFundo(id: FundoId) {
  try {
    localStorage.setItem(CHAVE, id);
  } catch {
    /* ignora */
  }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: id }));
}

export function assinarFundo(cb: () => void): () => void {
  window.addEventListener(EVENTO, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENTO, cb);
    window.removeEventListener("storage", cb);
  };
}

export const fundoPorId = (id: FundoId) => FUNDOS_MAPA.find((f) => f.id === id) ?? FUNDOS_MAPA[0];
