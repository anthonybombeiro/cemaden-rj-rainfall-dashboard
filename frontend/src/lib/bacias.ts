/** Bacias e rios (22/12/2026): camadas em /geo e as contas feitas no navegador.
 *
 * Fontes (geradas uma vez e guardadas em frontend/public/geo/):
 * - rh-inea.geojson: Regiões Hidrográficas do RJ (INEA, 2024, WFS do INDE).
 * - bacias-rj-inea.geojson: bacias do RJ (INEA, 1:50 mil), agrupadas pelo nome.
 * - otto4.geojson / otto6.geojson: ottobacias níveis 4 e 6 da Base Hidrográfica Ottocodificada da ANA (BHO 6, v6.2.4),
 *   recortadas para o Sudeste em volta do RJ (inclui MG, SP e ES a montante).
 * - rios-principais.geojson: cursos d'água da BHO 6 com área de drenagem a partir de 200 km², com o nome dos trechos.
 *
 * A área a montante de uma estação usa a regra da codificação de Otto Pfafstetter: a bacia B está a montante da bacia A
 * quando, a partir do primeiro dígito em que diferem, o dígito de B é maior e todos os dígitos restantes de A são ímpares
 * (A está no curso principal naqueles níveis). O resultado é aproximado ao tamanho da ottobacia nível 6 onde fica a estação. */

export type Geometria =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] }
  | { type: "LineString"; coordinates: number[][] }
  | { type: "MultiLineString"; coordinates: number[][][] };
export type GeoFeature = { type: "Feature"; properties: Record<string, string | number | null>; geometry: Geometria };
export type GeoColecao = { type: "FeatureCollection"; features: GeoFeature[] };

const cache = new Map<string, Promise<GeoColecao>>();
export function carregarGeo(nome: string): Promise<GeoColecao> {
  let p = cache.get(nome);
  if (!p) {
    p = fetch(`/geo/${nome}`).then((r) => {
      if (!r.ok) throw new Error(`${nome}: ${r.status}`);
      return r.json() as Promise<GeoColecao>;
    });
    p.catch(() => cache.delete(nome));
    cache.set(nome, p);
  }
  return p;
}

type Caixa = [number, number, number, number];
export type Indexada = { f: GeoFeature; bb: Caixa };

function poligonos(g: Geometria): number[][][][] {
  return g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
}

function caixa(g: Geometria): Caixa {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of poligonos(g)) for (const [x, y] of p[0]) {
    if (x < a) a = x;
    if (y < b) b = y;
    if (x > c) c = x;
    if (y > d) d = y;
  }
  return [a, b, c, d];
}

export function indexar(fc: GeoColecao): Indexada[] {
  return fc.features.map((f) => ({ f, bb: caixa(f.geometry) }));
}

function noAnel(x: number, y: number, anel: number[][]): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i];
    const [xj, yj] = anel[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

export function contem(g: Geometria, lon: number, lat: number): boolean {
  for (const p of poligonos(g)) {
    if (!noAnel(lon, lat, p[0])) continue;
    if (p.slice(1).some((buraco) => noAnel(lon, lat, buraco))) continue;
    return true;
  }
  return false;
}

export function ondeFica(idx: Indexada[], lon: number, lat: number): Indexada | null {
  for (const o of idx) {
    const [a, b, c, d] = o.bb;
    if (lon < a || lon > c || lat < b || lat > d) continue;
    if (contem(o.f.geometry, lon, lat)) return o;
  }
  return null;
}

export function dentroDeAlguma(lista: Indexada[], lon: number, lat: number): boolean {
  return ondeFica(lista, lon, lat) != null;
}

/** true quando a ottobacia `b` está a montante da ottobacia `a` (ou é a própria). */
export function estaAMontante(b: string, a: string): boolean {
  if (b === a) return true;
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  // B é prefixo de A: a ottobacia B contém A (A é de um nível mais fino) — entra inteira, como aproximação.
  if (i === n) return b.length <= a.length;
  if (b[i] <= a[i]) return false;
  for (let k = i; k < a.length; k++) if (Number(a[k]) % 2 === 0) return false;
  return true;
}

export function areaMontante(otto6: Indexada[], codigo: string): Indexada[] {
  return otto6.filter((o) => estaAMontante(String(o.f.properties.c), codigo));
}

/** Área aproximada (km²) de polígonos em graus, corrigindo a longitude pela latitude. */
export function areaKm2(lista: Indexada[]): number {
  let t = 0;
  for (const o of lista)
    for (const p of poligonos(o.f.geometry)) {
      p.forEach((anel, k) => {
        let s = 0;
        let latm = 0;
        for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
          s += anel[j][0] * anel[i][1] - anel[i][0] * anel[j][1];
          latm += anel[i][1];
        }
        const a = (Math.abs(s) / 2) * 111.32 * 111.32 * Math.cos(((latm / anel.length) * Math.PI) / 180);
        t += k === 0 ? a : -a;
      });
    }
  return t;
}

