"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

type PedidoInstalacao = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };
declare global {
  interface Window { __instalarPainel?: PedidoInstalacao | null }
}
type Aparelho = "iphone" | "android" | "computador";

const Android = () => <svg viewBox="0 0 24 24" className="h-6 w-6 text-[#3ddc84]" fill="currentColor" aria-hidden><path d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-.9997s.4483-.9993.9993-.9993c.5511 0 .9993.4483.9993.9993.0001.5511-.4482.9997-.9993.9997m-11.046 0c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4483.9993.9993 0 .5511-.4483.9997-.9993.9997m11.4045-6.02l1.9973-3.4592a.416.416 0 00-.1521-.5676.416.416 0 00-.5676.1521l-2.0223 3.503C15.5902 8.2439 13.8533 7.8508 12 7.8508s-3.5902.3931-5.1367 1.0989L4.841 5.4467a.4161.4161 0 00-.5677-.1521.4157.4157 0 00-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3435-4.1021-2.6892-7.5743-6.1185-9.4396" /></svg>;
const Apple = () => <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>;

function aparelhoAtual(): Aparelho {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iphone"; // iPad se apresenta como Mac
  return /Android/.test(ua) ? "android" : "computador";
}
/** Navegador embutido em outro aplicativo (Instagram, Facebook, webview): não instala nada. */
const dentroDeOutroApp = () => /; wv\)|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent);

const PASSOS_IPHONE = [
  <>Abra este endereço no <b>Safari</b>.</>,
  <>Toque em <b>Compartilhar</b> (quadrado com seta para cima). Se ele não aparecer, toque antes nos <b>três pontinhos</b> ao lado do endereço.</>,
  <>Role a lista e toque em <b>Adicionar à Tela de Início</b>. Se não estiver na lista, toque em <b>Ver mais</b>.</>,
  <>Se aparecer a opção <b>Abrir como App da Web</b>, deixe ligada. Toque em <b>Adicionar</b>.</>,
];
const PASSOS_ANDROID = [
  <>Abra este endereço no <b>Chrome</b>.</>,
  <>Toque nos <b>três pontinhos</b>, no canto de cima.</>,
  <>Toque em <b>Adicionar à tela inicial</b> ou <b>Instalar app</b> e confirme.</>,
];

/** Botão da tela de entrada (25/12/2026). No Android abre a instalação do navegador; no iPhone a Apple não deixa um site abri-la, então mostra os passos. */
export default function InstalarApp() {
  const [aparelho, setAparelho] = useState<Aparelho | null>(null); // null = ainda não sabemos ou já instalado: não mostra
  const [ajuda, setAjuda] = useState<Aparelho | null>(null);
  const [instalando, setInstalando] = useState(false);

  useEffect(() => {
    const instalado = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende do aparelho, que só existe no navegador
    if (!instalado) setAparelho(aparelhoAtual());
    const fim = () => { window.__instalarPainel = null; setInstalando(true); };
    window.addEventListener("appinstalled", fim);
    return () => window.removeEventListener("appinstalled", fim);
  }, []);

  if (!aparelho) return null;

  const clicar = async () => {
    const pedido = window.__instalarPainel;
    if (aparelho !== "android" || !pedido) return setAjuda(aparelho);
    window.__instalarPainel = null; // o navegador só aceita usar cada pedido uma vez
    try {
      if ((await pedido.prompt()).outcome === "accepted") setInstalando(true);
    } catch {
      setAjuda("android");
    }
  };
  const passos = (lista: React.ReactNode[]) => <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-700">{lista.map((p, i) => <li key={i}>{p}</li>)}</ol>;

  return (
    <div className="w-full max-w-sm text-center">
      <p className="mb-2 text-sm text-gray-300">Instale o painel em seu celular</p>
      {instalando ? (
        <p role="status" className="rounded-lg border border-gray-600 px-4 py-3 text-sm text-white">Instalação iniciada. Em instantes o ícone CEMADEN-RJ aparece no celular.</p>
      ) : (
        <button type="button" onClick={clicar} className="flex w-full items-center justify-center gap-3 rounded-lg border border-gray-500 bg-gray-800 py-3 text-sm font-semibold text-white hover:bg-gray-700">
          <Android /> <Apple /> Instalar aplicativo
        </button>
      )}
      {ajuda && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setAjuda(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-instalar" onClick={(e) => e.stopPropagation()} className="max-h-[85dvh] w-full max-w-md overflow-auto rounded-t-2xl bg-white p-5 text-left sm:rounded-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 id="titulo-instalar" className="text-base font-bold text-gray-900">{ajuda === "computador" ? "Instale pelo celular" : ajuda === "iphone" ? "Instalar no iPhone" : "Instalar no Android"}</h2>
              <button type="button" aria-label="Fechar" onClick={() => setAjuda(null)} className="-m-2 p-2 text-gray-500"><X size={20} /></button>
            </div>
            {ajuda === "computador" && <p className="mb-4 text-sm text-gray-700">Abra <b>{location.host}</b> no navegador do celular e toque neste mesmo botão. Se preferir, siga os passos:</p>}
            {ajuda === "iphone" && <p className="mb-3 text-sm text-gray-700">No iPhone, a Apple só permite instalar pelo próprio navegador. São poucos toques:</p>}
            {ajuda === "android" && (dentroDeOutroApp()
              ? <p className="mb-3 text-sm text-gray-700">Você abriu o painel dentro de outro aplicativo, que não permite instalar. <a className="font-semibold text-sedec-600 underline" href={`intent://${location.host}/#Intent;scheme=https;package=com.android.chrome;end`}>Abrir no Chrome</a></p>
              : <p className="mb-3 text-sm text-gray-700">Este navegador não abriu a instalação automática. Pode ser que o painel já esteja instalado: procure o ícone CEMADEN-RJ. Se não estiver:</p>)}
            {ajuda === "computador" ? (
              <div className="space-y-4">
                <div><p className="mb-1 text-sm font-semibold text-gray-900">Android</p>{passos(PASSOS_ANDROID)}</div>
                <div><p className="mb-1 text-sm font-semibold text-gray-900">iPhone</p>{passos(PASSOS_IPHONE)}</div>
              </div>
            ) : passos(ajuda === "iphone" ? PASSOS_IPHONE : PASSOS_ANDROID)}
          </div>
        </div>
      )}
    </div>
  );
}
