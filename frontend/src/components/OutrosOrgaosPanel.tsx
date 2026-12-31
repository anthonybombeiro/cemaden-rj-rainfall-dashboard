"use client";

import { Droplets, ExternalLink, Mountain, TriangleAlert, Waves } from "lucide-react";
import dynamic from "next/dynamic";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import PrevisaoRiscoCemaden from "@/components/PrevisaoRiscoCemaden";
import BarraDeslizante from "@/components/ui/BarraDeslizante";
import { AvisoMauTempo, fetchAvisosMauTempo } from "@/lib/api";
import { formatarDataHoraLocalIso, humanizarDescricao } from "@/lib/avisosMauTempo";
import { AlertaCemaden, AlertasCemaden, corAlertaCemaden, corTextoAlertaCemaden, dataHoraFonte, fetchAlertasCemaden, nomeMunicipio, PAINEL_CEMADEN, TIPO_ALERTA_CEMADEN } from "@/lib/cemadenNacional";
import { AvisoInmet, fetchAvisosInmetRJ } from "@/lib/inmet";
import { intervaloVisivel } from "@/lib/intervaloVisivel";

// Leaflet precisa de `window` — sem SSR.
const AvisosMapa = dynamic(() => import("@/components/AvisosMapa"), {
  ssr: false,
  loading: () => <div className="flex h-80 items-center justify-center text-sm text-gray-400">Carregando mapa…</div>,
});

const INTERVALO_MS = 5 * 60 * 1000;
const GRADE = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
type Fonte = "cemaden" | "inmet" | "marinha";
const FONTES: { key: Fonte; label: string }[] = [
  { key: "cemaden", label: "Cemaden Nacional" },
  { key: "inmet", label: "INMET" },
  { key: "marinha", label: "Marinha" },
];

/** Uma fonte: guarda o último dado bom; `erro` avisa que a leitura mais recente falhou (nunca vira "nenhum aviso"). */
function useFonte<T>(buscar: () => Promise<T>) {
  const [dado, setDado] = useState<T | null>(null);
  const [erro, setErro] = useState(false);
  const vivo = useRef(true);
  const carregar = useCallback(
    () =>
      buscar()
        .then((d) => {
          if (!vivo.current) return;
          setDado(d);
          setErro(false);
        })
        .catch(() => {
          if (vivo.current) setErro(true);
        }),
    [buscar],
  );
  useEffect(() => {
    vivo.current = true;
    carregar();
    const parar = intervaloVisivel(carregar, INTERVALO_MS);
    return () => {
      vivo.current = false;
      parar();
    };
  }, [carregar]);
  return { dado, erro, carregar };
}

function Secao({ titulo, extra, erro, carregando, vazio, children }: { titulo: string; extra?: ReactNode; erro: string | null; carregando: boolean; vazio: string | null; children: ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-gray-700">{titulo}</h3>
        {extra}
      </div>
      {erro && <p className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-800">{erro}</p>}
      {carregando ? (
        !erro && <p className="p-4 text-sm text-gray-400">Carregando…</p>
      ) : vazio ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">{vazio}</p>
      ) : (
        <div className={GRADE}>{children}</div>
      )}
    </section>
  );
}

const avisoErro = (nome: string, temDado: boolean) => `${nome} não respondeu agora.${temDado ? " Os dados abaixo são da última leitura." : " Isso não quer dizer que não haja avisos: confira no site oficial."}`;

/** Alertas → "Avisos e alertas de outros órgãos" (30/12/2026, pedido do usuário): saiu de Meteorologia → "Avisos de mau tempo" e ganhou o Cemaden Nacional.
 * É só a tela: a coleta da Marinha (inclusive ressaca) é do servidor e não depende dela. */
