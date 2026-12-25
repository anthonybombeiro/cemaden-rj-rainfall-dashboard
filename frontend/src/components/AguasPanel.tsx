"use client";

import "leaflet/dist/leaflet.css";
import { Info, Map as IconeMapa, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { GeoJSON, MapContainer } from "react-leaflet";

import BarraLegenda, { ItensLegenda } from "@/components/mapa/BarraLegenda";
import CamadaAguas, { AnelSelecao } from "@/components/mapa/CamadaAguas";
import CamadaFundo, { SeletorFundo } from "@/components/mapa/CamadaFundo";
import ColunaControles, { PainelColuna } from "@/components/mapa/ColunaControles";
import DetalheAgua from "@/components/mapa/DetalheAgua";
import { AjusteMapaFicha } from "@/components/mapa/FichaLayout";
import { AguasInteriores, corPonto, fetchAguasInteriores, indicePrincipal, legendaAguas, PontoAgua, TIPOS_AGUA } from "@/lib/aguasInteriores";
import { avisoLeitura } from "@/lib/balneabilidade";
import { GeoJsonFeatureCollection } from "@/lib/geo";
import { normaliza } from "@/lib/praias";

/** Hidrologia → Rios, lagoas e reservatórios (24/12/2026, pedido do usuário): qualidade da água (IQA) do INEA em mapa e lista,
 * com busca, tipo e a opção de esconder os pontos sem coleta há mais de 1 ano. */

const RJ: [[number, number], [number, number]] = [[-23.37, -44.9], [-20.76, -40.95]];
/** Pior índice primeiro; depois os que só têm medições; por último os atrasados. */
const ordem = (p: PontoAgua) => (p.antigo ? 2000 : (indicePrincipal(p)?.valor ?? 1000));

export default function AguasPanel() {
  const [aguas, setAguas] = useState<AguasInteriores | null>(null);
  const [carregou, setCarregou] = useState(false);
  const [municipios, setMunicipios] = useState<GeoJsonFeatureCollection | null>(null);
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState("");
  const [antigos, setAntigos] = useState(true);
  const [selId, setSelId] = useState<string | null>(null);
  const [painel, setPainel] = useState<PainelColuna>(null);

  useEffect(() => {
    let vivo = true;
    fetchAguasInteriores()
      .then((a) => vivo && setAguas(a))
      .catch(() => {})
      .finally(() => vivo && setCarregou(true));
    fetch("/rj_municipios.geojson").then((r) => r.json()).then((g) => vivo && setMunicipios(g)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  const visiveis = useMemo(() => {
    const q = normaliza(busca.trim());
    return (aguas?.pontos ?? [])
      .filter((p) => (antigos || !p.antigo) && (!tipo || p.tipo === tipo) && (!q || normaliza(`${p.corpo} ${p.municipio} ${p.codigo}`).includes(q)))
      .sort((a, b) => ordem(a) - ordem(b) || a.corpo.localeCompare(b.corpo, "pt-BR") || a.municipio.localeCompare(b.municipio, "pt-BR"));
  }, [aguas, busca, tipo, antigos]);
  const sel = aguas?.pontos.find((p) => p.id === selId) ?? null;
  const legenda = legendaAguas(visiveis).map((i) => ({ ...i, forma: "quadrado" as const }));
  const escolher = (p: PontoAgua) => {
    setSelId(p.id);
    setPainel(null);
  };

  return (
    <div className="flex h-full w-full flex-col lg:flex-row">
      <div className="flex h-[50vh] shrink-0 flex-col lg:h-full lg:min-w-0 lg:flex-1">
        <div className="isolate relative min-h-0 flex-1">
          <MapContainer bounds={RJ} boundsOptions={{ padding: [8, 8] }} className="h-full w-full" scrollWheelZoom>
            <CamadaFundo />
            {municipios && (
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              <GeoJSON data={municipios as any} style={() => ({ color: "#64748b", weight: 1, opacity: 0.5, fillOpacity: 0, interactive: false })} />
            )}
            <CamadaAguas pontos={visiveis} onSel={escolher} />
            {sel && <AnelSelecao lat={sel.lat} lon={sel.lon} />}
            <AjusteMapaFicha alvo={sel ? [sel.lat, sel.lon] : null} />
            <ColunaControles
              aberto={painel}
              onAbrir={setPainel}
              fundo={0}
              botoes={[
                { id: "fundo", rotulo: "Mapa de fundo (satélite, relevo…)", titulo: "Mapa de fundo", icone: <IconeMapa size={18} />, conteudo: <SeletorFundo /> },
                {
                  id: "legenda",
                  rotulo: "Legenda",
                  titulo: "Legenda",
                  icone: <Info size={18} />,
                  conteudo: (
                    <div className="space-y-2 text-gray-600">
                      <div className="flex flex-col gap-1">
                        <ItensLegenda itens={legenda} />
                      </div>
                      <p>Cor pelo IQA NSF; sem ele, pelo IQA CCME. O IQA não diz se a água é própria para banho.</p>
                      {!!aguas?.sem_coleta && <p>Outros {aguas.sem_coleta} pontos do cadastro do INEA nunca tiveram coleta e não aparecem.</p>}
                    </div>
                  ),
                },
              ]}
            />
          </MapContainer>
        </div>
        <BarraLegenda titulo="Qualidade da água (IQA) · INEA" itens={legenda} aviso={avisoLeitura(aguas?.lido_em ?? "")} />
      </div>

      <aside className="flex min-h-0 flex-1 flex-col border-t border-gray-200 bg-white text-sm lg:w-96 lg:flex-none lg:border-l lg:border-t-0">
        {sel ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold leading-tight text-gray-900">{sel.corpo}</h2>
                <p className="text-xs text-gray-500">
                  {sel.municipio} · {sel.tipo} · ponto {sel.codigo}
                </p>
              </div>
              <button type="button" onClick={() => setSelId(null)} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Voltar para a lista">
                <X size={16} />
              </button>
            </div>
            <DetalheAgua p={sel} boletim={aguas?.boletim ?? ""} />
          </div>
        ) : (
          <>
            <div className="shrink-0 space-y-2 border-b border-gray-100 p-3">
              <h2 className="text-base font-semibold text-gray-900">
                Rios, lagoas e reservatórios <span className="text-xs font-normal text-gray-500">· {visiveis.length} pontos</span>
              </h2>
              <div className="flex gap-2">
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar rio, lagoa ou município" aria-label="Buscar rio, lagoa ou município" className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm" />
                <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo" className="rounded border border-gray-300 bg-white px-1 py-1 text-sm">
                  <option value="">Todos</option>
                  {TIPOS_AGUA.map(([t, l]) => (
                    <option key={t} value={t}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" className="h-3 w-3" checked={antigos} onChange={(e) => setAntigos(e.target.checked)} />
                Mostrar pontos sem coleta há mais de 1 ano
              </label>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto">
              {visiveis.map((p) => {
                const i = indicePrincipal(p);
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => escolher(p)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-50">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-xs font-bold ${p.antigo ? "text-gray-800" : "text-white"}`} style={{ background: corPonto(p) }}>
                        {i ? Math.round(i.valor) : "—"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-gray-900">{p.corpo}</span>
                        <span className="block truncate text-[11px] text-gray-500">
                          {p.municipio} · {p.codigo}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-[11px] leading-tight text-gray-500">
                        {i ? i.faixa : "só medições"}
                        <span className={`block ${p.antigo ? "font-medium text-amber-700" : ""}`}>{p.data}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {carregou && visiveis.length === 0 && <li className="p-4 text-center text-sm text-gray-500">{aguas ? "Nenhum ponto com esses filtros." : "Dados de rios e lagoas indisponíveis no momento."}</li>}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
