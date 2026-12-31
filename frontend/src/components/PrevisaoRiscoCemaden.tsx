"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { RISK_LEVEL_COLORS, RISK_LEVEL_LABELS } from "@/lib/api";
import { BlocoBoletim, fetchPrevisaoRiscoCemaden, PrevisaoRiscoCemaden as Previsao, ResumoRj } from "@/lib/cemadenNacional";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { REGIOES_INTERMEDIARIAS_RJ } from "@/lib/regioesIntermediariasRJ";

const NIVEL_RE = /\b(MUITO ALTA|ALTA|MODERADA)\b/;
const COR_NIVEL: Record<string, string> = { MODERADA: "bg-amber-300 text-gray-900", ALTA: "bg-red-700 text-white", "MUITO ALTA": "bg-purple-700 text-white" };

/** Realça o nível, que no texto do Cemaden vem em maiúsculas. */
function Texto({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(NIVEL_RE).map((p, i) =>
        i % 2 ? (
          <span key={i} className={`rounded px-1 font-semibold ${COR_NIVEL[p]}`}>
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

function Bloco({ b }: { b: BlocoBoletim }) {
  if (b.tipo === "titulo") return <h5 className="mt-3 text-sm font-bold text-gray-800">{b.texto}</h5>;
  if (b.tipo === "topico") return <p className="mt-2 font-semibold text-gray-700">• {b.texto}</p>;
  return (
    <p className="mt-2 leading-relaxed text-gray-700">
      <Texto texto={b.texto} />
    </p>
  );
}

const INTERVALO_MS = 15 * 60 * 1000;
const RISCOS = [
  { key: "hidrologico", titulo: "Risco hidrológico" },
  { key: "geologico", titulo: "Risco geológico (deslizamentos)" },
] as const;
const REGIAO_DO_MUNICIPIO = new Map(Object.entries(REGIOES_INTERMEDIARIAS_RJ).flatMap(([regiao, codigos]) => codigos.map((c) => [c, regiao] as const)));

type Geo = { features: { properties: { codarea: string; nome: string }; geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] } }[] };
type Contorno = { codigo: string; nome: string; d: string };
// Quadro do estado, com 1° de longitude encurtado pela latitude média.
const LON0 = -44.95;
const LAT0 = -20.7;
const ESCALA = 100;
const FX = Math.cos((22.2 * Math.PI) / 180);
const LARGURA = (44.95 - 40.9) * FX * ESCALA;
const ALTURA = (23.4 - 20.7) * ESCALA;

function contornos(g: Geo): Contorno[] {
  const anel = (pts: number[][]) => `M${pts.map(([x, y]) => `${((x - LON0) * FX * ESCALA).toFixed(1)},${((LAT0 - y) * ESCALA).toFixed(1)}`).join("L")}Z`;
  return g.features.map((f) => ({
    codigo: f.properties.codarea,
    nome: f.properties.nome,
    d: (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map((p) => p.map(anel).join("")).join(""),
  }));
}

function MapaRj({ mapa, r, titulo }: { mapa: Contorno[]; r: ResumoRj; titulo: string }) {
  return (
    <svg viewBox={`0 0 ${LARGURA.toFixed(0)} ${ALTURA}`} className="mx-auto w-full max-w-lg" role="img" aria-label={`${titulo}: regiões do RJ citadas no boletim`}>
      {mapa.map((m) => {
        const regiao = REGIAO_DO_MUNICIPIO.get(m.codigo) ?? "";
        const nivel = r.regioes[regiao];
        return (
          <path key={m.codigo} d={m.d} fill={nivel ? RISK_LEVEL_COLORS[nivel] : "#e5e7eb"} stroke={nivel ? "#78716c" : "#9ca3af"} strokeWidth={0.5} fillRule="evenodd">
            <title>{`${m.nome} · região de ${regiao}: ${nivel ? RISK_LEVEL_LABELS[nivel] : "não citada"}`}</title>
          </path>
        );
      })}
    </svg>
  );
}

function CartaoRj({ titulo, r, mapa }: { titulo: string; r: ResumoRj; mapa: Contorno[] | null }) {
  const regioes = Object.entries(r.regioes);
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h4 className="text-sm font-bold text-gray-800">{titulo}</h4>
      {mapa && <MapaRj mapa={mapa} r={r} titulo={titulo} />}
      {!r.encontrado ? (
        <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-800">Não foi possível separar esta parte do boletim. Leia o texto completo abaixo.</p>
      ) : regioes.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {regioes.map(([nome, nivel]) => (
            <li key={nome} className="flex items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${nivel === "moderado" ? "text-gray-900" : "text-white"}`} style={{ background: RISK_LEVEL_COLORS[nivel] }}>
                {RISK_LEVEL_LABELS[nivel]}
              </span>
              <span className="text-gray-700">Região {nome === "Rio de Janeiro" ? "do" : "de"} {nome}</span>
            </li>
          ))}
        </ul>
      ) : r.cita ? (
        <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-800">O texto cita o RJ, mas não diz qual região está em risco. Leia o texto.</p>
      ) : (
        <p className="mt-2 rounded bg-gray-50 p-2 text-sm text-gray-600">Nenhuma região do RJ citada neste boletim.</p>
      )}
      {r.textos.map((t) => (
        <p key={t} className="mt-3 border-t border-gray-100 pt-3 text-sm leading-relaxed text-gray-700">
          <Texto texto={t} />
        </p>
      ))}
    </div>
  );
}

/** Alertas → "Previsão de riscos geo-hidrológicos" (aba própria a pedido do usuário, 30/12/2026): boletim diário do Cemaden Nacional. Primeiro o que ele diz do
 * RJ, com um mapa por risco; depois o boletim inteiro, com os dois mapas do Brasil e os anteriores. */
export default function PrevisaoRiscoCemaden() {
  const [item, setItem] = useState("");
  const [dado, setDado] = useState<Previsao | null>(null);
  const [erro, setErro] = useState(false);
  const [geo, setGeo] = useState<Geo | null>(null);
  const mapa = useMemo(() => (geo ? contornos(geo) : null), [geo]);

  useEffect(() => {
    let cancelado = false;
    fetch("/rj_municipios.geojson")
      .then((r) => r.json())
      .then((g) => {
        if (!cancelado) setGeo(g);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    const carregar = () =>
      fetchPrevisaoRiscoCemaden(item || undefined)
        .then((d) => {
          if (cancelado) return;
          setDado(d);
          setErro(false);
        })
        .catch(() => {
          if (!cancelado) setErro(true);
        });
    carregar();
    const parar = intervaloVisivel(carregar, INTERVALO_MS);
    return () => {
      cancelado = true;
      parar();
    };
  }, [item]);

  const b = dado?.boletim;
  const figuras = b?.blocos.filter((x) => x.tipo === "figura") ?? [];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div>
          <h2 className="text-base font-bold text-gray-800">Previsão de riscos geo-hidrológicos</h2>
          <p className="text-xs text-gray-500">Boletim diário do Cemaden Nacional, publicado à tarde para o dia seguinte e atualizado de madrugada.</p>
        </div>
        {dado && (
          <select aria-label="Escolher o boletim" value={item || dado.boletins[0].item} onChange={(e) => setItem(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700">
            {dado.boletins.map((x) => (
              <option key={x.item} value={x.item}>
                {x.titulo}
                {x.atualizacao ? " (atualização da madrugada)" : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      {erro && <p className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-800">A página do Cemaden Nacional não respondeu agora.{b ? " Abaixo, o último boletim lido." : ""}</p>}
      {!b ? (
        !erro && <p className="p-4 text-sm text-gray-400">Carregando…</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-gray-700">
            <b>{b.titulo}</b>
            <span className="text-xs text-gray-500">
              {" "}
              · Publicado em {b.publicado || "—"} · Atualizado em {b.atualizado || "—"} ·{" "}
              <a href={b.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
                Página oficial <ExternalLink size={12} aria-hidden />
              </a>
            </span>
          </p>

          <h3 className="mb-2 text-sm font-bold text-gray-700">No Rio de Janeiro</h3>
          <div className="grid gap-3 lg:grid-cols-2">
            {RISCOS.map(({ key, titulo }) => (
              <CartaoRj key={key} titulo={titulo} r={b.rj[key]} mapa={mapa} />
            ))}
          </div>
          <p className="mb-5 mt-2 text-[11px] text-gray-500">
            Mapas do nosso painel, montados a partir das regiões que o texto do Cemaden cita. A região inteira fica pintada mesmo quando o risco é em só um dos seus municípios (divisão em regiões do IBGE).
          </p>

          <h3 className="mb-2 text-sm font-bold text-gray-700">Boletim completo (Brasil)</h3>
          <div className="grid gap-4 rounded-lg border border-gray-200 bg-white p-4 text-sm shadow-sm lg:grid-cols-2">
            <div>{b.blocos.map((x, i) => x.tipo !== "figura" && <Bloco key={i} b={x} />)}</div>
            <div className="grid content-start gap-3 sm:grid-cols-2">
              {figuras.map((f) => (
                <figure key={f.url}>
                  <a href={f.url} target="_blank" rel="noopener noreferrer" title="Abrir em tamanho grande">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt={f.texto.split(".")[0] || "Mapa do boletim"} loading="lazy" className="w-full rounded border border-gray-200" />
                  </a>
                  <figcaption className="mt-1 text-[11px] leading-snug text-gray-500">{f.texto}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