export default function OutrosOrgaosPanel() {
  const cemaden = useFonte<AlertasCemaden>(fetchAlertasCemaden);
  const inmet = useFonte<AvisoInmet[]>(fetchAvisosInmetRJ);
  const marinha = useFonte<AvisoMauTempo[]>(fetchAvisosMauTempo);
  const [visiveis, setVisiveis] = useState<Record<Fonte, boolean>>({ cemaden: true, inmet: true, marinha: true });
  const [brasil, setBrasil] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const todos = cemaden.dado?.alertas ?? [];
  const doRj = todos.filter((a) => a.uf === "RJ");
  const alertas = brasil ? todos : doRj;
  const avisosInmet = inmet.dado ?? [];
  const avisosMarinha = marinha.dado ?? [];
  const desligado = cemaden.dado?.ligado === false;
  const total: Record<Fonte, number | null> = { cemaden: cemaden.dado && !desligado ? alertas.length : null, inmet: inmet.dado?.length ?? null, marinha: marinha.dado?.length ?? null };

  const atualizar = () => {
    setAtualizando(true);
    Promise.all([cemaden.carregar(), inmet.carregar(), marinha.carregar()]).finally(() => setAtualizando(false));
  };

  return (
    <div>
      <div className="mb-3">
        <h2 className="text-base font-bold text-gray-800">Avisos e alertas de outros órgãos</h2>
        <p className="text-xs text-gray-500">Cemaden Nacional, INMET (municípios do RJ) e Marinha (mau tempo no mar e ressaca, até 100 km da costa). O painel só mostra o que cada órgão publicou.</p>
      </div>

      <BarraDeslizante className="mb-3" linha="gap-2" rotulo="Fontes no mapa e nos cartões">
        {FONTES.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={visiveis[key]}
            onClick={() => setVisiveis((v) => ({ ...v, [key]: !v[key] }))}
            className={`rounded-full px-3 py-1 text-xs font-medium sm:text-sm ${visiveis[key] ? "bg-slate-700 text-white" : "bg-gray-100 text-gray-500 line-through hover:bg-gray-200"}`}
          >
            {label}
            {total[key] != null && ` (${total[key]})`}
          </button>
        ))}
        <button type="button" onClick={atualizar} disabled={atualizando} className="rounded border border-gray-300 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">
          {atualizando ? "Atualizando…" : "↻ Atualizar agora"}
        </button>
      </BarraDeslizante>

      <div className="mb-4 overflow-hidden rounded-lg border border-gray-200 bg-white p-2 shadow-sm">
        <AvisosMapa
          avisos={visiveis.marinha ? avisosMarinha : []}
          avisosInmet={visiveis.inmet ? avisosInmet : []}
          alertasCemaden={visiveis.cemaden ? alertas : []}
          brasil={brasil && visiveis.cemaden}
        />
      </div>

      {visiveis.cemaden && (
        <Secao
          titulo={`Cemaden Nacional: alertas abertos ${brasil ? "no Brasil" : "no RJ"}`}
          extra={
            <>
              {!desligado && (
                <div className="flex gap-1" role="group" aria-label="Abrangência dos alertas do Cemaden Nacional">
                  {([[false, "RJ", doRj.length], [true, "Brasil", todos.length]] as const).map(([valor, rotulo, n]) => (
                    <button key={rotulo} type="button" aria-pressed={brasil === valor} onClick={() => setBrasil(valor)} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${brasil === valor ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
                      {rotulo}
                      {cemaden.dado && ` (${n})`}
                    </button>
                  ))}
                </div>
              )}
              <a href={PAINEL_CEMADEN} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline">
                Painel oficial <ExternalLink size={12} aria-hidden />
              </a>
            </>
          }
          erro={cemaden.erro ? avisoErro("O Cemaden Nacional", !!cemaden.dado) : null}
          carregando={!cemaden.dado}
          vazio={
            desligado
              ? "A leitura dos alertas do Cemaden Nacional está desligada neste ambiente. Consulte o painel oficial."
              : alertas.length === 0
                ? brasil
                  ? "Nenhum alerta aberto do Cemaden Nacional."
                  : "Nenhum alerta aberto do Cemaden Nacional para municípios do RJ."
                : null
          }
        >
          {alertas.map((a) => (
            <AlertaCemadenCard key={a.codigo} alerta={a} />
          ))}
        </Secao>
      )}

      {visiveis.inmet && (
        <Secao
          titulo="INMET: avisos meteorológicos para o RJ"
          erro={inmet.erro ? avisoErro("O INMET", !!inmet.dado) : null}
          carregando={!inmet.dado}
          vazio={avisosInmet.length === 0 ? "Nenhum aviso do INMET ativo ou previsto para municípios do RJ." : null}
        >
          {avisosInmet.map((a) => (
            <AvisoInmetCard key={`${a.id_aviso}-${a.previsto}`} aviso={a} />
          ))}
        </Secao>
      )}

      {visiveis.marinha && (
        <Secao
          titulo="Marinha: mau tempo no mar e ressaca (litoral do RJ)"
          erro={marinha.erro ? avisoErro("A leitura dos avisos da Marinha", !!marinha.dado) : null}
          carregando={!marinha.dado}
          vazio={avisosMarinha.length === 0 ? "Nenhum aviso de mau tempo da Marinha ativo no momento para o litoral do RJ." : null}
        >
          {avisosMarinha.map((a) => (
            <AvisoMauTempoCard key={a.id} aviso={a} />
          ))}
        </Secao>
      )}

      <PrevisaoRiscoCemaden />
    </div>
  );
}

