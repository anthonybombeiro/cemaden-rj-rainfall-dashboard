"use client";

import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";

import { amostrar, fetchGrade, fetchMeta, Grade, ModeloGrade, rotuloModelo, runParaMs } from "@/lib/modelosGrade";

const HORA = 3600_000;
/** Cores por velocidade (m/s), de 0 a 12+ — roxo → azul → verde → amarelo → vermelho. */
const CORES = ["#7048e8", "#4263eb", "#1c7ed6", "#0ca678", "#37b24d", "#94d82d", "#fab005", "#f76707", "#e03131"];
const corIdx = (v: number) => Math.min(CORES.length - 1, Math.floor(v / 1.5));
export const LEGENDA_VENTO = { rotulo: "Vento a 10 m (m/s)", valores: ["0", "1,5", "3", "4,5", "6", "7,5", "9", "10,5", "12+"], cores: CORES };

export type CampoVento = { u: Float32Array; v: Float32Array; g: Grade; validoMs: number; run: string };
type Campo = CampoVento;

/** Vento a 10 m dos modelos em grade (u10/v10, mesmas grades da previsão numérica) animado com partículas (21/12/2026).
 * Sem `hora`, usa o passo da rodada mais próximo de agora; com `hora` (22/12/2026, dentro do painel do Modelo numérico) segue
 * a hora escolhida na barra do modelo. O canvas fica num pane próprio acima das imagens e abaixo das estações. */
