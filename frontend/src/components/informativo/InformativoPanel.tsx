"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Acompanhamento,
  acaoInformativo,
  criarInformativo,
  Detalhe,
  Estatisticas,
  fetchAcompanhamento,
  fetchEstatisticas,
  fetchInformativo,
  ehReenvio,
  fetchInformativos,
  IMPORTACAO,
  INTENSIDADES,
  ItemRegiao,
  gravidade,
  itemVazio,
  nomeRegiao,
  previaInformativo,
  Previa,
  RAJADAS,
  REGIOES_ORDEM,
  Resumo,
  salvarInformativo,
  urlExportar,
} from "@/lib/informativo";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { fmtDataHora } from "@/lib/nivelMonitoramento";

import ApoioChuva from "./ApoioChuva";
import type { AvisoNoMapa, RecomendacaoNoMapa } from "./MapaVigente";
import CardInformativo from "./CardInformativo";
import PublicarInformativo from "./PublicarInformativo";
import RadarCompartilhar from "./RadarCompartilhar";
import ValidarIdap from "./ValidarIdap";
import FilaRevisao from "./FilaRevisao";
import TextoLivreGuiado from "./TextoLivreGuiado";
import Verificacao from "./Verificacao";
import { AreaEdicao, SePode, usePode } from "@/lib/permissoes";

const MapaVigente = dynamic(() => import("./MapaVigente"), { ssr: false, loading: () => <div className="flex h-72 items-center justify-center text-sm text-gray-400">Carregando mapa…</div> });

/** Insere frases do texto livre guiado antes do rodapé ("Em caso de mudança de cenário…"). */
function comFrases(texto: string, frases: string[]): string {
  if (!frases.length) return texto;
  const bloco = frases.join("\n");
  const ponto = texto.indexOf("Em caso de mudança de cenário");
  const sem_fim = (t: string) => t.replace(/\n+$/, "");
  return ponto >= 0 ? `${sem_fim(texto.slice(0, ponto))}\n${bloco}\n\n${texto.slice(ponto)}` : `${sem_fim(texto)}\n${bloco}`;
}

/** A validade conta a partir do envio: a arte de um informativo ainda não enviado já sai com ela. */
function comValidadeDeAgora(d: Detalhe): Detalhe {
  const base = d.enviado_em ?? d.emitido_em;
  return d.vigente_ate && base ? { ...d, vigente_ate: new Date(Date.now() + Date.parse(d.vigente_ate) - Date.parse(base)).toISOString() } : d;
}

/** Chave da matriz usada para saber se algo mudou desde que o informativo foi aberto. */
function chaveDe (its: ItemRegiao[], ap: { regioes: string[]; intensidade: string; por: string }, fr: string[]) { return JSON.stringify({ i: its.filter((x) => x.chuva_atual || x.chuva_prevista), a: ap.regioes.length ? ap : null, f: fr }) }

type Sub = "compor" | "historico" | "verificacao";

const ESTADO: Record<Resumo["estado"], { rotulo: string; cor: string }> = {
  rascunho: { rotulo: "Rascunho", cor: "bg-gray-100 text-gray-700" },
  revisado: { rotulo: "Revisado", cor: "bg-sky-100 text-sky-800" },
  enviado: { rotulo: "Enviado", cor: "bg-emerald-100 text-emerald-800" },
  cancelado: { rotulo: "Cancelado", cor: "bg-red-100 text-red-800" },
};

/** Aba Produção → Meteorologia: compõe o informativo (texto no modelo do grupo de operadores), acompanha a vigência de 6 h e o relógio do radar, e guarda o
 * histórico. O painel só envia ao grupo do Telegram, pelo botão; nos outros canais registra o que a equipe enviou. */
