"use client";

import { Check, Clipboard, ImageOff, Pencil, Plus, RefreshCw, Send, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import BarraDias from "@/components/producao/BarraDias";
import Historico from "@/components/producao/Historico";
import MapaRiscoBriefing from "@/components/producao/MapaRiscoBriefing";
import type { SubMet } from "@/components/producao/Plantao";
import TextoImportado from "@/components/producao/TextoImportado";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import {
  acaoBoletim, ateAs, Boletim as Dados, BoletinsDoDia, criarBoletim, descartarBoletim, fetchBoletim, fetchBoletins, horaH, ModoChuva, mudarBoletim, numeroBoletim, SecaoBoletim, textoBoletim,
  tituloChuva,
} from "@/lib/boletim";
import { dataLonga } from "@/lib/briefing";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { usePode } from "@/lib/permissoes";
import { fmtMm, hhmm, paraInputLocal } from "@/lib/producaoMet";

/** Boletim extraordinário: número, data e hora automáticos; cenários do panorama, riscos, acumulados, alertas e sirenes vêm do painel. A meteorologia confere,
 * tira dado suspeito só deste boletim, valida os acumulados e corrige os textos. Ao marcar como enviado, fica guardado como saiu. */
const SIMPLES = "inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-xs font-semibold hover:bg-gray-50 disabled:opacity-60";
const AZUL = "inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60";
const QUADRO = "space-y-2 rounded-lg border border-gray-200 bg-white p-3 text-xs";
const AVISO = "rounded bg-amber-50 px-2 py-1 text-amber-800";
const HORA_MS = 3_600_000;
const hojeCivil = () => new Date().toLocaleDateString("sv-SE");
const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Falha na requisição.");

export default function Boletim({ onAbrir }: { onAbrir: (sub: SubMet) => void }) {
  const edita = usePode("meteorologia");
  const [dia, setDia] = useState(hojeCivil);
  const [lista, setLista] = useState<BoletinsDoDia | null>(null);
  const [b, setB] = useState<Dados | null>(null);
  const [historico, setHistorico] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [editando, setEditando] = useState<Record<string, string>>({}); // campo → texto ainda não salvo
  const [numeroNovo, setNumeroNovo] = useState<string | null>(null);
  const [agora, setAgora] = useState(() => Date.now()); // relógio do aviso de dados antigos
  const pedido = useRef(0);
  useEffect(() => intervaloVisivel(() => setAgora(Date.now()), 60_000), []);

  /** Abre um dia (e, nele, um boletim: o pedido, o rascunho ou o último). */
  const abrir = useCallback(async (d: string, id?: number) => {
    const n = ++pedido.current;
    try {
      const l = await fetchBoletins(d);
      const doDia = l.boletins.find((x) => x.id === id) ?? l.boletins.at(-1);
      const x = doDia ? await fetchBoletim(doDia.id) : null;
      if (n !== pedido.current) return;
      setLista(l);
      setB(x);
      setErro(null);
    } catch (e) {
      if (n === pedido.current) setErro(mensagem(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void abrir(hojeCivil());
  }, [abrir]);
  // rascunho aberto acompanha o painel (panorama validado agora, risco que mudou)
  const vivo = b && !b.enviado_em && !b.importado ? b.id : null;
  useEffect(() => {
    if (!vivo) return;
    return intervaloVisivel(() => {
      const n = pedido.current;
      fetchBoletim(vivo).then((x) => { if (n === pedido.current) setB(x); }).catch(() => undefined);
    }, 120_000);
  }, [vivo]);

  const sujo = Object.keys(editando).length > 0 || numeroNovo !== null;
  const ir = (d: string | undefined, id?: number) => {
    if (sujo && !window.confirm("Há textos não salvos. Sair assim mesmo?")) return;
    setEditando({});
    setNumeroNovo(null);
    setHistorico(false);
    setDia(d ?? hojeCivil());
    void abrir(d ?? hojeCivil(), id);
  };
  /** Grava e mostra o que o servidor devolveu. `true` = deu certo. */
  const executar = async (f: () => Promise<Dados | null>): Promise<boolean> => {
    setOcupado(true);
    const n = ++pedido.current;
    try {
      const x = await f();
      const d = x?.data ?? dia;
      const l = await fetchBoletins(d);
      if (n !== pedido.current) return true;
      setDia(d);
      setLista(l);
      setB(x);
      setErro(null);
      return true;
    } catch (e) {
      setErro(mensagem(e));
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const largar = (campo: string) => setEditando((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== campo)));

  const enviado = !!b?.enviado_em;
  const altera = edita && !!b && !enviado && !b.importado;
  const texto = b && !b.importado ? textoBoletim(b) : "";
  const faltam = b && !b.importado ? [...(b.panorama ? [] : ["panorama que valha nesta hora"]), ...(b.chuva?.validada ? [] : ["validação dos acumulados"])] : [];
  const velho = altera && agora - new Date(b.referencia).getTime() > HORA_MS;
  const enviar = () => {
    if (!b) return;
    if (faltam.length && !window.confirm(`Ainda falta: ${faltam.join(" e ")}.\n\nMarcar como enviado mesmo assim?`)) return;
    void executar(() => acaoBoletim(b.id, "enviar"));
  };
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  const secao = (s: SecaoBoletim) => (
    <Secao
      key={s.campo} s={s} altera={altera} ocupado={ocupado} rascunho={editando[s.campo]} onMudar={(v) => setEditando((x) => ({ ...x, [s.campo]: v }))} onDesistir={() => largar(s.campo)}
      onSalvar={async (v) => { if (b && (await executar(() => mudarBoletim(b.id, { textos: { [s.campo]: v } })))) largar(s.campo); }}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <BarraDias rotulo="Dia" dia={dia} hoje={hojeCivil()} onIr={(d) => ir(d)} historico={historico} onHistorico={setHistorico}>
        {lista?.boletins.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === b?.id} onClick={() => x.id !== b?.id && ir(dia, x.id)} className={`h-9 whitespace-nowrap rounded border px-3 font-semibold sm:h-8 ${x.id === b?.id ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>
            {numeroBoletim(x)} · {horaH(x.referencia)}{x.enviado_em ? "" : " (rascunho)"}
          </button>
        ))}
        {edita && lista && !lista.aberto && (
          <button type="button" disabled={ocupado} onClick={() => void executar(criarBoletim)} className={`${AZUL} h-9 whitespace-nowrap sm:h-8`}><Plus size={14} /> Novo boletim (nº {lista.proximo}/{lista.ano})</button>
        )}
      </BarraDias>
      {historico && <Historico tipo="boletim" onAbrir={({ ref: x }) => ir(x.data, x.id)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
        {erro && <p role="alert" className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
        {!lista && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
        {lista?.aberto && lista.aberto.id !== b?.id && (
          <p className={`${AVISO} flex flex-wrap items-center gap-2 text-xs`}>O boletim {numeroBoletim(lista.aberto)}, de {dataLonga(lista.aberto.data)}, ainda está em rascunho.
            <button type="button" onClick={() => ir(lista.aberto!.data, lista.aberto!.id)} className={SIMPLES}>Abrir o rascunho</button>
          </p>
        )}
        {lista && !b && <p className="rounded bg-gray-50 p-3 text-sm text-gray-600">Nenhum boletim extraordinário neste dia.{edita && !lista.aberto ? " Toque em “Novo boletim”: o número, a data e a hora entram sozinhos." : ""}</p>}
        {b?.importado && <TextoImportado titulo="Boletim extraordinário" numero={b.numero} ano={b.ano} em={b.enviado_em} texto={b.texto_original} repetidoEm={b.repetido_em} />}
        {b && !b.importado && b.chuva && (
          <>
            <div className={QUADRO}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold">Boletim extraordinário {numeroNovo === null && numeroBoletim(b)}</h2>
                {numeroNovo !== null ? (
                  <form className="flex items-center gap-1.5" onSubmit={async (e) => { e.preventDefault(); if (await executar(() => mudarBoletim(b.id, { numero: numeroNovo }))) setNumeroNovo(null); }}>
                    <input autoFocus value={numeroNovo} onChange={(e) => setNumeroNovo(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={5} aria-label="Número" className="w-20 rounded border border-gray-300 px-2 py-1 text-sm font-bold" />/{b.ano}
                    <button type="submit" disabled={ocupado || !numeroNovo} className={SIMPLES}>Salvar</button>
                    <button type="button" onClick={() => setNumeroNovo(null)} className={SIMPLES}>Desistir</button>
                  </form>
                ) : altera && <button type="button" onClick={() => setNumeroNovo(String(b.numero ?? ""))} title="O número é automático. Corrija só se um boletim saiu fora do painel." className="text-xs text-gray-600 underline hover:text-gray-900">Corrigir número</button>}
                <span className="text-sm text-gray-700">{dataLonga(b.data)}, {horaH(b.referencia)}</span>
                {altera && (
                  <button type="button" disabled={ocupado} onClick={() => (!b.chuva?.validada || window.confirm("A hora muda para agora, e os acumulados precisam ser validados de novo. Continuar?")) && void executar(() => acaoBoletim(b.id, "atualizar"))} className={SIMPLES}>
                    <RefreshCw size={12} /> Atualizar para agora
                  </button>
                )}
                <BarraDeslizante className="sm:ml-auto" linha="gap-1.5">
                  <button type="button" onClick={copiar} className={`${SIMPLES} py-1.5`}>{copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}</button>
                  {altera && <button type="button" disabled={ocupado} onClick={() => window.confirm(`Descartar o rascunho do boletim ${numeroBoletim(b)}? O número volta a ficar livre.`) && void executar(async () => { await descartarBoletim(b.id); setEditando({}); return null; })} className={`${SIMPLES} py-1.5`}><Trash2 size={13} /> Descartar</button>}
                  {altera && <button type="button" disabled={ocupado || sujo} title={sujo ? "Salve os textos primeiro" : undefined} onClick={enviar} className={AZUL}><Send size={13} /> Marcar como enviado</button>}
                </BarraDeslizante>
              </div>
              {b.repetido_em && <p className={AVISO}>O número {b.numero} também saiu em {dataLonga(b.repetido_em)}. Confira.</p>}
              {velho && <p className={AVISO}>Os dados são das {horaH(b.referencia)}. Se o boletim ainda vai sair, use “Atualizar para agora”.</p>}
              <p className="text-gray-600">
                {enviado ? (
                  <><b className="text-emerald-700">Enviado às {hhmm(b.enviado_em)} por {b.enviado_por}.</b> Está guardado como saiu e no livro de ocorrências.{" "}
                    {edita && <button type="button" disabled={ocupado} onClick={() => void executar(() => acaoBoletim(b.id, "desfazer"))} className="underline hover:text-gray-900">Desfazer</button>}</>
                ) : "Depois de divulgar, marque como enviado: o painel guarda o boletim como saiu e põe a linha no livro de ocorrências."}
              </p>
              {edita && (
                <div className="flex flex-wrap items-center gap-2">
                  <EnvioTelegram tipo="boletim" titulo={`Boletim extraordinário ${numeroBoletim(b)} · ${dataLonga(b.data)}, ${horaH(b.referencia)}`} legenda={texto} soTexto impedido={sujo ? "Salve os textos primeiro." : null} aviso={!enviado && faltam.length ? `Ainda falta: ${faltam.join(" e ")}.` : undefined} />
                </div>
              )}
            </div>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <div className="min-w-0 space-y-3">
                <section className={QUADRO}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold">Cenário atual e futuro</h3>
                    {b.panorama && <b className="text-emerald-700">Panorama das {horaH(b.panorama.inicio)}, validado por {b.panorama.por}</b>}
                    <button type="button" onClick={() => onAbrir("panorama")} className={`${SIMPLES} ml-auto`}>Abrir o panorama</button>
                  </div>
                  {b.panorama ? (
                    <>
                      <p><b>Cenário atual:</b> {b.panorama.conteudo.atual_texto || "sem texto"}</p>
                      <p><b>Cenário futuro ({ateAs(b.panorama.fim, b.referencia)}):</b> {b.panorama.conteudo.futuro_texto || "sem texto"}</p>
                    </>
                  ) : <p className={AVISO}>Nenhum panorama validado cobre as {horaH(b.referencia)}. Valide um (pode ser em “outro horário”), e ele entra aqui sozinho. Sem ele, o boletim sai sem os cenários.</p>}
                </section>
                <Chuva b={b} altera={altera} ocupado={ocupado} executar={executar} />
                {b.secoes?.map(secao)}
              </div>
              <div className="min-w-0">
                <h3 className="mb-1 text-xs font-bold">Como o texto vai ficar</h3>
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed">{texto}</pre>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Um risco, os alertas ou as sirenes: o texto do painel, que a equipe pode corrigir. */
function Secao({ s, altera, ocupado, rascunho, onMudar, onSalvar, onDesistir }: {
  s: SecaoBoletim; altera: boolean; ocupado: boolean; rascunho?: string; onMudar: (v: string) => void; onSalvar: (v: string | null) => void; onDesistir: () => void;
}) {
  const aberto = altera && rascunho !== undefined;
  return (
    <section className={QUADRO}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold">{s.titulo}</h3>
        {s.editado && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-900">Corrigido pela equipe</span>}
        {altera && !aberto && (
          <span className="ml-auto flex gap-1.5">
            {s.editado && <button type="button" disabled={ocupado} onClick={() => onSalvar(null)} className={SIMPLES}><Undo2 size={12} /> Voltar ao do painel</button>}
            <button type="button" onClick={() => onMudar(s.texto)} className={SIMPLES}><Pencil size={12} /> {s.texto ? "Corrigir" : "Escrever"}</button>
          </span>
        )}
      </div>
      {aberto ? (
        <>
          <textarea autoFocus value={rascunho} maxLength={4000} rows={Math.min(10, Math.max(3, rascunho.split("\n").length + 1))} aria-label={s.titulo} onChange={(e) => onMudar(e.target.value)} className="w-full rounded border border-gray-300 px-2 py-1 text-sm leading-snug" />
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={ocupado} onClick={() => onSalvar(rascunho)} className={AZUL}>Salvar</button>
            <button type="button" onClick={onDesistir} className={`${SIMPLES} py-1.5`}>Desistir</button>
            <span className="text-gray-500">Em branco, a seção não entra no boletim.</span>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <p className="min-w-0 flex-1 basis-52 whitespace-pre-line break-words">{s.texto || <span className="text-gray-500">Nada neste momento: não entra no boletim.</span>}</p>
          {s.mapa && s.texto && <div className="w-40 text-[9px]"><MapaRiscoBriefing mapa={s.mapa} legenda={false} /></div>}
        </div>
      )}
      {altera && s.nota && <p className="text-gray-600">{s.nota}</p>}
    </section>
  );
}

const MODOS: { modo: ModoChuva; rotulo: string }[] = [{ modo: "24h", rotulo: "24 horas" }, { modo: "1h", rotulo: "1 hora" }];

/** Acumulados do boletim: 24 h em duas faixas ou 1 h, com "Tirar do boletim" para o dado suspeito e a validação da meteorologia. */
function Chuva({ b, altera, ocupado, executar }: { b: Dados; altera: boolean; ocupado: boolean; executar: (f: () => Promise<Dados | null>) => Promise<boolean> }) {
  const c = b.chuva!;
  const [fim, setFim] = useState<string | null>(null);
  const atual = paraInputLocal(c.fim);
  const n = c.faixas.reduce((t, f) => t + f.itens.length, 0);
  return (
    <section className={QUADRO}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold">{tituloChuva(c, b.referencia)}</h3>
        {c.validada ? <b className="text-emerald-700">Validados por {c.validada.por} às {hhmm(c.validada.em)}</b> : <b className="text-amber-700">{b.enviado_em ? "Saiu sem validação" : "Aguardando validação"}</b>}
        {altera && (!c.validada || c.mudou) && <button type="button" disabled={ocupado} onClick={() => void executar(() => acaoBoletim(b.id, "validar"))} className={`${AZUL} ml-auto px-2 py-1`}><Check size={12} /> {c.mudou ? "Atualizar e validar" : "Validar acumulados"}</button>}
      </div>
      {altera && (
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período da chuva" className="flex">
            {MODOS.map((m, i) => (
              <button key={m.modo} type="button" disabled={ocupado} aria-pressed={c.modo === m.modo} onClick={() => c.modo !== m.modo && void executar(() => mudarBoletim(b.id, { chuva_modo: m.modo }))} className={`h-9 border px-3 font-semibold sm:h-8 ${i ? "rounded-r border-l-0" : "rounded-l"} ${c.modo === m.modo ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>{m.rotulo}</button>
            ))}
          </div>
          <label className="flex items-center gap-1.5">até
            <input type="datetime-local" value={fim ?? atual} min={paraInputLocal(new Date(new Date(b.referencia).getTime() - 24 * HORA_MS).toISOString())} max={paraInputLocal(b.referencia)} onChange={(e) => setFim(e.target.value)} className="h-9 rounded border border-gray-300 px-2 text-sm sm:h-8" />
          </label>
          {fim && fim !== atual && <button type="button" disabled={ocupado} onClick={async () => { if (await executar(() => mudarBoletim(b.id, { chuva_fim: fim }))) setFim(null); }} className={`${SIMPLES} h-9 sm:h-8`}>Calcular</button>}
        </div>
      )}
      {altera && c.mudou && <p className={AVISO}>Chegaram leituras novas depois da validação. O boletim continua com os valores validados.</p>}
      {!n && !c.com_leitura && <p className={AVISO}>Nenhuma estação tem leitura neste período. Isso é falta de dado, e não falta de chuva: confira as redes antes de enviar.</p>}
      {!n && c.com_leitura > 0 && <p className="text-gray-600">Nenhum município {c.modo === "1h" ? "passou de 40 mm em 1 hora" : "chegou a 50 mm em 24 horas"} neste período ({c.com_leitura} estações com leitura): a seção não entra no boletim.</p>}
      {c.faixas.filter((f) => f.itens.length).map((f) => (
        <div key={f.rotulo} className="overflow-hidden rounded border border-gray-200">
          <div className="bg-gray-50 px-2 py-1 font-semibold">{f.rotulo} · {f.itens.length} {f.itens.length === 1 ? "município" : "municípios"}</div>
          <ul className="divide-y divide-gray-100">
            {f.itens.map((i) => (
              <li key={i.station_id} className="flex items-center gap-2 px-2 py-1">
                <span className="min-w-0 flex-1"><b>{i.municipio}</b><span className="block text-[11px] text-gray-500">{i.estacao} · {i.fonte_rotulo}</span></span>
                <b className="whitespace-nowrap tabular-nums">{fmtMm(i.valor)} mm</b>
                {altera && <button type="button" disabled={ocupado} title={`Dado suspeito: deixar ${i.estacao} fora deste boletim`} onClick={() => void executar(() => acaoBoletim(b.id, "tirar", { station_id: i.station_id }))} className={`${SIMPLES} whitespace-nowrap`}><ImageOff size={12} /> Tirar do boletim</button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!!c.fora.length && (
        <div className="rounded bg-gray-50 p-2">
          <div className="mb-1 font-semibold">Fora deste boletim <span className="font-normal text-gray-500">(o resto do painel continua usando o dado)</span></div>
          <ul className="space-y-1">
            {c.fora.map((x) => (
              <li key={x.station_id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span><b>{x.municipio}</b> · {x.estacao} · <span className="tabular-nums line-through">{fmtMm(x.valor)} mm</span> <span className="text-gray-500">em {x.modo === "1h" ? "1 h" : "24 h"}, tirado por {x.por} às {hhmm(x.em)}</span></span>
                {altera && <button type="button" disabled={ocupado} onClick={() => void executar(() => acaoBoletim(b.id, "devolver", { station_id: x.station_id }))} className={`${SIMPLES} ml-auto`}><Undo2 size={12} /> Colocar de volta</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