export default function CamadaVentoParticulas({
  modelo, rodape, hora = null, legenda = true, onCampo,
}: { modelo: ModeloGrade; rodape: number; hora?: number | null; legenda?: boolean; onCampo?: (c: CampoVento | null) => void }) {
  const map = useMap();
  const [campo, setCampo] = useState<Campo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const campoRef = useRef<Campo | null>(null);
  const cbCampo = useRef(onCampo);
  useEffect(() => {
    cbCampo.current = onCampo;
  }, [onCampo]);
  useEffect(() => {
    campoRef.current = campo;
    cbCampo.current?.(campo);
  }, [campo]);
  useEffect(() => () => cbCampo.current?.(null), []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        if (!cancelado) setErro(null);
        const meta = await fetchMeta(modelo);
        const ids = meta.variaveis.map((v) => v.id);
        if (!ids.includes("u10") || !ids.includes("v10")) throw new Error("sem vento a 10 m neste modelo");
        const [gu, gv] = await Promise.all([fetchGrade(modelo, "u10", meta.run), fetchGrade(modelo, "v10", meta.run)]);
        const r0 = runParaMs(meta.run);
        const alvo = hora === null ? Date.now() : r0 + hora * HORA;
        let melhor = 0;
        gu.passos.forEach((p, i) => {
          if (Math.abs(r0 + p * HORA - alvo) < Math.abs(r0 + gu.passos[melhor] * HORA - alvo)) melhor = i;
        });
        if (!cancelado) setCampo({ u: gu.dados[melhor], v: gv.dados[melhor], g: gu, validoMs: r0 + gu.passos[melhor] * HORA, run: meta.run });
      } catch (e) {
        if (!cancelado) setErro(e instanceof Error ? e.message : "indisponível");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [modelo, hora]);

  const temCampo = !!campo;
  useEffect(() => {
    if (!temCampo) return;
    const pane = map.getPane("ventoParticulas") ?? map.createPane("ventoParticulas");
    pane.style.zIndex = "460";
    pane.style.pointerEvents = "none";
    const canvas = L.DomUtil.create("canvas", "", pane) as HTMLCanvasElement;
    canvasRef.current = canvas;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let parado = false;
    type P = { x: number; y: number; idade: number };
    let ps: P[] = [];
    const tam = () => map.getSize();

    const nasce = (p: P) => {
      const s = tam();
      p.x = Math.random() * s.x;
      p.y = Math.random() * s.y;
      p.idade = Math.floor(Math.random() * 80);
    };
    const reinicia = () => {
      const s = tam();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = s.x * dpr;
      canvas.height = s.y * dpr;
      canvas.style.width = `${s.x}px`;
      canvas.style.height = `${s.y}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      const n = Math.round(Math.min(3000, (s.x * s.y) / 350));
      ps = Array.from({ length: n }, () => {
        const p = { x: 0, y: 0, idade: 0 };
        nasce(p);
        return p;
      });
      ctx.clearRect(0, 0, s.x, s.y);
    };
    const passo = () => {
      if (parado) return;
      const s = tam();
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "rgba(0,0,0,0.92)";
      ctx.fillRect(0, 0, s.x, s.y);
      ctx.globalCompositeOperation = "source-over";
      const escala = 0.18 * Math.pow(1.35, map.getZoom() - 8);
      const caminhos: Path2D[] = CORES.map(() => new Path2D());
      const campo = campoRef.current;
      if (!campo) return;
      for (const p of ps) {
        const ll = map.containerPointToLatLng([p.x, p.y]);
        const u = amostrar(campo.u, campo.g, ll.lat, ll.lng);
        const v = amostrar(campo.v, campo.g, ll.lat, ll.lng);
        if (Number.isNaN(u) || Number.isNaN(v) || p.idade > 90) {
          nasce(p);
          p.idade = 0;
          continue;
        }
        const nx = p.x + u * escala * 4;
        const ny = p.y - v * escala * 4;
        const c = caminhos[corIdx(Math.hypot(u, v))];
        c.moveTo(p.x, p.y);
        c.lineTo(nx, ny);
        p.x = nx;
        p.y = ny;
        p.idade += 1;
        if (p.x < 0 || p.y < 0 || p.x > s.x || p.y > s.y) nasce(p);
      }
      ctx.lineWidth = 1.3;
      caminhos.forEach((c, i) => {
        ctx.strokeStyle = CORES[i];
        ctx.stroke(c);
      });
      raf = requestAnimationFrame(passo);
    };
    const para = () => {
      parado = true;
      cancelAnimationFrame(raf);
      const s = tam();
      ctx.clearRect(0, 0, s.x, s.y);
    };
    const volta = () => {
      parado = false;
      reinicia();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(passo);
    };
    volta();
    map.on("movestart zoomstart", para);
    map.on("moveend zoomend resize", volta);
    return () => {
      parado = true;
      cancelAnimationFrame(raf);
      map.off("movestart zoomstart", para);
      map.off("moveend zoomend resize", volta);
      canvas.remove();
    };
  }, [temCampo, map]);

  const quando = campo
    ? new Date(campo.validoMs).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;
  if (!legenda) return erro ? (
    <div className="pointer-events-none absolute left-2 z-[1000]" style={{ bottom: rodape + 8 }}>
      <span className="rounded bg-white/95 px-2 py-1 text-[10px] text-red-600 shadow">Vento do modelo indisponível ({erro}).</span>
    </div>
  ) : null;
  return (
    <div className="pointer-events-none absolute left-2 z-[1000] max-w-[calc(100vw-5rem)]" style={{ bottom: rodape + 8 }}>
      <div className="pointer-events-auto rounded-md border border-gray-200 bg-white/95 px-2 py-1 text-[10px] text-gray-600 shadow">
        {erro ? (
          <span className="text-red-600">Vento do modelo indisponível ({erro}).</span>
        ) : !campo ? (
          <span>Carregando vento do {rotuloModelo(modelo)}…</span>
        ) : (
          <>
            <div className="mb-0.5 font-semibold text-gray-700">
              Vento 10 m · {rotuloModelo(modelo)} · {quando}
            </div>
            <div className="flex w-44">
              {CORES.map((c, i) => (
                <div key={c} className="flex-1 text-center">
                  <div className="h-1.5" style={{ background: c }} />
                  <span className="block text-[8px] leading-tight">{LEGENDA_VENTO.valores[i]}</span>
                </div>
              ))}
            </div>
            <div className="text-[8px] text-gray-400">m/s · previsão de modelo, não medição</div>
          </>
        )}
      </div>
    </div>
  );
}
