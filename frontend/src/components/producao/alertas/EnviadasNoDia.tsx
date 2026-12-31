"use client";

import { useEffect, useState } from "react";

import { Copiar } from "@/components/producao/alertas/comum";
import { consultar, mensagemErro, QUADRO, quando, ResumoAlerta, SIMPLES } from "@/lib/alertasIdap";

/** O que o CEMADEN-RJ enviou no dia escolhido, com o texto pronto para copiar. */
export default function EnviadasNoDia({ dia, onAbrir }: { dia: string; onAbrir: (id: number) => void }) {
  const [itens, setItens] = useState<ResumoAlerta[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    consultar({ de: dia, ate: dia, orgao: "estado", municipio: "", canal: "", categoria: "", q: "" }, { planilha: "1" })
      .then((r) => { if (vivo) { setItens(r.itens); setErro(null); } })
      .catch((e) => vivo && setErro(mensagemErro(e)));
    return () => { vivo = false; };
  }, [dia]);
  return (
    <section className="space-y-2" aria-label="Enviadas no dia">
      <h2 className="text-sm font-bold">Enviadas neste dia{itens ? ` (${itens.length})` : ""}</h2>
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      {!itens && !erro && <p className="text-gray-500">Carregando…</p>}
      {itens && !itens.length && <p className="rounded-lg border border-dashed border-gray-300 bg-white p-3 text-gray-600">Nenhuma mensagem registrada neste dia.</p>}
      {itens?.map((a) => (
        <div key={a.id} className={QUADRO}>
          <div className="flex flex-wrap items-center gap-2">
            <b>{a.categoria || "Sem categoria"}</b>{a.nivel && <span className="text-gray-600">NM {a.nivel}</span>}{a.simulado && <span className="text-violet-800">Simulado</span>}<span className="text-gray-600">{a.canais.join(" + ")}</span><span className="text-gray-500">{quando(a.enviado_em)}</span>
            <span className="ml-auto flex gap-1.5">{a.texto_sms && <Copiar texto={a.texto_sms} />}<button type="button" onClick={() => onAbrir(a.id)} className={SIMPLES}>Abrir</button></span>
          </div>
          <p className="text-gray-700">{a.para_quem}{a.area && ` · ${a.area}`}</p>
          <p>{a.texto_sms || <span className="text-gray-500">Sem texto registrado.</span>}</p>
          {a.texto_tv && <p className="text-gray-600"><span className="text-gray-500">TV:</span> {a.texto_tv}</p>}
        </div>
      ))}
    </section>
  );
}
