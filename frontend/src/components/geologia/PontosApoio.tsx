"use client";

import { AlertTriangle, Check, ExternalLink, FileSpreadsheet, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";

import { Texto } from "@/components/producao/alertas/comum";
import { AZUL, CAMPO, mensagemErro, QUADRO, quando, SIMPLES } from "@/lib/alertasIdap";
import { exportarXlsx } from "@/lib/exportacao";
import { usePode } from "@/lib/permissoes";
import { DadosPontos, EnvioPonto, EnvioSirene, fetchPonto, fetchPontos, gravarPonto, gravarSirene, PontoApoio, PontoDetalhe, retirarPonto, retirarSirene, SireneProtocolo } from "@/lib/pontosApoio";

const MapaPontos = dynamic(() => import("@/components/geologia/MapaPontos"), { ssr: false, loading: () => <div className="h-64 rounded-lg bg-gray-100 sm:h-80" /> });
type Vista = "pontos" | "sirenes";
type Filtro = "tudo" | "conferir" | "falta";
const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const texto = (n: number | null) => (n === null ? "" : String(n));
const num = (n: number) => n.toLocaleString("pt-BR");
const capacidade = (p: PontoApoio) => (p.capacidade !== null ? `${num(p.capacidade)} pessoas` : p.capacidade_nota);

/** Pontos de apoio e sirenes do protocolo, por município (pedido do usuário, 30/12/2026): ver, editar e acrescentar. */
export default function PontosApoio() {
  const edita = usePode("geologia");
  const [d, setD] = useState<DadosPontos | null>(null);
  const [vista, setVista] = useState<Vista>("pontos");
  const [municipio, setMunicipio] = useState("");
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("tudo");
  const [foco, setFoco] = useState<number | null>(null);
  const [aberto, setAberto] = useState<{ vista: Vista; id: number | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setD(await fetchPontos());
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void carregar(), [carregar]);

  const alvo = semAcento(busca.trim());
  const pontos = useMemo(() => (d?.pontos ?? []).filter((p) => (!municipio || p.municipio === municipio) && (filtro === "tudo" || (filtro === "conferir" ? !!p.conferir : p.lat === null))
    && (!alvo || semAcento(`${p.nome} ${p.endereco} ${p.municipio} ${p.sirenes.map((s) => s.nome).join(" ")}`).includes(alvo))), [d, municipio, filtro, alvo]);
  const sirenes = useMemo(() => (d?.sirenes ?? []).filter((s) => (!municipio || s.municipio === municipio) && (filtro === "tudo" || (filtro === "conferir" ? !!s.conferir : !s.pontos.length))
    && (!alvo || semAcento(`${s.nome} ${s.comunidades} ${s.municipio} ${s.pontos.map((p) => p.nome).join(" ")}`).includes(alvo))), [d, municipio, filtro, alvo]);

  if (!d) return <p className="p-4 text-sm text-gray-500">{erro ?? "Carregando…"}</p>;
  const trocar = (v: Vista) => { setVista(v); setFiltro("tudo"); setAberto(null); };
  const verNaLista = (v: Vista, id: number) => {
    trocar(v);
    setBusca("");
    window.setTimeout(() => document.getElementById(`${v}-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
  };
  const salvo = () => { setAberto(null); void carregar(); };
  const planilha = () => exportarXlsx("pontos-de-apoio.xlsx", [
    { nome: "Pontos de apoio", larguras: [22, 40, 50, 12, 12, 16, 50, 40], linhas: [["Município", "Ponto de apoio", "Endereço", "Latitude", "Longitude", "Capacidade", "Sirenes", "A conferir"], ...pontos.map((p) => [p.municipio, p.nome, p.endereco, p.lat ?? "", p.lon ?? "", p.capacidade ?? p.capacidade_nota, p.sirenes.map((s) => s.nome).join(", "), p.conferir])] },
    { nome: "Sirenes", larguras: [22, 34, 50, 12, 14, 50, 40], linhas: [["Município", "Sirene", "Comunidades", "Moradores", "Rota sinalizada", "Pontos de apoio", "A conferir"], ...(vista === "sirenes" ? sirenes : d.sirenes.filter((s) => !municipio || s.municipio === municipio)).map((s) => [s.municipio, s.nome, s.comunidades, s.moradores ?? s.moradores_nota, s.rota_sinalizada, s.pontos.map((p) => p.nome).join(", "), s.conferir])] },
  ]);
  const itens = vista === "pontos" ? pontos.length : sirenes.length;
  const formulario = (v: Vista, id: number | null) => v === "pontos"
    ? <FormPonto id={id} dados={d} municipio={municipio} onSalvo={salvo} onCancelar={() => setAberto(null)} />
    : <FormSirene sirene={d.sirenes.find((s) => s.id === id) ?? null} dados={d} municipio={municipio} onSalvo={salvo} onCancelar={() => setAberto(null)} />;

  return (
    <div className="h-full overflow-auto bg-gray-50 p-2 text-xs sm:p-4">
      <div className="mx-auto max-w-6xl space-y-3">
        <section className={QUADRO}>
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" className="flex gap-1">
              {([["pontos", `Pontos de apoio (${d.pontos.length})`], ["sirenes", `Sirenes (${d.sirenes.length})`]] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => trocar(k)} className={`rounded-full px-3 py-1 text-sm font-medium ${vista === k ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{t}</button>)}
            </div>
            <span className="ml-auto flex flex-wrap gap-2">
              <button type="button" onClick={() => void planilha()} className={SIMPLES}><FileSpreadsheet size={13} /> Baixar planilha</button>
              {edita && <button type="button" onClick={() => setAberto({ vista, id: null })} className={AZUL}><Plus size={14} /> {vista === "pontos" ? "Novo ponto" : "Nova sirene"}</button>}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Município<select value={municipio} onChange={(e) => { setMunicipio(e.target.value); setFoco(null); }} className={CAMPO}><option value="">Todos</option>{d.municipios.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label>Mostrar<select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className={CAMPO}><option value="tudo">Tudo</option><option value="conferir">Só o que falta conferir</option><option value="falta">{vista === "pontos" ? "Sem localização" : "Sirenes sem ponto de apoio"}</option></select></label>
            <label>Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, comunidade ou endereço" className={CAMPO} /></label>
          </div>
        </section>
        {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}</p>}
        {vista === "pontos" && !!pontos.length && (
          <section><MapaPontos pontos={pontos} foco={foco} onAbrir={(id) => verNaLista("pontos", id)} />
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-600"><span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-blue-700" /> Ponto de apoio</span><span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-700" /> Com dado a conferir</span>{foco !== null && <button type="button" onClick={() => setFoco(null)} className="text-blue-700 underline">Ver todos no mapa</button>}</p>
          </section>
        )}
        {aberto?.id === null && formulario(aberto.vista, null)}
        <p className="text-gray-600">{num(itens)} {vista === "pontos" ? (itens === 1 ? "ponto" : "pontos") : (itens === 1 ? "sirene" : "sirenes")}. A fonte é o protocolo das sirenes 2026/2027 e o que a equipe alterar aqui.</p>
        <ul className="grid items-start gap-2 lg:grid-cols-2">
          {vista === "pontos" && pontos.map((p) => aberto?.vista === "pontos" && aberto.id === p.id ? <li key={p.id} className="lg:col-span-2">{formulario("pontos", p.id)}</li> : (
            <Cartao key={p.id} id={`pontos-${p.id}`} titulo={p.nome} municipio={p.municipio} conferir={p.conferir} onEditar={edita ? () => setAberto({ vista: "pontos", id: p.id }) : undefined}
              acoes={p.lat !== null && p.lon !== null && <><button type="button" onClick={() => setFoco(p.id)} className="inline-flex items-center gap-1 text-blue-700 underline"><MapPin size={12} /> No mapa</button><a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 underline"><ExternalLink size={12} /> Abrir rota</a></>}>
              {p.endereco && <p>{p.endereco}</p>}
              {capacidade(p) && <p><span className="text-gray-500">Capacidade:</span> {capacidade(p)}</p>}
              <p><span className="text-gray-500">Sirenes:</span> {p.sirenes.map((s) => s.nome).join(", ") || "nenhuma ligada"}</p>
              {p.observacao && <p className="text-gray-600">{p.observacao}</p>}
            </Cartao>
          ))}
          {vista === "sirenes" && sirenes.map((s) => aberto?.vista === "sirenes" && aberto.id === s.id ? <li key={s.id} className="lg:col-span-2">{formulario("sirenes", s.id)}</li> : (
            <Cartao key={s.id} id={`sirenes-${s.id}`} titulo={s.nome} municipio={s.municipio} conferir={s.conferir} onEditar={edita ? () => setAberto({ vista: "sirenes", id: s.id }) : undefined}>
              {s.comunidades && <p>{s.comunidades}</p>}
              <p>{(s.moradores !== null || s.moradores_nota) && <><span className="text-gray-500">Moradores:</span> {s.moradores !== null ? num(s.moradores) : s.moradores_nota} · </>}<span className="text-gray-500">Rota sinalizada:</span> {s.rota_sinalizada || "não informado"}</p>
              <p><span className="text-gray-500">Pontos de apoio:</span> {s.pontos.length ? s.pontos.map((p, i) => <span key={p.id}>{i > 0 && ", "}<button type="button" onClick={() => verNaLista("pontos", p.id)} className="text-left text-blue-700 underline">{p.nome}</button></span>) : <b className="text-amber-800">nenhum informado</b>}</p>
            </Cartao>
          ))}
        </ul>
        {!itens && <p className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-gray-600">{d.pontos.length || d.sirenes.length ? "Nada com estes filtros." : "Ainda não há pontos de apoio no painel."}</p>}
      </div>
    </div>
  );
}

function Cartao({ id, titulo, municipio, conferir, onEditar, acoes, children }: { id: string; titulo: string; municipio: string; conferir: string; onEditar?: () => void; acoes?: ReactNode; children: ReactNode }) {
  return (
    <li id={id} className="space-y-1 rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 text-sm font-bold">{titulo}<span className="block text-xs font-normal text-gray-500">{municipio}</span></h3>{onEditar && <button type="button" aria-label={`Editar ${titulo}`} onClick={onEditar} className={SIMPLES}><Pencil size={13} /> Editar</button>}</div>
      {children}
      {conferir && <p className="flex gap-1.5 text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span><b>Conferir com o município:</b> {conferir}</span></p>}
      {acoes && <p className="flex flex-wrap gap-3 pt-0.5">{acoes}</p>}
    </li>
  );
}

function Marcar({ rotulo, itens, marcados, onMudar }: { rotulo: string; itens: { id: number; nome: string }[]; marcados: number[]; onMudar: (ids: number[]) => void }) {
  return (
    <fieldset><legend className="mb-1 font-semibold text-gray-700">{rotulo}</legend>
      <div className="grid max-h-40 gap-1 overflow-y-auto rounded border border-gray-200 p-2 sm:grid-cols-2">
        {itens.map((s) => <label key={s.id} className="flex items-start gap-1.5"><input type="checkbox" className="mt-0.5" checked={marcados.includes(s.id)} onChange={(e) => onMudar(e.target.checked ? [...marcados, s.id] : marcados.filter((x) => x !== s.id))} /> {s.nome}</label>)}
        {!itens.length && <span className="text-gray-500">Nada cadastrado neste município.</span>}
      </div>
    </fieldset>
  );
}

function useSalvar(onSalvo: () => void) {
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const executar = async (f: () => Promise<unknown>) => {
    setOcupado(true);
    try {
      await f();
      onSalvo();
    } catch (e) {
      setErro(mensagemErro(e));
      setOcupado(false);
    }
  };
  return { erro, setErro, ocupado, executar };
}

function Municipio({ valor, opcoes, travado, onMudar }: { valor: string; opcoes: string[]; travado: boolean; onMudar: (v: string) => void }) {
  return <label className="block"><span className="mb-1 block font-semibold text-gray-700">Município</span><select value={valor} disabled={travado} onChange={(e) => onMudar(e.target.value)} className={CAMPO}><option value="">Escolha</option>{opcoes.map((m) => <option key={m}>{m}</option>)}</select></label>;
}

function Botoes({ ocupado, erro, onSalvar, onCancelar, onRetirar }: { ocupado: boolean; erro: string | null; onSalvar: () => void; onCancelar: () => void; onRetirar?: () => void }) {
  return (
    <>
      {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erro}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" disabled={ocupado} onClick={onSalvar} className={AZUL}><Check size={13} /> Salvar</button><button type="button" onClick={onCancelar} className={SIMPLES}>Cancelar</button>{onRetirar && <button type="button" disabled={ocupado} onClick={onRetirar} className={`${SIMPLES} ml-auto`}><Trash2 size={13} /> Tirar da lista</button>}</div>
    </>
  );
}

const camposPonto = (p: PontoDetalhe | null, municipio: string): EnvioPonto => ({
  municipio: p?.municipio ?? municipio, nome: p?.nome ?? "", endereco: p?.endereco ?? "", lat: texto(p?.lat ?? null), lon: texto(p?.lon ?? null), capacidade: texto(p?.capacidade ?? null), capacidade_nota: p?.capacidade_nota ?? "",
  conferir: p?.conferir ?? "", observacao: p?.observacao ?? "", responsavel: p?.responsavel ?? "", sirenes: p?.sirenes.map((s) => s.id) ?? [],
});

function FormPonto({ id, dados, municipio, onSalvo, onCancelar }: { id: number | null; dados: DadosPontos; municipio: string; onSalvo: () => void; onCancelar: () => void }) {
  const [p, setP] = useState<PontoDetalhe | null>(null);
  const [f, setF] = useState<EnvioPonto>(() => camposPonto(null, municipio));
  const { erro, setErro, ocupado, executar } = useSalvar(onSalvo);
  useEffect(() => {
    if (id === null) return;
    let vivo = true;
    fetchPonto(id).then((x) => { if (vivo) { setP(x); setF(camposPonto(x, "")); } }).catch((e) => vivo && setErro(mensagemErro(e)));
    return () => { vivo = false; };
  }, [id, setErro]);
  const mudar = (x: Partial<EnvioPonto>) => setF((a) => ({ ...a, ...x }));
  if (id !== null && !p) return <div className={QUADRO}>{erro ?? "Carregando…"}</div>;
  const comNome = dados.responsaveis_disponiveis && !p?.responsavel_erro;
  const salvar = () => { const { responsavel, ...resto } = f; void executar(() => gravarPonto(id, p?.versao ?? 0, comNome ? { ...resto, responsavel } : resto)); };
  return (
    <div className={`${QUADRO} border-blue-300`}>
      <h3 className="text-sm font-bold">{p ? "Editar ponto de apoio" : "Novo ponto de apoio"}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Municipio valor={f.municipio} opcoes={dados.municipios} travado={!!p} onMudar={(m) => mudar({ municipio: m, sirenes: [] })} />
        <Texto rotulo="Nome" valor={f.nome} onMudar={(nome) => mudar({ nome })} />
        <div className="sm:col-span-2"><Texto rotulo="Endereço" valor={f.endereco} onMudar={(endereco) => mudar({ endereco })} /></div>
        <Texto rotulo="Latitude" valor={f.lat} onMudar={(lat) => mudar({ lat })} dica="Graus decimais, como -22,5123." />
        <Texto rotulo="Longitude" valor={f.lon} onMudar={(lon) => mudar({ lon })} dica="Graus decimais, como -43,1812." />
        <Texto rotulo="Capacidade (pessoas)" valor={f.capacidade} onMudar={(capacidade) => mudar({ capacidade })} />
        <Texto rotulo="Capacidade em outra medida" valor={f.capacidade_nota} onMudar={(capacidade_nota) => mudar({ capacidade_nota })} dica="Quando não veio em pessoas, como 200 m²." />
        {comNome ? <Texto rotulo="Responsável pela abertura" valor={f.responsavel ?? ""} onMudar={(responsavel) => mudar({ responsavel })} dica="Só o nome, guardado cifrado. O telefone fica na aba Contatos." /> : <p className="text-gray-500">O nome do responsável não está disponível: a chave dos contatos não está configurada aqui.</p>}
        <Texto rotulo="Observação" valor={f.observacao} onMudar={(observacao) => mudar({ observacao })} />
      </div>
      <Texto rotulo="A conferir com o município" valor={f.conferir} onMudar={(conferir) => mudar({ conferir })} dica="Apague quando a dúvida for resolvida." />
      <Marcar rotulo="Sirenes atendidas" itens={dados.sirenes.filter((s) => s.municipio === f.municipio)} marcados={f.sirenes} onMudar={(sirenes) => mudar({ sirenes })} />
      <Botoes ocupado={ocupado} erro={erro} onSalvar={salvar} onCancelar={onCancelar} onRetirar={p ? () => window.confirm(`Tirar “${p.nome}” da lista?`) && void executar(() => retirarPonto(p.id)) : undefined} />
      {!!p?.historico.length && <details><summary className="cursor-pointer text-blue-700">Alterações</summary><ul className="mt-1 text-gray-600">{[...p.historico].reverse().map((h, i) => <li key={i}>{h.acao} por {h.por}, {quando(h.em)}{!!h.campos.length && `: ${h.campos.join(", ").replaceAll("_", " ")}`}</li>)}</ul></details>}
    </div>
  );
}

function FormSirene({ sirene: s, dados, municipio, onSalvo, onCancelar }: { sirene: SireneProtocolo | null; dados: DadosPontos; municipio: string; onSalvo: () => void; onCancelar: () => void }) {
  const [f, setF] = useState<EnvioSirene>(() => ({
    municipio: s?.municipio ?? municipio, nome: s?.nome ?? "", comunidades: s?.comunidades ?? "", moradores: texto(s?.moradores ?? null), moradores_nota: s?.moradores_nota ?? "", rota_sinalizada: s?.rota_sinalizada ?? "", conferir: s?.conferir ?? "", pontos: s?.pontos.map((p) => p.id) ?? [],
  }));
  const { erro, ocupado, executar } = useSalvar(onSalvo);
  const mudar = (x: Partial<EnvioSirene>) => setF((a) => ({ ...a, ...x }));
  return (
    <div className={`${QUADRO} border-blue-300`}>
      <h3 className="text-sm font-bold">{s ? "Editar sirene" : "Nova sirene"}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Municipio valor={f.municipio} opcoes={dados.municipios} travado={!!s} onMudar={(m) => mudar({ municipio: m, pontos: [] })} />
        <Texto rotulo="Nome da sirene" valor={f.nome} onMudar={(nome) => mudar({ nome })} />
        <div className="sm:col-span-2"><Texto rotulo="Comunidades atendidas" valor={f.comunidades} onMudar={(comunidades) => mudar({ comunidades })} /></div>
        <Texto rotulo="Moradores" valor={f.moradores} onMudar={(moradores) => mudar({ moradores })} />
        <label className="block"><span className="mb-1 block font-semibold text-gray-700">Rota de fuga sinalizada</span><select value={f.rota_sinalizada} onChange={(e) => mudar({ rota_sinalizada: e.target.value })} className={CAMPO}><option value="">Não informado</option><option>Sim</option><option>Não</option>{f.rota_sinalizada && !["Sim", "Não"].includes(f.rota_sinalizada) && <option>{f.rota_sinalizada}</option>}</select></label>
      </div>
      <Texto rotulo="A conferir com o município" valor={f.conferir} onMudar={(conferir) => mudar({ conferir })} dica="Apague quando a dúvida for resolvida." />
      <Marcar rotulo="Pontos de apoio" itens={dados.pontos.filter((p) => p.municipio === f.municipio)} marcados={f.pontos} onMudar={(pontos) => mudar({ pontos })} />
      <p className="text-gray-500">Isto muda só o cadastro do protocolo. A leitura das sirenes na aba Sirenes não é alterada.</p>
      <Botoes ocupado={ocupado} erro={erro} onSalvar={() => void executar(() => gravarSirene(s?.id ?? null, s?.versao ?? 0, f))} onCancelar={onCancelar} onRetirar={s ? () => window.confirm(`Tirar a sirene “${s.nome}” do protocolo?`) && void executar(() => retirarSirene(s.id)) : undefined} />
    </div>
  );
}
