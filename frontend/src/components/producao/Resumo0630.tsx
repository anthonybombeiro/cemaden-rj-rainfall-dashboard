"use client";

import { Check, Clipboard } from "lucide-react";
import { useEffect, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import BarraDias from "@/components/producao/BarraDias";
import Historico from "@/components/producao/Historico";
import type { OrigemChecklist } from "@/components/producao/Plantao";
import SugestaoResumo from "@/components/producao/SugestaoResumo";
import { dataLonga, somarDias } from "@/lib/briefing";
import { usePode } from "@/lib/permissoes";
import { hhmm } from "@/lib/producaoMet";
import { cabecalhoResumo, enviarResumo, fetchResumo, HORA_PADRAO, RespostaResumo, salvarResumo } from "@/lib/resumoObservado";
import { useTipoTelegram } from "@/lib/telegram";

const hoje = () => new Date().toLocaleDateString("sv-SE");

/** Resumo das condições observadas, das 06h30. Abre em branco, com a sugestão das estações à parte; o técnico escreve e envia. Sai só o texto, direto aos
 * grupos, e o envio marca o checklist, de onde sai a linha do livro de ocorrências. */
export default function Resumo0630({ origem }: { origem?: OrigemChecklist }) {
  const edita = usePode("meteorologia");
  const telegram = useTipoTelegram("resumo");
  const [dia, setDia] = useState(() => (origem ? somarDias(origem.data, 1) : hoje())); // o turno começou na véspera
  const [r, setR] = useState<RespostaResumo | null>(null);
  const [texto, setTexto] = useState("");
  const [hora, setHora] = useState(HORA_PADRAO);
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState(false);

  useEffect(() => {
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setR(null);
    fetchResumo(dia)
      .then((x) => {
        if (!vivo) return;
        setR(x);
        setTexto(x.registro?.texto ?? "");
        setHora(x.registro?.hora ?? HORA_PADRAO);
        setSujo(false);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar."));
    return () => {
      vivo = false;
    };
  }, [dia]);

  const irPara = (d: string | undefined) => {
    const novo = d ?? hoje();
    if (sujo && novo !== dia && !window.confirm("Há alterações não salvas. Sair assim mesmo?")) return;
    setHistorico(false);
    setDia(novo);
  };
  const atualizarSugestao = async () => {
    setAtualizando(true);
    try {
      const x = await fetchResumo(dia);
      setR((v) => (v?.dia === x.dia ? { ...v, sugestao: x.sugestao, pode_enviar: x.pode_enviar } : v));
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao atualizar a sugestão.");
    } finally {
      setAtualizando(false);
    }
  };
  const gravado = (x: RespostaResumo) => {
    setR((v) => ({ ...x, sugestao: v?.sugestao }));
    setTexto(x.registro?.texto ?? "");
    setSujo(false);
    setErro(null);
  };
  const salvar = async () => {
    setOcupado(true);
    try {
      gravado(await salvarResumo({ dia, hora, texto }));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setOcupado(false);
    }
  };
  const reg = r?.registro;
  const mensagem = reg?.importado ? reg.texto_enviado : `${cabecalhoResumo(dia, hora)}\n\n${texto.trim()}`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  const vazio = !texto.trim();
  const semGrupo = telegram && !telegram.divulgacao.length;

  const botaoCopiar = (
    <button type="button" disabled={vazio} onClick={copiar} className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50">
      {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
    </button>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <BarraDias rotulo="Dia" dia={dia} hoje={hoje()} onIr={irPara} historico={historico} onHistorico={setHistorico} />
      {historico && <Historico tipo="resumo" dica="O dia é o da manhã em que o resumo saiu." onAbrir={(i) => irPara(i.ref.data)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
        {erro && <p role="alert" className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
        {!r && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
        {r && (
          <>
            <div>
              <h2 className="text-sm font-bold">Resumo das condições observadas · {dataLonga(dia)}</h2>
              <p className="text-xs text-gray-600">
                {reg?.importado ? <b className="text-gray-700">Importado do Telegram: saiu às {hhmm(reg.enviado_em)}. Só para consulta.</b>
                  : reg?.enviado_em ? <b className="text-emerald-700">Enviado às {hhmm(reg.enviado_em)} por {reg.enviado_por}.</b>
                  : r.no_checklist ? <b className="text-emerald-700">Marcado no checklist às {hhmm(r.no_checklist.em)} por {r.no_checklist.por}.</b>
                    : <b className="text-amber-700">Ainda não enviado.</b>}
                {!reg?.importado && (reg?.enviado_em || r.no_checklist) && " Já está no checklist e no livro de ocorrências."}
                {reg && !reg.enviado_em && ` Salvo por ${reg.atualizado_por} às ${hhmm(reg.atualizado_em)}.`}
                {sujo && <b className="ml-1 text-amber-700">Alterações não salvas.</b>}
              </p>
            </div>
            {edita && r.sugestao && (
              <SugestaoResumo
                key={dia} sugestao={r.sugestao} texto={texto} aberto={!reg?.enviado_em} atualizando={atualizando}
                onTexto={(t) => { setTexto(t); setSujo(true); }} onAtualizar={atualizarSugestao}
              />
            )}
            {reg?.importado ? (
              <article className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
                <p className="whitespace-pre-line text-sm leading-relaxed">{reg.texto_enviado.replace(/[*_]/g, "")}</p>
                {botaoCopiar}
              </article>
            ) : (
            <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
              <p className="whitespace-pre-line text-sm leading-snug text-gray-700">{cabecalhoResumo(dia, hora)}</p>
              <fieldset disabled={!edita} className="space-y-2">
                <label className="flex items-center gap-2 text-xs">Hora que vai na mensagem
                  <input type="time" value={hora} onChange={(e) => { setHora(e.target.value || HORA_PADRAO); setSujo(true); }} className="rounded border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100" />
                </label>
                <textarea
                  value={texto} rows={6} maxLength={3000} aria-label="Texto do resumo" placeholder="Escreva o resumo ou passe a sugestão do quadro azul."
                  onChange={(e) => { setTexto(e.target.value); setSujo(true); }} className="w-full rounded border border-gray-300 px-3 py-2 text-sm leading-relaxed disabled:bg-gray-100"
                />
              </fieldset>
              <div className="flex flex-wrap items-center gap-2">
                {botaoCopiar}
                {edita && <button type="button" disabled={ocupado || vazio || !sujo} onClick={salvar} className="rounded border border-blue-600 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50">Salvar sem enviar</button>}
                {edita && r.pode_enviar && (
                  <EnvioTelegram
                    key={dia} tipo="resumo" soTexto titulo="Resumo das condições observadas" gerar={async () => []} impedido={vazio ? "Escreva o resumo primeiro" : null}
                    rotulo={reg?.enviado_em ? "Enviar de novo ao Telegram" : "Enviar ao Telegram"}
                    aviso={reg?.enviado_em ? "A mensagem anterior continua no grupo." : "O envio marca o checklist e lança no livro de ocorrências."}
                    enviar={async (_, destinos) => {
                      const x = await enviarResumo({ dia, hora, texto, destinos });
                      gravado(x);
                      return x.envio;
                    }}
                  />
                )}
              </div>
              {edita && !r.pode_enviar && <p className="text-xs text-gray-600">O envio ao Telegram fica disponível só para o resumo de hoje, a partir das 04h.</p>}
              {edita && r.pode_enviar && semGrupo && <p className="text-xs text-amber-800">Nenhum grupo foi escolhido para o resumo. O administrador escolhe em Produção → Telegram → Destinos.</p>}
            </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
