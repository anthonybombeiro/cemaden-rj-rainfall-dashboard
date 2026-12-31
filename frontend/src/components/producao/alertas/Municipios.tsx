"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { CAMPO, MudancaAlerta, OpcoesAlerta, SIMPLES } from "@/lib/alertasIdap";

/** Região inteira marca só os municípios que não enviam pela própria conta; qualquer um pode ser incluído à parte. */
export default function Municipios({ municipios, regioes, opcoes, travado, onMudar }: { municipios: string[]; regioes: string[]; opcoes: OpcoesAlerta; travado: boolean; onMudar: (d: MudancaAlerta) => void }) {
  const [busca, setBusca] = useState("");
  const daRegiao = (r: string) => opcoes.municipios.filter((m) => m.regiao === r && !m.autonomo_sms).map((m) => m.nome);
  const inteira = (r: string) => daRegiao(r).length > 0 && daRegiao(r).every((m) => municipios.includes(m));
  const validas = opcoes.regioes.filter((r) => daRegiao(r.regiao).length);
  const definir = (ms: string[]) => {
    const lista = [...new Set(ms)].sort((a, b) => a.localeCompare(b, "pt-BR"));
    onMudar({ municipios: lista, regioes: validas.filter((r) => daRegiao(r.regiao).every((m) => lista.includes(m))).map((r) => r.regiao) });
  };
  const incluir = (nome: string) => {
    const m = opcoes.municipios.find((x) => x.nome.localeCompare(nome.trim(), "pt-BR", { sensitivity: "base" }) === 0);
    if (!m) return;
    definir([...municipios, m.nome]);
    setBusca("");
  };
  const todas = validas.every((r) => inteira(r.regiao));
  const autonomos = opcoes.municipios.filter((m) => m.autonomo_sms).map((m) => m.nome);
  const avulsos = municipios.filter((m) => !regioes.some((r) => daRegiao(r).includes(m)));
  return (
    <div className="space-y-2">
      {!travado && (
        <>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={todas} onClick={() => definir(todas ? [] : validas.flatMap((r) => daRegiao(r.regiao)))} className={`rounded border px-2.5 py-1 font-semibold ${todas ? "border-gray-800 bg-gray-800 text-white" : "border-gray-400 bg-white hover:bg-gray-50"}`}>Todo o estado</button>
            {validas.map((r) => (
              <button key={r.regiao} type="button" aria-pressed={inteira(r.regiao)} onClick={() => definir(inteira(r.regiao) ? municipios.filter((m) => !daRegiao(r.regiao).includes(m)) : [...municipios, ...daRegiao(r.regiao)])} className={`rounded border px-2.5 py-1 font-medium ${inteira(r.regiao) ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>{r.nome}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <input list="alertas-municipios" value={busca} placeholder="Incluir um município" aria-label="Incluir um município" onChange={(e) => { setBusca(e.target.value); if (opcoes.municipios.some((m) => m.nome === e.target.value)) incluir(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); incluir(busca); } }} className={`${CAMPO} max-w-xs`} />
            <datalist id="alertas-municipios">{opcoes.municipios.filter((m) => !municipios.includes(m.nome)).map((m) => <option key={m.nome} value={m.nome} />)}</datalist>
            {!!municipios.length && <button type="button" onClick={() => definir([])} className={SIMPLES}>Limpar</button>}
          </div>
          <p className="text-[11px] text-gray-500">A região marca só quem não envia pela própria conta. Autônomos no SMS: {autonomos.join(", ") || "nenhum"}.</p>
        </>
      )}
      {!!municipios.length && (
        <div>
          <p className="font-semibold">{municipios.length} {municipios.length === 1 ? "município" : "municípios"}{regioes.length > 0 && `: ${opcoes.regioes.filter((r) => regioes.includes(r.regiao)).map((r) => r.nome).join(", ")}${avulsos.length ? " e mais" : ""}`}</p>
          <div className="mt-1 flex max-h-32 flex-wrap gap-1 overflow-y-auto">
            {(regioes.length ? avulsos : municipios).map((m) => (
              <span key={m} className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5">{m}{!travado && <button type="button" aria-label={`Tirar ${m}`} onClick={() => definir(municipios.filter((x) => x !== m))} className="rounded p-0.5 hover:bg-gray-200"><X size={12} /></button>}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
