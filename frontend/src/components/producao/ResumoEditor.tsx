"use client";

import { Plus, Save, Sparkles, X } from "lucide-react";

import { ICONES_ARTE } from "@/components/producao/AvisoArte";
import { LIMITES_RESUMO, ResumoAviso, tamanhoResumo as conta } from "@/lib/producaoMet";

/** Formulário do resumo que vai na arte do aviso. Os limites são os do backend: texto acima deles não é salvo (nunca é cortado). */
const Contador = ({ t, max }: { t: string; max: number }) => <span className={`shrink-0 text-[11px] ${conta(t) > max ? "font-bold text-red-600" : "text-gray-500"}`}>{conta(t)}/{max}</span>;
const campo = "w-full rounded border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100";

const EscolhaIcone = ({ valor, onChange, disabled }: { valor: string; onChange: (v: string) => void; disabled: boolean }) => (
  <select aria-label="Ícone" value={valor} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="rounded border border-gray-300 px-1 py-1 text-xs disabled:bg-gray-100">
    {Object.entries(ICONES_ARTE).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}
  </select>
);

export default function ResumoEditor({ resumo, onChange, onSugerir, onSalvar, disabled }: { resumo: ResumoAviso; onChange: (r: ResumoAviso) => void; onSugerir: () => void; onSalvar: () => void; disabled: boolean }) {
  const L = LIMITES_RESUMO;
  const troca = <K extends "esperar" | "fazer">(k: K, i: number, v: Partial<ResumoAviso[K][number]>) => onChange({ ...resumo, [k]: resumo[k].map((x, j) => (j === i ? { ...x, ...v } : x)) });
  const tira = (k: "esperar" | "fazer", i: number) => onChange({ ...resumo, [k]: (resumo[k] as unknown[]).filter((_, j) => j !== i) } as ResumoAviso);
  const Tirar = ({ k, i }: { k: "esperar" | "fazer"; i: number }) => (
    <button type="button" disabled={disabled} onClick={() => tira(k, i)} aria-label="Tirar item" className="rounded p-1 text-gray-500 hover:bg-gray-100"><X size={14} /></button>
  );
  const mais = "inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-60";
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border-2 border-blue-300 p-3 text-xs">
      <legend className="px-1 text-sm font-bold text-blue-900">Editar o resumo da imagem</legend>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={disabled} onClick={onSugerir} className={mais}><Sparkles size={12} /> Sugerir a partir do texto</button>
        <button type="button" disabled={disabled} onClick={onSalvar} className={mais}><Save size={12} /> Salvar</button>
        <span className="w-full text-gray-500">A sugestão é um rascunho: edite os campos abaixo e a imagem muda na hora. O texto original não é alterado e vai na legenda.</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="flex justify-between">Título (o perigo) <Contador t={resumo.titulo} max={L.titulo} /></span>
          <input disabled={disabled} value={resumo.titulo} onChange={(e) => onChange({ ...resumo, titulo: e.target.value })} placeholder="Ex.: Chuva forte, raios e vento" className={campo} />
        </label>
        <label className="block"><span className="flex justify-between">Frase abaixo do título <Contador t={resumo.linha} max={L.linha} /></span>
          <input disabled={disabled} value={resumo.linha} onChange={(e) => onChange({ ...resumo, linha: e.target.value })} className={campo} />
        </label>
      </div>
      <div className="space-y-2">
        <div className="font-semibold">O que esperar</div>
        {resumo.esperar.map((e, i) => (
          <div key={i} className="space-y-1 rounded border border-gray-200 p-2">
            <div className="flex items-center gap-2">
              <EscolhaIcone valor={e.icone} disabled={disabled} onChange={(v) => troca("esperar", i, { icone: v })} />
              <input aria-label="Título do item" disabled={disabled} value={e.titulo} onChange={(x) => troca("esperar", i, { titulo: x.target.value })} placeholder="Ex.: Quarta-feira (02/12), à tarde" className={`${campo} font-semibold`} />
              <Contador t={e.titulo} max={L.esperarTitulo} />
              <Tirar k="esperar" i={i} />
            </div>
            <textarea aria-label="Texto do item" rows={2} disabled={disabled} value={e.texto} onChange={(x) => troca("esperar", i, { texto: x.target.value })} className={campo} />
            <div className="flex justify-between text-gray-500"><span>Use **negrito** no que importa.</span><Contador t={e.texto} max={L.esperarTexto} /></div>
          </div>
        ))}
        {resumo.esperar.length < L.esperarN && <button type="button" disabled={disabled} onClick={() => onChange({ ...resumo, esperar: [...resumo.esperar, { icone: "alerta", titulo: "", texto: "" }] })} className={mais}><Plus size={12} /> Item</button>}
      </div>
      <div className="space-y-2">
        <div className="font-semibold">O que fazer</div>
        {resumo.fazer.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <EscolhaIcone valor={f.icone} disabled={disabled} onChange={(v) => troca("fazer", i, { icone: v })} />
            <input aria-label="Orientação" disabled={disabled} value={f.texto} onChange={(x) => troca("fazer", i, { texto: x.target.value })} className={campo} />
            <Contador t={f.texto} max={L.fazerTexto} />
            <Tirar k="fazer" i={i} />
          </div>
        ))}
        {resumo.fazer.length < L.fazerN && <button type="button" disabled={disabled} onClick={() => onChange({ ...resumo, fazer: [...resumo.fazer, { icone: "alerta", texto: "" }] })} className={mais}><Plus size={12} /> Orientação</button>}
      </div>
    </fieldset>
  );
}
