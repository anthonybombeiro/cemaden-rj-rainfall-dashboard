"use client";

import { useCallback, useEffect, useState } from "react";

import {
  conferencia, CONFERENCIA, conferirMunicipio, conferirRedec, Coordenador, CORES_REDEC, fetchContatos, fetchFichaMunicipio, fetchFichaRedec, fetchLogContatos,
  FichaMunicipio, FichaRedec, Gestor, ListaContatos, LogContato, Prefeito, salvarMunicipio, salvarRedec,
} from "@/lib/contatos";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { ErrosRegistro, fmtDataHora } from "@/lib/nivelMonitoramento";

const mensagens = (e: unknown) => (e instanceof ErrosRegistro ? e.erros : [e instanceof Error ? e.message : "Falha na requisição."]);
const BOTAO = "rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40";
const PRINCIPAL = "rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40";
const CAMPO = "mt-0.5 w-full rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900";
const GESTOR: Gestor = { nome: "", cargo: "", telefones: [], emails: [], endereco: "" };
const PREFEITO: Prefeito = { nome: "", telefones: [], emails: [], gabinete: "", telefones_gabinete: [], endereco: "" };
const COORDENADOR: Coordenador = { nome: "", posto: "", telefones: [], emails: [] };

type Aberto =
  | { tipo: "municipio"; ficha: FichaMunicipio; prefeito: Prefeito; gestores: Gestor[]; sms: boolean; dca: boolean }
  | { tipo: "redec"; ficha: FichaRedec; coordenador: Coordenador };
const doMunicipio = (ficha: FichaMunicipio): Aberto => ({
  tipo: "municipio", ficha, prefeito: { ...PREFEITO, ...ficha.contato.prefeito }, gestores: ficha.contato.gestores?.length ? ficha.contato.gestores : [GESTOR], sms: ficha.autonomo_sms, dca: ficha.autonomo_dca,
});
const daRedec = (ficha: FichaRedec): Aberto => ({ tipo: "redec", ficha, coordenador: { ...COORDENADOR, ...ficha.contato } });

function Texto({ rotulo, valor, onMudar }: { rotulo: string; valor: string; onMudar: (v: string) => void }) {
  return <label className="block">{rotulo}<input maxLength={200} className={CAMPO} value={valor} onChange={(e) => onMudar(e.target.value)} /></label>;
}
/** Vários valores, um por linha. */
function Lista({ rotulo, valor, onMudar }: { rotulo: string; valor: string[]; onMudar: (v: string[]) => void }) {
  return <label className="block">{rotulo} <span className="text-gray-500">(um por linha)</span><textarea rows={Math.max(2, valor.length)} className={CAMPO} value={valor.join("\n")} onChange={(e) => onMudar(e.target.value ? e.target.value.split("\n") : [])} /></label>;
}
function Selo({ s, prazo }: { s: { conferido_em: string | null; conferido_por: string }; prazo: number }) {
  const e = CONFERENCIA[conferencia(s, prazo)];
  return <span className="text-gray-600"><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: e.cor }} />{e.rotulo}{s.conferido_em && ` · ${fmtDataHora(s.conferido_em)} por ${s.conferido_por}`}</span>;
}

