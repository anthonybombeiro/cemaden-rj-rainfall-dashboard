"use client";

import { Check } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Pane, TileLayer } from "react-leaflet";

import { assinarFundo, FUNDOS_MAPA, fundoPorId, fundoSalvo, FundoId, salvarFundo } from "@/lib/fundoMapa";

/** Fundo escolhido (o mesmo em todos os mapas; muda junto quando o usuário troca em qualquer um). */
export function useFundoMapa(): FundoId {
  return useSyncExternalStore(assinarFundo, fundoSalvo, () => "osm" as FundoId);
}

/** Mapa de fundo + camada de nomes (quando o fundo não tem rótulos). Vai DENTRO do MapContainer, no lugar do TileLayer. */
export default function CamadaFundo() {
  const id = useFundoMapa();
  const f = fundoPorId(id);
  return (
    <>
      <TileLayer key={`base-${f.id}`} url={f.base.url} attribution={f.base.atribuicao} maxNativeZoom={f.base.maxNativeZoom} maxZoom={19} />
      {f.rotulos && (
        // nomes acima das imagens de radar/satélite (overlayPane = 400) e abaixo das estações (markerPane = 600)
        <Pane name="rotulos-fundo" style={{ zIndex: 450, pointerEvents: "none" }}>
          <TileLayer key={`rot-${f.id}`} url={f.rotulos.url} attribution={f.rotulos.atribuicao} maxNativeZoom={f.rotulos.maxNativeZoom} maxZoom={19} pane="rotulos-fundo" />
        </Pane>
      )}
    </>
  );
}

/** Lista para escolher o fundo (painel da coluna de controles). */
export function SeletorFundo() {
  const atual = useFundoMapa();
  return (
    <div className="space-y-1">
      {FUNDOS_MAPA.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => salvarFundo(f.id)}
          aria-pressed={atual === f.id}
          className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-gray-50 ${atual === f.id ? "bg-sky-50 ring-1 ring-sky-300" : ""}`}
        >
          <span className="mt-0.5 w-4 shrink-0 text-blue-600">{atual === f.id && <Check size={14} />}</span>
          <span>
            <span className="block text-sm font-medium text-gray-800">{f.rotulo}</span>
            <span className="block text-[11px] leading-snug text-gray-500">{f.descricao}</span>
          </span>
        </button>
      ))}
      <p className="px-2 pt-1 text-[10px] leading-snug text-gray-400">A escolha vale para todos os mapas e fica guardada neste navegador. O crédito de cada fonte aparece no canto do mapa.</p>
    </div>
  );
}
