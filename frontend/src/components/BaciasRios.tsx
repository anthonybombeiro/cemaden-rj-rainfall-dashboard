"use client";

import "leaflet/dist/leaflet.css";
import { useState } from "react";
import { MapContainer } from "react-leaflet";
import { Layers, X } from "lucide-react";

import CamadaFundo from "@/components/mapa/CamadaFundo";
import { CamadaBacias, CamadaEstacoesRio, CAMADAS_BACIA, CamadasBacia, DetalheBacia, EnquadrarBacia, FontesBacias, INICIO_BACIAS, romano, subtituloEstacaoRio, useBacias } from "@/components/mapa/PartesBacias";
import { COTA_ESTILOS, CotaClasse } from "@/lib/api";
import { NOME_RH } from "@/lib/bacias";

/** Hidrologia → Bacias e rios (22/12/2026): regiões hidrográficas, bacias (INEA no RJ e ANA fora dele), rios principais e as
 * estações hidrológicas na cor da cota. Clique numa estação = área de drenagem a montante (BHO 6 da ANA), estações acima
 * dela e a chuva média nessa área em 24 h e 72 h. */

export default function BaciasRios({ onOpenStation }: { onOpenStation?: (id: number) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const [camadas, setCamadas] = useState<CamadasBacia>({ rh: true, bacias: true, fora: true, rios: true });
  const [verCamadas, setVerCamadas] = useState(false);
  const { geo, erroGeo, estacoes, analise, montanteFc, idsAcima } = useBacias(sel);

  return (
    <div className="flex h-full w-full flex-col lg:flex-row">
      <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
        <MapContainer bounds={INICIO_BACIAS} className="h-full w-full" scrollWheelZoom zoomControl>
          <CamadaFundo />
          <CamadaBacias geo={geo} camadas={camadas} montanteFc={montanteFc} sel={sel} />
          <EnquadrarBacia alvo={analise?.montante ?? null} />
          <CamadaEstacoesRio estacoes={estacoes} sel={sel} idsAcima={idsAcima} onSel={setSel} />
        </MapContainer>

        <div className="absolute right-2 top-2 z-[500] flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => setVerCamadas((v) => !v)}
            className="flex items-center gap-1 rounded-md bg-white px-2 py-1 text-xs font-medium text-gray-700 shadow ring-1 ring-black/10"
          >
            <Layers size={14} /> Camadas
          </button>
          {verCamadas && (
            <div className="w-56 rounded-md bg-white p-2 text-xs shadow-lg ring-1 ring-black/10">
              {CAMADAS_BACIA.map(([k, rot, cor]) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 py-0.5">
                  <input type="checkbox" checked={camadas[k]} onChange={(ev) => setCamadas({ ...camadas, [k]: ev.target.checked })} className="h-3 w-3" />
                  <span className="inline-block h-2 w-4 rounded-sm" style={{ backgroundColor: cor }} />
                  {rot}
                </label>
              ))}
            </div>
          )}
        </div>
        {!geo && (
          <div className="absolute inset-x-0 top-2 z-[500] mx-auto w-fit rounded bg-white/90 px-3 py-1 text-xs text-gray-600 shadow">
            {erroGeo ? `Não foi possível carregar as bacias (${erroGeo}).` : "Carregando bacias e rios…"}
          </div>
        )}
      </div>

      <aside className="min-h-0 flex-1 overflow-y-auto border-t border-gray-200 bg-white p-3 text-sm lg:w-96 lg:flex-none lg:border-l lg:border-t-0">
        {!analise ? (
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-gray-900">Bacias e rios</h2>
            <p className="text-gray-600">
              Clique numa estação para ver a <b>área de drenagem a montante</b>, as estações acima dela e a <b>chuva média</b> nessa área.
            </p>
            <div>
              <p className="mb-1 text-xs font-semibold text-gray-700">Estações hidrológicas</p>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {(Object.keys(COTA_ESTILOS) as CotaClasse[]).map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-full ring-1 ring-black/10" style={{ backgroundColor: COTA_ESTILOS[k].bg }} />
                    {COTA_ESTILOS[k].label}
                  </span>
                ))}
              </div>
            </div>
            {geo && (
              <div>
                <p className="mb-1 text-xs font-semibold text-gray-700">Regiões hidrográficas do RJ</p>
                <ul className="space-y-0.5 text-xs text-gray-600">
                  {geo.rh.features
                    .map((f) => String(f.properties.rh))
                    .sort((a, b) => romano(a) - romano(b))
                    .map((rh) => (
                      <li key={rh}>
                        <b>{rh}</b> · {NOME_RH[rh] ?? ""}
                      </li>
                    ))}
                </ul>
              </div>
            )}
            <FontesBacias />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold leading-tight text-gray-900">{analise.e.name}</h2>
                <p className="text-xs text-gray-500">
                  {subtituloEstacaoRio(analise.e)}
                </p>
              </div>
              <button type="button" onClick={() => setSel(null)} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>
            <DetalheBacia analise={analise} onSel={setSel} onOpenStation={onOpenStation} />
          </div>
        )}
      </aside>
    </div>
  );
}
