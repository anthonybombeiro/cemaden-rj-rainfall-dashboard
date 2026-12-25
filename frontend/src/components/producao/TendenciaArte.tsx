"use client";
/* eslint-disable @next/next/no-img-element -- html-to-image precisa de <img> simples */

import { ArrowDown, ArrowUp } from "lucide-react";

import { COR, PERFIS } from "@/components/producao/ArteComum";
import Folhas from "@/components/producao/Folhas";
import IconeTempo from "@/components/producao/IconeTempo";
import { DiaTendencia, diaMes, diaSemana, intervaloDias } from "@/lib/briefing";

/** Arte da tendência, 1080×1920 (9:16), no desenho que a equipe usa: faixa laranja com título e logo, resumo do período e um cartão por dia. */
const LARGURA = 1080;
const ALTURA = 1920;
const LARANJA = "#ff5a00";
const AZUL = "#0a2a68";

function Grau({ valor, sobe }: { valor: number; sobe: boolean }) {
  const Seta = sobe ? ArrowUp : ArrowDown;
  return (
    <div style={{ display: "flex", alignItems: "center", fontSize: 40, fontWeight: 800, lineHeight: 1.1, whiteSpace: "nowrap" }}>
      <Seta size={40} color={sobe ? "#ff4a3d" : "#7fd0ff"} strokeWidth={3.4} /> {valor}°C
    </div>
  );
}

export function ArteTendencia({ numero, resumo, dias }: { numero: string; resumo: string; dias: DiaTendencia[] }) {
  return (
    <div style={{ width: LARGURA, height: ALTURA, overflow: "hidden", fontFamily: "Arial, Helvetica, sans-serif", color: "#fff", background: "#eaf3fb", display: "flex", flexDirection: "column" }}>
      <div style={{ height: 210, flexShrink: 0, background: LARANJA, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 44px" }}>
        <div style={{ fontSize: 62, fontWeight: 800, lineHeight: 1.1 }}>TENDÊNCIA<br />METEOROLÓGICA</div>
        <div style={{ background: AZUL, borderRadius: 24, padding: "16px 20px" }}><img src="/logo-cemadenrj.png" alt="" style={{ display: "block", width: 340, height: 85 }} /></div>
      </div>
      <div style={{ flexShrink: 0, margin: "28px 36px 0", background: AZUL, borderRadius: 32, padding: "24px 34px", textAlign: "center" }}>
        <div style={{ fontSize: 34, fontWeight: 800 }}>{intervaloDias(dias)} N°{numero.trim() || "___"}</div>
        {resumo.trim() && <div data-ajuste="31,18" style={{ marginTop: 12, maxHeight: 330, overflow: "hidden", lineHeight: 1.28 }}><div style={{ whiteSpace: "pre-wrap" }}>{resumo.trim()}</div></div>}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 22, padding: "26px 36px" }}>
        {dias.map((d) => (
          <div key={d.data} style={{ flex: 1, minHeight: 0, overflow: "hidden", borderRadius: 32, background: "linear-gradient(100deg,#0a3a8a,#1f7fd0)", display: "flex", alignItems: "center", gap: 24, padding: "0 30px" }}>
            <div style={{ flex: 1, minWidth: 0, height: "100%", boxSizing: "border-box", padding: "14px 0", display: "flex", flexDirection: "column", justifyContent: "center" }}>
              <div style={{ flexShrink: 0, fontSize: 38, fontWeight: 800, lineHeight: 1.2, marginBottom: 8 }}>{diaSemana(d.data)} – {diaMes(d.data)}</div>
              <div data-ajuste="31,18" style={{ flex: "0 1 auto", minHeight: 0, overflow: "hidden", lineHeight: 1.25 }}><div style={{ whiteSpace: "pre-wrap" }}>{d.texto.trim()}</div></div>
            </div>
            {d.icone && (
              <div style={{ flexShrink: 0, width: 170, height: 170, borderRadius: 85, background: "#0a2a68", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <IconeTempo nome={d.icone} tamanho={128} />
              </div>
            )}
            {(d.tmax !== null || d.tmin !== null) && (
              <div style={{ flexShrink: 0, width: 150, display: "flex", flexDirection: "column", gap: 16 }}>
                {d.tmax !== null && <Grau valor={d.tmax} sobe />}
                {d.tmin !== null && <Grau valor={d.tmin} sobe={false} />}
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={{ height: 170, flexShrink: 0, background: LARANJA, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 50px" }}>
        <div style={{ background: COR.marinho, borderRadius: 24, padding: "10px 24px" }}><img src="/arte/orgaos.png" alt="" style={{ display: "block", width: 370, height: 118 }} /></div>
        <div style={{ fontSize: 32, fontWeight: 800, textAlign: "right", lineHeight: 1.25 }}><div style={{ fontSize: 24, fontWeight: 400 }}>Siga nossas redes</div>{PERFIS.map((p) => <div key={p}>{p}</div>)}</div>
      </div>
    </div>
  );
}

export default function TendenciaArte(props: { numero: string; resumo: string; dias: DiaTendencia[] }) {
  return <Folhas folhas={[{ nome: "tendencia", corpo: <ArteTendencia {...props} /> }]} largura={LARGURA} altura={ALTURA} escala={0.35} prefixo={`tendencia-${props.numero.trim() || "sem-numero"}`} />;
}
