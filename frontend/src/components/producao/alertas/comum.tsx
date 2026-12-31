"use client";

import { Check, Clipboard } from "lucide-react";
import { useState } from "react";

import { CAMPO, COR_ESTADO, ResumoAlerta, SIMPLES } from "@/lib/alertasIdap";

export function Copiar({ texto, rotulo = "Copiar", classe = SIMPLES }: { texto: string; rotulo?: string; classe?: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setOk(true);
    } catch {
      setOk(false);
    }
    window.setTimeout(() => setOk(null), 2500);
  };
  return <button type="button" onClick={() => void copiar()} className={classe}>{ok ? <Check size={13} /> : <Clipboard size={13} />} {ok === null ? rotulo : ok ? "Copiado" : "Não copiou: selecione o texto"}</button>;
}

export function Estado({ a }: { a: Pick<ResumoAlerta, "estado" | "estado_rotulo" | "simulado"> }) {
  return (
    <>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${COR_ESTADO[a.estado]}`}>{a.estado_rotulo}</span>
      {a.simulado && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">Simulado</span>}
    </>
  );
}

/** Escolha única em botões, como nas listas do portal. */
export function Escolha<T extends string | number>({ rotulo, opcoes, valor, onMudar, travado }: { rotulo: string; opcoes: { valor: T; rotulo: string; cor?: string }[]; valor: T | null; onMudar: (v: T) => void; travado: boolean }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-semibold text-gray-700">{rotulo}</legend>
      <div className="flex flex-wrap gap-1.5">
        {opcoes.map((o) => {
          const marcado = valor === o.valor;
          return (
            <button key={o.valor} type="button" aria-pressed={marcado} disabled={travado} onClick={() => !marcado && onMudar(o.valor)} className={`inline-flex min-h-8 items-center gap-1.5 rounded border px-2.5 py-1 font-medium disabled:cursor-default ${marcado ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60"}`}>
              {o.cor && <span className="h-2.5 w-2.5 rounded-full border border-black/20" style={{ background: o.cor }} />}{o.rotulo}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Texto({ rotulo, valor, onMudar, linhas = 1, limite, travado, dica }: { rotulo: string; valor: string; onMudar: (v: string) => void; linhas?: number; limite?: number; travado?: boolean; dica?: string }) {
  const passou = limite !== undefined && valor.length > limite;
  return (
    <label className="block min-w-0">
      <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-semibold text-gray-700">{rotulo}</span>
        {limite !== undefined && <span className={`tabular-nums ${passou ? "font-bold text-red-700" : "text-gray-500"}`}>{valor.length} de {limite}{passou && `: tire ${valor.length - limite}`}</span>}
      </span>
      {linhas > 1 ? <textarea rows={linhas} value={valor} disabled={travado} onChange={(e) => onMudar(e.target.value)} className={CAMPO} /> : <input value={valor} disabled={travado} onChange={(e) => onMudar(e.target.value)} className={CAMPO} />}
      {dica && <span className="mt-0.5 block text-[11px] text-gray-500">{dica}</span>}
    </label>
  );
}
