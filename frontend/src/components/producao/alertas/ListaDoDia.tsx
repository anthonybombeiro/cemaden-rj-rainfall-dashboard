"use client";

import { useEffect, useState } from "react";

import { Copiar } from "@/components/producao/alertas/comum";
import { fetchLista, mensagemErro, QUADRO } from "@/lib/alertasIdap";

const hoje = () => new Date().toLocaleDateString("sv-SE");

/** Lista do dia do Defesa Civil Alerta, pronta para o grupo: total por nível, categoria e município. */
export default function ListaDoDia() {
  const [data, setData] = useState(hoje);
  const [lista, setLista] = useState<{ data: string; texto: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    fetchLista(data).then((x) => { if (vivo) { setLista(x); setErro(null); } }).catch((e) => vivo && setErro(mensagemErro(e)));
    return () => { vivo = false; };
  }, [data]);
  return (
    <section className={`${QUADRO} mx-auto max-w-2xl`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-semibold">Dia <input type="date" value={data} max={hoje()} onChange={(e) => e.target.value && setData(e.target.value)} className="rounded border border-gray-300 px-2 py-1 text-sm" /></label>
        {lista && <Copiar texto={lista.texto} />}
      </div>
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      {lista && <pre className="whitespace-pre-wrap rounded bg-gray-50 p-3 font-sans text-sm">{lista.texto}</pre>}
      <p className="text-gray-500">Conta os envios de Cell Broadcast do CEMADEN-RJ registrados no painel, sem os simulados. Um alerta para vários municípios conta uma vez no total e aparece em cada município.</p>
    </section>
  );
}
