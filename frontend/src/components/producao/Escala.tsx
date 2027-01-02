"use client";

import { Check, Clipboard, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import BarraDias from "@/components/producao/BarraDias";
import Historico from "@/components/producao/Historico";
import { somarDias } from "@/lib/briefing";
import { ADIANTE, CampoEscala, Cadastrado, dataDaEscala, DIA, diaDeServico, enviarEscala, ESCALA_SALVA, ESCALA_VAZIA, EscalaDeOutroDia, fetchEscala, GrupoEscala, mensagemEscala, NOITE, NomesEscala, RespostaEscala, salvarEscala } from "@/lib/escala";
import { diaPorExtenso } from "@/lib/historicoProducao";
import { fmtDataHora } from "@/lib/nivelMonitoramento";
import { usePode } from "@/lib/permissoes";
import { useTipoTelegram } from "@/lib/telegram";

const FUNCOES: { titulo: string; grupo: GrupoEscala; campos: [CampoEscala, string][] }[] = [
  { titulo: "Operador", grupo: "operador", campos: [["operador_dia", DIA], ["operador_noite", NOITE]] },
  { titulo: "Técnico em Meteorologia", grupo: "tecnico", campos: [["tecnico_dia", DIA], ["tecnico_noite", NOITE]] },
  { titulo: "Meteorologista", grupo: "meteorologista", campos: [["meteorologista", ""]] },
  { titulo: "Hidrólogo", grupo: "hidrologo", campos: [["hidrologo", ""]] },
  { titulo: "Geólogo", grupo: "geologo", campos: [["geologo", ""]] },
];
const CAMPOS = Object.keys(ESCALA_VAZIA) as CampoEscala[];
const iguais = (a: NomesEscala, b: NomesEscala) => CAMPOS.every((c) => a[c].trim() === b[c].trim());

/** Escala do dia. Sem registro, abre com a equipe do último plantão da mesma turma (pedido do usuário, 02/01/2027): o operador confere, troca quem mudou e salva. */
export default function Escala() {
  const edita = usePode("escala");
  const telegram = useTipoTelegram("escala");
  const hoje = diaDeServico();
  const [dia, setDia] = useState(hoje);
  const [r, setR] = useState<RespostaEscala | null>(null);
  const [nomes, setNomes] = useState<NomesEscala>(ESCALA_VAZIA);
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState(false);

  useEffect(() => {
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setR(null);
    fetchEscala(dia)
      .then((x) => {
        if (!vivo) return;
        setR(x);
        setNomes(x.registro?.nomes ?? x.turma?.nomes ?? ESCALA_VAZIA);
        setSujo(false);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar."));
    return () => {
      vivo = false;
    };
  }, [dia]);

  const irPara = (d: string | undefined) => {
    const novo = d ?? hoje;
    if (sujo && novo !== dia && !window.confirm("Há alterações não salvas. Sair assim mesmo?")) return;
    setHistorico(false);
    setDia(novo);
  };
  const mudar = (n: NomesEscala) => { setNomes(n); setSujo(true); };
  const gravado = (x: RespostaEscala) => {
    setR((v) => ({ ...v, ...x }));
    setNomes(x.registro?.nomes ?? ESCALA_VAZIA);
    setSujo(false);
    setErro(null);
    window.dispatchEvent(new Event(ESCALA_SALVA));
  };
  const salvar = async () => {
    setOcupado(true);
    try {
      gravado(await salvarEscala({ dia, nomes }));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setOcupado(false);
    }
  };
  const reg = r?.registro;
  const texto = mensagemEscala(dia, nomes);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  const vazio = CAMPOS.every((c) => !nomes[c].trim());
  const faltando = CAMPOS.filter((c) => !nomes[c].trim()).length;

  return (
    <div className="h-full w-full overflow-auto bg-white p-4">
      <div className="mx-auto max-w-5xl space-y-3">
        <BarraDias rotulo="Dia" dia={dia} hoje={hoje} max={somarDias(hoje, ADIANTE)} onIr={irPara} historico={historico} onHistorico={setHistorico} />
        {historico && <Historico tipo="escala" dica="Busque por um nome para ver os dias de serviço da pessoa." onAbrir={(i) => irPara(i.ref.data)} />}
        <div className={historico ? "hidden" : "space-y-3"}>
          {erro && <p role="alert" className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
          {!r && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
          {r && (
            <>
              <div>
                <h2 className="text-sm font-bold">Escala do dia · {dataDaEscala(dia).slice(0, -1)}</h2>
                <p className="text-xs text-gray-600">
                  {reg?.enviado_em ? <b className="text-emerald-700">Enviada em {fmtDataHora(reg.enviado_em)} por {reg.enviado_por}.</b>
                    : reg ? <b className="text-emerald-700">Salva em {fmtDataHora(reg.atualizado_em)} por {reg.atualizado_por}.</b>
                      : <b className="text-amber-700">Ainda não foi salva.</b>}
                  {!!reg?.faltam.length && <span className="ml-1 text-amber-800">Falta: {reg.faltam.join(", ")}.</span>}
                  {reg?.enviado_em && !sujo && reg.texto_enviado !== texto && <b className="ml-1 text-amber-700">Mudou depois do envio.</b>}
                  {sujo && <b className="ml-1 text-amber-700">Alterações não salvas.</b>}
                </p>
              </div>
              {edita && !reg && (r.turma
                ? <p role="status" className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">Já preenchida com a equipe de <b>{diaPorExtenso(r.turma.dia)}</b>, o último plantão da mesma turma. Confira, troque quem mudou e salve.</p>
                : <p role="status" className="rounded bg-gray-50 px-3 py-1.5 text-xs text-gray-600">Ainda não há plantão anterior desta turma no painel. Escolha os nomes e salve.</p>)}
              {edita && !!r.anteriores?.length && <CopiarOutroDia key={dia} anteriores={r.anteriores} nomes={nomes} onNomes={mudar} />}
              <div className="grid items-start gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <fieldset disabled={!edita} className="grid gap-3 rounded-lg border border-gray-200 p-3 sm:grid-cols-2">
                  {FUNCOES.map((f) => (
                    <div key={f.grupo} role="group" aria-label={f.titulo} className="min-w-0 space-y-1.5">
                      <h3 className="text-xs font-bold">{f.titulo}</h3>
                      {f.campos.map(([c, horario]) => (
                        <label key={c} className="block text-xs text-gray-600">{horario || "Dia todo"}
                          <EscolherNome rotulo={`${f.titulo}${horario ? `, ${horario}` : ""}`} grupo={f.grupo} titulo={f.titulo} valor={nomes[c]} cadastrados={r.cadastrados ?? []} onNome={(n) => mudar({ ...nomes, [c]: n })} />
                        </label>
                      ))}
                      {edita && f.campos.length === 2 && nomes[f.campos[0][0]].trim() && !nomes[f.campos[1][0]].trim() && (
                        <button type="button" onClick={() => mudar({ ...nomes, [f.campos[1][0]]: nomes[f.campos[0][0]] })} className="py-1 text-xs font-medium text-blue-700 underline">Mesmo nome à noite</button>
                      )}
                    </div>
                  ))}
                  {edita && <p className="text-xs text-gray-600 sm:col-span-2">Os nomes são os dos usuários cadastrados no painel. Se faltar alguém, o administrador cadastra em Produção → Usuários.</p>}
                </fieldset>
                <section aria-label="Mensagem" className="space-y-2 rounded-lg border border-gray-200 p-3">
                  <h3 className="text-xs font-bold">Mensagem</h3>
                  <p className="whitespace-pre-wrap text-sm leading-snug">{texto}</p>
                  {!vazio && faltando > 0 && <p className="text-xs text-amber-800">{faltando === 1 ? "Falta 1 nome: sai" : `Faltam ${faltando} nomes: saem`} como “a definir”.</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {edita && <button type="button" disabled={ocupado || vazio || (!sujo && !!reg)} onClick={salvar} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Salvar</button>}
                    <button type="button" disabled={vazio} onClick={copiar} className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50">
                      {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
                    </button>
                    {edita && dia >= hoje && (
                      <EnvioTelegram
                        key={dia} tipo="escala" soTexto titulo="Escala do dia" gerar={async () => []} impedido={vazio ? "Preencha a escala primeiro" : null}
                        rotulo={reg?.enviado_em ? "Enviar de novo ao Telegram" : "Enviar ao Telegram"} aviso={reg?.enviado_em ? "A mensagem anterior continua no grupo." : undefined}
                        enviar={async (_, destinos) => {
                          const x = await enviarEscala({ dia, nomes, destinos });
                          gravado(x);
                          return x.envio;
                        }}
                      />
                    )}
                  </div>
                  {edita && telegram && !telegram.divulgacao.length && <p className="text-xs text-amber-800">Nenhum grupo foi escolhido para a escala. O administrador escolhe em Produção → Telegram → Destinos.</p>}
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lista dos usuários cadastrados: primeiro os da função, depois os demais. */
function EscolherNome({ rotulo, grupo, titulo, valor, cadastrados, onNome }: {
  rotulo: string; grupo: GrupoEscala; titulo: string; valor: string; cadastrados: Cadastrado[]; onNome: (n: string) => void;
}) {
  const daFuncao = cadastrados.filter((u) => u.tipo === grupo);
  const outros = cadastrados.filter((u) => u.tipo !== grupo);
  const opcoes = (l: Cadastrado[]) => l.map((u) => <option key={u.nome} value={u.nome}>{u.nome}</option>);
  return (
    <select value={valor} aria-label={rotulo} onChange={(e) => onNome(e.target.value)} className="mt-0.5 h-9 w-full rounded border border-gray-300 bg-white px-2 text-sm text-gray-900 disabled:bg-gray-100">
      <option value="">Escolher…</option>
      {valor && !cadastrados.some((u) => u.nome === valor) && <option value={valor}>{valor}</option>}
      {!!daFuncao.length && <optgroup label={titulo}>{opcoes(daFuncao)}</optgroup>}
      {!!outros.length && <optgroup label="Outros usuários">{opcoes(outros)}</optgroup>}
    </select>
  );
}

/** Quadro azul: a equipe de outro dia, para quando a turma não for a que abriu no formulário. */
function CopiarOutroDia({ anteriores, nomes, onNomes }: {
  anteriores: EscalaDeOutroDia[]; nomes: NomesEscala; onNomes: (n: NomesEscala) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [escolhido, setEscolhido] = useState(anteriores[0].dia);
  const [antes, setAntes] = useState<NomesEscala | null>(null);
  const a = anteriores.find((x) => x.dia === escolhido) ?? anteriores[0];
  const n = a.nomes;
  const linhas: [string, string][] = [
    ["Operador", [n.operador_dia, n.operador_noite].filter(Boolean).join(" / ")], ["Técnico", [...new Set([n.tecnico_dia, n.tecnico_noite])].filter(Boolean).join(" / ")],
    ["Meteorologista", n.meteorologista], ["Hidrólogo", n.hidrologo], ["Geólogo", n.geologo],
  ];
  const pronto = iguais(n, nomes);
  return (
    <section aria-label="Copiar de outro dia" className="space-y-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-950">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="text-left font-bold">{aberto ? "▾" : "▸"} Copiar a equipe de outro dia</button>
      {aberto && (
        <>
          <select value={a.dia} aria-label="Dia a copiar" onChange={(e) => setEscolhido(e.target.value)} className="block h-9 rounded border border-sky-300 bg-white px-2">
            {anteriores.map((x) => <option key={x.dia} value={x.dia}>{diaPorExtenso(x.dia)}</option>)}
          </select>
          <p className="flex flex-wrap gap-x-4 gap-y-1">{linhas.map(([f, v]) => <span key={f}>{f}: <b>{v || "sem nome"}</b></span>)}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={pronto} onClick={() => { setAntes(nomes); onNomes({ ...n }); }} className="rounded bg-sky-800 px-2.5 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50">{pronto ? "Já está no formulário" : "Passar para o formulário"}</button>
            {antes && pronto && <button type="button" onClick={() => { onNomes(antes); setAntes(null); }} className="inline-flex items-center gap-1 underline"><Undo2 size={13} /> Desfazer</button>}
            <span className="text-sky-800">Confira os nomes antes de salvar.</span>
          </div>
        </>
      )}
    </section>
  );
}
