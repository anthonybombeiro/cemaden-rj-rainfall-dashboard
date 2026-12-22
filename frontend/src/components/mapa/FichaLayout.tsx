"use client";

import { ChevronDown, ChevronUp, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";

import { useMedia } from "@/lib/useMedia";

/** Ficha da estação ao lado do mapa (PC) ou embaixo (celular) — pedido do usuário, 21/12/2026: o balão (popup) cobria o mapa
 * e os controles, sobretudo no celular. Decisões do usuário: no PC a ficha EMPURRA o mapa (o mapa encolhe, nada fica por
 * baixo); no celular a ficha sobe de baixo com 3 alturas (espiada, metade e tela cheia), como o painel do radar.
 * Boas práticas seguidas: uma ficha por vez (abrir outra substitui), botão voltar do celular e Esc fecham, endereço próprio
 * (?ficha=...) para compartilhar, alça de arrastar e alvo grande para o dedo. */

export type AlturaFicha = "espiada" | "metade" | "cheia";
const FRACAO: Record<AlturaFicha, number> = { espiada: 0.3, metade: 0.56, cheia: 1 };

/** Contexto para as camadas do mapa abrirem a ficha no lugar do balão. Sem provedor, as camadas mantêm o balão antigo. */
export type ItemFicha = { chave: string; lat: number; lon: number };
type CtxFicha = { abrir: (item: ItemFicha) => void; selecionada: string | null };
const Ctx = createContext<CtxFicha | null>(null);
export const ProvedorFicha = Ctx.Provider;
export function useFicha(): CtxFicha | null {
  return useContext(Ctx);
}

/** Dentro do MapContainer: refaz o tamanho do mapa quando a ficha abre/fecha/muda de altura e mantém o ponto escolhido à vista
 * (centralizado no pedaço de mapa que sobra). */
export function AjusteMapaFicha({ alvo }: { alvo: [number, number] | null }) {
  const map = useMap();
  const alvoRef = useRef(alvo);
  useEffect(() => {
    alvoRef.current = alvo;
    if (alvo) map.panTo(alvo, { animate: true, duration: 0.4 });
  }, [map, alvo?.[0], alvo?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = map.getContainer();
    let t: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        map.invalidateSize({ pan: false });
        if (alvoRef.current && el.clientHeight > 40) map.panTo(alvoRef.current, { animate: false });
      }, 60);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (t) clearTimeout(t);
    };
  }, [map]);
  return null;
}

/** Botão voltar do celular/navegador fecha a ficha, e a ficha aberta ganha endereço próprio (?ficha=...). */
function useHistoricoFicha(chave: string | null, onFechar: () => void) {
  const fecharRef = useRef(onFechar);
  useEffect(() => {
    fecharRef.current = onFechar;
  });
  const empurrou = useRef(false);
  const teveFicha = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (chave) {
      const veioDoEndereco = !teveFicha.current && url.searchParams.get("ficha") === chave;
      teveFicha.current = true;
      url.searchParams.set("ficha", chave);
      if (veioDoEndereco) return; // link aberto direto: o endereço já está certo, sem nova entrada no histórico
      if (!empurrou.current) {
        window.history.pushState({ ...(window.history.state ?? {}), ficha: chave }, "", url);
        empurrou.current = true;
      } else window.history.replaceState({ ...(window.history.state ?? {}), ficha: chave }, "", url);
    } else if (teveFicha.current && url.searchParams.has("ficha")) {
      // só limpa depois que alguma ficha abriu: ao carregar, a do link ainda espera os dados chegarem
      url.searchParams.delete("ficha");
      window.history.replaceState({ ...(window.history.state ?? {}), ficha: undefined }, "", url);
    }
  }, [chave]);
  useEffect(() => {
    const aoVoltar = () => {
      if (empurrou.current && !window.history.state?.ficha) {
        empurrou.current = false;
        fecharRef.current();
      }
    };
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
  }, []);
  /** Fechar pela própria ficha: desfaz a entrada que ela criou no histórico. */
  return useCallback(() => {
    if (empurrou.current && window.history.state?.ficha) {
      window.history.back(); // dispara o popstate acima, que fecha
    } else fecharRef.current();
  }, []);
}

/** Chave que veio no endereço (?ficha=...), para abrir a ficha direto ao carregar a página. */
export function fichaDoEndereco(): string | null {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get("ficha");
}