export default function InformativoPanel() {
  const [sub, setSub] = useState<Sub>("compor");
  const [abertoId, setAbertoId] = useState<number | null>(null);
  const [publicar, setPublicar] = useState<Detalhe | null>(null);
  const [versao, setVersao] = useState(0); // muda depois do envio ao Telegram, para o compositor recarregar o informativo

  const abrir = (id: number) => {
    setPublicar(null);
    setAbertoId(id);
    setSub("compor");
  };
  const vaiPara = (s: Sub) => {
    setPublicar(null); // a arte aberta de um informativo não pode ficar por cima de outro
    setSub(s);
  };
  return (
    <div className="space-y-3">
      <BarraDeslizante ativo={sub} linha="gap-1.5 text-xs" rotulo="Informativo">
        {(["compor", "historico", "verificacao"] as Sub[]).map((s) => (
          <button key={s} type="button" data-ativo={sub === s} onClick={() => vaiPara(s)} className={`rounded-full px-3 py-1.5 font-medium ${sub === s ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
            {s === "compor" ? "Compor informativo" : s === "historico" ? "Histórico" : "Verificação"}
          </button>
        ))}
      </BarraDeslizante>
      {sub === "compor" && <AreaEdicao area="meteorologia"><Compor key={`${abertoId ?? "novo"}-${versao}`} id={abertoId} onSalvo={setAbertoId} onFechar={() => setAbertoId(null)} onPublicar={setPublicar} /></AreaEdicao>}
      {sub === "compor" && publicar && publicar.id === abertoId && <PublicarInformativo i={publicar} onEnviado={(d) => { setPublicar(d); setVersao((n) => n + 1); }} onClose={() => setPublicar(null)} />}
      {sub === "historico" && <Historico onAbrir={abrir} />}
      {sub === "verificacao" && <Verificacao />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ acompanhamento
/** Acompanhamento do informativo vigente (mapa, vigência de 6 h, radar, Idap, episódio e envios de hoje). Mora no Resumo 24 h (visível a todos);
 * sem `onNovo`/`onAbrir` ficam escondidos os botões de criar e de abrir no compositor, que só existem em Produção → Meteorologia → Informativo. */
export function Acompanhar({ onNovo, onAbrir, cardsAntes, cardsDepois, avisosMapa = [], recsMapa = [] }: {
  onNovo?: () => void;
  onAbrir?: (id: number) => void;
  /** Cards que vêm antes do informativo vigente (avisos meteorológicos: o aviso vigente é sempre o primeiro). */
  cardsAntes?: React.ReactNode;
  /** Cards depois do informativo vigente (recomendações de alarme ativas). */
  cardsDepois?: React.ReactNode;
  avisosMapa?: AvisoNoMapa[];
  recsMapa?: RecomendacaoNoMapa[];
}) {
  const edita = usePode("meteorologia");
  const [a, setA] = useState<Acompanhamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Detalhe | null>(null);
  const [radar, setRadar] = useState<Detalhe | null>(null);
  const [validar, setValidar] = useState<Detalhe | null>(null);
  const carregar = useCallback(() => fetchAcompanhamento().then(setA).catch((e) => setErro(e.message)), []);
  const acoes = { onAbrir, onMensagem: setMensagem, onRadar: setRadar, onValidar: edita ? setValidar : undefined, onCancelar: edita ? (d: Detalhe) => cancelar(d) : undefined };
  const cancelar = (d: Detalhe) => {
    const motivo = window.prompt(`Motivo do cancelamento do informativo nº ${d.numero}/${d.ano} (ele não é apagado):`);
    if (motivo) acaoInformativo(d.id, "cancelar", { motivo }).then(carregar).catch((e) => setErro(e.message));
  };
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 60_000);
    return () => clearInterval(t);
  }, [carregar]);
  const v = a?.vigente ?? null;
  const temMapa = !!v || avisosMapa.length > 0 || recsMapa.length > 0;
  const temCards = !!v || !!cardsAntes || !!cardsDepois;
  return (
    <div className="space-y-3 text-sm">
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      {a && onNovo && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-gray-600">Próximo número: <b>{a.proximo_numero.numero}/{a.proximo_numero.ano}</b>{a.rascunhos > 0 && ` · ${a.rascunhos} rascunho(s) em aberto`}</span>
          <button type="button" onClick={onNovo} className="rounded bg-gray-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-700">Novo informativo</button>
        </div>
      )}
      {!a && !erro && <p className="text-sm text-gray-500">Carregando…</p>}
      {temMapa && <div className="overflow-hidden rounded-lg border border-gray-200 bg-white p-2 shadow-sm"><MapaVigente itens={v?.itens ?? []} avisos={avisosMapa} recomendacoes={recsMapa} /></div>}
      {temCards && (
        <>
          <h3 className="text-sm font-bold text-gray-700">Vigente agora</h3>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3 lg:[grid-auto-rows:1fr]">
            {cardsAntes}
            {v && <CardInformativo i={v} destaque acoes={acoes} rodape={
              <div className="mt-2 space-y-1 rounded border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-950">
                <p>Vale por mais <b>{Math.floor(v.minutos_restantes / 60)} h {v.minutos_restantes % 60} min</b>.</p>
                <p className={v.radar_atrasado ? "font-semibold text-red-700" : ""}>Radar: reenviar a cada {v.radar_intervalo_min} min ({v.radar_faixa.replace("_", " ")}) — próximo até {fmtDataHora(v.radar_proximo_em)}{v.radar_atrasado ? " (ATRASADO)" : ""}.</p>
                {v.sms_pendentes.length > 0 && <p className="text-amber-800">SMS (IDAP) ainda não marcado como enviado: {v.sms_pendentes.map(nomeRegiao).join(", ")}.</p>}
                {v.regioes_sem_informacao.length > 0 && <p className="text-gray-600">Sem informação: {v.regioes_sem_informacao.map(nomeRegiao).join(", ")}.</p>}
              </div>
            } />}
            {cardsDepois}
          </div>
        </>
      )}
      {a && !v && <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-gray-700">Nenhum informativo vigente (valem 6 h a partir do envio).</p>}
      {a?.emitir?.motivo && (
        <p className={`rounded-md border p-2.5 font-semibold ${a.emitir.urgencia === "alta" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          {a.emitir.emitir ? (a.emitir.urgencia === "alta" ? "Emitir agora: " : "Considere emitir: ") : ""}{a.emitir.motivo}
        </p>
      )}
      {a && Object.keys(a.chuva_atual).length > 0 && (
        <p className="text-xs text-gray-700">
          Chuva nas estações (última hora): {Object.entries(a.chuva_atual).sort((x, y) => y[1].max_1h_mm - x[1].max_1h_mm).map(([r, c]) => `${nomeRegiao(r)} ${c.rotulo.toLowerCase()} (${c.max_1h_mm} mm/h)`).join(" · ")}
        </p>
      )}
      {a && a.episodio.length > 0 && (
        <>
          <h3 className="text-sm font-bold text-gray-700">Anteriores deste episódio de mau tempo ({a.episodio.length})</h3>
          <p className="-mt-2 text-xs text-gray-500">Sequência de envios sem pausa maior que 12 h.</p>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {a.episodio.map((e) => <CardInformativo key={e.id} i={e} acoes={acoes} />)}
          </div>
        </>
      )}
      {a && <div>
        <p className="mb-1 text-xs font-semibold text-gray-700">Informativos de hoje ({a.hoje.length})</p>
        {a.hoje.length === 0 ? <p className="text-xs text-gray-500">Nenhum informativo hoje.</p> : (
          <ul className="space-y-1 text-xs">
            {a.hoje.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 bg-white px-2 py-1.5">
                <b>nº {i.numero}/{i.ano}</b>
                <span>{i.emitido_em ? fmtDataHora(i.emitido_em) : "—"}</span>
                <span className={`rounded px-1.5 py-0.5 ${ESTADO[i.estado].cor}`}>{ESTADO[i.estado].rotulo}</span>
                <span className="min-w-0 flex-1 truncate text-gray-600">{i.regioes.map(nomeRegiao).join(", ") || "—"}</span>
                {onAbrir && <button type="button" onClick={() => onAbrir(i.id)} className="rounded border border-gray-300 px-2 py-0.5 hover:bg-gray-50">Abrir</button>}
              </li>
            ))}
          </ul>
        )}
      </div>}
      {mensagem && <PublicarInformativo i={mensagem} onEnviado={(d) => { setMensagem(d); carregar(); }} onClose={() => setMensagem(null)} />}
      {radar && <RadarCompartilhar det={radar} onAtualiza={(d) => { setRadar(d); carregar(); }} onClose={() => setRadar(null)} />}
      {validar && <ValidarIdap det={validar} onAtualiza={(d) => { setValidar(d); carregar(); }} onClose={() => setValidar(null)} />}
      {a && a.lacunas.length > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
          Há números faltando na sequência de {a.ano}: <b>{a.lacunas.slice(0, 20).join(", ")}{a.lacunas.length > 20 ? "…" : ""}</b>. Pode ser informativo emitido fora do painel — confira antes de preencher.
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ compositor
function Compor({ id, onSalvo, onFechar, onPublicar }: { id: number | null; onSalvo: (id: number) => void; onFechar: () => void; onPublicar: (d: Detalhe) => void }) {
  const [det, setDet] = useState<Detalhe | null>(null);
  const [itens, setItens] = useState<ItemRegiao[]>(REGIOES_ORDEM.map(itemVazio));
  const [aprox, setAprox] = useState({ regioes: [] as string[], intensidade: "", por: "" });
  const [texto, setTexto] = useState("");
  const [manual, setManual] = useState(false);
  const [frases, setFrases] = useState<string[]>([]);
  const ultimo = useRef<Detalhe | null>(null);
  // "foto" da matriz ao abrir um informativo salvo: enquanto nada mudar, o texto gravado vale (a prévia não o sobrescreve)
  const chaveInicial = useRef<string | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const bloqueado = det ? det.estado === "enviado" || det.estado === "cancelado" : false;

  const aplica = useCallback((d: Detalhe) => {
    setDet(d);
    setFrases([]);
    const itensDe = REGIOES_ORDEM.map((r) => d.itens.find((i) => i.regiao === r) ?? itemVazio(r));
    chaveInicial.current = chaveDe(itensDe, d.aproximacao, []);
    setItens(itensDe);
    setAprox(d.aproximacao);
    setTexto(d.texto);
    setManual(d.editado_a_mao || d.texto_livre);
  }, []);
  useEffect(() => {
    if (id) fetchInformativo(id).then(aplica).catch((e) => setMsg({ tipo: "erro", texto: e.message }));
  }, [id, aplica]);

  // prévia ao vivo (não salva): 400 ms depois da última alteração
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (bloqueado || (id && !det)) return; // informativo já salvo: o texto vem do servidor (a prévia em branco não pode sobrescrevê-lo)
    let vivo = true;
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => {
      previaInformativo({ itens: itens.filter((i) => i.chuva_atual || i.chuva_prevista), aproximacao: aprox.regioes.length ? aprox : undefined, numero: det?.numero, ano: det?.ano, emitido_em: det?.emitido_em ?? undefined })
        .then((p) => { if (!vivo) return; setPrevia(p); if (!manual && !(det && chaveDe(itens, aprox, frases) === chaveInicial.current)) setTexto(comFrases(p.texto, frases)); })
        .catch(() => undefined);
    }, 400);
    return () => { vivo = false; if (t.current) clearTimeout(t.current); };
  }, [id, itens, aprox, det, manual, bloqueado, frases]);

  const muda = (regiao: string, campo: keyof ItemRegiao, valor: string | boolean) => setItens((l) => l.map((i) => (i.regiao === regiao ? { ...i, [campo]: valor } : i)));
  const preenchidos = itens.filter((i) => i.chuva_atual || i.chuva_prevista);

  const executa = async (fn: () => Promise<Detalhe>, ok: string): Promise<boolean> => {
    setOcupado(true);
    setMsg(null);
    try {
      const d = await fn();
      ultimo.current = d;
      aplica(d);
      onSalvo(d.id);
      setMsg({ tipo: "ok", texto: ok });
      return true;
    } catch (e) {
      setMsg({ tipo: "erro", texto: e instanceof Error ? e.message : "Falha." });
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const salvar = () =>
    executa(async () => {
      const corpo = { itens: preenchidos, aproximacao_regioes: aprox.regioes, aproximacao_por: aprox.por, aproximacao_intensidade: aprox.intensidade, ...(manual || frases.length ? { texto } : { regenerar_texto: true }) };
      return det ? salvarInformativo(det.id, corpo) : criarInformativo({ itens: preenchidos }).then((d) => salvarInformativo(d.id, corpo));
    }, "Rascunho salvo.");
  const acao = (a: "revisar" | "enviar") => () => executa(async () => { const base = det ?? (await criarInformativo({ itens: preenchidos })); if (!det || a === "enviar") await salvarInformativo(base.id, { itens: preenchidos, aproximacao_regioes: aprox.regioes, aproximacao_por: aprox.por, aproximacao_intensidade: aprox.intensidade, ...(manual || frases.length ? { texto } : { regenerar_texto: true }) }); return acaoInformativo(base.id, a); }, a === "enviar" ? "Envio registrado. Registrar não envia nada: para mandar a imagem ao grupo, use Enviar ao Telegram." : "Marcado como revisado.");
  // abre a arte, que tem o botão de envio ao grupo. O que ainda não foi enviado é salvo antes e só vira "enviado" quando o Telegram confirmar
  const abrirTelegram = async () => {
    if (det?.estado === "enviado") { onPublicar(det); return; }
    const salvo = await executa(async () => {
      const base = det ?? (await criarInformativo({ itens: preenchidos }));
      if (!det) setDet(base);
      return salvarInformativo(base.id, { itens: preenchidos, aproximacao_regioes: aprox.regioes, aproximacao_por: aprox.por, aproximacao_intensidade: aprox.intensidade, ...(manual || frases.length ? { texto } : { regenerar_texto: true }) });
    }, "Rascunho salvo. Confira a imagem e envie ao Telegram.");
    const d = ultimo.current;
    if (!salvo || !d) return;
    onPublicar(comValidadeDeAgora(d));
  };
  const telegramLigado = det?.telegram_configurado ?? previa?.telegram_configurado ?? false;
  // "Registrar envio" só registra; "Registrar e Publicar" registra e já abre a arte do informativo (e o texto) para publicar
  const enviarEGerar = async () => { if ((await acao("enviar")()) && ultimo.current) onPublicar(ultimo.current); };
  const cancelar = () => {
    const motivo = window.prompt("Motivo do cancelamento (o informativo não é apagado):");
    if (motivo && det) executa(() => acaoInformativo(det.id, "cancelar", { motivo }), "Informativo cancelado.");
  };
  // frase do texto livre guiado: enquanto o texto é gerado, a frase entra na geração (matriz e núcleos continuam atualizando o texto); com texto ajustado à mão, entra direto nele
  const inserirFrase = (frase: string) => {
    if (manual) setTexto((t) => comFrases(t, [frase]));
    else setFrases((l) => [...l, frase]);
  };
  const limpar = () => {
    if (!window.confirm("Limpar tudo o que foi digitado (matriz, núcleos que se aproximam, frases e texto)? O informativo salvo não muda até você salvar.")) return;
    setItens(REGIOES_ORDEM.map(itemVazio));
    setAprox({ regioes: [], intensidade: "", por: "" });
    setFrases([]);
    setManual(false);
    setTexto("");
    setMsg({ tipo: "ok", texto: "Campos limpos." });
  };
  const copiar = () => navigator.clipboard?.writeText(texto).then(() => setMsg({ tipo: "ok", texto: "Texto copiado." })).catch(() => setMsg({ tipo: "erro", texto: "Não foi possível copiar." }));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <b>{det ? `Informativo nº ${det.numero}/${det.ano}` : "Novo informativo"}</b>
          {det && <span className={`rounded px-2 py-0.5 text-xs font-medium ${ESTADO[det.estado].cor}`}>{ESTADO[det.estado].rotulo}</span>}
          {det?.importado && <span className="text-xs text-gray-500">{det.importacao ? IMPORTACAO[det.importacao].dica : "importado da planilha"}</span>}
        </div>
        {!bloqueado && <ApoioChuva itens={itens} desabilitado={ocupado} onAplicar={(novos, resumo) => { setItens(novos); setMsg({ tipo: "ok", texto: resumo }); }} />}
        <div className="space-y-2">
          {itens.map((i) => (
            <div key={i.regiao}>
            <fieldset disabled={bloqueado} className="rounded-md border border-gray-200 bg-white p-2 text-xs">
              <legend className="px-1 text-xs font-semibold text-gray-800">{nomeRegiao(i.regiao)}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-0.5">Chuva atual
                  <select value={i.chuva_atual} onChange={(e) => muda(i.regiao, "chuva_atual", e.target.value)} className="rounded border border-gray-300 px-1.5 py-1">
                    {INTENSIDADES.map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">Previsão 6 h
                  <select value={i.chuva_prevista} onChange={(e) => muda(i.regiao, "chuva_prevista", e.target.value)} className="rounded border border-gray-300 px-1.5 py-1">
                    {INTENSIDADES.map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="flex items-center gap-1"><input type="checkbox" checked={i.raios_atual} onChange={(e) => muda(i.regiao, "raios_atual", e.target.checked)} /> raios (agora)</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={i.raios} onChange={(e) => muda(i.regiao, "raios", e.target.checked)} /> raios (previsão)</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={i.isolada} onChange={(e) => muda(i.regiao, "isolada", e.target.checked)} /> isolada</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={i.granizo} onChange={(e) => muda(i.regiao, "granizo", e.target.checked)} /> granizo</label>
                <select value={i.vento_previsto} onChange={(e) => muda(i.regiao, "vento_previsto", e.target.value)} className="rounded border border-gray-300 px-1.5 py-1">
                  {RAJADAS.map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
                </select>
              </div>
            </fieldset>
            {det && det.estado !== "cancelado" && gravidade(i.chuva_prevista) >= 4 && (
              <label className="mt-1 flex items-center gap-1 px-1 text-xs font-medium text-amber-800">
                <input type="checkbox" checked={!!i.sms_enviado} onChange={(e) => executa(() => acaoInformativo(det.id, "sms", { regioes: [i.regiao], enviado: e.target.checked }), "SMS atualizado.")} /> SMS enviado (IDAP)
              </label>
            )}
            </div>
          ))}
        </div>
        <fieldset disabled={bloqueado} className="rounded-md border border-gray-200 bg-white p-2 text-xs">
          <legend className="px-1 font-semibold text-gray-800">Núcleos se aproximam (opcional)</legend>
          <div className="flex flex-wrap gap-1.5">
            {REGIOES_ORDEM.map((r) => (
              <button key={r} type="button" onClick={() => setAprox((a) => ({ ...a, regioes: a.regioes.includes(r) ? a.regioes.filter((x) => x !== r) : [...a.regioes, r] }))} className={`rounded-full border px-2 py-1 ${aprox.regioes.includes(r) ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white"}`}>{nomeRegiao(r)}</button>
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <select value={aprox.intensidade} onChange={(e) => setAprox((a) => ({ ...a, intensidade: e.target.value }))} className="rounded border border-gray-300 px-1.5 py-1">
              {INTENSIDADES.map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
            </select>
            <input value={aprox.por} onChange={(e) => setAprox((a) => ({ ...a, por: e.target.value }))} placeholder="Por onde (ex.: Minas Gerais)" className="rounded border border-gray-300 px-1.5 py-1" />
          </div>
        </fieldset>
      </div>

      <div className="space-y-3">
        <div className="rounded-md border border-gray-200 bg-white p-2.5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <b>Texto{manual ? " (ajustado à mão)" : " (gerado)"}</b>
            <span className="flex gap-1.5">
              {manual && !bloqueado && <button type="button" onClick={() => { setManual(false); setFrases([]); if (previa) setTexto(previa.texto); }} className="rounded border border-gray-300 px-2 py-1 hover:bg-gray-50">Regerar</button>}
              {det && <button type="button" onClick={onFechar} title="Fechar a edição e voltar ao novo informativo em branco" className="rounded border border-gray-300 px-2 py-1 hover:bg-gray-50">Fechar edição</button>}
              {!bloqueado && <button type="button" onClick={limpar} className="rounded border border-red-300 px-2 py-1 text-red-700 hover:bg-red-50">Limpar</button>}
              <button type="button" onClick={copiar} className="rounded border border-gray-300 px-2 py-1 hover:bg-gray-50">Copiar</button>
            </span>
          </div>
          {manual && !bloqueado && <p className="mb-1 rounded bg-amber-50 p-1.5 text-[11px] text-amber-900">Texto ajustado à mão: mudanças na matriz e nos núcleos que se aproximam <b>não entram</b> no texto até você clicar em Regerar.</p>}
          <textarea value={texto} readOnly={bloqueado} onChange={(e) => { setTexto(e.target.value); setManual(true); }} rows={18} className="w-full rounded border border-gray-200 p-2 font-mono text-xs leading-relaxed" />
          <p className="mt-1 text-[11px] text-gray-500">{texto.length} caracteres. Texto livre fica por sua conta; a matriz ao lado só gera o texto enquanto você não editar à mão.</p>
        </div>
        {!bloqueado && <TextoLivreGuiado onInserir={inserirFrase} />}
        {(det?.nm_sugerido ?? previa?.nm_sugerido ?? []).length > 0 && (
          <p className="rounded-md border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">
            NM sugerido pela previsão: {(det?.nm_sugerido ?? previa?.nm_sugerido ?? []).map((n) => `${nomeRegiao(n.regiao)} NM ${n.nm}${n.so_a_pedido ? " (só a pedido da meteorologia)" : ""}`).join("; ")}. É sugestão: o lançamento do NM é do plantonista.
          </p>
        )}
        {(det?.sms ?? previa?.sms)?.aplicavel && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            <b>SMS (IDAP, ≤146):</b> {(det?.sms ?? previa?.sms)?.sms}
            <br /><b>TV (≤62):</b> {(det?.sms ?? previa?.sms)?.tv}
            <p className="mt-1">{(det?.sms ?? previa?.sms)?.aviso}</p>
          </div>
        )}
        {det?.estado === "enviado" && <p className="rounded-md border border-gray-200 bg-gray-50 p-2 text-xs text-gray-700"><b>Livro de Ocorrências:</b> {det.livro_ocorrencias}</p>}
        {msg && <p className={`text-xs ${msg.tipo === "ok" ? "text-emerald-700" : "text-red-700"}`}>{msg.texto}</p>}
        {!bloqueado && (
          <div className="flex flex-wrap gap-2 text-xs">
            <button type="button" disabled={ocupado} onClick={salvar} className="rounded border border-gray-300 bg-white px-3 py-2 font-medium hover:bg-gray-50 disabled:opacity-50">Salvar rascunho</button>
            {det?.estado !== "revisado" && <button type="button" disabled={ocupado || preenchidos.length === 0} onClick={acao("revisar")} className="rounded border border-sky-300 bg-sky-50 px-3 py-2 font-medium text-sky-900 hover:bg-sky-100 disabled:opacity-50">Marcar revisado</button>}
            {telegramLigado && <button type="button" disabled={ocupado || preenchidos.length === 0} onClick={() => void abrirTelegram()} className="rounded bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-600 disabled:opacity-50">{ocupado ? "Aguarde…" : "Enviar ao Telegram"}</button>}
            <button type="button" disabled={ocupado || preenchidos.length === 0} onClick={acao("enviar")} className="rounded bg-emerald-700 px-3 py-2 font-medium text-white hover:bg-emerald-600 disabled:opacity-50">Registrar envio</button>
            <button type="button" disabled={ocupado || preenchidos.length === 0} onClick={enviarEGerar} className="rounded border border-emerald-700 bg-white px-3 py-2 font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">Registrar e Publicar</button>
            {det && <button type="button" disabled={ocupado} onClick={cancelar} className="rounded border border-red-300 bg-white px-3 py-2 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Cancelar</button>}
          </div>
        )}
        {det?.telegram_enviado && <p className="text-xs text-sky-800">Enviado ao Telegram em {fmtDataHora(det.telegram_enviado.em)} por {det.telegram_enviado.por}.</p>}
        {det?.estado === "enviado" && telegramLigado && (
          <button type="button" disabled={ocupado} onClick={() => void abrirTelegram()} className="mr-2 rounded bg-sky-700 px-3 py-2 text-xs font-medium text-white hover:bg-sky-600 disabled:opacity-50">{ehReenvio(det) ? "Reenviar ao Telegram" : "Enviar ao Telegram"}</button>
        )}
        {det?.estado === "enviado" && (
          <button type="button" disabled={ocupado} onClick={() => { if (window.confirm("Reabrir este informativo para edição? Ele deixa de ser o vigente até você registrar o envio de novo.")) { void executa(() => acaoInformativo(det.id, "reabrir"), "Informativo reaberto: edite e registre o envio de novo para torná-lo o vigente."); } }} className="rounded border border-gray-300 bg-white px-3 py-2 text-xs font-medium hover:bg-gray-50 disabled:opacity-50">Reabrir para edição</button>
        )}
        {det?.estado === "enviado" && (
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={det.publico} onChange={(e) => executa(() => salvarInformativo(det.id, { publico: e.target.checked }), "Publicação atualizada.")} /> Mostrar na página pública enquanto vigente (6 h)
          </label>
        )}
        {det && det.historico.length > 0 && (
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer">Histórico de alterações ({det.historico.length})</summary>
            <ul className="mt-1 space-y-0.5">{det.historico.map((h, k) => <li key={k}>{fmtDataHora(h.em)} — {h.por}: {h.acao}{h.detalhe ? ` (${h.detalhe})` : ""}</li>)}</ul>
          </details>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ histórico
function Historico({ onAbrir }: { onAbrir: (id: number) => void }) {
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const [estado, setEstado] = useState("");
  const [regiao, setRegiao] = useState("");
  const [lista, setLista] = useState<Resumo[] | null>(null);
  const [est, setEst] = useState<Estatisticas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [arte, setArte] = useState<Detalhe | null>(null);
  const [busca, setBusca] = useState("");
  const [origem, setOrigem] = useState("");
  const simples = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const visiveis = (lista ?? []).filter((i) => (!origem || (origem === "regioes" ? i.regioes_corrigidas : i.importacao === origem)) && simples([`${i.numero}/${i.ano}`, i.emitido_em ? fmtDataHora(i.emitido_em) : "", ...i.regioes.map(nomeRegiao)].join(" ")).includes(simples(busca.trim())));
  useEffect(() => {
    const q: Record<string, string> = { ano: String(ano), limite: "500" };
    if (estado) q.estado = estado;
    if (regiao) q.regiao = regiao;
    fetchInformativos(q).then((r) => setLista(r.informativos)).catch((e) => setErro(e.message));
    fetchEstatisticas(ano).then(setEst).catch(() => setEst(null));
  }, [ano, estado, regiao, recarga]);
  const cancelar = (i: Resumo) => {
    const motivo = window.prompt(`Motivo do cancelamento do informativo nº ${i.numero}/${i.ano} (ele não é apagado):`);
    if (motivo) acaoInformativo(i.id, "cancelar", { motivo }).then(() => setRecarga((n) => n + 1)).catch((e) => setErro(e instanceof Error ? e.message : "Falha ao cancelar."));
  };
  const abrirArte = (i: Resumo) => {
    setErro(null);
    fetchInformativo(i.id).then(setArte).catch((e) => setErro(e instanceof Error ? e.message : "Falha ao abrir o informativo."));
  };
  const duplicar = async (id: number) => {
    try {
      const d = await criarInformativo({ duplicar_de: id });
      onAbrir(d.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao duplicar.");
    }
  };
  return (
    <div className="space-y-3 text-sm">
      {arte && <PublicarInformativo i={arte} onEnviado={(d) => { setArte(d); setRecarga((n) => n + 1); }} onClose={() => setArte(null)} />}
      <FilaRevisao onMudou={() => setAno((a) => a)} />
      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-0.5">Ano
          <select value={ano} onChange={(e) => setAno(Number(e.target.value))} className="rounded border border-gray-300 px-1.5 py-1">{Array.from({ length: anoAtual - 2019 }, (_, k) => anoAtual - k).map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="flex flex-col gap-0.5">Estado
          <select value={estado} onChange={(e) => setEstado(e.target.value)} className="rounded border border-gray-300 px-1.5 py-1"><option value="">Todos</option>{Object.entries(ESTADO).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}</select>
        </label>
        <label className="flex flex-col gap-0.5">Região
          <select value={regiao} onChange={(e) => setRegiao(e.target.value)} className="rounded border border-gray-300 px-1.5 py-1"><option value="">Todas</option>{REGIOES_ORDEM.map((r) => <option key={r} value={r}>{nomeRegiao(r)}</option>)}</select>
        </label>
        <label className="flex flex-col gap-0.5">Importados
          <select value={origem} onChange={(e) => setOrigem(e.target.value)} className="rounded border border-gray-300 px-1.5 py-1"><option value="">Todos</option>{Object.entries(IMPORTACAO).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}<option value="regioes">Regiões corrigidas</option></select>
        </label>
        <label className="flex flex-col gap-0.5">Buscar
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Número, data ou região" className="rounded border border-gray-300 px-2 py-1" />
        </label>
        <a href={urlExportar(ano)} className="rounded border border-gray-300 bg-white px-3 py-1.5 font-medium hover:bg-gray-50">Exportar CSV</a>
      </div>
      {est && <p className="text-xs text-gray-600">{est.total} informativo(s) em {est.ano} (sem cancelados){Object.keys(est.por_regiao).length ? " · mais citadas: " + Object.entries(est.por_regiao).sort((a, b) => b[1].informativos - a[1].informativos).slice(0, 3).map(([r, v]) => `${nomeRegiao(r)} (${v.informativos})`).join(", ") : ""}</p>}
      {/* fixo na tela: a tabela é longa e o botão pode estar longe do topo */}
      {erro && (
        <p role="alert" className="fixed bottom-20 left-1/2 z-50 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-md border border-red-300 bg-white px-4 py-2.5 text-red-700 shadow-lg">
          {erro}
          <button type="button" onClick={() => setErro(null)} className="rounded border border-gray-300 px-2 py-0.5 text-xs text-gray-700 hover:bg-gray-50">Fechar</button>
        </p>
      )}
      {!lista ? <p className="text-gray-500">Carregando…</p> : visiveis.length === 0 ? <p className="text-gray-500">Nenhum informativo com esses filtros.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs max-sm:block sm:min-w-[34rem]">
            <thead className="border-b text-gray-500 max-sm:hidden"><tr><th className="py-1.5 pr-2">Nº</th><th className="pr-2">Data/hora</th><th className="pr-2">Estado</th><th className="pr-2">Regiões</th><th className="pr-2">SMS</th><th /></tr></thead>
            <tbody className="max-sm:block">
              {visiveis.map((i) => (
                <tr key={i.id} className="border-b border-gray-100 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-y-1 max-sm:py-2">
                  <td className="py-1.5 pr-2 font-medium max-sm:py-0 max-sm:text-sm max-sm:font-bold">{i.numero}/{i.ano}</td>
                  <td className="pr-2">{i.emitido_em ? fmtDataHora(i.emitido_em) : "—"}</td>
                  <td className="pr-2"><span className={`rounded px-1.5 py-0.5 ${ESTADO[i.estado].cor}`}>{ESTADO[i.estado].rotulo}</span>{i.importacao && i.importacao !== "texto" && <span title={IMPORTACAO[i.importacao].dica} className="ml-1 inline-block whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{IMPORTACAO[i.importacao].rotulo}</span>}{i.regioes_corrigidas && <span title="As regiões e a chuva da planilha foram trocadas pelas do texto publicado; o valor antigo está no histórico de alterações." className="ml-1 inline-block whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">Regiões corrigidas</span>}</td>
                  <td className="pr-2 max-sm:w-full">{i.regioes.length ? i.regioes.map(nomeRegiao).join(", ") : "—"}</td>
                  <td className="pr-2 max-sm:w-full"><span className="text-gray-500 sm:hidden">SMS: </span>{i.sms_regioes.length ? i.sms_regioes.map(nomeRegiao).join(", ") : "—"}</td>
                  <td className="whitespace-nowrap text-right max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:gap-y-1">
                    <button type="button" onClick={() => onAbrir(i.id)} className="mr-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-50">Abrir</button>
                    {i.telegram_configurado && i.estado === "enviado" && <SePode area="meteorologia"><button type="button" onClick={() => abrirArte(i)} title={i.telegram_enviado ? `Último envio ao Telegram: ${fmtDataHora(i.telegram_enviado.em)}, por ${i.telegram_enviado.por}` : "Abrir a imagem do informativo para enviar ao grupo do Telegram"} className="mr-1 rounded border border-sky-300 px-2 py-1 text-sky-800 hover:bg-sky-50">{ehReenvio(i) ? "Reenviar ao Telegram" : "Enviar ao Telegram"}</button></SePode>}
                    <SePode area="meteorologia"><button type="button" onClick={() => duplicar(i.id)} className="mr-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-50">Duplicar</button></SePode>
                    <SePode area="meteorologia">{i.estado !== "cancelado" && <button type="button" onClick={() => cancelar(i)} title="Cancelar o informativo (não apaga; fica no histórico)" className="rounded border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50">Cancelar</button>}</SePode>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
