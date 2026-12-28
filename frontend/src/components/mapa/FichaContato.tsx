"use client";

import { useEffect, useState } from "react";

import { SecaoFicha } from "@/components/mapa/GraficosFicha";
import { conferencia, CONFERENCIA, fetchFichaMunicipio, fetchFichaRedec, FichaMunicipio, FichaRedec, MunicipioContato, RedecContato } from "@/lib/contatos";
import { fmtDataHora } from "@/lib/nivelMonitoramento";

const LINK = "text-blue-700 hover:underline";

function Linha({ rotulo, itens }: { rotulo: string; itens: React.ReactNode[] }) {
  const cheios = itens.filter(Boolean);
  if (!cheios.length) return null;
  return (
    <div className="grid grid-cols-[88px_1fr] gap-2 border-b border-gray-100 py-1.5 text-sm last:border-0">
      <span className="text-xs font-semibold leading-5 text-gray-500">{rotulo}</span>
      <div className="min-w-0 space-y-1 break-words text-gray-900">{cheios.map((c, i) => <div key={i}>{c}</div>)}</div>
    </div>
  );
}
/** Só vira ligação o que é um número só; "Ramais 1, 2 e 3" fica em texto. */
const telefones = (l: string[] = []) =>
  l.map((t) => {
    const numero = t.match(/^\(?\d{2}\)?\s*\d{4,5}-?\d{4}|^\d{4,5}-?\d{4}/)?.[0].replace(/\D/g, "");
    return numero ? <a key={t} href={`tel:${numero}`} className={LINK}>{t}</a> : t;
  });
const emails = (l: string[] = []) => l.map((e) => <a key={e} href={`mailto:${e}`} className={LINK}>{e}</a>);

/** Conteúdo da ficha de um município. Os contatos são pedidos ao servidor ao abrir e somem da memória ao fechar. */
export default function FichaContato({ municipio, redec, prazoDias }: { municipio: MunicipioContato; redec: RedecContato; prazoDias: number }) {
  const [ficha, setFicha] = useState<{ m: FichaMunicipio; r: FichaRedec } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    Promise.all([fetchFichaMunicipio(municipio.id), fetchFichaRedec(redec.redec)]).then(
      ([m, r]) => vivo && setFicha({ m, r }),
      (e) => vivo && setErro(e instanceof Error ? e.message : "Falha na requisição."),
    );
    return () => { vivo = false; };
  }, [municipio.id, redec.redec]);

  const p = ficha?.m.contato.prefeito;
  const gestores = ficha?.m.contato.gestores ?? [];
  const c = ficha?.r.contato;
  const estado = conferencia(municipio, prazoDias);
  return (
    <div>
      <SecaoFicha titulo="Envio de alertas">
        <Linha rotulo="SMS (Idap)" itens={[municipio.autonomo_sms ? "Autônomo: o município envia" : "Não autônomo"]} />
        <Linha rotulo="Cell Broadcast" itens={[municipio.autonomo_dca ? "Autônomo: o município envia" : "Não autônomo"]} />
      </SecaoFicha>
      {erro ? <p role="alert" className="rounded bg-red-50 p-2 text-xs text-red-700">{erro}</p> : !ficha ? <p className="text-sm text-gray-500">Carregando contatos…</p> : (
        <>
          {gestores.map((g, i) => (
            <SecaoFicha key={i} titulo={`Gestor de Defesa Civil${gestores.length > 1 ? ` (${i + 1})` : ""}`}>
              <Linha rotulo="Nome" itens={[g.nome && <strong key="n">{g.nome}</strong>]} />
              <Linha rotulo="Cargo" itens={[g.cargo]} />
              <Linha rotulo="Telefones" itens={telefones(g.telefones)} />
              <Linha rotulo="E-mail" itens={emails(g.emails)} />
              <Linha rotulo="Endereço" itens={[g.endereco]} />
            </SecaoFicha>
          ))}
          <SecaoFicha titulo="Prefeitura">
            <Linha rotulo="Prefeito(a)" itens={[p?.nome && <strong key="n">{p.nome}</strong>]} />
            <Linha rotulo="Telefones" itens={telefones(p?.telefones)} />
            <Linha rotulo="E-mail" itens={emails(p?.emails)} />
            <Linha rotulo="Chefe de gabinete" itens={[p?.gabinete]} />
            <Linha rotulo="Telefones do gabinete" itens={telefones(p?.telefones_gabinete)} />
            <Linha rotulo="Endereço" itens={[p?.endereco]} />
            {!Object.values(p ?? {}).some((v) => v.length) && <p className="text-xs text-gray-500">Sem dados da prefeitura.</p>}
          </SecaoFicha>
          <SecaoFicha titulo={`REDEC ${redec.redec} · ${redec.nome}`}>
            <Linha rotulo="Coordenador" itens={[c?.nome && <span key="n"><strong>{c.nome}</strong>{c.posto && ` (${c.posto})`}</span>]} />
            <Linha rotulo="Telefones" itens={telefones(c?.telefones)} />
            <Linha rotulo="E-mail" itens={emails(c?.emails)} />
            <Linha rotulo="Sede" itens={[redec.sede]} />
          </SecaoFicha>
        </>
      )}
      <p className="text-[11px] text-gray-500">
        <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CONFERENCIA[estado].cor }} />
        {municipio.conferido_em ? `Conferido em ${fmtDataHora(municipio.conferido_em)} por ${municipio.conferido_por}.` : "Contatos ainda não conferidos no painel."}
        {estado === "vencido" && ` Passou do prazo de ${prazoDias} dias.`} Uso interno: não divulgar.
      </p>
    </div>
  );
}
