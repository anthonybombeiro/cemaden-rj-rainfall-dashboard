"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { MultiSelectNaBarra } from "@/components/MultiSelectFilter";

type Props = {
  children: ReactNode;
  /** Classes de fora: margem, borda, fundo, largura. */
  className?: string;
  /** Classes da linha: espaço entre os itens, letra e respiro interno. */
  linha?: string;
  /** Aba escolhida: quando muda, ela vem para o meio da barra. O botão dela leva `aria-selected` ou `data-ativo`. */
  ativo?: string | number;
  role?: "tablist" | "group";
  rotulo?: string;
};

/** Lista, janela ou campo dentro da barra: o gesto é dele, não da barra. */
const DE_OUTRO = "input, select, textarea, .fixed";

/** Padrão do painel (30/12/2026) para menus e barras de botões: uma linha só, que corre para o lado com o dedo, com o mouse
 * (arrastando, pela roda ou pelas setas) e com o teclado. Nunca quebra em várias linhas, para sobrar tela para o conteúdo. */
export default function BarraDeslizante({ children, className = "", linha = "gap-1.5", ativo, role, rotulo }: Props) {
  const fora = useRef<HTMLDivElement>(null);
  const faixa = useRef<HTMLDivElement>(null);

  // Diz ao CSS (globals.css) de que lado ainda há itens, para mostrar o esmaecido e as setas.
  const medir = () => {
    const f = faixa.current;
    if (!f || !fora.current) return;
    fora.current.toggleAttribute("data-antes", f.scrollLeft > 2);
    fora.current.toggleAttribute("data-depois", f.scrollLeft + f.clientWidth < f.scrollWidth - 2);
  };
  useEffect(medir);

  useEffect(() => {
    const f = faixa.current;
    if (!f) return;
    const obs = new ResizeObserver(medir);
    obs.observe(f);

    const roda = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || (e.target as Element).closest(".fixed")) return;
      const max = f.scrollWidth - f.clientWidth;
      // No fim da barra, a roda volta a rolar a página.
      if (max <= 1 || (e.deltaY < 0 ? f.scrollLeft <= 0 : f.scrollLeft >= max - 1)) return;
      e.preventDefault();
      f.scrollLeft += e.deltaMode === 1 ? e.deltaY * 20 : e.deltaY;
    };

    let inicio: { x: number; rolagem: number } | null = null;
    let arrastou = false;
    const mover = (e: PointerEvent) => {
      if (!inicio) return;
      const dx = e.clientX - inicio.x;
      if (!arrastou && Math.abs(dx) < 6) return;
      arrastou = true;
      f.scrollLeft = inicio.rolagem - dx;
    };
    const soltar = () => {
      inicio = null;
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      setTimeout(() => { arrastou = false; });
    };
    const pegar = (e: PointerEvent) => {
      // No toque, o próprio navegador já arrasta.
      if (e.pointerType !== "mouse" || e.button !== 0 || f.scrollWidth <= f.clientWidth || (e.target as Element).closest(DE_OUTRO)) return;
      inicio = { x: e.clientX, rolagem: f.scrollLeft };
      window.addEventListener("pointermove", mover);
      window.addEventListener("pointerup", soltar);
      window.addEventListener("pointercancel", soltar);
    };
    // Soltar o arrasto em cima de um botão não pode apertá-lo.
    const clique = (e: MouseEvent) => {
      if (!arrastou) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const semArrastoNativo = (e: DragEvent) => e.preventDefault();

    f.addEventListener("scroll", medir, { passive: true });
    f.addEventListener("wheel", roda, { passive: false });
    f.addEventListener("pointerdown", pegar);
    f.addEventListener("click", clique, true);
    f.addEventListener("dragstart", semArrastoNativo);
    return () => {
      obs.disconnect();
      soltar();
      f.removeEventListener("scroll", medir);
      f.removeEventListener("wheel", roda);
      f.removeEventListener("pointerdown", pegar);
      f.removeEventListener("click", clique, true);
      f.removeEventListener("dragstart", semArrastoNativo);
    };
  }, []);

  const abriu = useRef(false);
  useEffect(() => {
    const f = faixa.current;
    const item = ativo === undefined ? null : f?.querySelector<HTMLElement>('[aria-selected="true"], [data-ativo="true"]');
    if (!f || !item) return;
    const a = item.getBoundingClientRect();
    const b = f.getBoundingClientRect();
    f.scrollTo({ left: f.scrollLeft + a.left - b.left - (b.width - a.width) / 2, behavior: abriu.current ? "smooth" : "auto" });
    abriu.current = true;
  }, [ativo]);

  const andar = (lado: 1 | -1) => faixa.current?.scrollBy({ left: lado * faixa.current.clientWidth * 0.7, behavior: "smooth" });

  return (
    <div ref={fora} className={`barra-deslizante ${className}`}>
      <div ref={faixa} role={role ?? (rotulo ? "group" : undefined)} aria-label={rotulo} className={`barra-deslizante-linha ${linha}`}>
        <MultiSelectNaBarra.Provider value={true}>{children}</MultiSelectNaBarra.Provider>
      </div>
      <button type="button" tabIndex={-1} aria-hidden onClick={() => andar(-1)} className="barra-deslizante-seta left-0"><ChevronLeft size={16} /></button>
      <button type="button" tabIndex={-1} aria-hidden onClick={() => andar(1)} className="barra-deslizante-seta right-0"><ChevronRight size={16} /></button>
    </div>
  );
}
