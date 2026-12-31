"use client";

import { ChevronDown, RefreshCw, Undo2 } from "lucide-react";
import { useState } from "react";

import { COR_CLASSE } from "@/components/informativo/ChipsChuva";
import { fmtMm, hhmm, nomeRegiao } from "@/lib/producaoMet";
import type { SugestaoResumo as Sugestao } from "@/lib/resumoObservado";

const BOTAO = "inline-flex items-center gap-1 rounded border border-sky-300 bg-white px-2.5 py-1.5 font-medium hover:bg-sky-100 disabled:opacity-50";

/** O que as estações mediram na noite, na madrugada e na manhã cedo, separado do formulário (pedido do usuário, 30/12/2026): nada entra no resumo sem o
 * técnico passar. */
export default function SugestaoResumo({ sugestao: s, texto, aberto: inicial, atualizando, onTexto, onAtualizar }: {
  sugestao: Sugestao; texto: string; aberto: boolean; atualizando: boolean; onTexto: (t: string) => void; onAtualizar: () => void;
}) {
  const [aberto, setAberto] = useState(inicial);
  const [antes, setAntes] = useState<string | null>(null);
  const passar = (novo: string) => {
    setAntes(texto);
    onTexto(novo);
  };
  const juntar = (frase: string) => passar(texto.trim() ? `${texto.trim()} ${frase}` : frase);
  const usar = (frase: string, nome: string) =>
    texto.includes(frase) ? <span className="shrink-0 py-1 text-emerald-800">✓ No resumo</span> : (
      <button type="button" aria-label={`Usar a frase: ${nome}`} onClick={() => juntar(frase)} className={`${BOTAO} shrink-0 !py-1`}>Usar</button>
    );
  return (
    <section aria-label="Sugestão do painel" className="space-y-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="inline-flex items-center gap-1 text-left font-bold">
          <ChevronDown size={15} className={`shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} /> Sugestão pelas estações: o que aconteceu das 18h às 06h30
        </button>
        {aberto && <button type="button" disabled={atualizando} onClick={onAtualizar} className={BOTAO}><RefreshCw size={13} className={atualizando ? "animate-spin" : ""} /> Atualizar</button>}
      </div>
      {aberto && (
        <>
          {s.avisos.map((a) => <p key={a} className="rounded bg-amber-50 px-2 py-1 text-amber-900">{a}</p>)}
          {s.texto && (
            <div className="space-y-2 rounded border border-sky-200 bg-white p-2.5">
              <p className="text-sm leading-relaxed">{s.texto}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={texto === s.texto} onClick={() => passar(s.texto)} className="rounded bg-sky-800 px-2.5 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50">
                  {texto === s.texto ? "Já está no resumo" : texto.trim() ? "Trocar o resumo por este texto" : "Passar para o resumo"}
                </button>
                {antes !== null && antes !== texto && <button type="button" onClick={() => { onTexto(antes); setAntes(null); }} className="inline-flex items-center gap-1 underline"><Undo2 size={13} /> Desfazer</button>}
              </div>
            </div>
          )}
          <div className="grid gap-x-5 gap-y-3 lg:grid-cols-3">
            {s.periodos.map((p) => (
              <div key={p.chave} className="min-w-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="py-1 font-bold">{p.nome} <span className="font-normal text-sky-800">({hhmm(p.inicio)} às {hhmm(p.fim)})</span></h4>
                  {p.frase && usar(p.frase, p.nome)}
                </div>
                {!!p.estacoes && !p.chuva.length && <p>Nenhuma estação chegou a 2 mm.</p>}
                {!!p.chuva.length && (
                  <ul className="space-y-1">
                    {p.chuva.map((c) => (
                      <li key={c.regiao}>
                        <span className={`rounded px-1.5 py-0.5 ${COR_CLASSE[c.classe]}`}>{nomeRegiao(c.regiao)}: <b>{c.rotulo}</b></span>
                        <span className="block text-[11px] text-sky-800">
                          {fmtMm(c.max_1h_mm)} mm em 1 h em {c.estacao_1h} ({c.municipio_1h}); no período, até {fmtMm(c.mm)} mm{c.estacao !== c.estacao_1h && ` em ${c.estacao} (${c.municipio})`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {!!p.rajadas.length && (
                  <p>Vento forte: {p.rajadas.map((v) => `${nomeRegiao(v.regiao)}, ${v.kmh} km/h em ${v.estacao} (${v.municipio})`).join("; ")}.</p>
                )}
                {!!p.estacoes && <p className="text-[11px] text-sky-800">{p.estacoes} estações com leitura.</p>}
              </div>
            ))}
          </div>
          {s.vento && (
            <div className="flex items-start justify-between gap-2 border-t border-sky-200 pt-2">
              <p><b>Vento, à parte:</b> {s.vento} <span className="block text-[11px] text-sky-800">Rajada de 52 km/h ou mais. Os resumos dos últimos anos não citam vento; inclua se achar importante.</span></p>
              {usar(s.vento, "vento")}
            </div>
          )}
          <p className="text-[11px] text-sky-800">O painel não mede granizo, raios nem nevoeiro.</p>
        </>
      )}
    </section>
  );
}