/** Ligação de cada estação hidrológica ao trecho de drenagem da BHO 6 (gerada offline em 22/12/2026):
 * [código Otto do trecho (cobacia), área a montante (km², da ANA), nome do rio na ANA, distância da estação ao trecho (m)]. */
export type LigacaoOtto = [string, number, string, number];
let ligacoes: Promise<Record<string, LigacaoOtto>> | null = null;
export function carregarLigacoes(): Promise<Record<string, LigacaoOtto>> {
  if (!ligacoes) {
    ligacoes = fetch("/geo/estacoes-otto.json").then((r) => (r.ok ? (r.json() as Promise<Record<string, LigacaoOtto>>) : {}));
    ligacoes.catch(() => (ligacoes = null));
  }
  return ligacoes;
}

export type Montante = { codigo: string; area: number; montante: Indexada[]; aproximado: boolean; rioAna: string | null; distanciaM: number | null };
/** Área a montante da estação: pelo trecho da ANA ligado a ela (área oficial da ANA) ou, se não houver ligação,
 * pela ottobacia nível 6 onde o ponto cai (área somada, aproximada). */
export function montanteDaEstacao(otto6: Indexada[], lig: LigacaoOtto | undefined, lon: number, lat: number): Montante | null {
  if (lig) {
    return { codigo: lig[0], area: lig[1], montante: otto6.filter((o) => estaAMontante(String(o.f.properties.c), lig[0])), aproximado: lig[3] > 1000, rioAna: lig[2] || null, distanciaM: lig[3] };
  }
  const o = ondeFica(otto6, lon, lat);
  if (!o) return null;
  const codigo = String(o.f.properties.c);
  const m = areaMontante(otto6, codigo);
  return { codigo, area: areaKm2(m), montante: m, aproximado: true, rioAna: null, distanciaM: null };
}

export type MediaChuva = { media: number | null; maximo: number | null; n: number };
export function mediaDe(valores: (number | null | undefined)[]): MediaChuva {
  const v = valores.filter((x): x is number => x != null && Number.isFinite(x));
  if (v.length === 0) return { media: null, maximo: null, n: 0 };
  return { media: v.reduce((a, b) => a + b, 0) / v.length, maximo: Math.max(...v), n: v.length };
}

/** Nomes das Regiões Hidrográficas com acento (o serviço do INEA traz sem). */
export const NOME_RH: Record<string, string> = {
  "RH I": "Baía da Ilha Grande",
  "RH II": "Guandu",
  "RH III": "Médio Paraíba do Sul",
  "RH IV": "Piabanha",
  "RH V": "Baía de Guanabara",
  "RH VI": "Lagos São João",
  "RH VII": "Rio Dois Rios",
  "RH VIII": "Macaé e das Ostras",
  "RH IX": "Baixo Paraíba do Sul e Itabapoana",
};

/** Bacia (INEA, dentro do RJ) ou ottobacia nível 4 (ANA, fora do RJ) onde fica o ponto. */
export function baciaDoPonto(baciasRj: Indexada[], otto4: Indexada[], lon: number, lat: number): string | null {
  const rj = ondeFica(baciasRj, lon, lat);
  if (rj) return String(rj.f.properties.nome);
  const o = ondeFica(otto4, lon, lat);
  return o?.f.properties.nome ? String(o.f.properties.nome) : null;
}
