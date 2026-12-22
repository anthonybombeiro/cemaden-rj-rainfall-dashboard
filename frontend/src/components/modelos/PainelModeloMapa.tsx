"use client";

import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";

import CamadaVentoParticulas, { CampoVento } from "@/components/mapa/CamadaVentoParticulas";
import { amostrar, ehAmericaSul, LIMITES_AREA, MODELOS_GRADE, ModeloGrade, rotuloRun } from "@/lib/modelosGrade";
import CamadaGradeCanvas from "./CamadaGradeCanvas";
import { useEstadoModelo } from "./hooks";
import { BarraTempoModelo, LegendaModelo, RankingMunicipios, rotuloPonto, SeletoresModelo } from "./UiModelo";

export const MODELOS_METEOGRAMA: ModeloGrade[] = ["ifs", "ifs01", "aifs", "icon", "gfs"];

/** Estado da camada "Modelo numérico" da aba Mapa (fica no MapView: o botão vive na coluna de controles e a camada dentro
 * do mapa). Desligada por padrão. */
export function useModeloMapa() {
  const [ativo, setAtivo] = useState(false);
  const estado = useEstadoModelo("ifs", ativo);
  return { ativo, setAtivo, estado };
}
export type ModeloMapa = ReturnType<typeof useModeloMapa>;

/** Painel de escolha (aberto pelo botão "Modelo numérico" da coluna à direita, 21/12/2026). */
export function ConteudoModeloMapa({ m }: { m: ModeloMapa }) {
  const { ativo, setAtivo, estado } = m;
  if (!ativo)
    return (
      <div className="space-y-2">
        <p className="text-gray-600">Campo de previsão dos modelos (IFS, GFS, ICON, AIFS…) sobre o mapa das estações, com hora, animação e meteograma do ponto tocado.</p>
        <button type="button" onClick={() => setAtivo(true)} className="w-full rounded bg-blue-600 px-2 py-1.5 font-medium text-white hover:bg-blue-700">
          Ligar camada do modelo
        </button>
      </div>
    );
  return (
    <div>
      <SeletoresModelo modelo={estado.modelo} onModelo={estado.setModelo} produtos={estado.produtos} produtoId={estado.produtoId} onProduto={estado.setProdutoId} opacidade={estado.opacidade} onOpacidade={estado.setOpacidade} contornos={estado.opcoesContorno} contornoId={estado.contornoId} onContorno={estado.setContornoId} particulas={estado.particulas} onParticulas={estado.setParticulas} />
      {estado.erro && <p className="mt-2 text-red-600">Dados do modelo indisponíveis no momento.</p>}
      {estado.carregando && !estado.erro && <p className="mt-2 text-gray-500">Carregando grade…</p>}
      <p className="mt-2 text-[11px] text-gray-500">No PC, a cruz junto do cursor mostra o valor; clique para o meteograma na ficha. No celular, toque para fixar a cruz (dá para arrastar) e use “Meteograma ›”.</p>
      <button type="button" onClick={() => setAtivo(false)} className="mt-2 w-full rounded bg-gray-100 px-2 py-1 font-medium text-gray-700 hover:bg-gray-200">
        Desligar camada
      </button>
    </div>
  );
}

/** Camada do modelo DENTRO do MapContainer: campo em grade + barra de hora/legenda no rodapé. O toque no mapa chama `onPonto`
 * (a ficha mostra o meteograma do ponto). */
export default function CamadaModeloMapa({ m, onPonto }: { m: ModeloMapa; onPonto: (p: { lat: number; lon: number }) => void }) {
  const { ativo, estado } = m;
  const map = useMap();
  const [hover, setHover] = useState<number | null>(null);
  const barraRef = useRef<HTMLDivElement | null>(null);
  const ventoRef = useRef<CampoVento | null>(null);
  // ao trocar a área, enquadra a América do Sul (ou volta ao RJ)
  const as = ehAmericaSul(estado.modelo);
  const asAnterior = useRef(as);
  useEffect(() => {
    if (!ativo || asAnterior.current === as) return;
    asAnterior.current = as;
    if (as) map.flyToBounds(LIMITES_AREA.americaSul, { duration: 0.6 });
    else map.flyTo([-22.25, -42.6], 7, { duration: 0.6 });
  }, [as, ativo, map]);
  useEffect(() => {
    if (barraRef.current) {
      L.DomEvent.disableScrollPropagation(barraRef.current);
      L.DomEvent.disableClickPropagation(barraRef.current);
    }
  });
  if (!ativo) return null;
  const { produto, resultado, geo, meta, hora, runMs } = estado;
  const atrib = MODELOS_GRADE.find((x) => x.id === estado.modelo)?.atribuicao;
  return (
    <>
      <CamadaGradeCanvas
        geo={geo}
        resultado={resultado}
        escala={produto?.escala ?? { rampa: "temp", min: 0, max: 1, un: "" }}
        opacidade={estado.opacidade}
        contorno={estado.contorno}
        onHover={(p) => setHover(p ? p.valor : null)}
        onClick={onPonto}
        rotular={(valor, lat, lon) => {
          const c = estado.particulas ? ventoRef.current : null;
          const vento = c ? { u: amostrar(c.u, c.g, lat, lon), v: amostrar(c.v, c.g, lat, lon) } : null;
          return rotuloPonto(valor, produto?.un ?? "", hora === null ? null : runMs + hora * 3600000, vento);
        }}
      />
      {estado.particulas && <CamadaVentoParticulas modelo={estado.modelo} hora={hora} rodape={0} legenda={false} onCampo={(c) => (ventoRef.current = c)} />}
      {produto && hora !== null && (
        <div ref={barraRef} className="absolute left-1/2 z-[1000] w-[min(34rem,calc(100%-5rem))] -translate-x-1/2 rounded-md border border-gray-200 bg-white/95 p-2 shadow-lg" style={{ bottom: "calc(var(--rodape-mapa, 0px) + 0.75rem)" }}>
          <div className="grid grid-cols-1 gap-1.5">
            <LegendaModelo escala={produto.escala} rotulo={produto.rotulo} nota={resultado?.nota} valor={hover} />
            <RankingMunicipios valores={resultado?.valores ?? null} geo={geo} un={produto.un} rotulo={produto.rotulo} onFoco={(b) => map.flyToBounds(b, { maxZoom: 10, duration: 0.6 })} />
            <BarraTempoModelo horas={produto.horas} runMs={runMs} hora={hora} onHora={estado.irParaHora} tocando={estado.tocando} onTocar={estado.setTocando} />
            {meta && <p className="text-[9px] leading-tight text-gray-400">{estado.modelo.toUpperCase()} rodada {rotuloRun(meta.run)} · {atrib}{estado.particulas ? " · partículas: vento a 10 m" : ""} · clique ou toque no mapa para o meteograma</p>}
          </div>
        </div>
      )}
    </>
  );
}
