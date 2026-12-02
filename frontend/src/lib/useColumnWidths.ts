"use client";

import { useCallback, useEffect, useState } from "react";

/** Larguras de coluna ajustáveis pelo usuário, guardadas no navegador
 * (localStorage) por tabela. `mobile` sobrepõe os padrões em telas < 640px e
 * `tablet` (02/12/2026) em telas de 640 a 1023px — antes o tablet usava as
 * larguras de computador e só cabiam 4 ou 5 colunas de chuva. */
export function useColumnWidths(
  storageKey: string,
  desktop: Record<string, number>,
  mobile: Record<string, number> = {},
  tablet: Record<string, number> = {},
  /** Monitores largos (≥ 1536 px, ex.: 1920×1080): colunas mais largas, acompanhando a fonte maior. */
  largo: Record<string, number> = {},
) {
  const [widths, setWidths] = useState<Record<string, number>>(desktop);
  const [defaults, setDefaults] = useState<Record<string, number>>(desktop);

  useEffect(() => {
    const mq = (q: string) => typeof window !== "undefined" && window.matchMedia(q).matches;
    const pequena = mq("(max-width: 639px)");
    const media = !pequena && mq("(max-width: 1023px)");
    const grande = mq("(min-width: 1536px)");
    const base = pequena ? { ...desktop, ...tablet, ...mobile } : media ? { ...desktop, ...tablet } : grande ? { ...desktop, ...largo } : desktop;
    let salvo: Record<string, number> = {};
    try {
      salvo = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
    } catch {
      salvo = {};
    }
    setDefaults(base);
    setWidths({ ...base, ...salvo });
    // desktop/mobile/tablet/largo são constantes do módulo; só roda no primeiro render do cliente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const persistir = useCallback(
    (next: Record<string, number>) => {
      try {
        const so_diferentes = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== defaults[k]));
        window.localStorage.setItem(storageKey, JSON.stringify(so_diferentes));
      } catch {
        // sem localStorage (modo privado etc.): a largura vale só nesta sessão.
      }
    },
    [storageKey, defaults],
  );

  const setWidth = useCallback(
    (key: string, px: number) => {
      setWidths((atual) => {
        const next = { ...atual, [key]: Math.round(px) };
        persistir(next);
        return next;
      });
    },
    [persistir],
  );

  // Colunas "irmãs" (as janelas de chuva etc.) partem da largura-base (`base`), mas cada uma pode ser ajustada sozinha
  // (chave "base:coluna"); sem ajuste própria, vale a largura-base.
  const colW = useCallback((base: string, coluna: string) => widths[`${base}:${coluna}`] ?? widths[base], [widths]);

  const resetWidth = useCallback(
    (key: string) => {
      if (defaults[key] !== undefined) {
        setWidth(key, defaults[key]);
        return;
      }
      setWidths((atual) => {
        const { [key]: _removida, ...resto } = atual;
        void _removida;
        persistir(resto);
        return resto;
      });
    },
    [defaults, setWidth, persistir],
  );

  const resetAll = useCallback(() => {
    setWidths(defaults);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignora
    }
  }, [defaults, storageKey]);

  return { widths, setWidth, resetWidth, resetAll, colW };
}
