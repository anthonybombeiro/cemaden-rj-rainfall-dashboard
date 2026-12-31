"use client";

import { useCallback, useEffect, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { Entregas, EscolhaGrupos } from "@/components/EnvioTelegram";
import Historico from "@/components/producao/Historico";
import { fmtDataHora } from "@/lib/nivelMonitoramento";
import { usePode } from "@/lib/permissoes";
import {
  Achado, acaoEnvio, apagarDestino, conferirDestino, criarDestino, Destino, Difusao, encontrarGrupos, Etapa, fetchDestinos, fetchEnvios, fetchTipos, mudarDestino, mudarRota,
  TelaDestinos, Tipos, urlImagemEnvio,
} from "@/lib/telegram";

const BOTAO = "rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40";
const PRINCIPAL = "rounded bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-600 disabled:opacity-40";
const CAMPO = "rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900";
const ESTADO: Record<Difusao["estado"], { rotulo: string; cor: string }> = {
  revisao: { rotulo: "Em revisão", cor: "bg-amber-100 text-amber-900" },
  aprovado: { rotulo: "Aprovado pela direção", cor: "bg-sky-100 text-sky-900" },
  divulgado: { rotulo: "Enviado", cor: "bg-emerald-100 text-emerald-900" },
  descartado: { rotulo: "Descartado", cor: "bg-gray-200 text-gray-700" },
};
const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Falha na requisição.");

/** Produção → Telegram: revisão e divulgação do que foi enviado (todos veem; age quem pode) e, para o administrador, os grupos e o que vai para onde. */
export default function Telegram() {
  const administra = usePode("administracao");
  const [escolhida, setAba] = useState<"envios" | "historico" | "destinos">("envios");
  const aba = escolhida === "destinos" && !administra ? "envios" : escolhida;
  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 text-sm">
      <BarraDeslizante ativo={aba} linha="gap-1.5 text-xs" rotulo="Telegram">
          {([["envios", "Envios e aprovação"], ["historico", "Histórico"], ...(administra ? [["destinos", "Destinos"]] as const : [])] as const).map(([k, r]) => (
            <button key={k} type="button" data-ativo={aba === k} onClick={() => setAba(k)} className={`rounded-full px-3 py-1.5 font-medium ${aba === k ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{r}</button>
          ))}
      </BarraDeslizante>
      {aba === "destinos" ? <Destinos /> : aba === "historico" ? <Historico tipo="telegram" dica="Tocar em um envio abre a primeira imagem, quando há." onAbrir={(i) => i.ref.id && window.open(urlImagemEnvio(i.ref.id, 0), "_blank", "noopener")} /> : <Envios />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ envios
function Envios() {
  const [tipos, setTipos] = useState<Tipos | null>(null);
  const [lista, setLista] = useState<{ abertos: Difusao[]; ultimos: Difusao[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(() => Promise.all([fetchTipos(), fetchEnvios()]).then(([t, l]) => { setTipos(t); setLista(l); }, (e) => setErro(mensagem(e))), []);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 60_000);
    return () => clearInterval(t);
  }, [carregar]);
  if (!tipos || !lista) return <p className="text-gray-500">{erro ?? "Carregando…"}</p>;
  const cartao = (d: Difusao) => <Cartao key={d.id} d={d} tipos={tipos} onMudou={carregar} />;
  return (
    <>
      {!tipos.configurado && <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">O robô do Telegram ainda não foi configurado no servidor.</p>}
      <section className="space-y-2">
        <h3 className="font-bold text-gray-800">Esperando a direção ou a divulgação ({lista.abertos.length})</h3>
        {lista.abertos.length ? <div className="grid gap-3 lg:grid-cols-2">{lista.abertos.map(cartao)}</div> : <p className="text-gray-500">Nada esperando agora.</p>}
      </section>
      <section className="space-y-2">
        <h3 className="font-bold text-gray-800">Últimos envios</h3>
        {lista.ultimos.length ? <div className="grid gap-3 lg:grid-cols-2">{lista.ultimos.map(cartao)}</div> : <p className="text-gray-500">Nenhum envio ainda.</p>}
      </section>
    </>
  );
}

function Cartao({ d, tipos, onMudou }: { d: Difusao; tipos: Tipos; onMudou: () => Promise<void> }) {
  const [fora, setFora] = useState<number[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const alvos = tipos.tipos.find((t) => t.tipo === d.tipo)?.divulgacao ?? [];
  const marcados = alvos.filter((a) => !fora.includes(a.id));
  const agir = async (acao: "aprovar" | "descartar" | "divulgar" | "repetir", destinos?: number[]) => {
    setOcupado(true);
    setErro(null);
    try {
      await acaoEnvio(d.id, acao, { destinos });
      await onMudou();
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  };
  const divulgar = () => {
    if (window.confirm(`Enviar agora para ${marcados.map((a) => a.nome).join(" e ")}?`)) void agir("divulgar", marcados.map((a) => a.id));
  };
  return (
    <article className="flex gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      {d.imagens > 0 && (
        <a href={urlImagemEnvio(d.id, 0)} target="_blank" rel="noreferrer" className="shrink-0" title="Abrir a imagem">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urlImagemEnvio(d.id, 0)} alt={`Imagem enviada: ${d.titulo}`} crossOrigin="use-credentials" loading="lazy" className="h-32 w-24 rounded border border-gray-200 bg-gray-50 object-contain" />
        </a>
      )}
      <div className="min-w-0 flex-1 space-y-1.5 text-xs">
        <p className="flex flex-wrap items-center gap-2"><b className="text-sm">{d.titulo}</b><span className={`rounded px-1.5 py-0.5 font-medium ${ESTADO[d.estado].cor}`}>{ESTADO[d.estado].rotulo}</span></p>
        <p className="text-gray-600">{d.rotulo}{d.imagens > 1 ? ` · ${d.imagens} imagens` : ""} · {fmtDataHora(d.criado_em)} por {d.criado_por}</p>
        {d.aprovado_em && <p className="text-gray-600">Aprovação marcada em {fmtDataHora(d.aprovado_em)} por {d.aprovado_por}</p>}
        {!d.imagens && <details open={d.estado === "revisao" || d.estado === "aprovado"}><summary className="cursor-pointer font-semibold">Ver o texto</summary><pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-gray-50 p-2 font-sans">{d.legenda}</pre></details>}
        <Entregas entregas={d.entregas} />
        {d.estado === "revisao" && tipos.pode_aprovar && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={ocupado} onClick={() => agir("aprovar")} className={PRINCIPAL}>Aprovado pela direção</button>
            <button type="button" disabled={ocupado} onClick={() => agir("descartar")} className={BOTAO}>Descartar</button>
          </div>
        )}
        {d.estado === "aprovado" && d.pode_enviar && (
          <div className="space-y-1.5 pt-1">
            {alvos.length ? <EscolhaGrupos alvos={alvos} fora={fora} onMudar={setFora} /> : <p className="text-amber-800">Nenhum grupo de divulgação foi escolhido para este tipo.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={ocupado || !marcados.length} onClick={divulgar} className={PRINCIPAL}>{ocupado ? "Enviando…" : "Divulgar agora"}</button>
              <button type="button" disabled={ocupado} onClick={() => agir("descartar")} className={BOTAO}>Descartar</button>
            </div>
          </div>
        )}
        {d.estado !== "descartado" && d.pode_enviar && d.entregas.some((e) => !e.ok) && <button type="button" disabled={ocupado} onClick={() => agir("repetir")} className={BOTAO}>Repetir nos que falharam</button>}
        {erro && <p role="alert" className="text-red-700">{erro}</p>}
      </div>
    </article>
  );
}

// ------------------------------------------------------------------------------------------ destinos (administrador)
function Destinos() {
  const [t, setT] = useState<TelaDestinos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [achados, setAchados] = useState<Achado[] | null>(null);
  const [situacao, setSituacao] = useState<Record<number, { ok: boolean; texto: string }>>({});
  const [nome, setNome] = useState("");
  const [numero, setNumero] = useState("");
  useEffect(() => { fetchDestinos().then(setT, (e) => setErro(mensagem(e))); }, []);
  if (!t) return <p className="text-gray-500">{erro ?? "Carregando…"}</p>;

  const executar = async (acao: () => Promise<unknown>) => {
    setOcupado(true);
    setErro(null);
    try { await acao(); } catch (e) { setErro(mensagem(e)); } finally { setOcupado(false); }
  };
  const conferir = (d: Destino) => executar(async () => { const r = await conferirDestino(d.id); setSituacao((s) => ({ ...s, [d.id]: r })); });
  const cadastrar = (n: string, c: string) => executar(async () => { setT(await criarDestino(n, c)); setAchados((a) => a?.filter((x) => x.chat_id !== c) ?? null); setNome(""); setNumero(""); });
  const tem = (tipo: string, etapa: Etapa, destino: number) => t.rotas.some((r) => r.tipo === tipo && r.etapa === etapa && r.destino === destino);
  const linhas = (etapa: Etapa) => t.tipos.filter((x) => etapa === "divulgacao" || x.exige_revisao);
  const marcarTodas = (etapa: Etapa, destino: number) => {
    const liga = linhas(etapa).some((x) => !tem(x.tipo, etapa, destino));
    void executar(async () => {
      for (const x of linhas(etapa)) if (tem(x.tipo, etapa, destino) !== liga) setT(await mudarRota({ tipo: x.tipo, etapa, destino }, liga));
    });
  };
  const tabela = (etapa: Etapa, titulo: string, ajuda: string) => (
    <section className="space-y-1.5">
      <h3 className="font-bold text-gray-800">{titulo}</h3>
      <p className="text-xs text-gray-600">{ajuda}</p>
      <div className="overflow-x-auto rounded border border-gray-200">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 text-left"><tr><th className="p-2">Mensagem</th>{t.destinos.map((d) => <th key={d.id} className={`p-2 text-center ${d.ativo ? "" : "text-gray-400"}`}>{d.nome}<button type="button" disabled={ocupado} onClick={() => marcarTodas(etapa, d.id)} className="mx-auto block font-normal text-sky-700 underline disabled:opacity-40">{linhas(etapa).some((x) => !tem(x.tipo, etapa, d.id)) ? "marcar todas" : "desmarcar todas"}</button></th>)}</tr></thead>
          <tbody>
            {linhas(etapa).map((x) => (
              <tr key={x.tipo} className="border-t border-gray-100">
                <td className="p-2 font-medium">{x.rotulo}{etapa === "divulgacao" && x.exige_revisao && <span className="ml-1 font-normal text-amber-800">(após aprovação)</span>}</td>
                {t.destinos.map((d) => (
                  <td key={d.id} className="p-2 text-center">
                    <input type="checkbox" className="h-4 w-4" disabled={ocupado} aria-label={`${x.rotulo} em ${d.nome}`} checked={tem(x.tipo, etapa, d.id)} onChange={(e) => { const liga = e.target.checked; void executar(async () => setT(await mudarRota({ tipo: x.tipo, etapa, destino: d.id }, liga))); }} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  return (
    <div className="space-y-5">
      {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-700">{erro}</p>}
      <section className="space-y-2">
        <h3 className="font-bold text-gray-800">Grupos e canais</h3>
        {t.destinos.length === 0 && <p className="text-xs text-gray-600">Nenhum grupo cadastrado. Enquanto for assim, só o informativo é enviado, ao grupo configurado no servidor.</p>}
        <ul className="space-y-1.5">
          {t.destinos.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 px-2.5 py-2 text-xs">
              <b className={d.ativo ? "" : "text-gray-400 line-through"}>{d.nome}</b>
              <span className="text-gray-500">{d.chat_id}</span>
              {situacao[d.id] && <span className={situacao[d.id].ok ? "text-emerald-700" : "text-red-700"}>{situacao[d.id].ok ? "✓" : "✕"} {situacao[d.id].texto}</span>}
              <span className="ml-auto flex flex-wrap gap-1.5">
                <button type="button" disabled={ocupado} onClick={() => conferir(d)} className={BOTAO} title="Não manda mensagem ao grupo">Conferir acesso</button>
                <button type="button" disabled={ocupado} onClick={() => { const n = window.prompt("Nome do grupo no painel:", d.nome); if (n) void executar(async () => setT(await mudarDestino(d.id, { nome: n }))); }} className={BOTAO}>Renomear</button>
                <button type="button" disabled={ocupado} onClick={() => executar(async () => setT(await mudarDestino(d.id, { ativo: !d.ativo })))} className={BOTAO}>{d.ativo ? "Pausar" : "Reativar"}</button>
                <button type="button" disabled={ocupado} onClick={() => { if (window.confirm(`Tirar "${d.nome}" do painel, com as marcações dele? O grupo no Telegram não muda.`)) void executar(async () => setT(await apagarDestino(d.id))); }} className={`${BOTAO} text-red-700`}>Tirar</button>
              </span>
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded border border-sky-200 bg-sky-50 p-2.5 text-xs">
          <p>Coloque o robô no grupo (no canal, como administrador que pode publicar), escreva <b>/start@nome_do_robo</b> no grupo e toque em:</p>
          <button type="button" disabled={ocupado || !t.configurado} onClick={() => executar(async () => setAchados(await encontrarGrupos()))} className={PRINCIPAL}>Encontrar grupos</button>
          {achados?.length === 0 && <p>Nenhum grupo novo nas últimas 24 horas. Escreva de novo no grupo e repita. Num canal, basta publicar qualquer mensagem.</p>}
          {achados?.map((a) => (
            <p key={a.chat_id} className="flex flex-wrap items-center gap-2"><b>{a.nome}</b> <span className="text-gray-500">{a.canal ? "canal" : "grupo"} · {a.chat_id}</span><button type="button" disabled={ocupado} onClick={() => cadastrar(a.nome, a.chat_id)} className={BOTAO}>Cadastrar</button></p>
          ))}
          <details>
            <summary className="cursor-pointer text-gray-600">Cadastrar pelo número</summary>
            <form className="mt-1.5 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void cadastrar(nome, numero.trim()); }}>
              <input aria-label="Nome do grupo" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} />
              <input aria-label="Número do grupo" placeholder="-100… ou @canal" value={numero} onChange={(e) => setNumero(e.target.value)} className={CAMPO} />
              <button type="submit" disabled={ocupado || !nome.trim() || !numero.trim()} className={BOTAO}>Cadastrar</button>
            </form>
          </details>
        </div>
      </section>
      {t.destinos.length > 0 && (
        <>
          {tabela("revisao", "1ª etapa: revisão da direção", "Estes produtos vão primeiro ao grupo marcado aqui e só saem para os demais depois de marcados como aprovados.")}
          {tabela("divulgacao", "2ª etapa: divulgação", "Grupos que recebem cada mensagem. Quem envia ainda pode desmarcar algum na hora.")}
        </>
      )}
    </div>
  );
}
