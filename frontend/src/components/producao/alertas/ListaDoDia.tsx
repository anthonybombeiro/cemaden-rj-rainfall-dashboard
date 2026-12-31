"use client";

import { useEffect, useState } from "react";

import BarraDias from "@/components/producao/BarraDias";
import { Copiar } from "@/components/producao/alertas/comum";
import Historico from "@/components/producao/Historico";
import { fetchLista, hoje, mensagemErro, QUADRO } from "@/lib/alertasIdap";

/** Lista do dia do Defesa Civil Alerta, pronta para o grupo: total por nível, categoria e município. */
export default function ListaDoDia() {
  const [data, setData] = useState(hoje);
  const [historico, setHistorico] = useState(false);
  const irPara = (d: string | undefined) => { setHistorico(false); setLista(null); setData(d ?? hoje()); };
  const [lista, setLista] = useState<{ data: string; texto: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    fetchLista(data).then((x) => { if (vivo) { setLista(x); setErro(null); } }).catch((e) => vivo && setErro(mensagemErro(e)));
    return () => { vivo = false; };
  }, [data]);
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <BarraDias rotulo="Dia" dia={data} hoje={hoje()} onIr={irPara} historico={historico} onHistorico={setHistorico} />
      {historico && <Historico tipo="alertas_dca" dica="Dias com envio de Cell Broadcast do CEMADEN-RJ." onAbrir={(i) => irPara(i.ref.data)} />}
      {!historico && (
        <section className={QUADRO}>
          {lista && <div className="flex justify-end"><Copiar texto={lista.texto} /></div>}
          {erro && <p role="alert" className="text-red-700">{erro}</p>}
          {!lista && !erro && <p className="text-gray-500">Carregando…</p>}
          {lista && <pre className="whitespace-pre-wrap rounded bg-gray-50 p-3 font-sans text-sm">{lista.texto}</pre>}
          <p className="text-gray-500">Conta os envios de Cell Broadcast do CEMADEN-RJ registrados no painel, sem os simulados. Um alerta para vários municípios conta uma vez no total e aparece em cada município.</p>
        </section>
      )}
    </div>
  );
}