/** Produção → Contatos: atualização dos contatos das Defesas Civis, regional por regional, a cada 3 meses. */
export default function Contatos() {
  const [d, setD] = useState<ListaContatos | null>(null);
  const [log, setLog] = useState<LogContato[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [feito, setFeito] = useState<string | null>(null);
  const [redec, setRedec] = useState(1);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [mexeu, setMexeu] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(() => Promise.all([fetchContatos(), fetchLogContatos()]).then(([l, r]) => { setD(l); setLog(r); }, (e) => setErros(mensagens(e))), []);
  useEffect(() => { carregar(); }, [carregar]);
  if (!d) return <p className="p-6 text-center text-sm text-gray-500">{erros.join(" ") || "Carregando…"}</p>;

  const executar = async (acao: () => Promise<void>) => {
    setOcupado(true);
    setErros([]);
    setFeito(null);
    try { await acao(); } catch (e) { setErros(mensagens(e)); } finally { setOcupado(false); }
  };
  const podeSair = () => !mexeu || window.confirm("Há mudanças não salvas neste contato. Sair sem salvar?");
  const abrir = (ler: () => Promise<Aberto>) => { if (podeSair()) executar(async () => { setAberto(await ler()); setMexeu(false); }); };
  const fechar = () => { if (podeSair()) { setAberto(null); setMexeu(false); setErros([]); } };
  const mudar = (m: Partial<Extract<Aberto, { tipo: "municipio" }>>) => { setMexeu(true); setAberto((a) => (a?.tipo === "municipio" ? { ...a, ...m } : a)); };
  const mudarGestor = (i: number, m: Partial<Gestor>) => aberto?.tipo === "municipio" && mudar({ gestores: aberto.gestores.map((g, k) => (k === i ? { ...g, ...m } : g)) });
  const mudarCoordenador = (m: Partial<Coordenador>) => { setMexeu(true); setAberto((a) => (a?.tipo === "redec" ? { ...a, coordenador: { ...a.coordenador, ...m } } : a)); };
  const mudarPrefeito = (m: Partial<Prefeito>) => aberto?.tipo === "municipio" && mudar({ prefeito: { ...aberto.prefeito, ...m } });
  const gravar = (soConferir: boolean) => executar(async () => {
    if (!aberto) return;
    const { versao } = aberto.ficha;
    if (aberto.tipo === "redec") await (soConferir ? conferirRedec(aberto.ficha.redec, versao) : salvarRedec(aberto.ficha.redec, { versao, contato: aberto.coordenador }));
    else await (soConferir ? conferirMunicipio(aberto.ficha.id, versao) : salvarMunicipio(aberto.ficha.id, { versao, contato: { prefeito: aberto.prefeito, gestores: aberto.gestores }, autonomo_sms: aberto.sms, autonomo_dca: aberto.dca }));
    setFeito(`${aberto.tipo === "redec" ? `Coordenador da REDEC ${aberto.ficha.redec}` : aberto.ficha.municipio}: ${soConferir ? "conferência registrada" : "contato salvo"}.`);
    setAberto(null);
    setMexeu(false);
    await carregar();
  });

  const regional = d.redecs.find((r) => r.redec === redec)!;
  const daRegional = d.municipios.filter((m) => m.redec === redec);
  const emDia = (l: { conferido_em: string | null }[]) => l.filter((m) => conferencia(m, d.prazo_dias) === "em_dia").length;
  const titulo = aberto && (aberto.tipo === "redec" ? `Coordenador da REDEC ${aberto.ficha.redec}` : aberto.ficha.municipio);

  return (
    <div className="h-full w-full overflow-auto bg-white p-4">
      <div className="space-y-4 text-xs text-gray-700">
        <div>
          <h2 className="text-base font-bold text-gray-800">Produção — Contatos das Defesas Civis</h2>
          <p className="text-gray-500">Revisar a cada {d.prazo_dias} dias. Em dia: {emDia(d.municipios)} de {d.municipios.length} municípios. Nomes, telefones, e-mails e endereços ficam criptografados no banco.</p>
        </div>
        {!d.disponivel && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-800">Falta configurar a chave dos contatos no servidor: por enquanto não dá para abrir nem gravar.</p>}
        {feito && <p role="status" className="rounded border border-green-600 bg-green-50 p-3 text-green-900">{feito}</p>}
        {erros.length > 0 && <ul role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800">{erros.map((e) => <li key={e}>{e}</li>)}</ul>}

        {aberto ? (
          <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); gravar(false); }} className="space-y-3 rounded-lg border-2 border-blue-600 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-gray-800">{titulo}</h3>
              <Selo s={aberto.ficha} prazo={d.prazo_dias} />
            </div>
            {aberto.tipo === "redec" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Texto rotulo="Nome" valor={aberto.coordenador.nome} onMudar={(nome) => mudarCoordenador({ nome })} />
                <Texto rotulo="Posto" valor={aberto.coordenador.posto} onMudar={(posto) => mudarCoordenador({ posto })} />
                <Lista rotulo="Telefones" valor={aberto.coordenador.telefones} onMudar={(telefones) => mudarCoordenador({ telefones })} />
                <Lista rotulo="E-mails" valor={aberto.coordenador.emails} onMudar={(emails) => mudarCoordenador({ emails })} />
              </div>
            ) : (
              <>
                <fieldset className="rounded border border-gray-200 p-3">
                  <legend className="px-1 font-semibold">Envio de alertas</legend>
                  <label className="flex items-center gap-2 py-1"><input type="checkbox" checked={aberto.sms} onChange={(e) => mudar({ sms: e.target.checked })} /> Autônomo para SMS (Idap)</label>
                  <label className="flex items-center gap-2 py-1"><input type="checkbox" checked={aberto.dca} onChange={(e) => mudar({ dca: e.target.checked })} /> Autônomo para Cell Broadcast (Defesa Civil Alerta)</label>
                  <p className="text-gray-500">A autonomia no Cell Broadcast também vale no Nível de Monitoramento e no Livro de ocorrências.</p>
                </fieldset>
                {aberto.gestores.map((g, i) => (
                  <fieldset key={i} className="rounded border border-gray-200 p-3">
                    <legend className="px-1 font-semibold">Gestor de Defesa Civil{aberto.gestores.length > 1 && ` (${i + 1})`}</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Texto rotulo="Nome" valor={g.nome} onMudar={(nome) => mudarGestor(i, { nome })} />
                      <Texto rotulo="Cargo" valor={g.cargo} onMudar={(cargo) => mudarGestor(i, { cargo })} />
                      <Lista rotulo="Telefones" valor={g.telefones} onMudar={(telefones) => mudarGestor(i, { telefones })} />
                      <Lista rotulo="E-mails" valor={g.emails} onMudar={(emails) => mudarGestor(i, { emails })} />
                      <div className="sm:col-span-2"><Texto rotulo="Endereço" valor={g.endereco} onMudar={(endereco) => mudarGestor(i, { endereco })} /></div>
                    </div>
                    <button type="button" className={`${BOTAO} mt-2`} onClick={() => mudar({ gestores: aberto.gestores.filter((_, k) => k !== i) })}>Retirar este gestor</button>
                  </fieldset>
                ))}
                {aberto.gestores.length < 6 && <button type="button" className={BOTAO} onClick={() => mudar({ gestores: [...aberto.gestores, GESTOR] })}>Acrescentar gestor</button>}
                <fieldset className="rounded border border-gray-200 p-3">
                  <legend className="px-1 font-semibold">Prefeitura</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Texto rotulo="Prefeito(a)" valor={aberto.prefeito.nome} onMudar={(nome) => mudarPrefeito({ nome })} />
                    <Texto rotulo="Chefe de gabinete" valor={aberto.prefeito.gabinete} onMudar={(gabinete) => mudarPrefeito({ gabinete })} />
                    <Lista rotulo="Telefones" valor={aberto.prefeito.telefones} onMudar={(telefones) => mudarPrefeito({ telefones })} />
                    <Lista rotulo="Telefones do gabinete" valor={aberto.prefeito.telefones_gabinete} onMudar={(telefones_gabinete) => mudarPrefeito({ telefones_gabinete })} />
                    <Lista rotulo="E-mails" valor={aberto.prefeito.emails} onMudar={(emails) => mudarPrefeito({ emails })} />
                    <Texto rotulo="Endereço" valor={aberto.prefeito.endereco} onMudar={(endereco) => mudarPrefeito({ endereco })} />
                  </div>
                </fieldset>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={ocupado || !mexeu} className={PRINCIPAL}>Salvar mudanças</button>
              <button type="button" disabled={ocupado || mexeu || !aberto.ficha.tem_dados} className={BOTAO} onClick={() => gravar(true)}>Conferi, está tudo certo</button>
              <button type="button" className={BOTAO} onClick={fechar}>Cancelar</button>
            </div>
          </form>
        ) : (
          <>
            <BarraDeslizante ativo={redec} linha="gap-1.5" role="group" rotulo="Regional">
              {d.redecs.map((r) => {
                const l = d.municipios.filter((m) => m.redec === r.redec);
                return (
                  <button key={r.redec} type="button" data-ativo={r.redec === redec} aria-pressed={r.redec === redec} onClick={() => setRedec(r.redec)} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium ${r.redec === redec ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700"}`}>
                    <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CORES_REDEC[r.redec] }} />{r.redec} {r.nome} ({emDia(l)}/{l.length})
                  </button>
                );
              })}
            </BarraDeslizante>
            <ul className="space-y-1">
              <li className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-300 bg-gray-50 px-3 py-2">
                <div><p className="text-sm font-semibold text-gray-800">Coordenador da REDEC {redec}</p><Selo s={regional} prazo={d.prazo_dias} /></div>
                <button type="button" disabled={ocupado || !d.disponivel} className={BOTAO} onClick={() => abrir(async () => daRedec(await fetchFichaRedec(redec)))}>Abrir</button>
              </li>
              {daRegional.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 px-3 py-2">
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{m.municipio}</p>
                    <p className="text-gray-600">SMS: {m.autonomo_sms ? "autônomo" : "não autônomo"} · Cell Broadcast: {m.autonomo_dca ? "autônomo" : "não autônomo"}</p>
                    <Selo s={m} prazo={d.prazo_dias} />
                  </div>
                  <button type="button" disabled={ocupado || !d.disponivel} className={BOTAO} aria-label={`Abrir ${m.municipio}`} onClick={() => abrir(async () => doMunicipio(await fetchFichaMunicipio(m.id)))}>Abrir</button>
                </li>
              ))}
            </ul>
            <details>
              <summary className="cursor-pointer font-semibold">Últimas alterações ({log.length})</summary>
              <ul className="mt-1 space-y-0.5">
                {log.map((l) => <li key={l.id}>{fmtDataHora(l.criado_em)} · {l.alvo} · {l.acao}{l.campos && ` (${l.campos})`} · {l.autor}</li>)}
              </ul>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
