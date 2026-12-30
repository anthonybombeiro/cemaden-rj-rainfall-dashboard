"use client";

import { Check, ChevronDown, RefreshCw, Undo2 } from "lucide-react";
import { useState } from "react";

import ChipsChuva from "@/components/informativo/ChipsChuva";
import { CampoPanorama, ConteudoPanorama, extremosDoPeriodo, SugestaoDoPanorama } from "@/lib/briefing";
import { ICONES_TEMPO } from "@/lib/meteorologia";

const ATUAL: CampoPanorama[] = ["atual_icone", "atual_texto", "atual_temperatura", "atual_ventos", "atual_umidade_max", "atual_umidade_min", "atual_chuvas"];
const FUTURO: CampoPanorama[] = ["futuro_icone", "chamada", "futuro_texto", "futuro_temperatura", "futuro_ventos", "futuro_chuvas"];
const BOTAO = "inline-flex items-center gap-1 rounded border border-sky-300 bg-white px-2.5 py-1.5 font-medium hover:bg-sky-100 disabled:opacity-50";

/** Sugestão das estações e da previsão, separada do formulário (pedido do usuário, 30/12/2026): nada entra no panorama sem a pessoa clicar. Como no
 * informativo, "Preencher o panorama" só completa os campos vazios; "Usar" troca um campo. Cada valor traz a estação de origem. */
export default function SugestaoPanorama({ sugestao, inicio, fim, form, validado, atualizando, onAplicar, onAtualizar }: {
  sugestao: SugestaoDoPanorama; inicio: string; fim: string; form: ConteudoPanorama; validado: boolean; atualizando: boolean;
  onAplicar: (novo: ConteudoPanorama) => void; onAtualizar: () => void;
}) {
  const [aberto, setAberto] = useState(!validado);
  const [feito, setFeito] = useState<{ aviso: string; antes?: Partial<ConteudoPanorama> } | null>(null); // `antes`: só os campos trocados
  const ext = extremosDoPeriodo(inicio, fim);
  const rotulos: Record<CampoPanorama, string> = {
    atual_icone: "Imagem", atual_texto: "Texto", atual_temperatura: `Temperatura ${ext.atual}`, atual_ventos: "Ventos", atual_umidade_max: "Umidade máxima", atual_umidade_min: "Umidade mínima", atual_chuvas: "Chuvas",
    futuro_icone: "Imagem", chamada: "Chamada da capa", futuro_texto: "Texto", futuro_temperatura: `Temperatura ${ext.futuro}`, futuro_ventos: "Ventos", futuro_chuvas: "Chuvas",
  };
  const s = sugestao.conteudo;
  const vazios = [...ATUAL, ...FUTURO].filter((c) => s[c] && !form[c].trim());
  const usou = [...ATUAL, ...FUTURO].some((c) => s[c] && form[c] === s[c]);
  const aplicar = (campos: CampoPanorama[], aviso: string) => {
    onAplicar({ ...form, ...Object.fromEntries(campos.map((c) => [c, s[c]])) });
    setFeito({ aviso, antes: Object.fromEntries(campos.map((c) => [c, form[c]])) });
  };
  const grupo = (titulo: string, campos: CampoPanorama[]) => {
    const itens = campos.filter((c) => s[c]);
    return (
      <div className="min-w-0">
        <h4 className="font-bold">{titulo}</h4>
        {!itens.length && <p className="text-sky-800">Sem dados no painel.</p>}
        <ul className="divide-y divide-sky-200">
          {itens.map((c) => (
            <li key={c} className="flex items-start gap-2 py-1.5">
              <div className="min-w-0 flex-1 break-words">
                <span className="text-sky-800">{rotulos[c]}:</span> <b className="font-semibold">{c.endsWith("icone") ? ICONES_TEMPO.find((i) => i.key === s[c])?.label : s[c]}</b>
                {sugestao.origem[c] && <div className="text-[11px] text-sky-800">{sugestao.origem[c]}</div>}
              </div>
              {form[c] === s[c] ? <span className="flex shrink-0 items-center gap-1 py-1 text-emerald-800"><Check size={13} /> No panorama</span> : (
                <button type="button" aria-label={`Usar a sugestão em ${titulo}, ${rotulos[c]}`} onClick={() => aplicar([c], `${titulo}, ${rotulos[c].toLowerCase()}: preenchido com a sugestão.`)} className={`${BOTAO} shrink-0 !py-1`}>Usar</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <section aria-label="Sugestão do painel" className="space-y-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="inline-flex items-center gap-1 text-left font-bold">
          <ChevronDown size={15} className={`shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} /> Sugestão pelas estações e pela previsão do dia
        </button>
        {aberto && (
          <span className="flex flex-wrap gap-1.5">
            <button type="button" disabled={!vazios.length} onClick={() => aplicar(vazios, `${vazios.length} ${vazios.length === 1 ? "campo preenchido" : "campos preenchidos"} pela sugestão. Confira antes de validar.`)} className="rounded bg-sky-800 px-2.5 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50">Preencher o panorama</button>
            <button type="button" disabled={atualizando} onClick={onAtualizar} className={BOTAO}><RefreshCw size={13} className={atualizando ? "animate-spin" : ""} /> Atualizar</button>
          </span>
        )}
      </div>
      {feito && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded bg-white px-2 py-1 font-medium">
          {feito.aviso}
          {feito.antes && <button type="button" onClick={() => { onAplicar({ ...form, ...feito.antes }); setFeito({ aviso: "Desfeito." }); }} className="inline-flex items-center gap-1 underline"><Undo2 size={13} /> Desfazer</button>}
        </p>
      )}
      {aberto && (
        <>
          <p className="text-sky-800">{!usou && "Nada disso está no panorama. "}O botão completa só os campos vazios; “Usar” leva um de cada vez.</p>
          {sugestao.chuva && <ChipsChuva chuva={sugestao.chuva} />}
          <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">{grupo("Cenário atual", ATUAL)}{grupo("Cenário futuro", FUTURO)}</div>
          {!!sugestao.faltas.length && <p>O painel não tem: {sugestao.faltas.join("; ")}.</p>}
        </>
      )}
    </section>
  );
}
