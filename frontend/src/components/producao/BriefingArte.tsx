"use client";
/* eslint-disable @next/next/no-img-element -- html-to-image precisa de <img> simples */

import { ArrowDown, ArrowUp, CloudRain, Droplets, LucideIcon, Moon, Sun, Thermometer, Wind } from "lucide-react";
import { CSSProperties, ReactNode, useMemo } from "react";

import Folhas, { Folha } from "@/components/producao/Folhas";
import MapaRiscoBriefing, { useDesenhoRj } from "@/components/producao/MapaRiscoBriefing";
import { BriefingResposta, diaDoBriefing, faixaHoras, mesMaiusculo, Parte, Periodo, SECOES } from "@/lib/briefing";

/** Artes do briefing, 1080×1350 (4:5), no desenho que a equipe usa às 18 h: capa, cenário atual, cenário futuro, uma folha por aviso, risco (com o
 * mapa) ou previsão das áreas e o encerramento. A da manhã segue o mesmo desenho, com sol e horário trocados. */
const LARGURA = 1080;
const ALTURA = 1350;
const LARANJA = "#ff5a00";
const CLARO = "#4fb3f0";
const AZUL = "#0a2a68";
const VERMELHO = "#e02020";

const Faixa = ({ style }: { style: CSSProperties }) => <div style={{ position: "absolute", width: 620, transform: "rotate(-45deg)", ...style }} />;

function Moldura({ data, periodo, numero, children }: { data: string; periodo: Periodo; numero: string; children: ReactNode }) {
  const dia = diaDoBriefing(data, periodo);
  const Astro = periodo === "noite" ? Moon : Sun;
  return (
    <div style={{ position: "relative", width: LARGURA, height: ALTURA, overflow: "hidden", fontFamily: "Arial, Helvetica, sans-serif", color: "#fff", background: "linear-gradient(160deg,#0c4fa6 0%,#0a3a8a 45%,#0a1f5e 100%)" }}>
      <Faixa style={{ left: -330, top: 20, height: 62, background: LARANJA }} />
      <Faixa style={{ left: -290, top: 92, height: 24, background: CLARO }} />
      <Faixa style={{ right: -330, bottom: 40, height: 62, background: LARANJA }} />
      <Faixa style={{ right: -290, bottom: 112, height: 24, background: CLARO }} />
      <div style={{ position: "absolute", left: 190, right: 0, top: 70, height: 130, background: LARANJA, borderRadius: "65px 0 0 65px", display: "flex", alignItems: "center", gap: 28, paddingLeft: 40 }}>
        <Astro size={84} color="#fff" fill="#fff" strokeWidth={1.6} />
        <span style={{ fontSize: 58, fontWeight: 800, letterSpacing: 2, whiteSpace: "nowrap" }}>PREVISÃO DO TEMPO</span>
      </div>
      <div style={{ position: "absolute", left: 24, top: 1010, width: 720, transformOrigin: "0 0", transform: "rotate(-90deg)", fontSize: 40, fontWeight: 700, letterSpacing: 6, textAlign: "center", whiteSpace: "nowrap" }}>SEDEC-RJ&nbsp;&nbsp;CEMADEN-RJ</div>
      <div style={{ position: "absolute", left: 120, top: 250, width: 900, height: 780 }}>{children}</div>
      <div style={{ position: "absolute", left: 60, bottom: 50, width: 250, borderRadius: 22, overflow: "hidden", background: "#fff", color: AZUL, textAlign: "center" }}>
        <div style={{ background: LARANJA, color: "#fff", fontSize: 26, fontWeight: 700, lineHeight: "40px" }}>{dia.slice(0, 4)}</div>
        <div style={{ fontSize: 28, fontWeight: 700, lineHeight: "38px", marginTop: 4 }}>{mesMaiusculo(dia)}</div>
        <div style={{ fontSize: 84, fontWeight: 800, lineHeight: "80px" }}>{dia.slice(8)}</div>
        <div style={{ background: AZUL, color: "#fff", fontSize: 25, fontWeight: 700, lineHeight: "42px", marginTop: 6 }}>BOLETIM N°{numero.trim() || "___"}</div>
      </div>
      <img src="/logo-defesa-civil.png" alt="" style={{ position: "absolute", right: 60, bottom: 50, width: 210, height: 210 }} />
    </div>
  );
}

