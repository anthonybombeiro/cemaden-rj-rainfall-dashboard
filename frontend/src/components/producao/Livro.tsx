"use client";

import { Check, ChevronLeft, ChevronRight, Clipboard, Eye, EyeOff, Mail, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import PendenciasTecnicas from "@/components/producao/PendenciasTecnicas";
import RegistrarEnvio from "@/components/producao/RegistrarEnvio";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { AjusteLinha, assuntoLivro, Bloco, comOperadorPadrao, dataCurta, enviarLivro, fetchLivro, fraseEnvio, LinhaLivro, linhasLivro, LivroResposta, OcorrenciaLivre, pendenciasLivro, RegistroLivro, salvarLivro, textoLivro, TIPOS_OCORRENCIA } from "@/lib/producaoMet";
import { SePode } from "@/lib/permissoes";

/** Livro de ocorrências (L.O.) e passagem de plantão. Um registro por turno (07 h → 07 h), em duas seções (07h-19h e 19h-07h), no formato dos e-mails
 * reais da equipe. Informativos, avisos, envios da Idap e marcas do checklist entram sozinhos e continuam entrando depois de salvo; o técnico corrige a
 * hora ou o texto de cada linha, oculta o que não vai e acrescenta as demais. Livros antigos (formato 1) aparecem com o texto como foi salvo. */
const somaDias = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00`).getTime() + n * 86_400_000).toLocaleDateString("sv-SE");
const dataExtenso = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const VAZIO: RegistroLivro = { plantao: "", operador: "", tecnico_encerra: "", hora_encerra: "07:00", tecnico_inicia: "", hora_inicia: "07:00", ocorrencias: [], texto: "", atualizado_por: "", atualizado_em: "", formato: 2, operador_noite: "", ajustes: {}, observacao: "", texto_enviado: "" };
const BLOCOS: { id: Bloco; titulo: string }[] = [{ id: "dia", titulo: "07h às 19h" }, { id: "noite", titulo: "19h às 07h" }];
const CAMPO = "w-full rounded border border-gray-300 px-2 py-1 text-sm";
/** O que o técnico edita (sem o texto gerado nem quem salvou): serve para saber se há alteração não salva. */
const editavel = (r: RegistroLivro) => JSON.stringify([r.formato, r.operador, r.operador_noite, r.tecnico_inicia, r.ocorrencias, r.ajustes, r.observacao, r.formato === 1 ? r.texto : ""]);

function Copiar({ rotulo, texto }: { rotulo: string; texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 2000);
        } catch {
          /* sem permissão para a área de transferência */
        }
      }}
      className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-semibold hover:bg-gray-50"
    >
      {ok ? <Check size={13} /> : <Clipboard size={13} />} {ok ? "Copiado" : rotulo}
    </button>
  );
}

/** Uma linha do livro. A hora só vale ao sair do campo: ela muda a linha de lugar (e de seção). */
function Linha({ l, tipo, onAjuste, onLivre, onRemover }: { l: LinhaLivro; tipo?: string; onAjuste: (a: AjusteLinha | null) => void; onLivre: (o: Partial<OcorrenciaLivre>) => void; onRemover: () => void }) {
  const auto = l.auto;
  const mudarHora = (campo: HTMLInputElement) => {
    if (campo.value === l.hora) return;
    if (!auto) return onLivre({ hora: campo.value });
    onAjuste({ hora: campo.value || undefined });
    if (!campo.value) campo.value = auto.hora; // apagar a hora = voltar à do painel
  };
  const corrigida = !!auto && (l.hora !== auto.hora || l.texto !== auto.texto);
  return (
    <li className={l.oculta ? "opacity-50" : ""}>
      <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
        {l.mostraHora ? (
          <input key={l.hora} type="time" aria-label="Hora" defaultValue={l.hora} disabled={l.oculta} onBlur={(e) => mudarHora(e.target)} className={`w-28 shrink-0 rounded border px-1 py-1 text-sm ${auto && !l.hora ? "border-amber-500 bg-amber-50" : "border-gray-300"}`} />
        ) : <span className="w-28 shrink-0 text-center text-xs text-gray-500">sem hora</span>}
        {!auto && (
          <select value={tipo} aria-label="Tipo" onChange={(e) => onLivre({ tipo: e.target.value })} className="w-40 shrink-0 rounded border border-gray-300 px-1 py-1.5 text-xs">
            {TIPOS_OCORRENCIA.map((t) => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
          </select>
        )}
        <input value={l.texto} aria-label="Ocorrência" disabled={l.oculta} onChange={(e) => (auto ? onAjuste({ texto: e.target.value }) : onLivre({ texto: e.target.value }))} placeholder="Ex.: Radar do Inea indisponível" className={`${CAMPO} min-w-0 ${l.oculta ? "line-through" : ""}`} />
        {corrigida && <button type="button" onClick={() => onAjuste(null)} className="shrink-0 rounded border p-1.5 text-gray-500 hover:bg-gray-50" aria-label="Voltar ao que o painel preencheu" title="Voltar ao que o painel preencheu"><RotateCcw size={13} /></button>}
        {auto ? (
          <button type="button" onClick={() => onAjuste({ oculta: !l.oculta })} className="shrink-0 rounded border p-1.5 text-gray-500 hover:bg-gray-50" aria-label={l.oculta ? "Voltar a mostrar no e-mail" : "Não incluir no e-mail"} title={l.oculta ? "Voltar a mostrar no e-mail" : "Não incluir no e-mail"}>{l.oculta ? <EyeOff size={13} /> : <Eye size={13} />}</button>
        ) : (
          <button type="button" onClick={onRemover} className="shrink-0 rounded border p-1.5 text-gray-500 hover:bg-gray-50" aria-label="Remover"><Trash2 size={13} /></button>
        )}
      </div>
      {auto?.nota && !corrigida && <p className="mt-0.5 pl-1 text-[11px] text-amber-700">{auto.nota}</p>}
    </li>
  );
}

export default function Livro() {
  const [resp, setResp] = useState<LivroResposta | null>(null);
  const [f, setF] = useState<RegistroLivro>(VAZIO);
  const [base, setBase] = useState<RegistroLivro>(VAZIO); // como o livro abriu ou foi salvo: compara para saber se há alteração
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState<string | null>(null);
  const [turno, setTurno] = useState<string | undefined>(undefined);
  const [turnoAtual, setTurnoAtual] = useState<string | null>(null); // data do turno em andamento: limite do controle de datas

  const carregar = useCallback(async () => {
    try {
      const r = await fetchLivro(turno);
      setResp(r);
      if (!turno) setTurnoAtual(r.data);
      const aberto = comOperadorPadrao(r.registro ?? VAZIO, r.usuario_atual, !turno);
      setF(aberto);
      setBase(aberto);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar o livro.");
    }
  }, [turno]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // Só as linhas automáticas e as pendências são atualizadas de tempos em tempos: o que o técnico está digitando não muda.
  const dataAberta = resp?.data;
  const atualizarLinhas = useCallback(async () => {
    if (!dataAberta) return;
    const r = await fetchLivro(dataAberta).catch(() => null); // falha momentânea: tenta de novo no próximo ciclo
    if (r) setResp((x) => (x && x.data === r.data ? { ...x, linhas: r.linhas, pendencias: r.pendencias, pendencias_tecnicas: r.pendencias_tecnicas } : x));
  }, [dataAberta]);
  useEffect(() => intervaloVisivel(atualizarLinhas, 60_000), [atualizarLinhas]);

  const antigo = f.formato === 1 && !!f.texto; // livro salvo antes das duas seções
  const linhas = useMemo(() => (resp ? linhasLivro(f, resp.linhas) : []), [resp, f]);
  const texto = useMemo(() => (!resp ? "" : antigo ? f.texto : textoLivro(f, resp)), [resp, f, antigo]);
  const pendencias = useMemo(() => (resp && !antigo ? pendenciasLivro(f, resp) : []), [resp, f, antigo]);
  const assunto = resp ? assuntoLivro(resp.data) : "";
  const set = <K extends keyof RegistroLivro>(k: K, v: RegistroLivro[K]) => setF((x) => ({ ...x, [k]: v }));
  const ajustar = (l: LinhaLivro, a: AjusteLinha | null) => setF((x) => {
    const { [l.id]: atual, ...resto } = x.ajustes;
    const novo: AjusteLinha = a ? { ...atual, ...a } : { oculta: atual?.oculta };
    // Igual ao que o painel preencheu = sem correção: a linha volta a acompanhar o painel.
    if (!novo.hora || novo.hora === l.auto?.hora) delete novo.hora;
    if (novo.texto === l.auto?.texto) delete novo.texto;
    if (!novo.oculta) delete novo.oculta;
    return { ...x, ajustes: Object.keys(novo).length ? { ...resto, [l.id]: novo } : resto };
  });
  const mudarLivre = (i: number, o: Partial<OcorrenciaLivre>) => setF((x) => ({ ...x, ocorrencias: x.ocorrencias.map((y, k) => (k === i ? { ...y, ...o } : y)) }));

  const gravar = async () => {
    if (!resp) return;
    // Texto apagado = a linha não vai no e-mail.
    const ajustes = Object.fromEntries(Object.entries(f.ajustes).map(([k, a]) => [k, a.texto !== undefined && !a.texto.trim() ? { hora: a.hora, oculta: true } : a]));
    const { registro } = await salvarLivro({ ...f, ajustes, formato: antigo ? 1 : 2, texto, data: resp.data });
    setResp((x) => (x && x.data === resp.data ? { ...x, registro } : x));
    setF(registro);
    setBase(registro);
  };
  const salvar = async () => {
    try {
      await gravar();
      setSalvo(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    }
  };
  // Trocar de data com edição não salva perderia o que foi digitado: confirma antes.
  const sujo = !!resp && editavel(f) !== editavel(base);
  const irPara = (iso: string | undefined) => {
    if (sujo && !window.confirm("Há alterações não salvas neste turno. Trocar de data mesmo assim?")) return;
    setSalvo(null);
    setRegistrando(false);
    setTurno(iso && iso !== turnoAtual ? iso : undefined);
  };
  const [registrando, setRegistrando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tom: "ok" | "erro"; msg: string } | null>(null);
  const hhmmData = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  // Salva o registro e envia o texto que está na tela. "teste" manda só para a conta remetente; o envio de verdade confirma a lista de destinatários.
  const enviar = async (teste: boolean) => {
    if (!resp) return;
    const lista = resp.destinatarios;
    if (!teste) {
      if (!lista.length) { setAviso({ tom: "erro", msg: "Nenhum destinatário configurado (Admin → Configuração do plantão)." }); return; }
      const jaEnviado = f.enviado_em ? `

ATENÇÃO: este turno já foi enviado em ${hhmmData(f.enviado_em)} por ${f.enviado_por}. Enviar de novo?` : "";
      const faltas = pendencias.length ? `CONFIRA ANTES DE ENVIAR:\n${pendencias.map((p) => `• ${p}`).join("\n")}\n\n` : "";
      if (!window.confirm(`${faltas}Enviar o Livro de ocorrências de ${dataCurta(resp.data)} por e-mail para ${lista.length} destinatário(s)?

${lista.join("\n")}${jaEnviado}`)) return;
    }
    setEnviando(true);
    setAviso(null);
    try {
      if (!teste) await gravar();
      const r = await enviarLivro({ data: resp.data, assunto, texto, teste, reenviar: !teste && !!f.enviado_em });
      setAviso({ tom: "ok", msg: teste ? `Teste enviado para ${r.enviado_para.join(", ")}.` : `Enviado para ${r.enviado_para.length} destinatário(s).` });
      if (!teste) await carregar();
    } catch (e) {
      setAviso({ tom: "erro", msg: e instanceof Error ? e.message : "Falha ao enviar." });
    } finally {
      setEnviando(false);
    }
  };
  const dataAtual = resp?.data ?? "";

  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2 className="mr-2 text-sm font-bold">Livro de ocorrências {resp ? `— plantão de ${dataCurta(resp.data)} (07h → 07h)` : ""}</h2>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm sm:ml-auto">
          <button type="button" aria-label="Turno anterior" disabled={!resp} onClick={() => resp && irPara(somaDias(dataAtual, -1))} className="rounded bg-gray-100 p-1.5 hover:bg-gray-200 disabled:opacity-40"><ChevronLeft size={16} /></button>
          <input type="date" value={dataAtual} max={turnoAtual ?? undefined} onChange={(e) => e.target.value && irPara(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1" />
          <button type="button" aria-label="Próximo turno" disabled={!resp || !turnoAtual || dataAtual >= turnoAtual} onClick={() => resp && irPara(somaDias(dataAtual, 1))} className="rounded bg-gray-100 p-1.5 hover:bg-gray-200 disabled:opacity-40"><ChevronRight size={16} /></button>
          <button type="button" disabled={!turno} onClick={() => irPara(undefined)} className="rounded border px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-40">Hoje</button>
        </div>
        {resp && <p className="w-full text-xs capitalize text-gray-600">{dataExtenso(resp.data)}{turno ? "" : " · turno em andamento"}</p>}
      </div>
      {erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
      {resp && (
        <>
          {antigo ? (
            <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="min-w-0 flex-1">Livro salvo no formato anterior. O texto abaixo está como foi salvo.</span>
              <button type="button" onClick={() => set("formato", 2)} className="rounded border border-amber-400 bg-white px-2 py-1 font-semibold hover:bg-amber-100">Refazer em duas seções</button>
            </div>
          ) : (
            <>
              <PendenciasTecnicas key={resp.data} data={resp.data} itens={resp.pendencias_tecnicas} categorias={resp.categorias_pendencia} onMudou={atualizarLinhas} />
              {registrando ? (
                <RegistrarEnvio
                  autonomos={resp.autonomos} autonomosSms={resp.autonomos_sms} horaInicial={turno ? "" : new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} onFechar={() => setRegistrando(false)}
                  onRegistrar={(envio, hora) => { set("ocorrencias", [...f.ocorrencias, { tipo: "envio", texto: fraseEnvio(envio), hora, bloco: "", envio }]); setRegistrando(false); }}
                />
              ) : (
                <SePode area="meteorologia"><button type="button" onClick={() => setRegistrando(true)} className="inline-flex items-center gap-1 rounded border border-blue-300 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"><Plus size={12} /> Registrar envio de SMS, TV ou Cell Broadcast</button></SePode>
              )}
              <datalist id="tecnicos-livro">{resp.tecnicos.map((n) => <option key={n} value={n} />)}</datalist>
              {BLOCOS.map((b) => (
                <section key={b.id} className="space-y-2 rounded border border-gray-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold">{b.titulo}</h3>
                    <label className="flex min-w-0 flex-1 basis-64 items-center gap-1.5 text-xs"><span className="shrink-0">Técnico em Meteorologia</span>
                      {b.id === "dia"
                        ? <input list="tecnicos-livro" value={f.operador} onChange={(e) => set("operador", e.target.value)} className={CAMPO} />
                        : <input list="tecnicos-livro" value={f.operador_noite} onChange={(e) => set("operador_noite", e.target.value)} placeholder={f.operador ? `${f.operador} (o mesmo do dia)` : "vazio = o mesmo do dia"} className={CAMPO} />}
                    </label>
                    <button type="button" onClick={() => set("ocorrencias", [...f.ocorrencias, { tipo: "outra", texto: "", hora: "", bloco: b.id }])} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-gray-50"><Plus size={12} /> Adicionar</button>
                  </div>
                  <ul className="space-y-1.5">
                    {linhas.filter((l) => l.bloco === b.id).map((l) => (
                      <Linha
                        key={l.id} l={l} tipo={l.indice === undefined ? undefined : f.ocorrencias[l.indice].tipo} onAjuste={(a) => ajustar(l, a)}
                        onLivre={(o) => mudarLivre(l.indice!, o)} onRemover={() => set("ocorrencias", f.ocorrencias.filter((_, k) => k !== l.indice))}
                      />
                    ))}
                  </ul>
                  {!linhas.some((l) => l.bloco === b.id) && <p className="text-xs text-gray-500">Nada registrado no painel neste período.</p>}
                </section>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">Técnico que inicia o próximo plantão<input list="tecnicos-livro" value={f.tecnico_inicia} onChange={(e) => set("tecnico_inicia", e.target.value)} className={CAMPO} /></label>
                <label className="text-xs">Obs. (opcional)<textarea rows={2} value={f.observacao} onChange={(e) => set("observacao", e.target.value)} placeholder="Ex.: Internet instável durante a madrugada" className={CAMPO} /></label>
              </div>
            </>
          )}

          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold">Texto do e-mail</span>
              <span className="ml-auto flex flex-wrap gap-1.5">
                <Copiar rotulo="Copiar assunto" texto={assunto} />
                <Copiar rotulo="Copiar texto" texto={texto} />
                {resp.destinatarios.length > 0 && <Copiar rotulo="Copiar destinatários" texto={resp.destinatarios.join("; ")} />}
              </span>
            </div>
            <p className="mb-1 text-xs text-gray-600">Assunto: {assunto}</p>
            <textarea rows={antigo ? 14 : 20} aria-label="Texto do e-mail" readOnly={!antigo} value={texto} onChange={(e) => set("texto", e.target.value)} className={`${CAMPO} font-mono text-xs leading-snug ${antigo ? "" : "bg-gray-50"}`} />
            <p className="mt-1 text-[11px] text-gray-500">
              {antigo ? "" : "Para mudar o texto, edite as linhas acima. "}
              {resp.destinatarios.length ? `${resp.destinatarios.length} destinatário(s) configurado(s) no Admin.` : "Destinatários e assinatura do e-mail: cadastre em Admin → Configuração do plantão."} Depois de enviar, cole o corpo no arquivo “Livro de ocorrências – mês”.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <SePode area="meteorologia"><button type="button" onClick={salvar} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700">Salvar registro do turno</button></SePode>
            {salvo && <span className="text-emerald-700">Salvo às {salvo}</span>}
            {f.atualizado_por && !salvo && <span className="text-gray-500">Última edição: {f.atualizado_por}</span>}
          </div>
          {pendencias.length > 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <b>Confira antes de enviar</b> (o envio continua liberado):
              <ul className="mt-1 list-disc pl-5">{pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
            <SePode area="meteorologia"><button type="button" disabled={enviando} onClick={() => enviar(false)} className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><Mail size={13} /> {enviando ? "Enviando…" : "Enviar por e-mail"}</button></SePode>
            <SePode area="meteorologia"><button type="button" disabled={enviando} onClick={() => enviar(true)} className="rounded border px-2 py-1.5 hover:bg-gray-50 disabled:opacity-50" title="Manda este texto só para o e-mail de teste (Admin → Configuração do plantão), para conferir como chega">Enviar teste</button></SePode>
            {f.enviado_em && <span className="text-gray-600">Enviado em {hhmmData(f.enviado_em)} por {f.enviado_por}{f.enviado_para?.length ? ` para ${f.enviado_para.length} destinatário(s)` : ""}.</span>}
            {f.enviado_em && f.texto_enviado && f.texto_enviado.trim() !== texto.trim() && <span className="font-semibold text-amber-700">O texto mudou depois do envio.</span>}
            {aviso && <span className={aviso.tom === "ok" ? "text-emerald-700" : "text-red-700"}>{aviso.msg}</span>}
          </div>
        </>
      )}
      {!resp && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
    </div>
  );
}
