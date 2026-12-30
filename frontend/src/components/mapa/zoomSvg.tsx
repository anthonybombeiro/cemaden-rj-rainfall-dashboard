"use client";

import { PointerEvent as PonteiroReact, ReactNode, useCallback, useEffect, useRef, useState } from "react";

/** Ampliação (k) e deslocamento de um mapa SVG, em unidades do viewBox. */
export type Vista = { k: number; x: number; y: number };
export const VISTA_TODA: Vista = { k: 1, x: 0, y: 0 };
const ZOOM_MAX = 10;

/** Zoom dos mapas SVG do painel (Nível de Monitoramento e riscos): roda do mouse, botões e arrastar. `largura` e `altura` são as do viewBox.
 * Com `ativo` falso o mapa fica parado (páginas públicas de risco e modo TV). */
export function useZoomSvg(largura: number, altura: number, { inicial = VISTA_TODA, ativo = true }: { inicial?: Vista; ativo?: boolean } = {}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [vista, setVista] = useState<Vista>(inicial);
  const vistaRef = useRef(vista);
  useEffect(() => { vistaRef.current = vista; }, [vista]);
  const arrasto = useRef<{ x: number; y: number; vx: number; vy: number; moveu: boolean } | null>(null);

  /** Mantém o mapa dentro da moldura. */
  const limita = useCallback(
    (v: Vista): Vista => ({ k: v.k, x: Math.min(0, Math.max(largura - largura * v.k, v.x)), y: Math.min(0, Math.max(altura - altura * v.k, v.y)) }),
    [largura, altura],
  );
  const zoom = useCallback(
    (fator: number, cx = largura / 2, cy = altura / 2) =>
      setVista((v) => {
        const k = Math.min(ZOOM_MAX, Math.max(1, v.k * fator));
        const f = k / v.k;
        return limita({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f });
      }),
    [largura, altura, limita],
  );
  const todo = useCallback(() => setVista(VISTA_TODA), []);

  /** Pixels da tela por unidade do viewBox, e onde o desenho começa: ele fica centralizado quando a moldura tem outra proporção. */
  const medida = useCallback(() => {
    const r = svgRef.current!.getBoundingClientRect();
    const escala = Math.min(r.width / largura, r.height / altura) || 1;
    return { escala, x0: r.left + (r.width - largura * escala) / 2, y0: r.top + (r.height - altura * escala) / 2 };
  }, [largura, altura]);
  const posicao = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const m = medida();
      return { x: (e.clientX - m.x0) / m.escala, y: (e.clientY - m.y0) / m.escala };
    },
    [medida],
  );

  // A roda é ligada direto no elemento: o onWheel do React é passivo e não consegue impedir a página de rolar junto.
  const ligarSvg = useCallback(
    (el: SVGSVGElement | null) => {
      svgRef.current = el;
      if (!el || !ativo) return;
      const roda = (e: WheelEvent) => {
        if (e.deltaY === 0 || (e.deltaY > 0 && vistaRef.current.k <= 1)) return; // já no estado todo: deixa a página rolar
        e.preventDefault();
        const p = posicao(e);
        zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, p.x, p.y);
      };
      el.addEventListener("wheel", roda, { passive: false });
      return () => {
        el.removeEventListener("wheel", roda);
        svgRef.current = null;
      };
    },
    [ativo, posicao, zoom],
  );

  const eventos = {
    // Sem capturar o ponteiro aqui: com a captura, o navegador de mesa entrega o "click" ao mapa e não ao município (não dava para selecionar).
    onPointerDown: (e: PonteiroReact) => { arrasto.current = { x: e.clientX, y: e.clientY, vx: vista.x, vy: vista.y, moveu: false }; },
    onPointerMove: (e: PonteiroReact) => {
      const a = arrasto.current;
      if (!a || vista.k <= 1) return;
      const { escala } = medida();
      const dx = (e.clientX - a.x) / escala, dy = (e.clientY - a.y) / escala;
      if (!a.moveu && Math.abs(dx) + Math.abs(dy) > 3) {
        a.moveu = true;
        e.currentTarget.setPointerCapture?.(e.pointerId); // só ao começar a arrastar de verdade
      }
      if (a.moveu) setVista((v) => limita({ ...v, x: a.vx + dx, y: a.vy + dy }));
    },
    onPointerUp: () => { setTimeout(() => { arrasto.current = null; }, 0); },
    onPointerCancel: () => { arrasto.current = null; },
  };

  return {
    svgRef,
    ligarSvg,
    vista,
    zoom,
    todo,
    posicao,
    /** Foi arrasto, e não toque num município? */
    arrastou: () => !!arrasto.current?.moveu,
    eventos: ativo ? eventos : {},
    transform: `translate(${vista.x} ${vista.y}) scale(${vista.k})`,
    classeToque: !ativo ? "" : vista.k > 1 ? "touch-none cursor-grab" : "touch-pan-y",
  };
}

/** Coluna de botões +, −, "todo" e, quando houver, o dos nomes (`children`), no canto do mapa. Com `barraNoCelular`, na tela estreita vira uma barra
 * logo abaixo do mapa (os mapas pequenos ficariam cobertos); o pai precisa ser flex em coluna. */
export function BotoesZoom({ zoom, todo, barraNoCelular = false, children }: { zoom: (fator: number) => void; todo: () => void; barraNoCelular?: boolean; children?: ReactNode }) {
  return (
    <div className={`absolute right-2 top-2 flex flex-col overflow-hidden rounded border border-gray-300 bg-white text-gray-700 shadow ${barraNoCelular ? "max-sm:static max-sm:mt-1 max-sm:shrink-0 max-sm:flex-row max-sm:flex-wrap max-sm:*:min-h-9 max-sm:*:flex-1 max-sm:*:border-t-0 max-sm:*:px-0.5" : ""}`}>
      <button type="button" className="px-2.5 py-1 text-base leading-none hover:bg-gray-100" onClick={() => zoom(1.4)} aria-label="Ampliar o mapa">+</button>
      <button type="button" className="border-t border-gray-200 px-2.5 py-1 text-base leading-none hover:bg-gray-100" onClick={() => zoom(1 / 1.4)} aria-label="Reduzir o mapa">−</button>
      <button type="button" className="border-t border-gray-200 px-2 py-1 text-[10px] leading-none hover:bg-gray-100" onClick={todo} aria-label="Ver o estado todo">todo</button>
      {children}
    </div>
  );
}
