"use client";

import type { Layer, LeafletMouseEvent, Path } from "leaflet";
import "leaflet/dist/leaflet.css";
import { Info, Map as IconeMapa, Palette, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer } from "react-leaflet";

import BarraLegenda, { ItemLegenda, ItensLegenda } from "@/components/mapa/BarraLegenda";
import CamadaFundo, { SeletorFundo } from "@/components/mapa/CamadaFundo";
import ColunaControles, { BotaoColuna, PainelColuna } from "@/components/mapa/ColunaControles";
import EtiquetaFonte from "@/components/mapa/EtiquetaFonte";
import FichaContato from "@/components/mapa/FichaContato";
import FichaLayout, { AjusteMapaFicha, fichaDoEndereco } from "@/components/mapa/FichaLayout";
import { normalizeMunicipioName } from "@/lib/api";
import { conferencia, CONFERENCIA, Conferencia, CORES_REDEC, fetchContatos, ListaContatos, MunicipioContato } from "@/lib/contatos";
import type { GeoJsonFeatureCollection } from "@/lib/geo";
import { useMedia } from "@/lib/useMedia";

const RJ: [[number, number], [number, number]] = [[-23.37, -44.9], [-20.76, -40.95]];
const SEM_DADO = "#cbd5e1";
const AUTONOMO = "#1d4ed8";
const NAO_AUTONOMO = "#93c5fd";
type Modo = "redec" | "autonomo_sms" | "autonomo_dca" | "conferencia";
const MODOS: { id: Modo; rotulo: string; descricao: string }[] = [
  { id: "redec", rotulo: "Regionais (REDEC)", descricao: "Uma cor por regional" },
  { id: "autonomo_sms", rotulo: "Autonomia no SMS", descricao: "Quem envia o próprio SMS pela Idap" },
  { id: "autonomo_dca", rotulo: "Autonomia no Cell Broadcast", descricao: "Quem envia o próprio alerta (Defesa Civil Alerta)" },
  { id: "conferencia", rotulo: "Conferência dos contatos", descricao: "Quem está em dia com a revisão de 3 em 3 meses" },
];