function AlertaCemadenCard({ alerta: a }: { alerta: AlertaCemaden }) {
  const cor = corAlertaCemaden(a);
  const Icone = a.tipo === "hidrologico" ? Droplets : a.tipo === "geologico" ? Mountain : TriangleAlert;
  return (
    <div className="flex flex-col rounded-lg border border-gray-200 bg-white p-4 shadow-sm" style={{ borderTop: `4px solid ${cor}` }}>
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-sm font-bold text-gray-800">
          {nomeMunicipio(a.municipio)} <span className="font-medium text-gray-500">({a.uf})</span>
        </h4>
        <Icone size={22} className="shrink-0 text-gray-500" aria-hidden />
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: cor, color: corTextoAlertaCemaden(a) }}>
          {a.nivel_texto || "Sem nível"}
        </span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">{TIPO_ALERTA_CEMADEN[a.tipo].rotulo}</span>
      </div>
      <p className="mt-3 text-sm text-gray-700">{a.evento}</p>
      <dl className="mt-3 space-y-1 border-t border-gray-100 pt-2 text-xs text-gray-500">
        {[
          ["Aberto em", dataHoraFonte(a.aberto_em)],
          ["Última atualização", dataHoraFonte(a.atualizado_em)],
          ["Alerta", `nº ${a.codigo}`],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt>{k}</dt>
            <dd className="font-medium text-gray-700">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// Rótulo amigável do tipo (vem da fonte em CAIXA ALTA, ex: "VENTO FORTE") —
// mesma lógica de "frase case" da descrição, só que pro título do card.
function tipoLegivel(tipo: string): string {
  const minusculo = tipo.toLowerCase();
  return minusculo.charAt(0).toUpperCase() + minusculo.slice(1);
}

const AREA_LABEL: Record<string, string> = {
  CHARLIE: "Área Charlie",
  DELTA: "Área Delta",
};

function AvisoMauTempoCard({ aviso }: { aviso: AvisoMauTempo }) {
  return (
    <div className="flex flex-col rounded-lg border border-gray-200 border-t-4 border-t-sedec-600 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-gray-800">{tipoLegivel(aviso.tipo)}</h3>
        <Waves size={22} className="shrink-0 text-sedec-600" />
      </div>
      <span className="mt-1 w-fit rounded-full bg-sedec-50 px-2 py-0.5 text-[11px] font-semibold text-sedec-700">
        {AREA_LABEL[aviso.area] ?? aviso.area} · Atinge o litoral do RJ
      </span>

      <p className="mt-3 text-sm leading-relaxed text-gray-700">{humanizarDescricao(aviso.descricao, aviso.emitido_em)}</p>

      <dl className="mt-3 space-y-1 border-t border-gray-100 pt-2 text-xs text-gray-500">
        <div className="flex justify-between gap-2">
          <dt>Emitido em</dt>
          <dd className="font-medium text-gray-700">{formatarDataHoraLocalIso(aviso.emitido_em)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Válido até</dt>
          <dd className="font-medium text-gray-700">{formatarDataHoraLocalIso(aviso.valido_ate)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Boletim</dt>
          <dd>NR {aviso.numero_externo}</dd>
        </div>
      </dl>
    </div>
  );
}

function AvisoInmetCard({ aviso }: { aviso: AvisoInmet }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="flex flex-col rounded-lg border border-gray-200 bg-white p-4 shadow-sm" style={{ borderTop: `4px solid ${aviso.aviso_cor}` }}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-gray-800">{aviso.descricao}</h3>
        <TriangleAlert size={22} className="shrink-0" style={{ color: aviso.aviso_cor }} />
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">INMET · {aviso.severidade}</span>
        {aviso.previsto && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">Previsto</span>}
      </div>
      {aviso.riscos.map((r) => (
        <p key={r} className="mt-3 text-sm leading-relaxed text-gray-700">
          {r}
        </p>
      ))}
      <dl className="mt-3 space-y-1 border-t border-gray-100 pt-2 text-xs text-gray-500">
        <div className="flex justify-between gap-2">
          <dt>Início</dt>
          <dd className="font-medium text-gray-700">{aviso.inicio}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Fim</dt>
          <dd className="font-medium text-gray-700">{aviso.fim}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Municípios do RJ</dt>
          <dd className="font-medium text-gray-700">{aviso.municipios.length}</dd>
        </div>
      </dl>
      <button type="button" onClick={() => setAberto((v) => !v)} className="mt-2 self-start text-xs font-medium text-blue-600 hover:underline">
        {aberto ? "Ocultar instruções e municípios" : "Ver instruções e municípios"}
      </button>
      {aberto && (
        <div className="mt-2 space-y-2 text-xs text-gray-600">
          {aviso.instrucoes.length > 0 && (
            <div>
              <b>Instruções:</b>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {aviso.instrucoes.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          )}
          <p>
            <b>Municípios:</b> {aviso.municipios.join(", ") || "—"}
          </p>
        </div>
      )}
    </div>
  );
}
