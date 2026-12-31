"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";

import { BlocoBoletim, fetchPrevisaoRiscoCemaden, PrevisaoRiscoCemaden as Previsao } from "@/lib/cemadenNacional";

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

/** Previsão de Riscos Geo-Hidrológicos do Cemaden Nacional: texto e os dois mapas (hidrológico e geológico), com os boletins anteriores. */
export default function PrevisaoRiscoCemaden() {
  const [item, setItem] = useState("");
  const [dado, setDado] = useState<Previsao | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let cancelado = false;
    fetchPrevisaoRiscoCemaden(item || undefined)
      .then((d) => {
        if (cancelado) return;
        setDado(d);
        setErro(false);
      })
      .catch(() => {
        if (!cancelado) setErro(true);
      });
    return () => {
      cancelado = true;
    };
  }, [item]);

  const b = dado?.boletim;
  const figuras = b?.blocos.filter((x) => x.tipo === "figura") ?? [];
  return (
    <section className="mb-4">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-gray-700">Cemaden Nacional: previsão de riscos geo-hidrológicos</h3>
        {dado && (
          <select aria-label="Escolher o boletim" value={item || dado.boletins[0].item} onChange={(e) => setItem(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700">
            {dado.boletins.map((x) => (
              <option key={x.item} value={x.item}>
                {x.titulo}
              </option>
            ))}
          </select>
        )}
      </div>
      {erro && <p className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-800">A página do Cemaden Nacional não respondeu agora.{b ? " Abaixo, o último boletim lido." : ""}</p>}
      {!b ? (
        !erro && <p className="p-4 text-sm text-gray-400">Carregando…</p>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white p-4 text-sm shadow-sm">
          <h4 className="text-base font-bold text-gray-800">{b.titulo}</h4>
          <p className="mt-0.5 text-xs text-gray-500">
            Publicado em {b.publicado || "—"} · Atualizado em {b.atualizado || "—"} ·{" "}
            <a href={b.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
              Página oficial <ExternalLink size={12} aria-hidden />
            </a>
          </p>
          <p className={`mt-3 rounded p-2 text-sm font-medium ${b.cita_rj ? "bg-red-50 text-red-800" : "bg-gray-50 text-gray-600"}`}>
            {b.cita_rj ? "O texto cita o Rio de Janeiro." : "O texto não cita o Rio de Janeiro."}
          </p>
          <div className="mt-2 grid gap-4 lg:grid-cols-2">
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
        </div>
      )}
    </section>
  );
}
