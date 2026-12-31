"use client";

import { createContext, ReactNode, useContext, useMemo } from "react";

import type { AuthUser } from "@/lib/api";

/** Áreas que um tipo de acesso pode editar. A tabela é a do servidor (backend/api/permissoes.py), que recusa a gravação de qualquer forma;
 * aqui só se decide o que mostrar. */
export type Area =
  | "nivel" | "meteorologia" | "geologia" | "hidrologia" | "estacoes" | "contatos" | "administracao"
  | "alertas" | "alertas_aprovar"
  | "aviso_hidrologico" | "aviso_geologico" | "aviso_meteorologico" | "aviso_incendio";

type Permissoes = { pode: (area: Area) => boolean; veEdicao: boolean };
// Fora do painel (páginas públicas, modo TV) ninguém edita.
const Contexto = createContext<Permissoes>({ pode: () => false, veEdicao: false });

export function PermissoesProvider({ user, children }: { user: AuthUser; children: ReactNode }) {
  const valor = useMemo<Permissoes>(() => ({ pode: (a) => (user.pode ?? []).includes(a), veEdicao: !!user.ve_edicao }), [user]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const usePermissoes = () => useContext(Contexto);
export const usePode = (area: Area) => usePermissoes().pode(area);

/** Botões que gravam: só aparecem para quem pode editar a área. */
export function SePode({ area, children }: { area: Area; children: ReactNode }) {
  return usePode(area) ? <>{children}</> : null;
}

/** Formulário de uma área. Quem edita usa normalmente; o Operador CEMADEN-RJ vê o formulário travado; os demais veem só o aviso. */
export function AreaEdicao({ area, children }: { area: Area; children: ReactNode }) {
  const { pode, veEdicao } = usePermissoes();
  if (pode(area)) return <>{children}</>;
  const aviso = <p role="status" className="m-2 rounded border border-gray-300 bg-gray-50 px-3 py-2 text-xs text-gray-700"><b>Somente consulta.</b> O seu tipo de acesso não edita esta área.</p>;
  if (!veEdicao) return aviso;
  return (
    <>
      {aviso}
      <fieldset disabled className="contents">{children}</fieldset>
    </>
  );
}
