"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import BotaoCompartilhar from "@/components/BotaoCompartilhar";
import MapaRessaca from "@/components/ressaca/MapaRessaca";
import ShareModal from "@/components/ShareModal";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { fetchPraias, Praia } from "@/lib/praias";
import { categoria, Categoria, CATEGORIAS, dataHora, fetchRessaca, MunicipioRessaca, num, ORDEM, picoTexto, praiaDoPonto, resumo, TelaRessaca } from "@/lib/ressaca";
import { ShareData } from "@/lib/shareExport";

const ATUALIZA_MS = 10 * 60_000;
const FONTE = "Previsão de modelo (Open-Meteo), não é medição";

function Legenda({ grande = false }: { grande?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-700 ${grande ? "justify-center text-[15px]" : "text-xs"}`}>
      {ORDEM.map((c) => (
        <span key={c} className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-3.5 rounded-sm border border-black/10" style={{ background: CATEGORIAS[c].cor }} />{CATEGORIAS[c].rotulo}</span>
      ))}
    </div>
  );
}

function Selo({ c }: { c: Categoria }) {
  return <span className="rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: CATEGORIAS[c].cor, color: CATEGORIAS[c].texto }}>{CATEGORIAS[c].rotulo}</span>;
}

function Cartao({ m, praia, ativo, onClick }: { m: MunicipioRessaca; praia: string | null; ativo: boolean; onClick: () => void }) {
  const c = categoria(m);
  return (
    <button
      type="button" id={`ressaca-${m.municipio}`} aria-pressed={ativo} onClick={onClick}
      className={`flex flex-col gap-2 rounded-lg border border-l-4 border-gray-200 bg-white p-3 text-left shadow-sm hover:bg-gray-50 ${ativo ? "ring-2 ring-blue-600" : ""}`}
      style={{ borderLeftColor: CATEGORIAS[c].cor }}
    >
      <span className="flex w-full flex-wrap items-center justify-between gap-1"><b className="text-sm text-gray-900">{m.municipio}</b><Selo c={c} /></span>
      {c !== "fora" && (
        <span className="grid w-full grid-cols-4 gap-1 text-center">
          {[["Onda até", `${num(m.onda_max, 2)} m`], ["Período", `${num(m.periodo, 0)} s`], ["Vento até", `${num(m.vento_max, 0)} km/h`], ["Pico", picoTexto(m.pico)]].map(([r, v]) => (
            <span key={r} className="rounded bg-gray-50 px-1 py-1"><span className="block text-[11px] text-gray-500">{r}</span><span className="block text-xs font-semibold text-gray-900">{v}</span></span>
          ))}
        </span>
      )}
      <span className="text-xs text-gray-700"><b>Por quê:</b> {m.motivo}</span>
      {c !== "fora" && praia && <span className="text-xs text-gray-500">Maior onda prevista no ponto de {praia}.</span>}
    </button>
  );
}

function Criterios({ d }: { d: TelaRessaca }) {
  const { atencao, alto } = d.limites;
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-700">
      <h3 className="mb-2 font-semibold text-gray-900">Como chegamos a esses níveis</h3>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>O painel consulta a previsão de onda das próximas 24 h em {d.pontos.length} pontos de praia (os círculos do mapa). A fonte é o Open-Meteo, que reúne modelos como o europeu (ECMWF).</li>
        <li>Cada município fica com a maior onda prevista entre os seus pontos, mesmo que seja em um só.</li>
        <li>Essa onda define o nível: abaixo de {num(atencao)} m, calmo a moderado; de {num(atencao)} m até menos de {num(alto)} m, mar agitado; a partir de {num(alto)} m, ressaca.</li>
        <li>O vento aparece como informação e não muda o nível.</li>
      </ol>
      <h4 className="mb-1 mt-3 font-semibold text-gray-900">De onde vêm os limites</h4>
      <p>O de {num(alto)} m é o valor usado pela Marinha para aviso de ressaca, quando a onda chega à costa (NORMAM-701). O de {num(atencao)} m foi escolhido no painel e ainda precisa ser validado por um meteorologista.</p>
      <h4 className="mb-1 mt-3 font-semibold text-gray-900">O que esta previsão não vê</h4>
      <p>O modelo trabalha com quadrados de cerca de 8 km ou mais, não com cada praia. Na Costa Verde, ele tende a exagerar a onda dentro das baías. A direção da onda e a maré não entram na conta. O mapa das praias (Mapa → Hidrologia) pode mostrar Atenção onde aqui está verde, porque lá o vento também conta para o risco ao banhista.</p>
    </section>
  );
}

/** Alertas → Ressaca (31/12/2026, pedido do usuário): mapa do litoral por município, cartões com o motivo do nível, Marinha, boia e critérios.
 * Funciona com o robô desligado; aqui nada é enviado ao Telegram, porque o alerta passa antes pela revisão (Produção → Telegram). */
export default function RessacaPanel() {
  const [d, setD] = useState<TelaRessaca | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [praias, setPraias] = useState<Praia[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [compartilhar, setCompartilhar] = useState(false);
  const vivo = useRef(true);
  const carregar = useCallback(() => fetchRessaca().then((x) => { if (vivo.current) { setD(x); setErro(null); } }, (e) => { if (vivo.current) setErro(e instanceof Error ? e.message : "Falha ao carregar."); }), []);
  useEffect(() => {
    vivo.current = true;
    void carregar();
    fetchPraias().then((p) => { if (vivo.current) setPraias(p); }, () => undefined);
    const parar = intervaloVisivel(carregar, ATUALIZA_MS);
    return () => { vivo.current = false; parar(); };
  }, [carregar]);
  const ordenados = useMemo(
    () => [...(d?.municipios ?? [])].sort((a, b) => ORDEM.indexOf(categoria(a)) - ORDEM.indexOf(categoria(b)) || (b.onda_max ?? 0) - (a.onda_max ?? 0) || a.municipio.localeCompare(b.municipio, "pt-BR")),
    [d],
  );
  const escolherNoMapa = (m: string) => {
    setSel((s) => (s === m ? null : m));
    document.getElementById(`ressaca-${m}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  if (!d) return erro ? <p role="alert" className="text-sm text-red-700">{erro} <button type="button" onClick={() => void carregar()} className="underline">Tentar de novo</button></p> : <p className="text-sm text-gray-500">Consultando a previsão de ondas…</p>;
  const r = resumo(d.municipios);
  const destaque = ordenados.filter((m) => ["alto", "atencao"].includes(categoria(m)));
  // sem aviso novo guardado há mais de 3 dias, "nenhum em vigor" pode ser só leitura parada
  const marinhaIncerta = !d.marinha.length && (!d.marinha_lida_em || Date.parse(d.gerado_em) - Date.parse(d.marinha_lida_em) > 3 * 86_400_000);
  const marinha = d.marinha.length ? `Marinha: ${d.marinha.join("; ")}.` : marinhaIncerta ? "Marinha: avisos sem leitura recente; confira no site da Marinha." : "Marinha: nenhum aviso de ressaca em vigor no painel.";
  const linha = (m: MunicipioRessaca) => `${m.municipio}: onda de até ${num(m.onda_max, 2)} m, período ${num(m.periodo, 0)} s, pico em ${picoTexto(m.pico)}`;
  const titulo = r.nivel === "alto" ? "Previsão de ressaca" : "Previsão de ondas no litoral";
  const share: ShareData = {
    titulo, dataHora: dataHora(d.gerado_em), rotuloData: "Próximas 24 h a partir de", colunas: [], linhas: [], fonteTexto: `${FONTE} · CEMADEN-RJ`, nomeArquivo: "cemaden-rj-ressaca",
    proporcoes: ["1:1", "4:3"], semRolagem: true, textoComImagem: true,
    corpoPor: () => (
      <div className="flex h-full flex-col gap-2">
        <p className="shrink-0 text-[17px] font-semibold leading-snug text-gray-900">{r.frase}</p>
        <div className="min-h-0 flex-1"><MapaRessaca municipios={d.municipios} pontos={d.pontos} semControles escalaRotulo={1.25} /></div>
        <Legenda grande />
        <p className="shrink-0 text-center text-[14px] text-gray-700">{marinha}</p>
      </div>
    ),
    textoPronto: [`*${titulo}*`, `Próximas 24 h, a partir de ${dataHora(d.gerado_em)}`, "", r.frase, ...(destaque.length ? ["", ...destaque.map((m) => `• ${linha(m)}`)] : []), "", marinha, ...(d.boia ? [d.boia] : []), `${FONTE}; não substitui a observação dos guarda-vidas no local.`].join("\n"),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
        <p>Próximas 24 h a partir de <b>{dataHora(d.gerado_em)}</b>. {FONTE}.</p>
        <BotaoCompartilhar onClick={() => setCompartilhar(true)} title="Gerar imagem e texto desta previsão" />
      </div>
      {erro && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Não foi possível atualizar agora: {erro} Os dados são os de {dataHora(d.gerado_em)}.</p>}
      <p className="rounded-lg border-l-4 bg-gray-50 p-3 text-sm font-semibold text-gray-900" style={{ borderLeftColor: CATEGORIAS[r.nivel].cor }}>{r.frase}</p>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className={`rounded-lg border p-3 ${d.marinha.length ? "border-red-300 bg-red-50 text-red-900" : marinhaIncerta ? "border-amber-300 bg-amber-50 text-amber-900" : "border-gray-200 bg-white text-gray-700"}`}>
          <p className="font-semibold">Aviso de ressaca da Marinha</p>
          {d.marinha.length ? d.marinha.map((t) => <p key={t}>{t.charAt(0).toUpperCase() + t.slice(1)}.</p>) : <p>{marinhaIncerta ? "Sem leitura recente: não dá para afirmar que não há aviso. Confira no site da Marinha." : "Nenhum em vigor no painel."}</p>}
          <p className="mt-1 text-xs opacity-80">{d.marinha_lida_em ? `Último aviso guardado em ${dataHora(d.marinha_lida_em)}.` : "O painel ainda não leu os avisos da Marinha."}</p>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 text-gray-700">
          <p className="font-semibold">Medição no mar</p>
          <p>{d.boia ?? "A boia RJ-4 não tem medição nas últimas 3 h."}</p>
        </div>
      </div>
      <div className="space-y-2">
        <MapaRessaca municipios={d.municipios} pontos={d.pontos} selecionado={sel} onSelecionar={escolherNoMapa} />
        <Legenda />
        <p className="text-xs text-gray-500">Círculos: pontos de praia consultados. Toque em um município para ver o cartão dele.</p>
      </div>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-gray-900">Municípios do litoral</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ordenados.map((m) => <Cartao key={m.municipio} m={m} praia={praiaDoPonto(praias, m)} ativo={sel === m.municipio} onClick={() => setSel((s) => (s === m.municipio ? null : m.municipio))} />)}
        </div>
      </section>
      <Criterios d={d} />
      <p className="text-xs text-gray-500">{d.robo_ligado ? "Alerta automático ligado: a mensagem vai primeiro ao grupo de revisão." : "Alerta automático desligado: esta tela só mostra a previsão, nada é enviado."}</p>
      {compartilhar && <ShareModal data={share} onClose={() => setCompartilhar(false)} />}
    </div>
  );
}
