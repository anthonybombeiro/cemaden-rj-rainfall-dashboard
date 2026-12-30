"use client";

import { Check, RefreshCw } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import BarraDias from "@/components/producao/BarraDias";
import BarraProduto from "@/components/producao/BarraProduto";
import Historico from "@/components/producao/Historico";
import MapaRiscoBriefing from "@/components/producao/MapaRiscoBriefing";
import { OrigemChecklist, SubMet } from "@/components/producao/Plantao";
import TextoImportado from "@/components/producao/TextoImportado";
import {
  Area, AREAS, BriefingResposta, CampoBriefing, dataLonga, diaDoBriefing, faixaHoras, fetchBriefing, marcarBriefing, numeroDoProduto, numeroGravado, Parte, Periodo, periodoDeAgora, salvarNumeroBriefing, SECOES,
  textoBriefing, validarParte,
} from "@/lib/briefing";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { Area as AreaDeAcesso, usePermissoes } from "@/lib/permissoes";
import { hhmm, plantaoAtual } from "@/lib/producaoMet";

/** Briefing das 06 h e das 18 h: reúne o panorama do meteorologista e o que está valendo nas 12 h seguintes (ressaca, avisos, riscos de moderado para
 * cima, rios em transbordo). Cada área confere e valida a sua parte; as outras não são tocadas. Enquanto ninguém valida, a parte acompanha o painel. */
const BriefingArte = lazy(() => import("@/components/producao/BriefingArte"));
/** Área do briefing → área do tipo de acesso (a mesma regra do servidor, api/permissoes.py). */
const ACESSO: Record<Area, AreaDeAcesso> = { met: "meteorologia", hidro: "hidrologia", geo: "geologia" };
const SEM_PARTE: Parte = { conteudo: {}, mapas: {} };
const mapaIgual = (a: object = {}, b: object = {}) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** O que mudou no painel depois que a área validou: mapa diferente, ou aviso e transbordo que não existiam. */
function mudancas(salva: Parte, painel: Parte | undefined, area: Area): string[] {
  if (!painel) return [];
  return SECOES.filter((s) => s.area === area && (s.mapa ? !mapaIgual(salva.mapas[s.campo], painel.mapas[s.campo]) : !!painel.conteudo[s.campo] && !salva.conteudo[s.campo])).map((s) => s.titulo.toLowerCase());
}

