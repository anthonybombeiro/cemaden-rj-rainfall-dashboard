"use client";

import L from "leaflet";
import { LocateFixed, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CircleMarker, useMap } from "react-leaflet";

export type PainelColuna = string | null;

/** Um botão da coluna: ícone, rótulo (dica e leitor de tela), título e conteúdo do painel que ele abre. */
export type BotaoColuna = { id: string; rotulo: string; titulo: string; icone: React.ReactNode; conteudo: React.ReactNode; ativo?: boolean };

/** Coluna de botões de ícone à direita do mapa (21/12/2026): estações, filtros, camadas (radar/satélite/vento), modelo
 * numérico, mapa de fundo, legenda e minha localização. Cada botão abre um painel à esquerda da coluna; só um por vez. */
export default function ColunaControles({
  aberto,
  onAbrir,
  botoes,
  fundo,
}: {
  aberto: PainelColuna;
  onAbrir: (p: PainelColuna) => void;
  botoes: BotaoColuna[];
  /** Espaço reservado no rodapé (barra do tempo), para o painel não descer por baixo dela. */
  fundo: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const map = useMap();
  const [minhaPos, setMinhaPos] = useState<[number, number] | null>(null);
  const [erroPos, setErroPos] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    L.DomEvent.disableScrollPropagation(ref.current);
    L.DomEvent.disableClickPropagation(ref.current);
  }, []);

  const localizar = () => {
    setErroPos(null);
    if (!navigator.geolocation) {
      setErroPos("Este navegador não informa a localização.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
        setMinhaPos(ll);
        map.flyTo(ll, Math.max(map.getZoom(), 11), { duration: 0.8 });
      },
      () => setErroPos("Não foi possível obter a localização (permissão negada ou sinal fraco)."),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const atual = botoes.find((b) => b.id === aberto) ?? null;
  const conteudo = atual?.conteudo ?? null;
  const titulo = atual?.titulo ?? "";

  return (
    <>
      {minhaPos && <CircleMarker center={minhaPos} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }} />}
      <div ref={ref} className="absolute right-2 top-2 z-[1000] flex items-start gap-2" style={{ maxHeight: `calc(100% - ${fundo + 16}px)` }}>
        {conteudo && (
          <div className="flex max-h-full w-72 max-w-[calc(100vw-4.5rem)] flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-xs shadow-xl" style={{ maxHeight: `calc(100vh - 12rem)` }}>
            <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-3 py-2">
              <span className="text-sm font-semibold text-gray-800">{titulo}</span>
              <button type="button" onClick={() => onAbrir(null)} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">{conteudo}</div>
          </div>
        )}
        <div className="-m-1 flex max-h-full flex-col gap-1.5 overflow-y-auto p-1">
          {botoes.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onAbrir(aberto === b.id ? null : b.id)}
              title={b.rotulo}
              aria-label={b.rotulo}
              aria-pressed={aberto === b.id}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border shadow-md ${
                aberto === b.id ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {b.icone}
              {b.ativo && aberto !== b.id && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-white bg-blue-600" />}
            </button>
          ))}
          <button
            type="button"
            onClick={localizar}
            title="Minha localização"
            aria-label="Minha localização"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 shadow-md hover:bg-gray-50"
          >
            <LocateFixed size={18} />
          </button>
          {erroPos && <p className="w-40 rounded bg-white p-1.5 text-[10px] text-red-600 shadow">{erroPos}</p>}
        </div>
      </div>
    </>
  );
}
