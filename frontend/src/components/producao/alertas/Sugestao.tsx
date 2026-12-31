"use client";

import { Check, ChevronDown, Undo2 } from "lucide-react";
import { useState } from "react";

import { Alerta, CamposSugeridos, MudancaAlerta } from "@/lib/alertasIdap";

const BOTAO = "inline-flex items-center gap-1 rounded border border-sky-300 bg-white px-2.5 py-1 font-medium hover:bg-sky-100";
const TEXTOS: [keyof CamposSugeridos, string][] = [
  ["severidade", "Severidade"], ["urgencia", "Urgência"], ["confianca", "Confiança"], ["acao", "Ação necessária"], ["descricao", "Descrição"], ["recomendacoes", "Recomendações"], ["texto_sms", "Mensagem do SMS"], ["texto_tv", "Mensagem da TV"],
];
const CANAIS = ["sms", "tv", "dca"] as const;
const NOME_CANAL = { sms: "SMS", tv: "TV", dca: "Cell Broadcast" };

/** Mensagem pronta do tipo escolhido (pedido do usuário, 30/12/2026). Como no panorama: nada entra sozinho; o botão completa só os campos vazios. */
export default function Sugestao({ a, onMudar }: { a: Alerta; onMudar: (d: MudancaAlerta) => void }) {
  const [aberto, setAberto] = useState(true);
  const [antes, setAntes] = useState<MudancaAlerta | null>(null);
  const s = a.sugestao;
  if (!s) return <section className="rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-950">Escolha a categoria e o nível: o painel mostra aqui a mensagem que a equipe costuma enviar.</section>;
  const semCanal = !CANAIS.some((c) => a[c]);
  const canais = CANAIS.filter((c) => s.campos[c]);
  const canaisIguais = CANAIS.every((c) => !!s.campos[c] === a[c]);
  const vazios = TEXTOS.filter(([c]) => s.campos[c] && !String(a[c] ?? "").trim()).map(([c]) => c);
  const aplicar = (campos: MudancaAlerta) => {
    setAntes(Object.fromEntries(Object.keys(campos).map((k) => [k, a[k as keyof Alerta]])) as MudancaAlerta);
    onMudar(campos);
  };
  const canaisSugeridos = Object.fromEntries(CANAIS.map((c) => [c, !!s.campos[c]]));
  const completar = () => aplicar({
    ...Object.fromEntries(vazios.map((c) => [c, s.campos[c]])), ...(semCanal ? canaisSugeridos : {}), ...(a.nivel === null && s.nivel ? { nivel: s.nivel } : {}),
  } as MudancaAlerta);
  return (
    <section aria-label="Mensagem pronta" className="space-y-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="inline-flex items-center gap-1 text-left font-bold"><ChevronDown size={15} className={`shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} /> Mensagem pronta{s.nome && `: ${s.nome}`}</button>
        {aberto && <button type="button" disabled={!vazios.length && !semCanal} onClick={completar} className="rounded bg-sky-800 px-2.5 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50">Preencher o que está vazio</button>}
      </div>
      {antes && <p role="status" className="flex flex-wrap items-center gap-2 rounded bg-white px-2 py-1 font-medium">Preenchido com a mensagem pronta. Confira antes de pedir a aprovação.<button type="button" onClick={() => { onMudar(antes); setAntes(null); }} className="inline-flex items-center gap-1 underline"><Undo2 size={13} /> Desfazer</button></p>}
      {aberto && (
        <>
          {!a.fim && <p className="rounded bg-white px-2 py-1">Preencha antes a vigência e os municípios: a mensagem usa a data e o lugar.</p>}
          {s.modelos.length > 1 && (
            <label className="flex flex-wrap items-center gap-2">Outra mensagem deste tipo
              <select value={s.modelo ?? ""} onChange={(e) => onMudar({ modelo: Number(e.target.value) })} className="min-w-0 max-w-full rounded border border-sky-300 bg-white px-2 py-1">
                {s.modelos.map((m) => <option key={m.id} value={m.id}>NM {m.nivel} · {m.nome}</option>)}
              </select>
            </label>
          )}
          {!s.modelos.length && <p>Ainda não há mensagem pronta para esta categoria. O painel sugere só o preenchimento do nível.</p>}
          {!!s.modelos.length && !s.validado && <p className="rounded bg-amber-50 px-2 py-1 text-amber-900">Texto proposto pelo painel, ainda não conferido pela equipe.</p>}
          <ul className="divide-y divide-sky-200">
            <li className="flex items-start gap-2 py-1.5">
              <span className="min-w-0 flex-1"><span className="text-sky-800">Enviar por:</span> <b className="font-semibold">{canais.map((c) => NOME_CANAL[c]).join(" e ")}</b></span>
              {canaisIguais ? <Igual /> : <button type="button" aria-label="Usar os canais sugeridos" onClick={() => aplicar(canaisSugeridos)} className={BOTAO}>Usar</button>}
            </li>
            {TEXTOS.filter(([c]) => s.campos[c]).map(([c, rotulo]) => (
              <li key={c} className="flex items-start gap-2 py-1.5">
                <span className="min-w-0 flex-1 whitespace-pre-line break-words"><span className="text-sky-800">{rotulo}:</span> <b className="font-semibold">{String(s.campos[c])}</b></span>
                {a[c] === s.campos[c] ? <Igual /> : <button type="button" aria-label={`Usar a sugestão em ${rotulo}`} onClick={() => aplicar({ [c]: s.campos[c] })} className={`${BOTAO} shrink-0`}>Usar</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const Igual = () => <span className="flex shrink-0 items-center gap-1 py-1 text-emerald-800"><Check size={13} /> No alerta</span>;
