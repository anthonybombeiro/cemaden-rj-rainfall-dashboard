"use client";

import { ArrowDown, ArrowUp, CalendarDays } from "lucide-react";

import { Cabecalho, COR, Folha as Pagina, LARGURA, PERFIS, Rodape } from "@/components/producao/ArteComum";
import Folhas from "@/components/producao/Folhas";
import IconeTempo from "@/components/producao/IconeTempo";
import { DiaTendencia, diaMes, diaSemana, intervaloDias } from "@/lib/briefing";

/** Arte da tendência, 1080×1920 (9:16, o formato que a equipe usa), no modelo do briefing (ArteComum): resumo do período e um cartão por dia, com o
 * texto, a imagem do tempo, a máxima e a mínima. A letra se ajusta ao texto; nunca se corta. Sai como story do Instagram, que mostra o perfil por cima do
 * topo e, em telas 16:9, a caixa de resposta por cima da base: nesses dois trechos só há enfeite e fundo. */
const ALTURA = 1920;
const TOPO_LIVRE = 250; // cerca de 13% da altura; a Meta recomenda 14% para anúncios
const BASE_LIVRE = 70;
type Props = { numero: string; ano: number; resumo: string; dias: DiaTendencia[] };

const Grau = ({ valor, sobe }: { valor: number; sobe: boolean }) => {
  const Seta = sobe ? ArrowUp : ArrowDown;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 38, fontWeight: 800, lineHeight: 1.12, whiteSpace: "nowrap", color: COR.marinho }}>
      <Seta size={36} color={sobe ? "#d92b2b" : "#1a7fd0"} strokeWidth={3.2} style={{ flex: "none" }} /> {valor}°C
    </div>
  );
};
const Paragrafos = ({ texto, letra }: { texto: string; letra: string }) => (
  <div data-ajuste={letra} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 6, lineHeight: 1.32 }}>
    {texto.split("\n").filter((l) => l.trim()).map((l, i) => <div key={i} style={{ flex: "none", overflowWrap: "anywhere" }}>{l}</div>)}
  </div>
);

export function ArteTendencia({ numero, ano, resumo, dias }: Props) {
  const cheia = resumo.trim().length;
  const [semana, feira] = [(d: string) => diaSemana(d).split("-")[0], (d: string) => (diaSemana(d).includes("-") ? "feira" : "")];
  return (
    <Pagina altura={ALTURA}>
      <div style={{ flex: "none", height: TOPO_LIVRE, position: "relative", overflow: "hidden", background: COR.marinho }}>
        <svg width={LARGURA} height={TOPO_LIVRE} viewBox={`0 0 ${LARGURA} ${TOPO_LIVRE}`} style={{ display: "block" }} aria-hidden>
          <path d="M0 0 H150 L400 250 H0 Z" fill={COR.laranja} />
          <path d="M185 0 H235 L485 250 H435 Z" fill="#2563b8" />
          <path d="M270 0 H290 L540 250 H520 Z" fill="#4a90dd" />
        </svg>
      </div>
      <Cabecalho altura={124}>
        <div style={{ fontWeight: 800, fontSize: 38, lineHeight: "44px" }}>Nº {numero.trim() || "___"}/{ano}</div>
      </Cabecalho>
      <div style={{ flex: "none", position: "relative", background: "linear-gradient(100deg,#fa5300,#ff7a1c)", color: "#fff", padding: "14px 52px 16px" }}>
        <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 300, opacity: 0.22, backgroundImage: "radial-gradient(circle,#fff 2.8px,transparent 3.4px)", backgroundSize: "33px 32px" }} />
        <div data-linha="66,40" style={{ position: "relative", whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.1, letterSpacing: -1 }}>Tendência meteorológica</div>
        <div style={{ position: "relative", marginTop: 4, display: "flex", alignItems: "center", gap: 14, fontWeight: 600 }}>
          <CalendarDays size={34} color="#fff" strokeWidth={2.3} style={{ flex: "none" }} />
          <div data-linha="31,22" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap" }}>{intervaloDias(dias).toLowerCase()}</div>
        </div>
      </div>
      <div style={{ textRendering: "geometricPrecision", flex: 1, minHeight: 0, padding: "18px 40px", display: "flex", flexDirection: "column", gap: 13 }}>
        {cheia > 0 && (
          <div style={{ flex: "none", height: cheia > 900 ? (dias.length > 4 ? 320 : 400) : cheia > 450 ? 285 : cheia > 200 ? 220 : 160, boxSizing: "border-box", background: COR.claro, borderRadius: 28, padding: "12px 30px", display: "flex", flexDirection: "column" }}>
            <Paragrafos texto={resumo.trim()} letra="36,18" />
          </div>
        )}
        {dias.map((d) => (
          <div key={d.data} style={{ flex: 1, minHeight: 0, maxHeight: 330, overflow: "hidden", borderRadius: 28, border: `2px solid ${COR.linha}`, boxShadow: "0 6px 20px rgba(10,30,80,.1)", background: "#fff", display: "flex", alignItems: "stretch" }}>
            <div style={{ flex: "none", width: 172, background: COR.marinho, color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1.15 }}>
              <div style={{ fontSize: 32, fontWeight: 800 }}>{semana(d.data)}</div>
              {feira(d.data) && <div style={{ fontSize: 23 }}>{feira(d.data)}</div>}
              <div style={{ marginTop: 10, background: COR.laranja, borderRadius: 12, padding: "4px 14px", fontSize: 29, fontWeight: 700 }}>{diaMes(d.data)}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0, padding: "8px 20px", display: "flex", flexDirection: "column" }}><Paragrafos texto={d.texto.trim()} letra="34,17" /></div>
            {(d.icone || d.tmax !== null || d.tmin !== null) && (
              <div style={{ flex: "none", width: 176, background: "linear-gradient(180deg,#a9dcfb,#e3f4fe)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2 }}>
                {d.icone && <IconeTempo nome={d.icone} tamanho={dias.length > 4 ? 58 : 84} />}
                {d.tmax !== null && <Grau valor={d.tmax} sobe />}
                {d.tmin !== null && <Grau valor={d.tmin} sobe={false} />}
              </div>
            )}
          </div>
        ))}
      </div>
      <Rodape altura={140}>
        <div style={{ fontSize: 19, lineHeight: "28px" }}>Siga nossas redes</div>
        {PERFIS.map((p) => <div key={p} style={{ fontSize: 26, fontWeight: 700, lineHeight: "33px" }}>{p}</div>)}
      </Rodape>
      <div style={{ flex: "none", height: BASE_LIVRE, background: COR.marinho }} />
    </Pagina>
  );
}

export default function TendenciaArte(props: Props) {
  return <Folhas folhas={[{ nome: "tendencia", corpo: <ArteTendencia {...props} /> }]} largura={LARGURA} altura={ALTURA} escala={0.35} prefixo={`tendencia-${props.numero.trim() || "sem-numero"}`} />;
}
