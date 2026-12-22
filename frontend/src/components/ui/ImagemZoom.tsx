"use client";

/**
 * Imagem com zoom e "Ampliar" (22/12/2026), igual em todos os produtos em imagem da Meteorologia (cartas do INMET,
 * previsão numérica, meteogramas, sondagens e a sub-aba Tempo):
 * - na própria tela: botões + e −, duplo clique, Ctrl + roda do mouse (ou a roda depois de ampliado) e pinça no celular;
 *   arrastar move a imagem ampliada; ⟲ volta ao tamanho inteiro;
 * - "Ampliar": no computador abre a imagem numa JANELA separada do navegador (com o mesmo zoom), que pode ir para outro
 *   monitor; dá para abrir várias ao mesmo tempo. No celular (ou se o navegador bloquear a janela), abre por cima da tela.
 * Substitui os antigos "abrir em tela cheia" e o "Ampliar" que só existia na sub-aba Clima.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minus, Plus, RotateCcw, X } from "lucide-react";

type Vista = { k: number; x: number; y: number };
const K_MAX = 8;
const INICIO: Vista = { k: 1, x: 0, y: 0 };

let contadorJanela = 0;

const absoluto = (src: string) => {
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  try {
    return new URL(src, window.location.href).toString();
  } catch {
    return src;
  }
};

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Página da janela separada: só a imagem, com zoom pela roda, arrasto, duplo clique e teclas + − 0. */
function htmlJanela(src: string, titulo: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(titulo)}</title><style>
html,body{margin:0;height:100%;background:#111827;overflow:hidden;font-family:system-ui,sans-serif}
#c{position:absolute;inset:0;overflow:hidden;cursor:grab;touch-action:none}#c.arr{cursor:grabbing}
#i{position:absolute;left:0;top:0;transform-origin:0 0;user-select:none;-webkit-user-drag:none;max-width:none}
#b{position:fixed;right:10px;top:10px;display:flex;gap:4px;z-index:2}
#b button{border:0;border-radius:6px;background:#ffffffe6;color:#111;font-weight:700;padding:6px 10px;cursor:pointer;font-size:14px}
#t{position:fixed;left:10px;top:12px;color:#e5e7eb;font-size:12px;z-index:2;max-width:60%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#d{position:fixed;left:10px;bottom:8px;color:#9ca3af;font-size:11px;z-index:2}
</style></head><body><div id="t">${escHtml(titulo)}</div>
<div id="b"><button id="mais" title="Aproximar (+)">+</button><button id="menos" title="Afastar (−)">−</button><button id="zero" title="Imagem inteira (0)">Inteira</button></div>
<div id="c"><img id="i" alt="${escHtml(titulo)}" src="${escHtml(src)}"></div>
<div id="d">roda do mouse = zoom · arraste para mover · duplo clique = aproximar</div>
<script>
var c=document.getElementById('c'),i=document.getElementById('i'),v={k:1,x:0,y:0},b={k:1,x:0,y:0},a=null;
function ajusta(){var W=c.clientWidth,H=c.clientHeight,w=i.naturalWidth||W,h=i.naturalHeight||H,k=Math.min(W/w,(H-70)/h);b={k:k,x:(W-w*k)/2,y:44+(H-70-h*k)/2};v={k:b.k,x:b.x,y:b.y};pinta();}
function pinta(){i.style.transform='translate('+v.x+'px,'+v.y+'px) scale('+v.k+')';}
function zoom(f,px,py){mexeu=true;var W=c.clientWidth,H=c.clientHeight;if(px==null){px=W/2;py=H/2;}var k=Math.max(b.k,Math.min(b.k*${K_MAX},v.k*f));v.x=px-(px-v.x)*(k/v.k);v.y=py-(py-v.y)*(k/v.k);v.k=k;if(k===b.k){v.x=b.x;v.y=b.y;}pinta();}
var mexeu=false;function ajusta0(){if(!mexeu)ajusta();}i.onload=ajusta0;if(i.complete)requestAnimationFrame(ajusta0);setTimeout(ajusta0,150);setTimeout(ajusta0,600);window.addEventListener('resize',ajusta);
c.addEventListener('wheel',function(e){e.preventDefault();var r=c.getBoundingClientRect();zoom(e.deltaY<0?1.2:1/1.2,e.clientX-r.left,e.clientY-r.top);},{passive:false});
c.addEventListener('dblclick',function(e){var r=c.getBoundingClientRect();zoom(2,e.clientX-r.left,e.clientY-r.top);});
c.addEventListener('pointerdown',function(e){mexeu=true;a={x:e.clientX,y:e.clientY,vx:v.x,vy:v.y};c.classList.add('arr');c.setPointerCapture(e.pointerId);});
c.addEventListener('pointermove',function(e){if(!a)return;v.x=a.vx+e.clientX-a.x;v.y=a.vy+e.clientY-a.y;pinta();});
c.addEventListener('pointerup',function(){a=null;c.classList.remove('arr');});
document.getElementById('mais').onclick=function(){zoom(1.4);};document.getElementById('menos').onclick=function(){zoom(1/1.4);};document.getElementById('zero').onclick=ajusta;
document.addEventListener('keydown',function(e){if(e.key==='+'||e.key==='=')zoom(1.4);else if(e.key==='-')zoom(1/1.4);else if(e.key==='0')ajusta();});
</script></body></html>`;
}

/** Abre a imagem numa janela separada. Devolve false se o navegador bloqueou a janela. */
function abrirJanela(src: string, titulo: string): boolean {
  const w = Math.min(1400, Math.round(window.screen.availWidth * 0.8));
  const h = Math.min(1000, Math.round(window.screen.availHeight * 0.85));
  const jan = window.open("", `cemaden-imagem-${Date.now()}-${contadorJanela++}`, `popup=yes,width=${w},height=${h}`);
  if (!jan) return false;
  jan.document.open();
  jan.document.write(htmlJanela(absoluto(src), titulo));
  jan.document.close();
  return true;
}

const celular = () => typeof window !== "undefined" && (window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768);

/** Zoom e arrasto de uma imagem dentro do próprio quadro. `livre` = a roda do mouse amplia sem precisar do Ctrl (tela cheia). */
function useZoom(livre: boolean) {
  const caixa = useRef<HTMLDivElement | null>(null);
  const [vista, setVista] = useState<Vista>(INICIO);
  const vistaRef = useRef(vista);
  useEffect(() => {
    vistaRef.current = vista;
  }, [vista]);
  const ponteiros = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef<{ x: number; y: number; vx: number; vy: number; dist: number; k: number; cx: number; cy: number } | null>(null);

  const limitar = (v: Vista): Vista => {
    const el = caixa.current;
    if (!el || v.k <= 1) return INICIO;
    const W = el.clientWidth, H = el.clientHeight;
    return { k: v.k, x: Math.min(0, Math.max(W - W * v.k, v.x)), y: Math.min(0, Math.max(H - H * v.k, v.y)) };
  };
  const zoomEm = (f: number, px?: number, py?: number) =>
    setVista((v) => {
      const el = caixa.current;
      if (!el) return v;
      const cx = px ?? el.clientWidth / 2, cy = py ?? el.clientHeight / 2;
      const k = Math.max(1, Math.min(K_MAX, v.k * f));
      return limitar({ k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) });
    });

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const roda = (e: WheelEvent) => {
      if (!livre && !e.ctrlKey && vistaRef.current.k <= 1) return; // sem Ctrl e sem zoom: a roda rola a página
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomEm(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => el.removeEventListener("wheel", roda);
  });

  const pos = (e: React.PointerEvent) => {
    const r = caixa.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      ponteiros.current.set(e.pointerId, pos(e));
      const pts = [...ponteiros.current.values()];
      const v = vistaRef.current;
      if (pts.length === 2) {
        gesto.current = { x: 0, y: 0, vx: v.x, vy: v.y, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), k: v.k, cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
      } else if (v.k > 1) {
        gesto.current = { ...pts[0], vx: v.x, vy: v.y, dist: 0, k: v.k, cx: 0, cy: 0 };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!ponteiros.current.has(e.pointerId)) return;
      ponteiros.current.set(e.pointerId, pos(e));
      const g = gesto.current;
      if (!g) return;
      const pts = [...ponteiros.current.values()];
      if (pts.length >= 2 && g.dist > 0) {
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const k = Math.max(1, Math.min(K_MAX, (g.k * d) / g.dist));
        setVista(limitar({ k, x: g.cx - (g.cx - g.vx) * (k / g.k), y: g.cy - (g.cy - g.vy) * (k / g.k) }));
      } else if (pts.length === 1 && g.dist === 0) {
        setVista(limitar({ k: vistaRef.current.k, x: g.vx + pts[0].x - g.x, y: g.vy + pts[0].y - g.y }));
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      ponteiros.current.delete(e.pointerId);
      gesto.current = null;
    },
    onPointerCancel: (e: React.PointerEvent) => {
      ponteiros.current.delete(e.pointerId);
      gesto.current = null;
    },
    onDoubleClick: (e: React.MouseEvent) => {
      const r = caixa.current!.getBoundingClientRect();
      zoomEm(vistaRef.current.k >= K_MAX / 2 ? 1 / K_MAX : 2, e.clientX - r.left, e.clientY - r.top);
    },
  };
  return { caixa, vista, zoomEm, reiniciar: () => setVista(INICIO), handlers };
}

const botao = "flex h-7 min-w-7 items-center justify-center rounded bg-black/55 px-1.5 text-[11px] font-semibold text-white hover:bg-black/75";

export default function ImagemZoom({
  src,
  alt,
  className = "relative mx-auto w-full",
  imgClassName = "block h-auto w-full",
  onError,
  semAmpliar = false,
  livre = false,
}: {
  src: string;
  alt: string;
  /** Classes do quadro (tamanho/posição). O quadro corta o que passa dele ao ampliar. */
  className?: string;
  /** Classes da imagem (ex.: "h-full w-full object-contain" para ocupar o quadro todo). */
  imgClassName?: string;
  onError?: React.ReactEventHandler<HTMLImageElement>;
  semAmpliar?: boolean;
  livre?: boolean;
}) {
  const { caixa, vista, zoomEm, reiniciar, handlers } = useZoom(livre);
  const [sobre, setSobre] = useState(false); // fallback: ampliada por cima da tela (celular ou janela bloqueada)
  const [srcAnterior, setSrcAnterior] = useState(src);
  if (src !== srcAnterior) {
    setSrcAnterior(src);
    reiniciar();
  }
  const ampliar = () => {
    if (!celular() && abrirJanela(src, alt)) return;
    setSobre(true);
  };
  const ampliado = vista.k > 1;
  return (
    <>
      <div
        ref={caixa}
        className={`${className} overflow-hidden select-none`}
        style={{ touchAction: ampliado ? "none" : "pan-y", cursor: ampliado ? "grab" : undefined }}
        {...handlers}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          onError={onError}
          className={imgClassName}
          style={{ transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.k})`, transformOrigin: "0 0" }}
        />
        <div className="absolute right-1.5 top-1.5 z-10 flex gap-1" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <button type="button" className={botao} onClick={() => zoomEm(1.5)} aria-label="Aproximar a imagem" title="Aproximar (também: duplo clique ou Ctrl + roda do mouse)">
            <Plus size={14} />
          </button>
          <button type="button" className={botao} onClick={() => zoomEm(1 / 1.5)} aria-label="Afastar a imagem" title="Afastar" disabled={!ampliado} style={{ opacity: ampliado ? 1 : 0.4 }}>
            <Minus size={14} />
          </button>
          {/* sempre presente (desabilitado sem zoom) para os botões não mudarem de lugar entre um clique e outro */}
          <button type="button" className={`${botao} disabled:opacity-40`} onClick={reiniciar} aria-label="Imagem inteira" title="Voltar à imagem inteira" disabled={!ampliado}>
            <RotateCcw size={13} />
          </button>
          {!semAmpliar && (
            <button type="button" className={`${botao} gap-1`} onClick={ampliar} aria-label="Ampliar a imagem" title="Ampliar: no computador abre numa janela separada (pode ir para outro monitor; dá para abrir várias)">
              <Maximize2 size={13} /> Ampliar
            </button>
          )}
        </div>
      </div>
      {sobre &&
        createPortal(
          <div className="fixed inset-0 z-[3000] flex flex-col bg-black/90" role="dialog" aria-label={alt}>
            <div className="flex shrink-0 items-center gap-2 px-3 py-2 text-xs text-gray-200">
              <span className="min-w-0 flex-1 truncate">{alt}</span>
              <button type="button" className="flex items-center gap-1 rounded bg-white/90 px-3 py-1.5 text-sm font-semibold text-gray-800" onClick={() => setSobre(false)}>
                <X size={14} /> Fechar
              </button>
            </div>
            <div className="relative min-h-0 flex-1">
              <ImagemZoom src={src} alt={alt} className="relative h-full w-full" imgClassName="h-full w-full object-contain" semAmpliar livre />
            </div>
            <p className="shrink-0 px-3 pb-2 text-center text-[11px] text-gray-400">pinça ou duplo toque para aproximar · arraste para mover</p>
          </div>,
          document.body,
        )}
    </>
  );
}
