"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { nomeRegiao, REGIOES_ORDEM } from "@/lib/informativo";
import { MUNICIPIOS_CANONICOS } from "@/lib/municipios-canonical";
import { CANAIS_ENVIO, CELL_BROADCAST, EnvioAvulso, fraseEnvio } from "@/lib/producaoMet";

const ASSUNTOS = ["chuvas intensas", "baixa umidade", "ventos fortes"];
const CAMPO = "rounded border border-gray-300 bg-white px-2 py-1 text-sm";
/** O único município da Capital é autônomo: a frase "municípios não autônomos" não se aplica a ela. */
const SEM_NAO_AUTONOMO = "CAPITAL";

/** Registro de um envio de SMS, SMS+TV ou Cell Broadcast feito sem informativo nem aviso. O painel NÃO envia: monta a frase do livro. */
export default function RegistrarEnvio({ autonomos, autonomosSms, horaInicial, onRegistrar, onFechar }: { autonomos: string[]; autonomosSms: string[]; horaInicial: string; onRegistrar: (e: EnvioAvulso, hora: string) => void; onFechar: () => void }) {
  const [e, setE] = useState<EnvioAvulso>({ canal: CANAIS_ENVIO[0], assunto: ASSUNTOS[0], regioes: [], municipios: [] });
  const [destino, setDestino] = useState<"regioes" | "municipios">("regioes");
  const [hora, setHora] = useState(horaInicial);
  const envio: EnvioAvulso = { ...e, assunto: e.assunto.trim(), regioes: destino === "regioes" ? e.regioes : [], municipios: destino === "municipios" ? e.municipios : [] };
  const pronto = !!envio.assunto && !!hora && envio.regioes.length + envio.municipios.length > 0;
  const deFora = e.canal === CELL_BROADCAST ? autonomos : autonomosSms;
  const opcoes = REGIOES_ORDEM.filter((r) => r !== SEM_NAO_AUTONOMO);
  return (
    <section aria-label="Registrar envio" className="space-y-3 rounded border border-blue-300 bg-blue-50 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Registrar envio sem informativo</h3>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded p-1 hover:bg-blue-100"><X size={15} /></button>
      </div>
      <p className="text-gray-700">O painel não dispara nada: registre aqui o que já foi enviado. Envio de informativo ou aviso entra sozinho, pelo registro feito neles.</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-0.5">Canal
          <select value={e.canal} onChange={(ev) => setE({ ...e, canal: ev.target.value })} className={CAMPO}>{CANAIS_ENVIO.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-0.5">Assunto
          <input list="assuntos-envio" value={e.assunto} maxLength={120} onChange={(ev) => setE({ ...e, assunto: ev.target.value })} className={CAMPO} />
          <datalist id="assuntos-envio">{ASSUNTOS.map((a) => <option key={a} value={a} />)}</datalist>
        </label>
        <label className="flex flex-col gap-0.5">Hora do envio
          <input type="time" value={hora} onChange={(ev) => setHora(ev.target.value)} className={`${CAMPO} w-28`} />
        </label>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-1.5"><input type="radio" name="destino-envio" checked={destino === "regioes"} onChange={() => setDestino("regioes")} /> Municípios não autônomos de regiões</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="destino-envio" checked={destino === "municipios"} onChange={() => setDestino("municipios")} /> Municípios escolhidos</label>
      </div>
      {destino === "regioes" ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={e.regioes.length === opcoes.length} onChange={(ev) => setE({ ...e, regioes: ev.target.checked ? [...opcoes] : [] })} /> Todas</label>
            {opcoes.map((r) => (
              <label key={r} className="flex items-center gap-1.5">
                <input type="checkbox" checked={e.regioes.includes(r)} onChange={(ev) => setE({ ...e, regioes: opcoes.filter((x) => (x === r ? ev.target.checked : e.regioes.includes(x))) })} /> {nomeRegiao(r)}
              </label>
            ))}
          </div>
          <p className="text-gray-600">Autônomos {e.canal === CELL_BROADCAST ? "no Cell Broadcast" : "no SMS"}, que ficam de fora ({deFora.length}): {deFora.join(", ")}. Para incluir um deles, use “Municípios escolhidos”.</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <select value="" aria-label="Adicionar município" onChange={(ev) => setE({ ...e, municipios: [...e.municipios, ev.target.value] })} className={CAMPO}>
            <option value="" disabled>Adicionar município…</option>
            {MUNICIPIOS_CANONICOS.filter((m) => !e.municipios.includes(m)).map((m) => <option key={m}>{m}</option>)}
          </select>
          {e.municipios.map((m) => (
            <span key={m} className="inline-flex items-center gap-1 rounded-full border border-blue-300 bg-white px-2 py-0.5">{m}
              <button type="button" aria-label={`Tirar ${m}`} onClick={() => setE({ ...e, municipios: e.municipios.filter((x) => x !== m) })}><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!pronto} onClick={() => onRegistrar(envio, hora)} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Incluir no livro</button>
        <span className="min-w-0 flex-1 text-gray-800">{pronto ? `${fraseEnvio(envio)} às ${hora.replace(":", "h")}.` : "Informe o assunto, a hora e o destino."}</span>
      </div>
    </section>
  );
}
