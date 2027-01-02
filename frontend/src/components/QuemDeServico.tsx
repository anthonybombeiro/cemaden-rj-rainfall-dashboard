"use client";

import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { somarDias } from "@/lib/briefing";
import { dataDaEscala, DIA, diaDeServico, fetchEscala, NOITE, NomesEscala, RespostaEscala } from "@/lib/escala";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

const linhas = (n: NomesEscala): [string, [string, string][]][] => [
  ["Operador", [[DIA, n.operador_dia], [NOITE, n.operador_noite]]], ["Técnico em Meteorologia", [[DIA, n.tecnico_dia], [NOITE, n.tecnico_noite]]],
  ["Meteorologista", [["", n.meteorologista]]], ["Hidrólogo", [["", n.hidrologo]]], ["Geólogo", [["", n.geologo]]],
];
const BOTAO = "rounded border border-gray-300 bg-white p-1.5 hover:bg-gray-50 disabled:opacity-40";

/** Quadro da aba Resumo: a equipe de hoje, com o horário de agora em destaque, e a dos outros dias pelas setas. */
export default function QuemDeServico() {
  const [dia, setDia] = useState(""); // "" = a escala que vale agora
  const [r, setR] = useState<RespostaEscala | null>(null);
  const [erro, setErro] = useState(false);
  const [agora, setAgora] = useState(() => new Date().getHours());
  useEffect(() => {
    let vivo = true;
    const ler = () => fetchEscala(dia || undefined).then((x) => {
      if (!vivo) return;
      setR(x);
      setErro(false);
      setAgora(new Date().getHours());
    }).catch(() => vivo && setErro(true));
    ler();
    const parar = intervaloVisivel(ler, 300_000); // pega a troca das 07 h e das 19 h
    return () => {
      vivo = false;
      parar();
    };
  }, [dia]);
  const hoje = r?.atual ?? diaDeServico();
  const mostrado = dia || hoje;
  const ehHoje = mostrado === hoje;
  const turno = agora >= 7 && agora < 19 ? DIA : NOITE;
  const n = r?.dia === mostrado ? r.registro?.nomes : undefined;
  const ir = (d: string) => setDia(d === hoje ? "" : d);
  return (
    <section aria-label="Quem está de serviço" className="mb-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold"><Users size={15} /> {ehHoje ? "Quem está de serviço" : "Quem estava de serviço"}</h3>
        <div className="flex items-center gap-1.5 text-xs sm:ml-auto">
          <button type="button" aria-label="Dia anterior" onClick={() => ir(somarDias(mostrado, -1))} className={BOTAO}><ChevronLeft size={14} /></button>
          <span className="min-w-0 text-center font-medium">{dataDaEscala(mostrado).slice(0, -1)}</span>
          <button type="button" aria-label="Dia seguinte" disabled={ehHoje} onClick={() => ir(somarDias(mostrado, 1))} className={BOTAO}><ChevronRight size={14} /></button>
          {!ehHoje && <button type="button" onClick={() => setDia("")} className="px-1 py-1 font-medium text-blue-700 underline">Hoje</button>}
        </div>
      </div>
      {n ? (
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
          {linhas(n).map(([funcao, quem]) => (
            <div key={funcao} className="min-w-0">
              <dt className="text-xs text-gray-600">{funcao}</dt>
              {quem.map(([horario, nome]) => {
                const aqui = ehHoje && horario === turno;
                return (
                  <dd key={horario} className={`break-words ${!horario || aqui || !ehHoje ? "font-semibold" : "text-gray-600"}`}>
                    {nome || "a definir"}{horario && <span className="ml-1.5 text-xs font-normal text-gray-600">{horario}{aqui ? " · agora" : ""}</span>}
                  </dd>
                );
              })}
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-xs text-gray-600">{erro ? "Não foi possível carregar a escala agora." : r?.dia === mostrado ? (ehHoje ? "A escala de hoje ainda não foi feita." : "Sem escala registrada neste dia.") : "Carregando…"}</p>
      )}
    </section>
  );
}
