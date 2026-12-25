"use client";

import { useCallback, useEffect, useState } from "react";

import { rotuloGrupoRedec } from "@/lib/api";
import { CanalTelegram, EnvioTelegram, fetchTelegram, salvarCanal, TelegramConfig } from "@/lib/avisosRisco";
import { ErrosRegistro, fmtDataHora } from "@/lib/nivelMonitoramento";

const mensagens = (e: unknown) => (e instanceof ErrosRegistro ? e.erros : [e instanceof Error ? e.message : "Falha na requisição."]);
const SITUACAO: Record<EnvioTelegram["situacao"], [string, string]> = {
  simulado: ["Simulado", "bg-amber-100 text-amber-900"],
  enviado: ["Enviado", "bg-green-100 text-green-900"],
  falhou: ["Falhou", "bg-red-100 text-red-900"],
  sem_canal: ["Sem canal", "bg-gray-200 text-gray-800"],
};

export function ListaEnvios({ envios }: { envios: EnvioTelegram[] }) {
  return (
    <ul className="space-y-1">
      {envios.map((e) => (
        <li key={e.id} className="rounded border border-gray-200 bg-white px-3 py-2 text-xs">
          <p className="flex flex-wrap items-center gap-2 text-gray-600">
            <b className="text-gray-800">{rotuloGrupoRedec(e.redec)}</b>
            <span className={`rounded px-1.5 py-0.5 font-semibold ${SITUACAO[e.situacao][1]}`}>{SITUACAO[e.situacao][0]}</span>
            {fmtDataHora(e.criado_em)}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-gray-800">{e.texto}</p>
          {e.detalhe && e.situacao !== "simulado" && <p className="mt-1 text-gray-500">{e.detalhe}</p>}
        </li>
      ))}
    </ul>
  );
}

function Linha({ canal, onSalvo }: { canal: CanalTelegram; onSalvo: () => void }) {
  const [f, setF] = useState<{ chat_id: string; link: string; ativo: boolean } | null>(null);
  const [erros, setErros] = useState<string[]>([]);
  const salvar = async () => {
    if (!f) return;
    try {
      await salvarCanal(canal.id, f);
      setF(null);
      setErros([]);
      onSalvo();
    } catch (e) {
      setErros(mensagens(e));
    }
  };
  const campo = "mt-0.5 w-full rounded border border-gray-300 px-2 py-1.5 text-sm";
  return (
    <li className="rounded border border-gray-200 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">{rotuloGrupoRedec(canal.redec)}</p>
          <p className="break-all text-gray-600">
            {canal.chat_id || <b className="text-amber-800">Falta o ID do canal</b>}
            {canal.link && <> · <a href={canal.link} target="_blank" rel="noreferrer" className="text-blue-700 underline">abrir canal</a></>}
            {!canal.ativo && " · desligado"}
          </p>
        </div>
        {!f && <button type="button" className="rounded border border-gray-300 px-2.5 py-1.5 font-medium text-gray-700 hover:bg-gray-50" onClick={() => setF({ chat_id: canal.chat_id, link: canal.link, ativo: canal.ativo })}>Editar</button>}
      </div>
      {f && (
        <div className="mt-2 space-y-2 border-t border-gray-200 pt-2">
          <label className="block">ID do canal (@nome ou número)<input className={campo} value={f.chat_id} onChange={(e) => setF({ ...f, chat_id: e.target.value })} /></label>
          <label className="block">Link para entrar no canal<input className={campo} value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Canal ligado</label>
          {erros.map((e) => <p key={e} role="alert" className="text-red-700">{e}</p>)}
          <div className="flex gap-2">
            <button type="button" onClick={salvar} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700">Salvar canal</button>
            <button type="button" onClick={() => { setF(null); setErros([]); }} className="rounded border border-gray-300 px-3 py-1.5 text-gray-700">Cancelar</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Canais do Telegram por REDEC (administrador). O token do bot não passa pela tela: fica só no servidor. */
export default function AvisosTelegram() {
  const [d, setD] = useState<TelegramConfig | null>(null);
  const [erros, setErros] = useState<string[]>([]);
  const carregar = useCallback(() => fetchTelegram().then((x) => { setD(x); setErros([]); }, (e) => setErros(mensagens(e))), []);
  useEffect(() => { carregar(); }, [carregar]);
  if (!d) return <p className="p-6 text-center text-sm text-gray-500">{erros.join(" ") || "Carregando…"}</p>;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold text-gray-700">Canais por REDEC</h3>
        <p className="text-xs text-gray-600">Bot: {d.token_configurado ? "configurado no servidor" : "ainda não configurado no servidor"}. {d.modo === "producao" ? "Envio ligado." : "Envio desligado durante o teste: as mensagens ficam só registradas ao lado."}</p>
        <ul className="space-y-1">{d.canais.map((c) => <Linha key={c.id} canal={c} onSalvo={carregar} />)}</ul>
      </section>
      <section className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold text-gray-700">Últimas mensagens</h3>
        {d.envios.length ? <ListaEnvios envios={d.envios} /> : <p className="text-xs text-gray-500">Nenhuma mensagem ainda.</p>}
      </section>
    </div>
  );
}
