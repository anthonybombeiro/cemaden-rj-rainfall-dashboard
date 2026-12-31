"use client";

import { Check, Pencil } from "lucide-react";
import { ReactNode, useCallback, useEffect, useState } from "react";

import { Copiar } from "@/components/producao/alertas/comum";
import { AZUL, CAMPO, mensagemErro, QUADRO, quando, SIMPLES } from "@/lib/alertasIdap";
import { usePode } from "@/lib/permissoes";
import { fetchProtocolos, gravarProtocolo, ProtocoloMunicipio, Resposta } from "@/lib/pontosApoio";

/** Corpo do Protocolo Unificado das Sirenes 2026/2027 (v03). O que é de cada município vem do banco. */
const ETAPAS: [string, string, string][] = [
  ["Monitorar", "CEMADEN-RJ", "Acompanha a chuva, os índices e as áreas de risco mapeadas."],
  ["Emitir alertas", "CEMADEN-RJ", "Emite o alerta de risco alto de deslizamento e avalia a recomendação de mobilização."],
  ["Recomendar a mobilização", "CEMADEN-RJ", "Envia a recomendação nos canais e por e-mail e acompanha a resposta do município."],
  ["Mobilizar", "Município", "Aciona as sirenes, abre os pontos de apoio, orienta as rotas de fuga e informa o CEMADEN-RJ e a REDEC."],
  ["Desligar", "Município", "Tira o som quando os critérios são atendidos. A população continua nos pontos de apoio."],
  ["Retorno à normalidade", "Município", "Faz as vistorias e libera a volta às casas em segurança."],
];
const GRUPOS = [
  { nome: "Serrana", municipios: ["Areal", "Bom Jardim", "Cachoeiras de Macacu", "Nova Friburgo", "Petrópolis", "Teresópolis"], v: [45, 40, 105, 140, 400] },
  { nome: "Sul I", municipios: ["Barra Mansa", "Barra do Piraí"], v: [45, 40, 85, 100, 270] },
  { nome: "Baixada e Sul II", municipios: ["Duque de Caxias", "Magé", "São João de Meriti", "Queimados"], v: [55, 50, 100, 120, 270] },
  { nome: "Metropolitana", municipios: ["São Gonçalo"], v: [55, 50, 125, 130, 300] },
];
const gatilhos = ([a, b, c, d, e]: number[]) => [
  ["I", a, `10 a ${c}`, `10 a ${d}`, `10 a ${e}`, "moderada a muito forte", "2 h"], ["II", b, `acima de ${c}`, `10 a ${d}`, `10 a ${e}`, "moderada a muito forte", "3 h"],
  ["III", b, `10 a ${c}`, `acima de ${d}`, `10 a ${e}`, "moderada a muito forte", "3 h"], ["IV", b, `10 a ${c}`, `10 a ${d}`, `acima de ${e}`, "forte a muito forte", "4 h"],
];
const MENSAGENS: [string, string][] = [
  ["Aviso de chuva", "Atenção, a Defesa Civil informa a probabilidade de chuvas moderadas a fortes nas próximas horas."],
  ["Mobilização", "A Defesa Civil de [Município] informa: Há risco de deslizamentos nesta área. Atenção moradores, dirijam-se para locais seguros e pontos de apoio."],
  ["Retorno à normalidade", "A Defesa Civil informa: Estamos voltando à normalidade. Atenção moradores, ao retornarem para as suas moradias verifiquem a ocorrência de deslizamentos, caso necessário, ligue para a defesa civil 199."],
  ["Teste de manutenção", "Teste de manutenção do Sistema de Alerta Sonoro."],
  ["Aviso de simulado", "Atenção, Atenção: A Defesa Civil e a comunidade farão Teste Simulado para chuvas fortes neste (dia da semana) às 10 horas. Participe. Vá para o seu ponto de apoio."],
];
const ROTINAS: [string, string, string][] = [
  ["Teste das sirenes", "Todo mês, de preferência no dia 10, às 10h", "Ouvir o toque junto à sirene e informar o resultado no mesmo dia."],
  ["Simulados", "Pelo menos dois por ano", "Avisar a REDEC e o CEMADEN-RJ 48 horas antes. Com a Idap, pedir autorização 20 dias antes."],
  ["Pontos de apoio e contatos", "Sempre que mudarem", "Comunicar ao CEMADEN-RJ e atualizar aqui no painel."],
  ["Plano de contingência", "Uma vez por ano", "Trazer rotas de fuga, pontos de apoio, abrigos e a estratégia de envio de alertas."],
  ["Mudança de local de sirene ou pluviômetro", "Quando for pedida", "Projeto técnico com responsável, para aprovação da SEDEC-RJ."],
];