export default function Briefing({ origem, onAbrir }: { origem?: OrigemChecklist; onAbrir: (sub: SubMet, origem?: OrigemChecklist) => void }) {
  const { pode } = usePermissoes();
  const [periodo, setPeriodo] = useState<Periodo>(() => (origem ? (origem.codigo === "briefing_dia" ? "dia" : "noite") : periodoDeAgora()));
  const [data, setData] = useState<string | undefined>(origem?.data);
  const [r, setR] = useState<BriefingResposta | null>(null);
  const [rascunho, setRascunho] = useState<Partial<Record<Area, Parte>>>({}); // só o que está sendo editado aqui
  const [numeroNovo, setNumeroNovo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState(false);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const n = ++pedido.current; // só a resposta mais nova vale
    try {
      const x = await fetchBriefing(periodo, data);
      if (n === pedido.current) {
        setR(x);
        setErro(null);
      }
    } catch (e) {
      if (n === pedido.current) setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    }
  }, [periodo, data]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
    return intervaloVisivel(carregar, 120_000); // as outras áreas podem estar validando ao mesmo tempo
  }, [carregar]);

  const atual = plantaoAtual();
  const trocar = (p: Periodo, dia: string | undefined) => {
    const d = dia === atual ? undefined : dia;
    if (p === periodo && d === data) return setHistorico(false);
    if ((Object.keys(rascunho).length || numeroNovo !== null) && !window.confirm("Há alterações não validadas. Sair assim mesmo?")) return;
    setHistorico(false);
    setR(null);
    setRascunho({});
    setNumeroNovo(null);
    setPeriodo(p);
    setData(d);
  };
  const executar = async (f: (x: BriefingResposta) => Promise<BriefingResposta>, depois: () => void) => {
    if (!r) return;
    setOcupado(true);
    pedido.current++; // descarta uma atualização automática que esteja a caminho
    try {
      const nova = await f(r);
      setR({ ...nova, sugestao: r.sugestao });
      depois();
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao gravar.");
    } finally {
      setOcupado(false);
    }
  };

  const numero = numeroNovo ?? (r ? numeroDoProduto(r) : "");
  const salvas = r?.registro?.partes ?? {};
  const parte = (a: Area): Parte => rascunho[a] ?? salvas[a] ?? r?.sugestao?.[a] ?? SEM_PARTE;
  const editar = (a: Area, campo: CampoBriefing, v: string) => setRascunho((x) => ({ ...x, [a]: { ...parte(a), conteudo: { ...parte(a).conteudo, [campo]: v } } }));
  const largar = (a: Area) => setRascunho((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== a)));
  const textos = Object.assign({}, ...AREAS.map((a) => parte(a.area).conteudo)) as Parte["conteudo"];
  const mapas = Object.assign({}, ...AREAS.map((a) => parte(a.area).mapas)) as Parte["mapas"];
  const enviado = !!r?.registro?.enviado_em;

  const faltam = [...(r?.panorama.validado ? [] : ["panorama meteorológico"]), ...AREAS.filter((a) => !salvas[a.area]?.por || rascunho[a.area]).map((a) => a.titulo.toLowerCase())];
  const enviar = () => {
    if (!r) return;
    if (faltam.length && !window.confirm(`Ainda sem validação: ${faltam.join(", ")}.\n\nMarcar como enviado mesmo assim?`)) return;
    executar(async (x) => {
      await salvarNumeroBriefing(x.data, x.periodo, numero);
      // o que foi editado e não validado também precisa ficar guardado como saiu
      for (const a of AREAS) if (salvas[a.area] && rascunho[a.area]) await validarParte(x.data, x.periodo, a.area, rascunho[a.area]!);
      return marcarBriefing(x.data, x.periodo, true, { panorama: x.panorama.conteudo, partes: { met: parte("met"), hidro: parte("hidro"), geo: parte("geo") } });
    }, () => { setNumeroNovo(null); setRascunho({}); });
  };
  const texto = r ? textoBriefing(r, numero, r.panorama.conteudo, textos) : "";
  const telegram = r && pode("meteorologia") ? {
    tipo: "briefing" as const, titulo: `Briefing nº ${numero}/${r.ano} · ${dataLonga(diaDoBriefing(r.data, r.periodo))} · ${r.periodo === "noite" ? "Noite (18h)" : "Manhã (06h)"}`, legenda: texto,
    impedido: numero ? undefined : "Digite o número do briefing primeiro.",
    aviso: !enviado && faltam.length ? `Ainda sem validação: ${faltam.join(", ")}.` : undefined,
    antes: async () => {
      if (numeroNovo === null && r.registro?.numero) return;
      const vez = ++pedido.current;
      const nova = await salvarNumeroBriefing(r.data, r.periodo, numero);
      if (vez !== pedido.current) return;
      setR({ ...nova, sugestao: r.sugestao });
      setNumeroNovo(null);
    },
  } : undefined;
  const doPanorama = r ? { data: r.data, codigo: r.periodo === "dia" ? "briefing_dia" : "briefing_noite" } : undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <BarraDias
        rotulo="Plantão de" dia={data ?? atual} hoje={atual} onIr={(d) => trocar(periodo, d)} historico={historico} onHistorico={setHistorico}
        detalhe={r?.periodo === "dia" && <>Sai em <b>{dataLonga(diaDoBriefing(r.data, r.periodo))}</b>, no fim do plantão de {dataLonga(r.data)}.</>}
      >
        {(["noite", "dia"] as const).map((x) => (
          <button key={x} type="button" aria-pressed={x === periodo} onClick={() => trocar(x, data)} className={`h-9 rounded border px-3 font-semibold sm:h-8 ${x === periodo ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white hover:bg-gray-50"}`}>
            {x === "noite" ? "Noite (18h)" : "Manhã (06h)"}
          </button>
        ))}
      </BarraDias>
      {historico && <Historico tipo="briefing" onAbrir={(i) => trocar(i.ref.periodo ?? "noite", i.ref.data)} />}
      <div className={historico ? "hidden" : "space-y-3"}>
      {erro && <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{erro}</p>}
      {!r && !erro && <p className="text-xs text-gray-500">Carregando…</p>}
      {r?.registro?.texto_original && <TextoImportado titulo="Briefing" numero={r.registro.numero} ano={r.ano} em={r.registro.enviado_em} texto={r.registro.texto_original} repetidoEm={r.numeracao.repetido_em} />}
      {r && !r.registro?.texto_original && (
        <>
          <BarraProduto
            key={`${r.data}-${r.periodo}`} titulo="Briefing" resposta={r} numero={numero} texto={texto} ocupado={ocupado} sujo={numeroNovo !== null} rotuloSalvar="Salvar número" onNumero={setNumeroNovo}
            onSalvar={numeroNovo !== null || (!numeroGravado(r) && (enviado || r.no_checklist)) ? () => executar((x) => salvarNumeroBriefing(x.data, x.periodo, numero), () => setNumeroNovo(null)) : undefined}
            onEnviar={enviar}
            onDesfazer={() => executar((x) => marcarBriefing(x.data, x.periodo, false), carregar)}
          />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <section className="space-y-2 rounded-lg border border-gray-200 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">Panorama meteorológico</h3>
                  <Situacao por={r.panorama.validado?.por} em={r.panorama.validado?.em} enviado={enviado} />
                  <button type="button" onClick={() => onAbrir("panorama", doPanorama)} className="ml-auto rounded border px-2 py-1 font-semibold hover:bg-gray-50">Abrir o panorama</button>
                </div>
                {!r.panorama.validado && !enviado && <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">Falta validar o panorama deste horário. Sem ele, o briefing sai sem os cenários e sem a imagem da capa.</p>}
                {(r.panorama.validado || enviado) && (
                  <>
                    <p><b>Cenário atual:</b> {r.panorama.conteudo.atual_texto || "sem texto"}</p>
                    <p><b>Cenário futuro ({faixaHoras(r.inicio, r.fim)}):</b> {r.panorama.conteudo.futuro_texto || "sem texto"}</p>
                  </>
                )}
              </section>
              {AREAS.map(({ area, titulo, quem }) => {
                const edita = pode(ACESSO[area]);
                const salva = salvas[area];
                const mudou = salva && !enviado && !rascunho[area] ? mudancas(salva, r.sugestao?.[area], area) : [];
                return (
                  <section key={area} className="space-y-2 rounded-lg border border-gray-200 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold">{titulo}</h3>
                      {rascunho[area] ? <b className="text-amber-700">Alterações não validadas</b> : <Situacao por={salva?.por} em={salva?.em} enviado={enviado} />}
                      <span className="ml-auto flex gap-1.5">
                        {edita && (salva || rascunho[area]) && r.sugestao && (
                          <button type="button" onClick={() => window.confirm("Trocar os textos e mapas desta parte pelos dados atuais do painel? O que foi digitado para as próximas horas fica.") && setRascunho((x) => ({ ...x, [area]: comDigitados(parte(area), r.sugestao![area]) }))} className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold hover:bg-gray-50">
                            <RefreshCw size={12} /> Dados do painel
                          </button>
                        )}
                        {edita ? <button
                          type="button" disabled={ocupado || (!!salva?.por && !rascunho[area])} onClick={() => executar((x) => validarParte(x.data, x.periodo, area, parte(area)), () => largar(area))}
                          className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          <Check size={12} /> Validar {titulo.toLowerCase()}
                        </button> : <span className="text-gray-500">Só quem edita {titulo} valida</span>}
                      </span>
                    </div>
                    {!!mudou.length && <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">O painel mudou depois da validação: <b>{mudou.join(", ")}</b>. Use “Dados do painel” para atualizar.</p>}
                    {SECOES.filter((s) => s.area === area).map((s) => {
                      const v = parte(area).conteudo[s.campo] ?? "";
                      const digitado = s.campo === "hidro_previsao" || s.campo === "geo_previsao";
                      return (
                        <div key={s.campo} className="grid gap-2 sm:grid-cols-[1fr_auto]">
                          <label className="block"><span className="font-semibold">{s.titulo}</span> {!v.trim() && <span className="text-gray-500">{digitado ? `(texto curto do ${quem}; em branco não entra)` : "(nada no período: não entra)"}</span>}
                            <textarea value={v} disabled={!edita} rows={v.length > 160 ? 5 : v || digitado ? 3 : 1} maxLength={s.max} onChange={(e) => editar(area, s.campo, e.target.value)} className="w-full rounded border border-gray-300 px-2 py-1 text-sm leading-snug disabled:bg-gray-100 disabled:text-gray-600" />
                          </label>
                          {s.mapa && v.trim() && <div className="w-40 text-[9px]"><MapaRiscoBriefing mapa={parte(area).mapas[s.campo] ?? {}} legenda={false} /></div>}
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
            <div className="space-y-3">
              <Suspense fallback={<p className="text-xs text-gray-500">Carregando as artes…</p>}>
                <BriefingArte resposta={r} numero={numero} textos={textos} mapas={mapas} texto={texto} telegram={telegram} />
              </Suspense>
              <div>
                <h3 className="mb-1 text-xs font-bold">Como o texto vai ficar</h3>
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed">{texto}</pre>
              </div>
            </div>
          </div>
        </>
      )}
      </div>
    </div>
  );
}

/** Dados novos do painel, mantendo o que o hidrólogo ou o geólogo escreveu para as próximas horas. */
function comDigitados(atual: Parte, painel: Parte): Parte {
  const digitados = Object.fromEntries((["hidro_previsao", "geo_previsao"] as const).filter((c) => atual.conteudo[c]).map((c) => [c, atual.conteudo[c]]));
  return { mapas: painel.mapas, conteudo: { ...painel.conteudo, ...digitados } };
}

function Situacao({ por, em, enviado }: { por?: string; em?: string | null; enviado: boolean }) {
  if (por) return <b className="text-emerald-700">Validado por {por}{em ? ` às ${hhmm(em)}` : ""}</b>;
  return <b className="text-amber-700">{enviado ? "Saiu sem validação" : "Aguardando validação"}</b>;
}
