"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";

/** Dentro de painéis com rolagem (ex.: painel Filtros do Mapa), a lista abre NO FLUXO, empurrando os campos
 * de baixo, em vez de flutuar por cima deles e ser cortada pela borda do painel (correção de 22/12/2026). */
export const MultiSelectEmbutido = createContext(false);

/** Dentro de uma BarraDeslizante a lista abre em posição fixa, senão seria cortada pela barra. */
export const MultiSelectNaBarra = createContext(false);

/** Só uma lista aberta por vez: ao abrir uma, as outras fecham. */
const EVENTO_ABERTO = "multiselect-aberto";

/** Dropdown de múltipla escolha (checkboxes) — pedido do usuário (2026-09-23):
 * os filtros de Município/Tipo de estação/Fonte/REDEC eram `<select>` de
 * escolha única, e ele quer poder ver várias opções ao mesmo tempo (ex:
 * duas ou três fontes juntas). Lista vazia de selecionados = "todos", igual
 * ao comportamento anterior do `<select>` com a opção "Todos"/"Todas". */
export default function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
  inline = false,
  flutuante: pedeFlutuante = false,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Rótulo na mesma linha, antes da caixa (barras compactas de controles). */
  inline?: boolean;
  /** Lista em posição fixa na tela: não é cortada por contêineres com rolagem (modais). */
  flutuante?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const embutido = useContext(MultiSelectEmbutido);
  const naBarra = useContext(MultiSelectNaBarra);
  const flutuante = pedeFlutuante || naBarra;
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outro = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) setOpen(false);
    };
    window.addEventListener(EVENTO_ABERTO, outro);
    if (embutido) ref.current?.scrollIntoView({ block: "nearest" });
    return () => window.removeEventListener(EVENTO_ABERTO, outro);
  }, [open, id, embutido]);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null);

  useEffect(() => {
    if (!open || !flutuante || embutido) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const largura = Math.min(224, window.innerWidth - 16);
    const abaixo = window.innerHeight - r.bottom - 12;
    const acima = r.top - 12;
    const emCima = abaixo < 180 && acima > abaixo;
    const maxH = Math.max(120, Math.min(256, emCima ? acima : abaixo));
    setPos({
      top: emCima ? Math.max(8, r.top - 4 - maxH) : r.bottom + 4,
      left: Math.max(8, Math.min(r.left, window.innerWidth - largura - 8)),
      maxH,
    });
    const fecha = (e: Event) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener("scroll", fecha, true);
    window.addEventListener("resize", fecha);
    return () => {
      window.removeEventListener("scroll", fecha, true);
      window.removeEventListener("resize", fecha);
    };
  }, [open, flutuante, embutido]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    // fase de captura: o painel do mapa (Leaflet) interrompe a propagação dos cliques e o "fechar ao clicar fora" não disparava.
    // "click" (e não mousedown): fechar no mousedown encolhia o painel antes de soltar o dedo e o toque na próxima caixa se perdia.
    document.addEventListener("click", onClickOutside, true);
    return () => document.removeEventListener("click", onClickOutside, true);
  }, [open]);

  const toggleValue = (value: string) => {
    if (selected.includes(value)) onChange(selected.filter((v) => v !== value));
    else onChange([...selected, value]);
  };

  const summary =
    selected.length === 0
      ? "Todos"
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${selected.length} selecionados`;

  return (
    <div className={inline ? "relative flex items-center gap-1" : "relative flex-1 md:flex-none"} ref={ref}>
      <label className={inline ? "text-gray-600" : "block text-xs font-medium text-gray-500"}>{label}</label>
      {/* Cor de texto SEMPRE explícita (text-gray-900) — nunca herdar do
          body: foi exatamente essa herança que deixava o texto invisível
          quando o SO estava em modo escuro (ver globals.css). */}
      <button
        type="button"
        onClick={() => {
          if (!open) window.dispatchEvent(new CustomEvent(EVENTO_ABERTO, { detail: id }));
          setOpen(!open);
        }}
        className={`flex items-center justify-between gap-2 border border-gray-300 bg-white text-left text-gray-900 focus:border-sedec-400 focus:outline-none focus:ring-1 focus:ring-sedec-400 ${inline ? "min-w-[7rem] rounded px-1.5 py-0.5 text-xs sm:px-2 sm:py-1 sm:text-sm" : "mt-1 w-full min-w-[8.5rem] rounded-lg p-1.5 text-sm"}`}
      >
        <span className="truncate">{summary}</span>
        <span className="text-gray-400">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div
          className={embutido ? "mt-1 max-h-64 w-full overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-inner" : flutuante ? "fixed z-[100] w-56 overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg" : `absolute z-50 mt-1 max-h-64 ${inline ? "left-0 top-full" : ""} w-56 overflow-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg`}
          style={flutuante && !embutido ? { top: pos?.top ?? -9999, left: pos?.left ?? 0, maxHeight: pos?.maxH ?? 256 } : undefined}
        >
          <div className="mb-1 flex gap-1">
            <button
              type="button"
              onClick={() => onChange(options.map((o) => o.value))}
              disabled={selected.length === options.length}
              className="flex-1 rounded px-2 py-1 text-left text-xs font-medium text-sedec-600 hover:bg-sedec-50 disabled:opacity-40"
            >
              Marcar todos
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              className="flex-1 rounded px-2 py-1 text-left text-xs font-medium text-sedec-600 hover:bg-sedec-50"
            >
              Limpar (mostrar todos)
            </button>
          </div>
          {options.map((opt) => (
            <label
              key={opt.value}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-gray-700 hover:bg-gray-50"
            >
              <input
                type="checkbox"
                checked={selected.includes(opt.value)}
                onChange={() => toggleValue(opt.value)}
              />
              <span className="truncate">{opt.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
