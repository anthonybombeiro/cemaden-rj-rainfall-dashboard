"use client";

import { useState } from "react";

import { acaoEnvio, Alvo, Difusao, Entrega, enviarImagens, TipoTelegram, useTipoTelegram } from "@/lib/telegram";

/** Limite do texto que vai com a imagem (o do Telegram é 4.096; a folga é do aviso de revisão). */
const MAX_TEXTO = 4000;
const PRINCIPAL = "rounded bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-600 disabled:opacity-50";
const SIMPLES = "rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

/** Marcar e desmarcar os grupos que vão receber. */
export function EscolhaGrupos({ alvos, fora, onMudar }: { alvos: Alvo[]; fora: number[]; onMudar: (fora: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {alvos.map((a) => (
        <label key={a.id} className="flex items-center gap-1.5">
          <input type="checkbox" checked={!fora.includes(a.id)} onChange={() => onMudar(fora.includes(a.id) ? fora.filter((x) => x !== a.id) : [...fora, a.id])} /> {a.nome}
        </label>
      ))}
    </div>
  );
}

/** Em quais grupos chegou e em quais falhou. */
export function Entregas({ entregas }: { entregas: Entrega[] }) {
  return (
    <ul className="space-y-0.5">
      {entregas.map((e) => (
        <li key={`${e.etapa}-${e.destino}`} className={e.ok ? "text-emerald-800" : "text-red-700"}>
          {e.ok ? "✓" : "✕"} <b>{e.nome}</b>{e.etapa === "revisao" ? " (revisão)" : ""}{e.erro ? `: ${e.erro}` : e.ok ? ": enviado" : ""}
        </li>
      ))}
    </ul>
  );
}

/** Botão "Enviar ao Telegram" das telas que geram imagem. Mostra os grupos do tipo de mensagem já marcados e só envia no segundo toque. Produtos com revisão vão
 * primeiro ao grupo da direção; a divulgação fica em Produção → Telegram. `ofereceArquivo`: opção de mandar sem a compressão das fotos. `soTexto`: vai só a `legenda`, sem imagem (o servidor divide o texto longo); `gerar` ainda serve para gravar antes. `enviar` troca o envio padrão (o informativo e o resumo das 06h30 registram o próprio envio). */
export default function EnvioTelegram({ tipo, titulo, legenda = "", gerar, impedido, enviar, rotulo = "Enviar ao Telegram", aviso, ofereceArquivo, soTexto }: {
  tipo: TipoTelegram; titulo: string; legenda?: string; gerar?: () => Promise<Blob[]>; impedido?: string | null;
  enviar?: (imagens: Blob[], destinos: number[]) => Promise<Difusao | null>; rotulo?: string; aviso?: string; ofereceArquivo?: boolean; soTexto?: boolean;
}) {
  const info = useTipoTelegram(tipo);
  const [aberto, setAberto] = useState(false);
  const [fora, setFora] = useState<number[]>([]);
  const [semTexto, setSemTexto] = useState(false);
  const [arquivo, setArquivo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<{ d: Difusao | null } | null>(null);
  const alvos = info ? (info.exige_revisao ? info.revisao : info.divulgacao) : [];
  if (!info || (!alvos.length && !info.exige_revisao)) return null;
  const marcados = alvos.filter((a) => !fora.includes(a.id)).map((a) => a.id);
  const longo = !soTexto && legenda.length > MAX_TEXTO;
  const executar = async (acao: () => Promise<Difusao | null>) => {
    setOcupado(true);
    setErro(null);
    try {
      setFeito({ d: await acao() });
      setAberto(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao enviar ao Telegram.");
    } finally {
      setOcupado(false);
    }
  };
  const mandar = () =>
    executar(async () => {
      const imagens = (await gerar?.()) ?? [];
      return enviar ? enviar(imagens, marcados) : enviarImagens(tipo, titulo, semTexto || longo ? "" : legenda, imagens, marcados, arquivo);
    });
  const falhou = feito?.d?.entregas.some((e) => !e.ok);
  return (
    <>
      <button type="button" disabled={ocupado || !!impedido} title={impedido ?? undefined} onClick={() => { setAberto((v) => !v); setFeito(null); setErro(null); }} className={PRINCIPAL}>
        {ocupado ? "Enviando…" : `✈️ ${info.exige_revisao ? "Enviar para revisão" : rotulo}`}
      </button>
      {(aberto || feito || erro) && (
        <div className="order-first w-full space-y-2 rounded border border-sky-200 bg-sky-50 p-2.5 text-xs text-gray-800">
          {aberto && (alvos.length === 0 ? (
            <p>Nenhum grupo de revisão foi escolhido para este tipo de mensagem. O administrador escolhe em Produção → Telegram.</p>
          ) : (
            <>
              <p className="font-semibold">{info.exige_revisao ? "Vai para revisão da direção em:" : `${soTexto ? "O texto" : "A imagem"} sai na hora para:`}</p>
              <EscolhaGrupos alvos={alvos} fora={fora} onMudar={setFora} />
              {legenda && !enviar && !soTexto && (
                <label className="flex items-center gap-1.5"><input type="checkbox" disabled={longo} checked={!semTexto && !longo} onChange={(e) => setSemTexto(!e.target.checked)} /> Mandar o texto junto{longo ? " (passa do limite do Telegram: vai só a imagem)" : ""}</label>
              )}
              {ofereceArquivo && (
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={arquivo} onChange={(e) => setArquivo(e.target.checked)} /> Mandar como arquivo (qualidade original; como foto, o Telegram comprime)</label>
              )}
              {aviso && <p>{aviso}</p>}
              <div className="flex gap-2">
                <button type="button" disabled={ocupado || !!impedido || !marcados.length} onClick={mandar} className={PRINCIPAL}>{ocupado ? "Enviando…" : "Enviar agora"}</button>
                <button type="button" disabled={ocupado} onClick={() => setAberto(false)} className={SIMPLES}>Desistir</button>
              </div>
            </>
          ))}
          {erro && <p role="alert" className="text-red-700">{erro}</p>}
          {feito && (
            <div role="status" className="space-y-1.5">
              {feito.d ? <Entregas entregas={feito.d.entregas} /> : <p className="text-emerald-800">Imagem enviada ao grupo do Telegram.</p>}
              {feito.d?.estado === "revisao" && <p>Depois do ok da direção, marque como aprovado e divulgue em <b>Produção → Telegram</b>.</p>}
              {falhou && <button type="button" disabled={ocupado} onClick={() => executar(() => acaoEnvio(feito.d!.id, "repetir"))} className={SIMPLES}>Repetir nos que falharam</button>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