const Titulo = ({ children }: { children: ReactNode }) => <div style={{ textAlign: "center", fontSize: 56, fontWeight: 800, lineHeight: 1.1, marginBottom: 26 }}>{children}</div>;
const Texto = ({ children, compacto = false }: { children: string; compacto?: boolean }) => (
  <div style={{ flex: 1, minHeight: 0, background: "#fff", color: AZUL, borderRadius: 36, padding: compacto ? "14px 26px" : "28px 38px", boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
    <div data-ajuste="50,19" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", lineHeight: 1.25 }}>
      <div style={{ flexShrink: 0, whiteSpace: "pre-wrap", textAlign: children.length <= 320 ? "center" : "left" }}>{children}</div>
    </div>
  </div>
);

type Dado = { titulo: string; Icone: LucideIcon; valores: { texto: string; seta?: "sobe" | "desce" }[] };
function Cenario({ titulo, dados, texto }: { titulo: string; dados: Dado[]; texto: string }) {
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <Titulo>{titulo}</Titulo>
      <div style={{ display: "flex", gap: 20, marginBottom: 22 }}>
        {dados.map(({ titulo: t, Icone, valores }) => (
          <div key={t} style={{ flex: 1, minWidth: 0, height: 330, background: "#fff", color: AZUL, borderRadius: 32, textAlign: "center", padding: "20px 14px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center" }}>
            <Icone size={78} color={LARANJA} strokeWidth={1.8} />
            <div style={{ fontSize: 31, fontWeight: 800, margin: "8px 0 10px" }}>{t}</div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 6 }}>
              {valores.filter((v) => v.texto.trim()).map((v) => (
                <div key={v.texto} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, fontSize: v.texto.length > 45 ? 24 : v.texto.length > 22 ? 27 : 33, lineHeight: 1.15, fontWeight: 700 }}>
                  {v.seta === "sobe" && <ArrowUp size={40} color={VERMELHO} strokeWidth={3.2} style={{ flexShrink: 0 }} />}
                  {v.seta === "desce" && <ArrowDown size={40} color="#1a8fe3" strokeWidth={3.2} style={{ flexShrink: 0 }} />}
                  <span>{v.texto}</span>
                </div>
              ))}
              {!valores.some((v) => v.texto.trim()) && <span style={{ fontSize: 33 }}>—</span>}
            </div>
          </div>
        ))}
      </div>
      {texto.trim() ? <Texto>{texto.trim()}</Texto> : <div style={{ flex: 1 }} />}
    </div>
  );
}

const Centro = ({ children }: { children: ReactNode }) => <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>{children}</div>;

type Entrada = { resposta: BriefingResposta; numero: string; textos: Parte["conteudo"]; mapas: Parte["mapas"] };

export function folhasBriefing({ resposta, numero, textos, mapas }: Entrada): Folha[] {
  const { data, periodo, inicio, fim } = resposta;
  const c = resposta.panorama.conteudo;
  const noite = periodo === "noite";
  const folha = (nome: string, corpo: ReactNode): Folha => ({ nome, corpo: <Moldura data={data} periodo={periodo} numero={numero}>{corpo}</Moldura> });
  return [
    folha("capa", (
      <Centro>
        <div style={{ fontSize: 74, fontWeight: 800, lineHeight: 1.15 }}>DEFESA CIVIL ESTADUAL INFORMA:</div>
        <div style={{ marginTop: 60, background: LARANJA, borderRadius: 60, padding: "10px 60px", fontSize: 100, fontWeight: 800 }}>12h</div>
        <div style={{ marginTop: 26, fontSize: 60, fontWeight: 700 }}>{faixaHoras(inicio, fim)}</div>
      </Centro>
    )),
    folha("cenario-atual", (
      <Cenario titulo="Cenário Atual" texto={c.atual_texto} dados={[
        { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.atual_temperatura, seta: noite ? "sobe" : "desce" }] },
        { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.atual_ventos }] },
        { titulo: "Umidade", Icone: Droplets, valores: [{ texto: c.atual_umidade_max, seta: "sobe" }, { texto: c.atual_umidade_min, seta: "desce" }] },
      ]} />
    )),
    folha("cenario-futuro", (
      <Cenario titulo="Cenário Futuro" texto={c.futuro_texto} dados={[
        { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.futuro_temperatura, seta: noite ? "desce" : "sobe" }] },
        { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.futuro_ventos }] },
        { titulo: "Chuvas", Icone: CloudRain, valores: [{ texto: c.futuro_chuvas }] },
      ]} />
    )),
    ...SECOES.filter((x) => textos[x.campo]?.trim()).map((x) => folha(x.campo, (
      <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <Titulo>{x.titulo}</Titulo>
        {x.mapa && (
          <div style={{ flexShrink: 0, background: "#fff", color: AZUL, borderRadius: 36, padding: "14px 125px 10px", marginBottom: 14, fontSize: 19, fontWeight: 600 }}>
            <MapaRiscoBriefing mapa={mapas[x.campo] ?? {}} />
          </div>
        )}
        <Texto compacto={x.mapa}>{textos[x.campo]!.trim()}</Texto>
      </div>
    ))),
    folha("encerramento", (
      <Centro>
        <div style={{ fontSize: 52, lineHeight: 1.3 }}>Fiquem atentos aos informativos e alertas emitidos por nossas fontes oficiais.</div>
        <div style={{ marginTop: 70, fontSize: 42, fontWeight: 700 }}>SIGA NOSSO PERFIL</div>
        <div style={{ marginTop: 16, background: LARANJA, borderRadius: 50, padding: "14px 46px", fontSize: 50, fontWeight: 800 }}>@DEFESACIVIL_RJ</div>
      </Centro>
    )),
  ];
}

export default function BriefingArte({ resposta, numero, textos, mapas }: Entrada) {
  const pronto = useDesenhoRj(); // sem o contorno do estado a arte sairia com o mapa em branco
  const folhas = useMemo(() => folhasBriefing({ resposta, numero, textos, mapas }), [resposta, numero, textos, mapas]);
  if (!pronto) return <p className="text-xs text-gray-500">Carregando o mapa das artes…</p>;
  return <Folhas folhas={folhas} largura={LARGURA} altura={ALTURA} escala={0.24} prefixo={`briefing-${numero.trim() || "sem-numero"}-${diaDoBriefing(resposta.data, resposta.periodo)}`} />;
}
