"use client";

import { Check, Clipboard, Download, RefreshCw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import EnvioTelegram from "@/components/EnvioTelegram";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { Acionamentos, chaveOcorrencia, fetchAcionamentos, hora, Modelo, Ocorrencia, quantas, textoSirenes, TipoAcao } from "@/lib/acionamentosSirene";
import { downloadCsv } from "@/lib/csvExport";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { COR_ACAO } from "@/lib/sirenesEstilo";

/** Geologia → Mensagens de sirene: o texto pronto a partir do que as sirenes tocaram (a equipe confere, corrige e envia) e a consulta por período. */
const SIMPLES = "inline-flex items-center gap-1 whitespace-nowrap rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-60";
const CAMPO = "h-9 rounded border border-gray-300 bg-white px-2 text-sm";
const COR: Record<string, string> = { ...COR_ACAO, desligar: "#4b5563", simulado: "#0e7490", audio: "#7c3aed" };
const nomes = (o: Ocorrencia) => [...o.sirenes, ...o.cancelas.map((c) => `${c} (cancela)`)].join(", ");
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("sv-SE");
const hoje = () => diasAtras(0);
const falha = (e: unknown) => (e instanceof Error ? e.message : "Falha na consulta.");
const diaHora = (iso: string) => `${new Date(iso).toLocaleDateString("pt-BR")} ${hora(iso)}`;

export default function MensagensSirene() {
  const [aba, setAba] = useState<"mensagens" | "consulta">("mensagens");
  return (
    <div className="h-full overflow-auto bg-gray-50 p-2 sm:p-3">
      <div className="mx-auto max-w-6xl space-y-3">
        <div role="group" aria-label="Mensagens ou consulta" className="flex">
          {([["mensagens", "Mensagens prontas"], ["consulta", "Consulta por período"]] as const).map(([k, l], i) => (
            <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)} className={`h-9 border px-3 text-sm font-semibold ${i ? "rounded-r border-l-0" : "rounded-l"} ${aba === k ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>{l}</button>
          ))}
        </div>
        {/* escondida, e não desmontada: trocar de aba não perde o texto corrigido */}
        <div className={aba === "mensagens" ? "" : "hidden"}><Mensagens /></div>
        {aba === "consulta" && <Consulta />}
      </div>
    </div>
  );
}

function Leitura({ d }: { d: Acionamentos }) {
  const { em, erro } = d.leitura;
  return (
    <p className={`text-xs ${erro || !em ? "rounded bg-amber-50 px-2 py-1 text-amber-800" : "text-gray-600"}`}>
      {em ? `Registro do portal lido em ${diaHora(em)}.` : "O registro de comandos do portal ainda não foi lido: aparecem só os toques que o painel viu."}
      {erro && " A última leitura falhou: pode faltar toque recente. Confira no portal antes de enviar."}
    </p>
  );
}

const Selo = ({ tipo, rotulo }: { tipo: string; rotulo: string }) => <span style={{ background: COR[tipo] ?? COR.outro }} className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-white">{rotulo}</span>;
const Hora = ({ o }: { o: Ocorrencia }) => (
  <span className="whitespace-nowrap tabular-nums">{diaHora(o.inicio)}{hora(o.fim) !== hora(o.inicio) && ` a ${hora(o.fim)}`}{!o.exata && <span title="Hora em que o painel leu a sirene; pode atrasar alguns minutos." className="text-amber-700"> (aprox.)</span>}</span>
);

function Mensagens() {
  const [d, setD] = useState<Acionamentos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [marcadas, setMarcadas] = useState<Ocorrencia[]>([]);
  const [doTeste, setDoTeste] = useState<Modelo>("teste");
  const [corrigido, setCorrigido] = useState<string | null>(null); // texto mudado à mão
  const [copiado, setCopiado] = useState(false);
  const carregar = useCallback(() => fetchAcionamentos().then((x) => { setD(x); setErro(null); }).catch((e) => setErro(falha(e))), []);
  useEffect(() => {
    void carregar();
    return intervaloVisivel(() => void carregar(), 60_000);
  }, [carregar]);

  // a ocorrência marcada acompanha a leitura nova (mais sirenes no mesmo toque), pela hora de início
  const itens = useMemo(() => {
    const vivas = new Map(d?.ocorrencias.map((o) => [chaveOcorrencia(o), o]));
    return marcadas.map((o) => vivas.get(chaveOcorrencia(o)) ?? o);
  }, [d, marcadas]);
  const tipo = itens[0]?.tipo as TipoAcao | undefined;
  const modelo: Modelo | undefined = tipo === "teste" ? doTeste : tipo;
  const pronto = modelo ? textoSirenes(modelo, itens) : "";
  const texto = corrigido ?? pronto;
  const marcar = (o: Ocorrencia) => {
    if (corrigido !== null && !window.confirm("O texto foi corrigido à mão e vai ser refeito. Continuar?")) return;
    setCorrigido(null);
    const k = chaveOcorrencia(o);
    if (marcadas.some((x) => chaveOcorrencia(x) === k)) setMarcadas(marcadas.filter((x) => chaveOcorrencia(x) !== k));
    else setMarcadas(o.tipo === tipo ? [...marcadas, o] : [o]); // uma mensagem é de um tipo só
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
  const lista = d?.ocorrencias.filter((o) => o.tipo !== "outro" && o.tipo !== "audio" && o.quantidade > 0) ?? []; // só cancela ou áudio: veja na consulta
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <section className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold">Últimas 24 horas</h2>
          <button type="button" onClick={() => void carregar()} className={`${SIMPLES} ml-auto`}><RefreshCw size={13} /> Atualizar</button>
        </div>
        {erro && <p role="alert" className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{erro}</p>}
        {!d && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
        {d && <Leitura d={d} />}
        {d && !lista.length && <p className="text-sm text-gray-600">Nenhuma sirene tocou nas últimas 24 horas.</p>}
        {!!lista.length && <p className="text-xs text-gray-600">Marque o que vai na mensagem. Dá para juntar municípios do mesmo tipo de toque.</p>}
        <ul className="divide-y divide-gray-100">
          {lista.map((o) => {
            const marcada = marcadas.some((x) => chaveOcorrencia(x) === chaveOcorrencia(o));
            return (
              <li key={chaveOcorrencia(o)}>
                <label className={`flex cursor-pointer items-start gap-2 px-1 py-2 text-sm ${marcada ? "bg-blue-50" : "hover:bg-gray-50"}`}>
                  <input type="checkbox" checked={marcada} onChange={() => marcar(o)} className="mt-1 h-4 w-4" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b>{o.municipio}</b><Selo tipo={o.tipo} rotulo={d!.tipos[o.tipo]} /><span>{quantas(o.quantidade)}</span></span>
                    <span className="block text-xs text-gray-600"><Hora o={o} /></span>
                    <span className="block break-words text-xs text-gray-500">{nomes(o)}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="space-y-2 rounded-lg border border-gray-200 bg-white p-3 lg:sticky lg:top-0">
        <h2 className="text-sm font-bold">Mensagem</h2>
        {!modelo ? <p className="text-sm text-gray-600">Marque um toque na lista para montar o texto.</p> : (
          <>
            {tipo === "teste" && (
              <div role="group" aria-label="Início ou fim do teste" className="flex">
                {([["Início", "teste"], ["Fim", "fim_teste"], ["Início e fim", "teste_completo"]] as const).map(([l, v], i) => (
                  <button key={v} type="button" aria-pressed={doTeste === v} onClick={() => { setDoTeste(v); setCorrigido(null); }} className={`h-9 border px-3 text-xs font-semibold sm:h-8 ${i ? "border-l-0" : "rounded-l"} ${i === 2 ? "rounded-r" : ""} ${doTeste === v ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>{l}</button>
                ))}
              </div>
            )}
            {itens.some((o) => !o.exata) && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">A hora é a da leitura do painel e pode atrasar alguns minutos. Confira antes de enviar.</p>}
            {tipo === "teste" && doTeste !== "teste" && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">A hora do fim é a da última sirene que parou. Confirme que a equipe encerrou o teste.</p>}
            {modelo === "desligar" && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">O portal registra que a sirene parou de tocar, mas não diz se alguém desligou. Confirme antes de enviar.</p>}
            <textarea value={texto} onChange={(e) => setCorrigido(e.target.value)} rows={Math.min(18, texto.split("\n").length + 1)} maxLength={4000} aria-label="Texto da mensagem" className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm leading-snug" />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={copiar} className={SIMPLES}>{copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}</button>
              {corrigido !== null && <button type="button" onClick={() => setCorrigido(null)} className={SIMPLES}><Undo2 size={13} /> Voltar ao texto do painel</button>}
              <EnvioTelegram key={`${modelo}|${itens.map(chaveOcorrencia).join()}`} tipo="sirenes" titulo={texto.split("\n").find((l) => /TOQUE|SIRENE|TESTE/.test(l)) ?? "Mensagem de sirene"} legenda={texto} soTexto impedido={texto.trim() ? null : "O texto está vazio."} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Consulta() {
  const [f, setF] = useState(() => ({ de: diasAtras(6), ate: hoje(), municipio: "", tipo: "" }));
  const [d, setD] = useState<Acionamentos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(true);
  const pedido = useRef(0);
  useEffect(() => {
    const n = ++pedido.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOcupado(true);
    fetchAcionamentos(f)
      .then((x) => { if (n === pedido.current) { setD(x); setErro(null); } })
      .catch((e) => { if (n === pedido.current) { setD(null); setErro(falha(e)); } })
      .finally(() => { if (n === pedido.current) setOcupado(false); });
  }, [f]);
  const municipios = f.municipio && !d?.municipios.includes(f.municipio) ? [f.municipio, ...(d?.municipios ?? [])] : (d?.municipios ?? []);
  const baixar = () => d && downloadCsv(`acionamentos-sirenes-${f.de}-a-${f.ate}.csv`, ["Município", "Tipo", "Início", "Último comando", "Sirenes", "Comandos", "Hora", "Nomes", "Cancelas (fora da contagem)"],
    d.ocorrencias.map((o) => [o.municipio, d.tipos[o.tipo], diaHora(o.inicio), diaHora(o.fim), o.quantidade, o.comandos, o.exata ? "do portal" : "aproximada", o.sirenes.join(", "), o.cancelas.join(", ")]));
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
      <BarraDeslizante linha="gap-2 text-xs">
        <label className="flex items-center gap-1.5">De <input type="date" value={f.de} max={hoje()} onChange={(e) => e.target.value && setF({ ...f, de: e.target.value, ate: e.target.value > f.ate ? e.target.value : f.ate })} className={CAMPO} /></label>
        <label className="flex items-center gap-1.5">até <input type="date" value={f.ate} max={hoje()} onChange={(e) => e.target.value && setF({ ...f, ate: e.target.value, de: e.target.value < f.de ? e.target.value : f.de })} className={CAMPO} /></label>
        <select value={f.municipio} aria-label="Município" onChange={(e) => setF({ ...f, municipio: e.target.value })} className={CAMPO}><option value="">Todos os municípios</option>{municipios.map((m) => <option key={m}>{m}</option>)}</select>
        <select value={f.tipo} aria-label="Tipo de toque" onChange={(e) => setF({ ...f, tipo: e.target.value })} className={CAMPO}><option value="">Todos os tipos</option>{Object.entries(d?.tipos ?? {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button type="button" disabled={!d?.ocorrencias.length} onClick={baixar} className={`${SIMPLES} h-9`}><Download size={13} /> Planilha (CSV)</button>
      </BarraDeslizante>
      {erro && <p role="alert" className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{erro}</p>}
      {ocupado && <p className="text-xs text-gray-500">Consultando…</p>}
      {d && (
        <>
          <Leitura d={d} />
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(d.totais).map(([k, t]) => <span key={k} className="flex items-center gap-1.5 rounded border border-gray-200 px-2 py-1"><Selo tipo={k} rotulo={d.tipos[k]} /><b>{t.ocorrencias}</b> {t.ocorrencias === 1 ? "ocorrência" : "ocorrências"}, {t.comandos} {t.comandos === 1 ? "comando" : "comandos"}{t.comandos_de_cancela > 0 && ` (+ ${t.comandos_de_cancela} de cancela)`}</span>)}
          </div>
          {!!d.totais.audio && <p className="text-xs text-gray-600">Áudio personalizado: o registro do portal não diz o que foi tocado nem a quem se destinava.</p>}
          {!d.ocorrencias.length ? <p className="text-sm text-gray-600">Nenhum acionamento neste período.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-xs text-gray-600"><tr><th className="py-1.5 pr-3">Quando</th><th className="pr-3">Município</th><th className="pr-3">Tipo</th><th className="pr-3 text-right">Sirenes</th><th>Nomes</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {d.ocorrencias.map((o) => (
                    <tr key={chaveOcorrencia(o)} className="align-baseline [&>td]:py-1.5">
                      <td className="pr-3"><Hora o={o} /></td><td className="pr-3 font-semibold">{o.municipio}</td><td className="pr-3"><Selo tipo={o.tipo} rotulo={d.tipos[o.tipo]} /></td>
                      <td className="pr-3 text-right tabular-nums">{o.quantidade}</td><td className="min-w-48 text-xs text-gray-600">{nomes(o)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