export default function ProtocoloSirenes() {
  const edita = usePode("geologia");
  const [lista, setLista] = useState<ProtocoloMunicipio[] | null>(null);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(() => fetchProtocolos().then((r) => { setLista(r.municipios); setErro(null); }).catch((e) => setErro(mensagemErro(e))), []);
  useEffect(() => void carregar(), [carregar]);
  const atual = lista?.find((p) => p.municipio === nome);
  const grupos = nome ? GRUPOS.filter((g) => g.municipios.includes(nome)) : GRUPOS;
  return (
    <div className="h-full overflow-auto bg-gray-50 p-2 text-xs sm:p-4">
      <div className="mx-auto max-w-5xl space-y-3">
        <section className={QUADRO}>
          <h2 className="text-sm font-bold">Protocolo das sirenes 2026/2027</h2>
          <p>O CEMADEN-RJ monitora e recomenda. A decisão de tocar, desligar e retornar à normalidade é sempre do município.</p>
          <label className="block max-w-xs">Município<select value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO}><option value="">Todos</option>{GRUPOS.flatMap((g) => g.municipios).sort((a, b) => a.localeCompare(b, "pt-BR")).map((m) => <option key={m}>{m}</option>)}</select></label>
        </section>
        {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}</p>}
        {atual && <Municipio key={`${atual.id}-${atual.versao}`} p={atual} edita={edita} onSalvo={() => void carregar()} />}
        {nome && lista && !atual && <p className={QUADRO}>As respostas deste município ainda não foram carregadas no painel.</p>}
        <Bloco titulo="Quem faz o quê"><ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{ETAPAS.map(([t, quem, o], i) => <li key={t} className="rounded border border-gray-200 p-2"><b>{i + 1}. {t}</b><span className={`ml-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold ${quem === "Município" ? "bg-emerald-100 text-emerald-900" : "bg-blue-100 text-blue-900"}`}>{quem}</span><p className="mt-1 text-gray-700">{o}</p></li>)}</ol></Bloco>
        <Bloco titulo="Quando recomendar a mobilização">
          <p>Basta um gatilho atingido no pluviômetro de referência, a até 2 km da sirene. Sai primeiro o alerta de risco alto e depois a recomendação, que corresponde ao NM 4 Severo. Valores em milímetros.</p>
          {grupos.map((g) => (
            <div key={g.nome} className="overflow-x-auto"><p className="mb-1"><b>{g.nome}:</b> {g.municipios.join(", ")}</p>
              <table className="w-full min-w-[560px] border-collapse text-left"><thead><tr className="bg-gray-100">{["Gatilho", "1 hora", "24 horas", "96 horas", "30 dias", "Previsão de chuva", "Alarme"].map((t) => <th key={t} className="px-2 py-1 font-semibold">{t}</th>)}</tr></thead>
                <tbody>{gatilhos(g.v).map((l) => <tr key={l[0]} className="border-b border-gray-100">{l.map((c, i) => <td key={i} className={`px-2 py-1 ${i === 0 || String(c).startsWith("acima") || i === 1 ? "font-semibold" : ""}`}>{c}</td>)}</tr>)}</tbody></table>
            </div>
          ))}
        </Bloco>
        <div className="grid items-start gap-3 md:grid-cols-2">
          <Bloco titulo="Quando desligar"><p>Todos juntos:</p><ul className="list-disc space-y-0.5 pl-4"><li>chuva abaixo de 5 mm/h durante o alarme, por 2 h no gatilho I, 3 h no II e no III e 4 h no IV;</li><li>previsão de sem chuva a chuva fraca.</li></ul><p className="text-gray-600">Desligar só tira o som. A população continua no ponto de apoio.</p></Bloco>
          <Bloco titulo="Retorno à normalidade"><p>Todos juntos:</p><ul className="list-disc space-y-0.5 pl-4"><li>4 horas de observação com menos de 5 mm/h;</li><li>previsão de sem chuva a chuva fraca;</li><li>índices de volta aos valores de antes da mobilização;</li><li>vistoria do técnico responsável, com luz natural.</li></ul></Bloco>
        </div>
        <Bloco titulo="O que a sirene fala"><ul className="divide-y divide-gray-100">{MENSAGENS.map(([t, m]) => { const x = nome ? m.replace("[Município]", nome) : m; return <li key={t} className="flex items-start gap-2 py-1.5"><span className="min-w-0 flex-1"><b>{t}:</b> “{x}”</span><Copiar texto={x} classe={`${SIMPLES} shrink-0`} /></li>; })}</ul><p className="text-gray-600">O comando “Desligar” não tem mensagem.</p></Bloco>
        <Bloco titulo="Rotinas do município"><ul className="divide-y divide-gray-100">{ROTINAS.map(([t, q, c]) => <li key={t} className="py-1.5"><b>{t}</b> · {q}<span className="block text-gray-600">{c}</span></li>)}</ul></Bloco>
        <Bloco titulo="Sirene e Defesa Civil Alerta"><p>Um não substitui o outro. Ter sirene não impede o Cell Broadcast quando os critérios do Severo ou do Extremo são atendidos, depois do aviso à COMDEC. O município também pode pedir o envio quando confirma a situação no local.</p></Bloco>
      </div>
    </div>
  );
}

