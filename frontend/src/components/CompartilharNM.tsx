"use client";

import { useMemo, useState } from "react";

import Etiqueta from "@/components/monitoramento/Etiqueta";
import MapaNiveis from "@/components/monitoramento/MapaNiveis";
import ShareModal from "@/components/ShareModal";
import { corTextoSobre, ESCALA_NM, fmtDataHora, NiveisResposta, NIVEIS_NM } from "@/lib/nivelMonitoramento";
import { ALTURA_POR_PROPORCAO, Proporcao, ShareData } from "@/lib/shareExport";

// Compartilhar o Nível de Monitoramento (29/11/2026): duas imagens no cartão padrão — (1) cards de contagem + mapa e (2) tabela das regionais +
// municípios em NM 2 ou acima. A segunda se adapta ao número de municípios (linhas mais baixas e, se preciso, 2 ou 3 colunas de tabela).

const lista = (nomes: string[]) => (nomes.length <= 1 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`);

export default function CompartilharNM({ dados, onClose }: { dados: NiveisResposta; onClose: () => void }) {
  const [parte, setParte] = useState<1 | 2>(1);
  const [minNome, setMinNome] = useState(3); // nomes no mapa da imagem 1 (22/12/2026): NM 3+, NM 4+ ou nenhum (99)
  const semSelecao = useMemo(() => new Set<string>(), []);

  const regioes = useMemo(() => {
    const m = new Map<string, { regiao: string; max: number; contagem: number[] }>();
    for (const n of dados.niveis) {
      const r = m.get(n.regiao) ?? { regiao: n.regiao, max: 0, contagem: [0, 0, 0, 0, 0, 0] };
      r.max = Math.max(r.max, n.nivel);
      r.contagem[n.nivel] += 1;
      m.set(n.regiao, r);
    }
    return [...m.values()].sort((a, b) => b.max - a.max || a.regiao.localeCompare(b.regiao));
  }, [dados]);
  const ativos = useMemo(() => dados.niveis.filter((n) => n.nivel >= 2).sort((a, b) => b.nivel - a.nivel || a.regiao.localeCompare(b.regiao) || a.municipio.localeCompare(b.municipio)), [dados]);

  const atualizado = fmtDataHora(dados.gerado_em);
  const quando = (n: (typeof ativos)[number]) => (n.vencida ? "Vencida" : n.vigencia_ate ? `até ${fmtDataHora(n.vigencia_ate)}` : "—");

  const texto = useMemo(() => {
    const L = [`*Nível de Monitoramento — PLANCON 2026/2027*`, `Atualizado em ${atualizado}`, ""];
    for (const n of [...NIVEIS_NM].reverse()) {
      const qtd = dados.resumo[String(n)] ?? 0;
      if (n >= 2 && qtd) L.push(`*${ESCALA_NM[n].sigla} · ${ESCALA_NM[n].nome} (${qtd}):* ${lista(ativos.filter((a) => a.nivel === n).map((a) => a.municipio))}`);
      else if (qtd) L.push(`${ESCALA_NM[n].sigla} · ${ESCALA_NM[n].nome}: ${qtd} município(s)`);
    }
    return L.join("\n");
  }, [dados, ativos, atualizado]);

  const corpo1 = (p: Proporcao) => {
    const mapaH = ALTURA_POR_PROPORCAO[p] - 150 - 64 - 34;
    return (
      <div className="flex h-full flex-col gap-2">
        <div className="grid shrink-0 grid-cols-6 gap-1.5">
          {NIVEIS_NM.map((n) => (
            <div key={n} className="rounded-md px-2 py-1" style={{ background: ESCALA_NM[n].cor, color: corTextoSobre(ESCALA_NM[n].cor) }}>
              <span className="block text-[10px] font-semibold leading-tight">{ESCALA_NM[n].sigla} · {ESCALA_NM[n].nome}</span>
              <span className="text-[22px] font-extrabold leading-tight">{dados.resumo[String(n)] ?? 0}</span>
            </div>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <MapaNiveis niveis={dados.niveis} selecionados={semSelecao} semControles escalaRotulo={1.5} rotuloMin={minNome} altura={`${mapaH}px`} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10px] text-gray-600">
          {NIVEIS_NM.map((n) => <span key={n} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/20" style={{ background: ESCALA_NM[n].cor }} />{ESCALA_NM[n].sigla} {ESCALA_NM[n].nome}</span>)}
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm border border-black/30" style={{ background: "repeating-linear-gradient(45deg,#fff 0 2px,#111827 2px 3px)" }} />vigência vencida (revisar)</span>
        </div>
      </div>
    );
  };

  const corpo2 = (p: Proporcao) => {
    const area = ALTURA_POR_PROPORCAO[p] - 150;
    const rhReg = 18;
    const alturaReg = (regioes.length + 1) * rhReg + 4;
    const restante = area - alturaReg - 26;
    const capacidade = Math.max(8, Math.floor(restante / 16));
    const blocos = Math.min(3, Math.max(1, Math.ceil(ativos.length / capacidade)));
    const porBloco = Math.ceil(ativos.length / blocos);
    const rh = Math.max(12, Math.min(20, Math.floor(restante / Math.max(1, porBloco + 1))));
    const fonte = Math.max(8.5, Math.min(11.5, rh * 0.58));
    const fatias = Array.from({ length: blocos }, (_, i) => ativos.slice(i * porBloco, (i + 1) * porBloco));
    const th = "border border-gray-300 bg-gray-100 px-1 text-left font-semibold text-gray-600";
    const td = "border border-gray-200 px-1 whitespace-nowrap overflow-hidden";
    return (
      <div className="flex h-full flex-col gap-1.5 overflow-hidden" style={{ fontSize: fonte }}>
        <table className="w-full shrink-0 border-collapse">
          <thead>
            <tr style={{ height: rhReg }}>
              <th className={th}>Regional (REDEC)</th>
              {NIVEIS_NM.map((n) => <th key={n} className={`${th} text-center`}>{ESCALA_NM[n].sigla}</th>)}
              <th className={th}>Maior nível</th>
            </tr>
          </thead>
          <tbody>
            {regioes.map((r) => (
              <tr key={r.regiao} style={{ height: rhReg }}>
                <td className={`${td} font-medium text-gray-700`}>{r.regiao}</td>
                {r.contagem.map((c, i) => <td key={i} className={`${td} text-center ${c ? "font-semibold text-gray-900" : "text-gray-300"}`}>{c}</td>)}
                <td className={`${td} text-center`}><Etiqueta n={r.max} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="shrink-0 font-bold text-gray-800" style={{ fontSize: fonte + 1.5 }}>Municípios em NM 2 ou acima ({ativos.length})</p>
        {ativos.length === 0 ? (
          <p className="rounded bg-gray-50 p-2 text-gray-500">Nenhum município acima do NM 1 neste momento.</p>
        ) : (
          <div className="grid min-h-0 flex-1 items-start gap-2 overflow-hidden" style={{ gridTemplateColumns: `repeat(${blocos}, minmax(0, 1fr))` }}>
            {fatias.map((fatia, bi) => (
              <table key={bi} className="w-full border-collapse" style={{ tableLayout: "fixed" }}>
                <colgroup>
                  {blocos === 1 ? (
                    <>
                      <col style={{ width: "30%" }} />
                      <col style={{ width: "26%" }} />
                      <col style={{ width: "12%" }} />
                      <col style={{ width: "32%" }} />
                    </>
                  ) : blocos === 2 ? (
                    <>
                      <col style={{ width: "50%" }} />
                      <col style={{ width: "16%" }} />
                      <col style={{ width: "34%" }} />
                    </>
                  ) : (
                    <>
                      <col style={{ width: "70%" }} />
                      <col style={{ width: "30%" }} />
                    </>
                  )}
                </colgroup>
                <thead>
                  <tr style={{ height: rh }}>
                    <th className={th}>Município</th>
                    {blocos === 1 && <th className={th}>Regional</th>}
                    <th className={th}>Nível</th>
                    {blocos <= 2 && <th className={th}>Vigência</th>}
                  </tr>
                </thead>
                <tbody>
                  {fatia.map((n) => (
                    <tr key={n.municipio} style={{ height: rh }}>
                      <td className={`${td} font-medium text-gray-800`}>{n.municipio}</td>
                      {blocos === 1 && <td className={`${td} text-gray-600`}>{n.regiao}</td>}
                      <td className={td}><Etiqueta n={n.nivel} /></td>
                      {blocos <= 2 && <td className={`${td} ${n.vencida ? "font-semibold text-red-600" : "text-gray-600"}`}>{quando(n)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}
      </div>
    );
  };

  const dadosShare: ShareData = {
    titulo: "CEMADEN-RJ - Nível de Monitoramento",
    dataHora: atualizado,
    cabecalho: ["Nível de Monitoramento — PLANCON 2026/2027", `Atualizado em ${atualizado}`],
    colunas: [],
    linhas: [],
    fonteTexto: "Fonte: CEMADEN-RJ - SEDEC · vale o nível mais alto entre meteorologia, hidrologia e geologia",
    telegram: { tipo: "nivel" },
    nomeArquivo: `cemaden-rj-nm-${parte === 1 ? "mapa" : "tabelas"}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
    proporcoes: parte === 1 ? ["1:1", "4:3"] : ["3:4", "1:1"],
    semRolagem: true,
    textoComImagem: true,
    corpoPor: parte === 1 ? corpo1 : corpo2,
    textoPronto: texto,
    topo: (
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Imagem">
        <span className="text-gray-500">Imagem:</span>
        {([[1, "1 — Mapa e cards"], [2, "2 — Tabelas (regionais e municípios)"]] as const).map(([v, rot]) => (
          <button key={v} type="button" onClick={() => setParte(v)} className={`rounded-full px-3 py-1 font-semibold ${parte === v ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{rot}</button>
        ))}
        {parte === 1 && (
          <>
            <span className="ml-2 text-gray-500">Nomes no mapa:</span>
            {([[3, "NM 3+"], [4, "NM 4+"], [99, "nenhum"]] as const).map(([v, rot]) => (
              <button key={v} type="button" onClick={() => setMinNome(v)} className={`rounded-full px-3 py-1 font-semibold ${minNome === v ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{rot}</button>
            ))}
          </>
        )}
        <span className="text-gray-400">Cada uma é baixada/copiada separadamente; o texto copiado é o mesmo.</span>
      </div>
    ),
  };

  return <ShareModal key={`${parte}-${minNome}`} data={dadosShare} onClose={onClose} />;
}