export default function FichaLayout({
  mapa,
  chave,
  titulo,
  subtitulo,
  cabecalhoExtra,
  conteudo,
  onFechar,
}: {
  mapa: React.ReactNode;
  /** null = ficha fechada (só o mapa). */
  chave: string | null;
  titulo?: React.ReactNode;
  subtitulo?: React.ReactNode;
  /** Linha logo abaixo do título (situação/valor principal): aparece já na altura "espiada". */
  cabecalhoExtra?: React.ReactNode;
  conteudo?: React.ReactNode;
  onFechar: () => void;
}) {
  const pc = useMedia("(min-width: 768px)");
  const fechar = useHistoricoFicha(chave, onFechar);
  const [altura, setAltura] = useState<AlturaFicha>("metade");
  const [arrasto, setArrasto] = useState<number | null>(null); // altura em px durante o arrasto
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const inicio = useRef<{ y: number; h: number; t: number } | null>(null);
  const corpoRef = useRef<HTMLDivElement | null>(null);

  // nova estação: volta para a metade (no celular) e para o topo da ficha
  const [chaveAnterior, setChaveAnterior] = useState(chave);
  if (chave !== chaveAnterior) {
    setChaveAnterior(chave);
    if (chave && altura === "espiada") setAltura("metade");
  }
  useEffect(() => {
    if (chave) corpoRef.current?.scrollTo({ top: 0 });
  }, [chave]);
  useEffect(() => {
    if (!chave) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [chave, fechar]);

  const total = () => caixaRef.current?.clientHeight ?? 600;
  const aoTocar = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    inicio.current = { y: e.clientY, h: FRACAO[altura] * total(), t: Date.now() };
    setArrasto(FRACAO[altura] * total());
  };
  const aoMover = (e: React.PointerEvent) => {
    if (!inicio.current) return;
    setArrasto(Math.max(60, Math.min(total(), inicio.current.h - (e.clientY - inicio.current.y))));
  };
  const aoSoltar = (e: React.PointerEvent) => {
    const i = inicio.current;
    inicio.current = null;
    const h = arrasto;
    setArrasto(null);
    if (!i || h == null) return;
    const dy = e.clientY - i.y;
    if (Math.abs(dy) < 6) {
      // toque na alça: sobe um degrau (da tela cheia, volta para a metade)
      setAltura((a) => (a === "espiada" ? "metade" : a === "metade" ? "cheia" : "metade"));
      return;
    }
    const v = dy / Math.max(1, Date.now() - i.t); // px/ms (positivo = para baixo)
    const T = total();
    if (h < FRACAO.espiada * T * 0.6 || (v > 1 && altura === "espiada")) {
      fechar();
      return;
    }
    if (v > 0.6) setAltura(altura === "cheia" ? "metade" : "espiada");
    else if (v < -0.6) setAltura(altura === "espiada" ? "metade" : "cheia");
    else {
      const op = (Object.keys(FRACAO) as AlturaFicha[]).sort((a, b) => Math.abs(FRACAO[a] * T - h) - Math.abs(FRACAO[b] * T - h));
      setAltura(op[0]);
    }
  };

  const aberta = chave !== null;
  const cabecalho = (
    <div className="flex shrink-0 items-start justify-between gap-2 border-b border-gray-100 px-4 pb-2 pt-2">
      <div className="min-w-0">
        <h2 className="text-base font-bold leading-snug text-gray-900">{titulo}</h2>
        {subtitulo && <p className="text-xs text-gray-600">{subtitulo}</p>}
        {cabecalhoExtra && <div className="mt-1">{cabecalhoExtra}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {!pc && (
          <button
            type="button"
            onClick={() => setAltura((a) => (a === "cheia" ? "metade" : "cheia"))}
            className="rounded p-1.5 text-gray-500 hover:bg-gray-100"
            aria-label={altura === "cheia" ? "Diminuir a ficha" : "Ficha em tela cheia"}
          >
            {altura === "cheia" ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          </button>
        )}
        <button type="button" onClick={fechar} className="rounded p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Fechar a ficha">
          <X size={18} />
        </button>
      </div>
    </div>
  );

  if (pc) {
    return (
      <div className="flex h-full w-full">
        <div className="relative min-w-0 flex-1">{mapa}</div>
        {aberta && (
          <aside className="flex w-[400px] shrink-0 flex-col border-l border-gray-200 bg-white lg:w-[420px]" role="complementary" aria-label="Ficha da estação">
            {cabecalho}
            <div ref={corpoRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
              {conteudo}
            </div>
          </aside>
        )}
      </div>
    );
  }

  const alturaPx = arrasto ?? null;
  return (
    <div ref={caixaRef} className="flex h-full w-full flex-col">
      <div className="relative min-h-0 flex-1">{mapa}</div>
      {aberta && (
        <section
          className={`flex shrink-0 flex-col overflow-hidden rounded-t-2xl border-t border-gray-200 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.12)] ${arrasto == null ? "transition-[height] duration-200" : ""}`}
          style={{ height: alturaPx != null ? `${alturaPx}px` : `${FRACAO[altura] * 100}%` }}
          role="dialog"
          aria-label="Ficha da estação"
        >
          <div
            className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2 active:cursor-grabbing"
            onPointerDown={aoTocar}
            onPointerMove={aoMover}
            onPointerUp={aoSoltar}
            onPointerCancel={aoSoltar}
            aria-label="Arraste para mudar a altura da ficha"
          >
            <span className="h-1.5 w-12 rounded-full bg-gray-300" />
          </div>
          {cabecalho}
          <div ref={corpoRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
            {conteudo}
          </div>
        </section>
      )}
    </div>
  );
}
