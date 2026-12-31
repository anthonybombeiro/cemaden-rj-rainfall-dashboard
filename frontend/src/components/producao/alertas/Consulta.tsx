"use client";

import { ExternalLink, FileSpreadsheet } from "lucide-react";
import { useEffect, useState } from "react";

import { CAMPO, consultar, ConsultaAlertas, Contagem, FiltroAlertas, linkIdap, mensagemErro, OpcoesAlerta, QUADRO, ResumoAlerta, SIMPLES } from "@/lib/alertasIdap";
import { exportarXlsx } from "@/lib/exportacao";

const hoje = () => new Date().toLocaleDateString("sv-SE");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const num = (n: number) => n.toLocaleString("pt-BR");
const nivelDe = (a: ResumoAlerta) => (a.nivel !== null ? `NM ${a.nivel}` : a.severidade);

/** Consulta por período, município, canal, categoria e órgão, com os totais. O histórico veio das planilhas de controle da Idap e do Cell Broadcast. */
export default function Consulta({ opcoes, onAbrir }: { opcoes: OpcoesAlerta; onAbrir: (id: number) => void }) {
  const [f, setF] = useState<FiltroAlertas>(() => ({ de: `${hoje().slice(0, 4)}-01-01`, ate: hoje(), municipio: "", canal: "", categoria: "", orgao: "estado", q: "" }));
  const [pagina, setPagina] = useState(1);
  const [r, setR] = useState<ConsultaAlertas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  useEffect(() => {
    let vivo = true;
    const t = window.setTimeout(() => {
      consultar(f, { pagina: String(pagina) }).then((x) => { if (vivo) { setR(x); setErro(null); } }).catch((e) => vivo && setErro(mensagemErro(e)));
    }, 300);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [f, pagina]);
  const mudar = (d: Partial<FiltroAlertas>) => { setF({ ...f, ...d }); setPagina(1); };
  const planilha = async () => {
    setBaixando(true);
    try {
      const x = await consultar(f, { planilha: "1" });
      const t = (nome: string, c: Contagem[]) => ({ nome, linhas: [[nome, "Alertas"], ...c.map((i) => [i.nome, i.total])], larguras: [30, 10] });
      await exportarXlsx(`alertas-${x.de}-a-${x.ate}.xlsx`, [
        {
          nome: "Alertas", larguras: [16, 10, 22, 10, 14, 22, 34, 24, 60, 40, 22, 24],
          linhas: [["Data e hora", "ID Idap", "Categoria", "Nível", "Severidade", "Canais", "Municípios", "Área", "Mensagem SMS/Cell Broadcast", "Mensagem TV", "Órgão", "Origem"],
            ...x.itens.map((a) => [a.enviado_em ? new Date(a.enviado_em).toLocaleString("pt-BR") : "", a.id_idap, a.categoria, a.nivel ?? "", a.severidade, a.canais.join(" + "), a.municipios.join(", "), a.area, a.texto_sms, a.texto_tv, a.orgao, a.origem_rotulo])],
        },
        t("Por mês", x.totais.meses), t("Por categoria", x.totais.categorias), t("Por município", x.totais.municipios), t("Por canal", x.totais.canais),
      ]);
      setErro(x.cortado ? "A planilha tem os 5.000 alertas mais recentes. Diminua o período para baixar os demais." : null);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setBaixando(false);
    }
  };
  return (
    <div className="mx-auto max-w-6xl space-y-3 text-xs">
      <section className={QUADRO}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <label>De<input type="date" value={f.de} max={f.ate} onChange={(e) => e.target.value && mudar({ de: e.target.value })} className={CAMPO} /></label>
          <label>Até<input type="date" value={f.ate} min={f.de} onChange={(e) => e.target.value && mudar({ ate: e.target.value })} className={CAMPO} /></label>
          <label>Enviado por<select value={f.orgao} onChange={(e) => mudar({ orgao: e.target.value })} className={CAMPO}><option value="estado">CEMADEN-RJ</option><option value="municipios">Municípios</option><option value="todos">Todos</option></select></label>
          <label>Município<select value={f.municipio} onChange={(e) => mudar({ municipio: e.target.value })} className={CAMPO}><option value="">Todos</option>{opcoes.municipios.map((m) => <option key={m.nome}>{m.nome}</option>)}</select></label>
          <label>Canal<select value={f.canal} onChange={(e) => mudar({ canal: e.target.value })} className={CAMPO}><option value="">Todos</option><option value="sms">SMS</option><option value="dca">Cell Broadcast</option><option value="tv">TV</option></select></label>
          <label>Categoria<select value={f.categoria} onChange={(e) => mudar({ categoria: e.target.value })} className={CAMPO}><option value="">Todas</option>{opcoes.categorias.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Texto ou número<input value={f.q} onChange={(e) => mudar({ q: e.target.value })} className={CAMPO} /></label>
        </div>
      </section>
      {erro && <p role="alert" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">{erro}</p>}
      {r && (
        <>
          <section className={QUADRO}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm"><b className="text-lg tabular-nums">{num(r.contam)}</b> {r.contam === 1 ? "alerta enviado" : "alertas enviados"} no período</p>
              <button type="button" disabled={baixando || !r.total} onClick={() => void planilha()} className={SIMPLES}><FileSpreadsheet size={13} /> {baixando ? "Gerando…" : "Baixar planilha"}</button>
            </div>
            {r.fora > 0 && <p className="text-gray-600">Fora da conta: {num(r.fora)} {r.fora === 1 ? "registro" : "registros"} de simulado ou que só existem no grupo do Telegram.</p>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Totais titulo="Por mês" itens={r.totais.meses.slice(-12).map((m) => ({ nome: `${MESES[Number(m.nome.slice(5)) - 1]}/${m.nome.slice(2, 4)}`, total: m.total }))} />
              <Totais titulo="Por categoria" itens={r.totais.categorias.slice(0, 8)} />
              <Totais titulo="Por município" itens={r.totais.municipios.slice(0, 8)} />
              <div className="space-y-4"><Totais titulo="Por canal" itens={r.totais.canais} /><Totais titulo="Por nível ou severidade" itens={r.totais.niveis.slice(0, 6)} /></div>
            </div>
          </section>
          <ul className="space-y-1.5">
            {r.itens.map((a) => (
              <li key={a.id} className="rounded-lg border border-gray-200 bg-white p-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="tabular-nums">{a.enviado_em && new Date(a.enviado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</b><b>{a.categoria}</b><span>{nivelDe(a)}</span><span className="text-gray-600">{a.canais.join(" + ")}</span>
                  {a.id_idap && <a href={linkIdap(a.id_idap)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 underline"><ExternalLink size={11} /> {a.id_idap}</a>}
                  {a.simulado && <span className="rounded bg-violet-100 px-1.5 text-violet-900">Simulado</span>}
                  {a.origem === "painel" ? <button type="button" onClick={() => onAbrir(a.id)} className="ml-auto text-blue-700 underline">Abrir</button> : <span className="ml-auto text-[11px] text-gray-500">{a.origem_rotulo}</span>}
                </div>
                <p className="line-clamp-2 text-gray-700">{a.para_quem || "Município não informado"}{a.area && ` · ${a.area}`}{a.orgao !== "CEMADEN-RJ" && ` · ${a.orgao}`}</p>
                {a.texto_sms && <p className="text-gray-500">{a.texto_sms}</p>}
              </li>
            ))}
          </ul>
          {!r.total && <p className="p-4 text-center text-gray-600">Nenhum alerta com estes filtros.</p>}
          {r.paginas > 1 && <div className="flex items-center justify-center gap-3"><button type="button" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} className={SIMPLES}>Anterior</button>Página {num(r.pagina)} de {num(r.paginas)}<button type="button" disabled={pagina >= r.paginas} onClick={() => setPagina(pagina + 1)} className={SIMPLES}>Próxima</button></div>}
          <p className="text-gray-500">O histórico vem das planilhas de controle da equipe, com os textos encontrados no grupo do Telegram. Rascunhos e excluídos da Idap não entram. Os alertas antigos sem nível mostram a severidade marcada na Idap.</p>
        </>
      )}
    </div>
  );
}

function Totais({ titulo, itens }: { titulo: string; itens: Contagem[] }) {
  const maior = Math.max(1, ...itens.map((i) => i.total));
  return (
    <div className="min-w-0"><h3 className="mb-1 font-bold">{titulo}</h3>
      <ul className="space-y-0.5">{itens.map((i) => <li key={i.nome} className="relative flex justify-between gap-2 px-1.5 py-0.5"><span aria-hidden className="absolute inset-y-0 left-0 rounded bg-blue-100" style={{ width: `${(100 * i.total) / maior}%` }} /><span className="relative truncate" title={i.nome}>{i.nome}</span><b className="relative tabular-nums">{num(i.total)}</b></li>)}</ul>
    </div>
  );
}