const Bloco = ({ titulo, children }: { titulo: string; children: ReactNode }) => <section className={QUADRO}><h3 className="text-sm font-bold">{titulo}</h3>{children}</section>;

function Municipio({ p, edita, onSalvo }: { p: ProtocoloMunicipio; edita: boolean; onSalvo: () => void }) {
  const [editando, setEditando] = useState(false);
  const [respostas, setRespostas] = useState<Resposta[]>(p.respostas);
  const [observacao, setObservacao] = useState(p.observacao);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const salvar = async () => {
    setOcupado(true);
    try {
      await gravarProtocolo(p.id, p.versao, { respostas, observacao });
      setEditando(false);
      onSalvo();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  };
  const secoes = [...new Set(respostas.map((r) => r.secao))];
  const mudar = (i: number, d: Partial<Resposta>) => setRespostas(respostas.map((x, j) => (j === i ? { ...x, ...d } : x)));
  return (
    <section className={`${QUADRO} border-blue-200`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{p.municipio}</h3>{edita && !editando && <button type="button" onClick={() => setEditando(true)} className={SIMPLES}><Pencil size={13} /> Editar respostas</button>}</div>
      <p>{p.sirenes} {p.sirenes === 1 ? "sirene" : "sirenes"} no protocolo, {p.com_ponto} com ponto de apoio informado.{p.sirenes > p.com_ponto && <b className="text-amber-800"> Falta ponto de apoio em {p.sirenes - p.com_ponto}.</b>}</p>
      {secoes.map((s) => (
        <div key={s}><h4 className="mt-1 font-bold text-gray-600">{s}</h4>
          <dl className="divide-y divide-gray-100">{respostas.map((r, i) => r.secao === s && (
            <div key={i} className="py-1.5 sm:grid sm:grid-cols-[2fr_3fr] sm:gap-3">
              <dt className="text-gray-600">{editando && !p.respostas[i] ? <input aria-label="Pergunta" placeholder="Pergunta" value={r.pergunta} onChange={(e) => mudar(i, { pergunta: e.target.value })} className={CAMPO} /> : r.pergunta}</dt>
              <dd className="font-medium">{editando ? <textarea rows={r.resposta.length > 90 ? 4 : 1} aria-label={r.pergunta || "Resposta"} value={r.resposta} onChange={(e) => mudar(i, { resposta: e.target.value })} className={CAMPO} /> : r.resposta || <span className="text-amber-800">não respondido</span>}</dd>
            </div>
          ))}</dl>
        </div>
      ))}
      {editando ? <label className="block"><span className="font-semibold">Observação</span><textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} className={CAMPO} /></label> : observacao && <p className="whitespace-pre-line"><b>Observação:</b> {observacao}</p>}
      {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}</p>}
      {editando && <div className="flex flex-wrap gap-2"><button type="button" disabled={ocupado} onClick={() => void salvar()} className={AZUL}><Check size={13} /> Salvar</button><button type="button" onClick={() => setRespostas([...respostas, { secao: "Acrescentado pela equipe", pergunta: "", resposta: "" }])} className={SIMPLES}>Acrescentar item</button><button type="button" onClick={() => { setEditando(false); setRespostas(p.respostas); setObservacao(p.observacao); setErro(null); }} className={SIMPLES}>Cancelar</button></div>}
      <p className="text-gray-500">{p.fonte}. {p.atualizado_por && `Última alteração: ${p.atualizado_por}, ${quando(p.atualizado_em)}.`}</p>
    </section>
  );
}
