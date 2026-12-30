"use client";

import { Check, Clipboard } from "lucide-react";
import { useEffect, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import BarraDias from "@/components/producao/BarraDias";
import Historico from "@/components/producao/Historico";
import IconeTempo from "@/components/producao/IconeTempo";
import { OrigemChecklist } from "@/components/producao/Plantao";
import SugestaoPanorama from "@/components/producao/SugestaoPanorama";
import { CampoPanorama, ConteudoPanorama, diaDoBriefing, extremosDoPeriodo, faixaHoras, fetchPanorama, horarioFixo, PANORAMA_VAZIO, PanoramaResposta, somarDias, textoPanorama, validarPanorama } from "@/lib/briefing";
import { ICONES_TEMPO } from "@/lib/meteorologia";
import { usePode } from "@/lib/permissoes";
import { dataBr, hhmm, paraInputLocal } from "@/lib/producaoMet";

/** Panorama meteorológico: a previsão de curto prazo (nowcasting) do meteorologista, com cenário atual e cenário futuro. Horários fixos às 06 h e às
 * 18 h, que o briefing copia, e outro horário quando precisar. Abre em branco, com a sugestão do painel à parte (`SugestaoPanorama`); validar grava com
 * nome e hora. */
const CAMPO = "w-full rounded border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100 disabled:text-gray-600";
const hoje = () => new Date().toLocaleDateString("sv-SE");
type Periodo = { inicio: string; fim: string };
const mesmoInstante = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

export default function Panorama({ origem }: { origem?: OrigemChecklist }) {
  const edita = usePode("meteorologia");
  const [dia, setDia] = useState(() => (origem ? diaDoBriefing(origem.data, origem.codigo === "briefing_dia" ? "dia" : "noite") : hoje()));
  const [periodo, setPeriodo] = useState<Periodo>(() => horarioFixo(dia, origem ? origem.codigo === "briefing_dia" : new Date().getHours() < 12));
  const [outro, setOutro] = useState<Periodo | null>(null); // formulário de outro horário
  const [r, setR] = useState<PanoramaResposta | null>(null);
  const [form, setForm] = useState<ConteudoPanorama | null>(null);
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [historico, setHistorico] = useState(false);

  useEffect(() => {
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setR(null);
    fetchPanorama(periodo.inicio, periodo.fim)
      .then((x) => {
        if (!vivo) return;
        setR(x);
        setForm(x.registro?.conteudo ?? PANORAMA_VAZIO);
        setSujo(false);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar."));
    return () => {
      vivo = false;
    };
  }, [periodo]);

  const ir = (p: Periodo) => {
    if (sujo && !mesmoInstante(p.inicio, periodo.inicio) && !window.confirm("Há alterações não validadas. Sair assim mesmo?")) return;
    setHistorico(false);
    setOutro(null);
    setDia(new Date(p.inicio).toLocaleDateString("sv-SE"));
    if (!mesmoInstante(p.inicio, periodo.inicio)) setPeriodo(p);
  };
  const irDia = (d: string | undefined) => ir(horarioFixo(d ?? hoje(), d ? new Date(periodo.inicio).getHours() < 12 : new Date().getHours() < 12));
  const atualizarSugestao = async () => {
    setAtualizando(true);
    try {
      const x = await fetchPanorama(periodo.inicio, periodo.fim);
      setR((v) => v && mesmoInstante(v.inicio, x.inicio) ? { ...v, sugestao: x.sugestao } : v);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao atualizar a sugestão.");
    } finally {
      setAtualizando(false);
    }
  };
  const validar = async () => {
    if (!r || !form) return;
    setOcupado(true);
    try {
      const x = await validarPanorama({ inicio: r.inicio, fim: r.fim, conteudo: form });
      setR({ ...x, sugestao: r.sugestao });
      setForm(x.registro?.conteudo ?? form);
      setSujo(false);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao validar.");
    } finally {
      setOcupado(false);
    }
  };
  const texto = r && form ? textoPanorama(r.inicio, r.fim, form) : "";
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para a área de transferência */
    }
  };
  const ext = r ? extremosDoPeriodo(r.inicio, r.fim) : { atual: "", futuro: "" };
  const mudar = (campo: CampoPanorama, v: string) => {
    if (!form) return;
    setForm({ ...form, [campo]: v });
    setSujo(true);
  };
  const curto = (campo: CampoPanorama, rotulo: string, max = 80) => (
    <label className="block text-xs">{rotulo}<input value={form?.[campo] ?? ""} maxLength={max} onChange={(e) => mudar(campo, e.target.value)} className={CAMPO} /></label>
  );
  const longo = (campo: CampoPanorama, max: number) => (
    <label className="block text-xs">Texto<textarea value={form?.[campo] ?? ""} rows={5} maxLength={max} onChange={(e) => mudar(campo, e.target.value)} className={`${CAMPO} leading-snug`} /></label>
  );
  const hora = new Date(r?.inicio ?? periodo.inicio).getHours();
  const noite = hora >= 17 || hora < 5;
  const imagem = (campo: "atual_icone" | "futuro_icone") => (
    <div>
      <div className="text-xs">Imagem que melhor representa este cenário {!form?.[campo] && <b className="text-amber-700">(escolha uma)</b>}</div>
      <div className="mt-1 grid grid-cols-6 gap-1 sm:grid-cols-11">
        {ICONES_TEMPO.map((i) => (
          <button
            key={i.key} type="button" title={i.label} aria-label={i.label} aria-pressed={form?.[campo] === i.key} onClick={() => mudar(campo, i.key)}
            className={`flex items-center justify-center rounded border p-1 ${noite ? "bg-[#4568b8]" : "bg-[#a9dcfb]"} ${form?.[campo] === i.key ? "border-blue-700 ring-2 ring-blue-700" : "border-transparent opacity-75 hover:opacity-100"}`}
          >
            <IconeTempo nome={i.key} noite={noite} tamanho={30} />
          </button>
        ))}
      </div>
    </div>
  );
  const fixos = [horarioFixo(dia, true), horarioFixo(dia, false)];
  const aba = (ativo: boolean) => `rounded border px-3 py-1 font-semibold ${ativo ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`;
  const ehFixo = fixos.some((f) => mesmoInstante(f.inicio, periodo.inicio));
  const extras = (r?.recentes ?? []).filter((x) => ![6, 18].includes(new Date(x.inicio).getHours()) || new Date(x.inicio).getMinutes());

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <BarraDias rotulo="Dia" dia={dia} hoje={hoje()} max={somarDias(hoje(), 1)} onIr={irDia} historico={historico} onHistorico={setHistorico} />
      {historico && <Historico tipo="panorama" dica="Só aparecem os panoramas validados." onAbrir={({ ref: x }) => x.inicio && x.fim && ir({ inicio: x.inicio, fim: x.fim })} />}
      <div className={historico ? "hidden" : "space-y-3"}>
      <BarraDeslizante linha="gap-2 text-xs">
        {fixos.map((f) => <button key={f.inicio} type="button" onClick={() => ir(f)} className={aba(!outro && mesmoInstante(f.inicio, periodo.inicio))}>{faixaHoras(f.inicio, f.fim)}</button>)}
        {extras.map((x) => <button key={x.inicio} type="button" onClick={() => ir(x)} className={aba(!outro && mesmoInstante(x.inicio, periodo.inicio))}>{dataBr(x.inicio).slice(0, 5)} {faixaHoras(x.inicio, x.fim)}</button>)}
        {!ehFixo && !extras.some((x) => mesmoInstante(x.inicio, periodo.inicio)) && <span className={aba(true)}>{faixaHoras(periodo.inicio, periodo.fim)}</span>}
        <button
          type="button" className={aba(!!outro)}
          onClick={() => {
            const inicio = new Date();
            inicio.setMinutes(0, 0, 0);
            setOutro({ inicio: paraInputLocal(inicio.toISOString()), fim: paraInputLocal(new Date(inicio.getTime() + 6 * 3_600_000).toISOString()) });
          }}
        >
          Outro horário
        </button>
      </BarraDeslizante>
      {outro && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs"
          onSubmit={(e) => { e.preventDefault(); ir({ inicio: new Date(outro.inicio).toISOString(), fim: new Date(outro.fim).toISOString() }); }}
        >
          <label>Começa em<input type="datetime-local" required value={outro.inicio} onChange={(e) => setOutro({ ...outro, inicio: e.target.value })} className={CAMPO} /></label>
          <label>Vale até<input type="datetime-local" required value={outro.fim} onChange={(e) => setOutro({ ...outro, fim: e.target.value })} className={CAMPO} /></label>
          <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700">Abrir</button>
          <button type="button" onClick={() => setOutro(null)} className="rounded border bg-white px-3 py-1.5 hover:bg-gray-100">Cancelar</button>
        </form>
      )}
      {erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
      {!r && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
      {r && form && (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-3">
            <div className="min-w-0 flex-1 max-sm:basis-full">
              <h2 className="text-sm font-bold">Panorama meteorológico · {dataBr(r.inicio)}, {faixaHoras(r.inicio, r.fim)}</h2>
              <p className="text-xs text-gray-600">
                {r.registro ? <b className="text-emerald-700">Validado por {r.registro.por} às {hhmm(r.registro.em)}.</b> : <b className="text-amber-700">Ainda não validado.</b>}
                {ehFixo && " O briefing deste horário usa este texto."}
                {sujo && <b className="ml-1 text-amber-700">Alterações não validadas.</b>}
              </p>
            </div>
            <button type="button" onClick={copiar} className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-xs font-semibold hover:bg-gray-50">
              {copiado ? <Check size={13} /> : <Clipboard size={13} />} {copiado ? "Copiado" : "Copiar texto"}
            </button>
            {edita && <button type="button" onClick={validar} disabled={ocupado || (!!r.registro && !sujo)} className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
              <Check size={13} /> {r.registro ? "Validar correção" : "Validar"}
            </button>}
          </div>
          {edita && r.sugestao && (
            <SugestaoPanorama
              key={r.inicio} sugestao={r.sugestao} inicio={r.inicio} fim={r.fim} form={form} validado={!!r.registro} atualizando={atualizando}
              onAplicar={(x) => { setForm(x); setSujo(true); }} onAtualizar={atualizarSugestao}
            />
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <fieldset disabled={!edita} className="space-y-2 rounded-lg border border-gray-200 p-3">
              <legend className="px-1 text-xs font-bold">Cenário atual <span className="font-normal text-gray-500">(agora e o que acabou de acontecer)</span></legend>
              {imagem("atual_icone")}
              {longo("atual_texto", 600)}
              <div className="grid gap-2 sm:grid-cols-2">
                {curto("atual_temperatura", `Temperatura ${ext.atual} registrada`, 60)}
                {curto("atual_ventos", "Ventos")}
                {curto("atual_umidade_max", "Umidade máxima", 10)}
                {curto("atual_umidade_min", "Umidade mínima", 10)}
              </div>
              {curto("atual_chuvas", "Chuvas", 140)}
            </fieldset>
            <fieldset disabled={!edita} className="space-y-2 rounded-lg border border-gray-200 p-3">
              <legend className="px-1 text-xs font-bold">Cenário futuro <span className="font-normal text-gray-500">({faixaHoras(r.inicio, r.fim)})</span></legend>
              {imagem("futuro_icone")}
              {curto("chamada", "Chamada da capa do briefing (frase curta, até 60 letras)", 60)}
              {longo("futuro_texto", 800)}
              <div className="grid gap-2 sm:grid-cols-2">
                {curto("futuro_temperatura", `Temperatura ${ext.futuro} prevista`, 140)}
                {curto("futuro_ventos", "Ventos")}
              </div>
              {curto("futuro_chuvas", "Chuvas", 140)}
            </fieldset>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