/** Mapa → Contatos (28/12/2026): mesmo mapa com zoom, coluna de botões e ficha lateral das outras abas, no lugar do desenho parado. */
export default function MapaContatos() {
  const [geo, setGeo] = useState<GeoJsonFeatureCollection | null>(null);
  const [lista, setLista] = useState<ListaContatos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>("redec");
  const [painel, setPainel] = useState<PainelColuna>(null);
  const [busca, setBusca] = useState("");
  // undefined = nada escolhido ainda: vale o município do endereço (?ficha=contato:Magé), se houver
  const [escolhido, setEscolhido] = useState<string | null | undefined>(undefined);
  const [doEndereco] = useState(() => { const f = fichaDoEndereco(); return f?.startsWith("contato:") ? f.slice(8) : null; });
  const celular = useMedia("(max-width: 767px)");

  useEffect(() => {
    let vivo = true;
    fetch("/rj_municipios.geojson").then((r) => r.json()).then((g) => vivo && setGeo(g)).catch(() => vivo && setErro("Não foi possível carregar o mapa dos municípios."));
    fetchContatos().then((l) => vivo && setLista(l), (e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar os contatos."));
    return () => { vivo = false; };
  }, []);

  const porNome = useMemo(() => new Map(lista?.municipios.map((m) => [normalizeMunicipioName(m.municipio), m])), [lista]);
  /** Centro do contorno de cada município, para a ficha manter o escolhido à vista. */
  const centros = useMemo(() => {
    const out = new Map<string, [number, number]>();
    for (const f of geo?.features ?? []) {
      const pontos = (f.geometry.coordinates as unknown as number[][][][]).flat(f.geometry.type === "Polygon" ? 1 : 2) as unknown as [number, number][];
      const [xs, ys] = [pontos.map((p) => p[0]), pontos.map((p) => p[1])];
      out.set(f.properties.nomeNormalizado, [(Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...xs) + Math.max(...xs)) / 2]);
    }
    return out;
  }, [geo]);

  const nome = escolhido === undefined ? doEndereco : escolhido;
  const sel = nome ? porNome.get(normalizeMunicipioName(nome)) ?? null : null;
  const chaveSel = sel ? normalizeMunicipioName(sel.municipio) : null;
  const redecSel = sel && lista?.redecs.find((r) => r.redec === sel.redec);
  const abrir = (m: MunicipioContato) => { setEscolhido(m.municipio); setPainel(null); setBusca(""); };
  // o Leaflet guarda a função do primeiro desenho: o ref leva sempre à mais nova
  const clicar = useRef<(chave: string) => void>(() => {});
  const selRef = useRef(chaveSel);
  const camadas = useRef(new Map<string, Path>());
  useEffect(() => {
    selRef.current = chaveSel;
    if (chaveSel) camadas.current.get(chaveSel)?.bringToFront(); // senão os vizinhos cobrem o contorno do escolhido
  }, [chaveSel]);
  useEffect(() => { clicar.current = (chave) => { const m = porNome.get(chave); if (m) abrir(m); }; });

  const prazo = lista?.prazo_dias ?? 90;
  const cor = (m: MunicipioContato | undefined) => !m ? SEM_DADO : modo === "redec" ? CORES_REDEC[m.redec] : modo === "conferencia" ? CONFERENCIA[conferencia(m, prazo)].cor : m[modo] ? AUTONOMO : NAO_AUTONOMO;
  const municipios = lista?.municipios ?? [];
  const atual = MODOS.find((m) => m.id === modo)!;
  const legenda: ItemLegenda[] = (
    modo === "redec" ? (lista?.redecs ?? []).map((r) => ({ cor: CORES_REDEC[r.redec], rotulo: `${r.redec} ${r.nome}`, n: municipios.filter((m) => m.redec === r.redec).length }))
    : modo === "conferencia" ? (Object.keys(CONFERENCIA) as Conferencia[]).map((k) => ({ ...CONFERENCIA[k], n: municipios.filter((m) => conferencia(m, prazo) === k).length }))
    : [{ cor: AUTONOMO, rotulo: "Autônomo", n: municipios.filter((m) => m[modo]).length }, { cor: NAO_AUTONOMO, rotulo: "Não autônomo", n: municipios.filter((m) => !m[modo]).length }]
  ).map((i) => ({ ...i, forma: "quadrado" as const }));

  const termo = normalizeMunicipioName(busca.trim());
  const achados = termo ? municipios.filter((m) => normalizeMunicipioName(m.municipio).includes(termo)) : municipios;
  const botoes: BotaoColuna[] = [
    {
      id: "buscar", rotulo: "Buscar município", titulo: "Buscar município", icone: <Search size={18} />,
      conteudo: (
        <div className="space-y-2">
          <input type="search" autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Digite o nome…" aria-label="Nome do município" className="w-full rounded border border-gray-300 px-2 py-2 text-base text-gray-900 sm:text-sm" />
          <ul>
            {achados.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => abrir(m)} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-gray-800 hover:bg-gray-50">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CORES_REDEC[m.redec] }} />
                  {m.municipio}
                </button>
              </li>
            ))}
            {!achados.length && <li className="px-2 py-1 text-gray-500">Nenhum município com esse nome.</li>}
          </ul>
        </div>
      ),
    },
    {
      id: "fonte", rotulo: "O que mostrar: regionais, autonomia ou conferência", titulo: "O que mostrar", icone: <Palette size={18} />,
      conteudo: (
        <div className="space-y-0.5">
          {MODOS.map((m) => (
            <button key={m.id} type="button" onClick={() => { setModo(m.id); setPainel(null); }} aria-pressed={m.id === modo} className={`block w-full rounded px-2 py-1.5 text-left hover:bg-gray-50 ${m.id === modo ? "bg-sky-50 ring-1 ring-sky-300" : ""}`}>
              <span className="text-sm font-medium text-gray-800">{m.id === modo ? "● " : "○ "}{m.rotulo}</span>
              <span className="block text-[11px] leading-snug text-gray-500">{m.descricao}</span>
            </button>
          ))}
        </div>
      ),
    },
    { id: "fundo", rotulo: "Mapa de fundo (satélite, relevo…)", titulo: "Mapa de fundo", icone: <IconeMapa size={18} />, conteudo: <SeletorFundo /> },
    {
      id: "legenda", rotulo: "Legenda", titulo: "Legenda", icone: <Info size={18} />,
      conteudo: (
        <div className="space-y-2 text-gray-600">
          <p className="font-semibold text-gray-700">{atual.rotulo}</p>
          <div className="flex flex-col gap-1"><ItensLegenda itens={legenda} /></div>
          <p>Toque num município para ver os contatos.</p>
        </div>
      ),
    },
  ];

  const mapa = (
    <div className="flex h-full w-full flex-col">
      <div className="relative min-h-0 flex-1">
        <MapContainer bounds={RJ} boundsOptions={{ padding: [8, 8] }} className="h-full w-full" scrollWheelZoom>
          <CamadaFundo />
          {geo && lista && (
            <GeoJSON
              data={geo as unknown as GeoJSON.GeoJsonObject}
              style={(f) => {
                const chave = f?.properties.nomeNormalizado as string;
                const ativo = chave === chaveSel;
                return { color: ativo ? "#111827" : "#ffffff", weight: ativo ? 3 : 1, fillColor: cor(porNome.get(chave)), fillOpacity: ativo ? 0.8 : 0.55 };
              }}
              onEachFeature={(f, camada: Layer) => {
                camadas.current.set(f.properties.nomeNormalizado, camada as Path);
                camada.bindTooltip(f.properties.nome, { sticky: true });
                camada.on("click", () => clicar.current(f.properties.nomeNormalizado));
                camada.on("mouseover", (e: LeafletMouseEvent) => (e.target as Path).setStyle({ fillOpacity: 0.8 }));
                camada.on("mouseout", (e: LeafletMouseEvent) => (e.target as Path).setStyle({ fillOpacity: selRef.current === f.properties.nomeNormalizado ? 0.8 : 0.55 }));
              }}
            />
          )}
          <AjusteMapaFicha alvo={chaveSel ? centros.get(chaveSel) ?? null : null} />
          <EtiquetaFonte texto={atual.rotulo} onAbrir={() => setPainel((p) => (p === "fonte" ? null : "fonte"))} />
          <ColunaControles aberto={painel} onAbrir={setPainel} fundo={0} botoes={botoes} />
        </MapContainer>
      </div>
      {!(celular && sel) && <BarraLegenda titulo={atual.rotulo} itens={celular && modo === "redec" ? [] : legenda} aviso={erro ?? (lista && !lista.disponivel ? "Contatos indisponíveis: falta configurar a chave no servidor." : lista ? null : "Carregando contatos…")} />}
    </div>
  );
  return (
    <FichaLayout
      mapa={mapa}
      chave={sel ? `contato:${sel.municipio}` : null}
      titulo={sel?.municipio}
      subtitulo={redecSel && `REDEC ${redecSel.redec} · ${redecSel.nome}`}
      conteudo={sel && redecSel && <FichaContato key={sel.id} municipio={sel} redec={redecSel} prazoDias={prazo} />}
      onFechar={() => setEscolhido(null)}
    />
  );
}
