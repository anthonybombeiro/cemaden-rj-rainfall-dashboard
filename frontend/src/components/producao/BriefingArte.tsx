"use client";

import {
  ArrowDown, ArrowUp, CloudAlert, CloudRain, Clock, Droplets, Flame, LucideIcon, Moon, Mountain, Sun, Sunrise, Thermometer, TriangleAlert, Waves, WavesArrowUp, Wind,
} from "lucide-react";
import { ReactNode, useMemo } from "react";

import { ALTURA, Cabecalho, COR, Folha as Pagina, LARGURA, Rodape } from "@/components/producao/ArteComum";
import Folhas, { Folha } from "@/components/producao/Folhas";
import MapaRiscoBriefing, { useDesenhoRj } from "@/components/producao/MapaRiscoBriefing";
import { RISK_LEVEL_COLORS, RiskLevel } from "@/lib/api";
import { BriefingResposta, CampoBriefing, dataLonga, diaDoBriefing, extremosDoPeriodo, faixaHoras, Parte, Periodo, SECOES } from "@/lib/briefing";

/** Artes do briefing, 1080×1350, no modelo aprovado para o aviso e os acumulados (ArteComum): fundo branco, azul-marinho e laranja. O das 06 h tem a
 * faixa do título laranja, com sol; o das 18 h, azul, com lua. Ordem: capa, cenários, uma folha por seção com texto e encerramento. */
type Tema = { nome: string; fundo: string; destaque: string; Astro: LucideIcon };
const TEMAS: Record<Periodo, Tema> = {
  dia: { nome: "Manhã", fundo: "linear-gradient(100deg,#fa5300,#ff7a1c)", destaque: COR.laranja, Astro: Sun },
  noite: { nome: "Noite", fundo: "linear-gradient(100deg,#2563b8,#4a90dd)", destaque: "#2563b8", Astro: Moon },
};
const ICONES: Record<CampoBriefing, LucideIcon> = {
  ressaca: Waves, aviso: TriangleAlert, incendio: Flame, severidade: CloudAlert, hidrologico: Droplets, hidro_previsao: Clock, transbordo: WavesArrowUp,
  deslizamento: Mountain, geo_previsao: Clock,
};
const Pontos = () => <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 300, opacity: 0.22, backgroundImage: "radial-gradient(circle,#fff 2.8px,transparent 3.4px)", backgroundSize: "33px 32px" }} />;

/** Rótulo do horário, igual em todas as folhas: sol ou lua, período e validade. */
const Horario = ({ tema, faixa, tamanho }: { tema: Tema; faixa: string; tamanho: number }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: 12, fontWeight: 600, fontSize: tamanho, lineHeight: 1.2, whiteSpace: "nowrap" }}>
    <tema.Astro size={tamanho * 1.25} color="#fff" fill="#fff" strokeWidth={2} /> {tema.nome} · {faixa}
  </div>
);

/** Texto que ocupa a altura livre: a letra diminui até caber, nunca se corta. */
const Texto = ({ children }: { children: string }) => (
  <div style={{ flex: 1, minHeight: 0, background: COR.claro, borderRadius: 28, padding: "24px 38px", display: "flex", flexDirection: "column" }}>
    <div data-ajuste="50,18" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10, lineHeight: 1.36 }}>
      {children.split("\n").filter((l) => l.trim()).map((l, i) => <div key={i} style={{ flex: "none", overflowWrap: "anywhere" }}>{l}</div>)}
    </div>
  </div>
);

type Dado = { titulo: string; Icone: LucideIcon; valores: { texto: string; seta?: "sobe" | "desce" }[] };
function Dados({ dados, tema }: { dados: Dado[]; tema: Tema }) {
  return (
    <div style={{ flex: "none", position: "relative", marginTop: -78, background: "#fff", borderRadius: 24, boxShadow: "0 8px 28px rgba(10,30,80,.2)", display: "flex", padding: "26px 0" }}>
      {dados.map(({ titulo, Icone, valores }, i) => {
        const cheios = valores.filter((v) => v.texto.trim());
        return (
          <div key={titulo} style={{ flex: 1, minWidth: 0, padding: "0 24px", borderLeft: i ? `2px solid ${COR.linha}` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 25 }}><Icone size={36} color={tema.destaque} strokeWidth={2.2} /> {titulo}</div>
            <div data-ajuste="36,17" style={{ height: 150, marginTop: 8, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10, fontWeight: 700, color: COR.marinho, lineHeight: 1.22 }}>
              {(cheios.length ? cheios : [{ texto: "Não informado", seta: undefined }]).map((v, k) => (
                <div key={k} style={{ flex: "none", display: "flex", alignItems: "center", gap: 6 }}>
                  {v.seta === "sobe" && <ArrowUp size={34} color="#d92b2b" strokeWidth={3} style={{ flex: "none" }} />}
                  {v.seta === "desce" && <ArrowDown size={34} color="#1a7fd0" strokeWidth={3} style={{ flex: "none" }} />}
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{v.texto}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const NIVEIS: Record<string, RiskLevel> = { MODERADO: "moderado", MODERADA: "moderado", ALTO: "alto", ALTA: "alto", "MUITO ALTO": "muito_alto", "MUITO ALTA": "muito_alto" };
/** "Risco ALTO: regiões…" vira etiqueta colorida e lista; linha escrita de outro jeito sai como foi digitada. */
function Niveis({ texto }: { texto: string }) {
  return (
    <div data-ajuste="36,16" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10, lineHeight: 1.28 }}>
      {texto.split("\n").filter((l) => l.trim()).map((l, i) => {
        const m = l.trim().match(/^(?:Risco|Severidade) (MUITO ALT[OA]|ALT[OA]|MODERAD[OA]): *(.+)$/);
        if (!m) return <div key={i} style={{ flex: "none", overflowWrap: "anywhere" }}>{l}</div>;
        const nivel = NIVEIS[m[1]];
        return (
          <div key={i} style={{ flex: "none", display: "flex", alignItems: "center", gap: 20, padding: "8px 0" }}>
            <div style={{ flex: "none", width: 206, borderRadius: 14, padding: "7px 0", textAlign: "center", fontSize: 25, fontWeight: 700, background: RISK_LEVEL_COLORS[nivel], color: nivel === "moderado" ? COR.marinho : "#fff" }}>
              {m[1].charAt(0) + m[1].slice(1).toLowerCase()}
            </div>
            <div style={{ minWidth: 0, fontWeight: 500 }}>{m[2].charAt(0).toUpperCase() + m[2].slice(1)}</div>
          </div>
        );
      })}
    </div>
  );
}

type Entrada = { resposta: BriefingResposta; numero: string; textos: Parte["conteudo"]; mapas: Parte["mapas"] };

export function folhasBriefing({ resposta, numero, textos, mapas }: Entrada): Folha[] {
  const { data, periodo, inicio, fim, ano } = resposta;
  const c = resposta.panorama.conteudo;
  const tema = TEMAS[periodo];
  const faixa = faixaHoras(inicio, fim);
  const dia = dataLonga(diaDoBriefing(data, periodo));
  const ext = extremosDoPeriodo(inicio, fim);
  const seta = (e: string) => (e === "máxima" ? "sobe" : "desce");
  const secoes = SECOES.filter((x) => textos[x.campo]?.trim());

  const pagina = (nome: string, topo: ReactNode, corpo: ReactNode, emergencia = false): Folha => ({
    nome,
    corpo: (
      <Pagina>
        <Cabecalho altura={140}>
          <div style={{ fontWeight: 800, fontSize: 34, lineHeight: "40px" }}>Briefing nº {numero.trim() || "___"}/{ano}</div>
          <div style={{ fontSize: 22 }}>{dia}</div>
        </Cabecalho>
        {topo}
        <div style={{ flex: 1, minHeight: 0, padding: "26px 52px", display: "flex", flexDirection: "column", gap: 24 }}>{corpo}</div>
        <Rodape altura={140}>
          {emergencia ? <div style={{ fontSize: 22, fontWeight: 600 }}>SEDEC-RJ/CEMADEN-RJ</div> : (
            <>
              <div style={{ fontSize: 19, lineHeight: "28px" }}>Siga nossas redes</div>
              <div style={{ fontSize: 25, fontWeight: 700, lineHeight: "32px" }}>@defesacivil_rj</div>
            </>
          )}
        </Rodape>
      </Pagina>
    ),
  });
  const titulo = (texto: string, Icone: LucideIcon, sobra = 0) => (
    <div style={{ flex: "none", position: "relative", background: tema.fundo, color: "#fff", padding: `26px 52px ${26 + sobra}px`, display: "flex", alignItems: "center", gap: 28 }}>
      <Pontos />
      <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
        <div data-linha="62,34" style={{ whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.15, letterSpacing: -0.5 }}>{texto}</div>
        <div style={{ marginTop: 8 }}><Horario tema={tema} faixa={faixa} tamanho={28} /></div>
      </div>
      <Icone size={116} color="#fff" strokeWidth={1.5} style={{ position: "relative", flex: "none" }} />
    </div>
  );
  const cenario = (nome: string, t: string, Icone: LucideIcon, dados: Dado[], texto: string) =>
    pagina(nome, titulo(t, Icone, 52), <><Dados dados={dados} tema={tema} />{texto.trim() && <Texto>{texto.trim()}</Texto>}</>);

  const indice = [{ t: "Cenário atual", I: Thermometer }, { t: "Cenário futuro", I: CloudRain }, ...secoes.map((x) => ({ t: x.titulo, I: ICONES[x.campo] }))];
  return [
    pagina("capa", (
      <div style={{ flex: "none", position: "relative", overflow: "hidden", background: tema.fundo, color: "#fff", padding: "44px 52px 48px" }}>
        <Pontos />
        <tema.Astro size={330} color="#fff" fill={periodo === "noite" ? "#fff" : "none"} strokeWidth={1.3} style={{ position: "absolute", right: 34, top: 44, opacity: 0.95 }} />
        <div style={{ position: "relative" }}>
          <div style={{ fontWeight: 600, fontSize: 30 }}>Defesa Civil Estadual informa</div>
          <div style={{ fontWeight: 800, fontSize: 88, lineHeight: "92px", letterSpacing: -1.5, margin: "10px 0 22px" }}>Briefing<br />da {tema.nome.toLowerCase()}</div>
          <div style={{ display: "inline-block", background: "#fff", color: tema.destaque, borderRadius: 18, padding: "6px 26px", fontWeight: 800, fontSize: 46, lineHeight: 1.3 }}>{faixa}</div>
        </div>
      </div>
    ), (
      <>
        <div style={{ flex: "none", fontWeight: 700, fontSize: 30 }}>Neste briefing</div>
        <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "minmax(0, 92px)", gap: "10px 28px" }}>
          {indice.map(({ t, I }) => (
            <div key={t} style={{ minHeight: 0, display: "flex", alignItems: "center", gap: 18 }}>
              <div style={{ width: 62, height: 62, borderRadius: 18, background: COR.claro, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><I size={36} color={tema.destaque} strokeWidth={2.1} /></div>
              <div style={{ fontWeight: 600, fontSize: 26, lineHeight: 1.2 }}>{t}</div>
            </div>
          ))}
        </div>
      </>
    )),
    cenario("cenario-atual", "Cenário atual", periodo === "dia" ? Sunrise : Moon, [
      { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.atual_temperatura, seta: seta(ext.atual) }] },
      { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.atual_ventos }] },
      { titulo: "Umidade", Icone: Droplets, valores: [{ texto: c.atual_umidade_max, seta: "sobe" }, { texto: c.atual_umidade_min, seta: "desce" }] },
    ], c.atual_texto),
    cenario("cenario-futuro", "Cenário futuro", CloudRain, [
      { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.futuro_temperatura, seta: seta(ext.futuro) }] },
      { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.futuro_ventos }] },
      { titulo: "Chuvas", Icone: CloudRain, valores: [{ texto: c.futuro_chuvas }] },
    ], c.futuro_texto),
    ...secoes.map((x) => pagina(x.campo, titulo(x.titulo, ICONES[x.campo]), x.mapa ? (
      <>
        <div style={{ flex: "none", padding: textos[x.campo]!.length > 300 ? "0 110px" : "0 38px", fontSize: 20, fontWeight: 600 }}><MapaRiscoBriefing mapa={mapas[x.campo] ?? {}} /></div>
        <Niveis texto={textos[x.campo]!.trim()} />
      </>
    ) : <Texto>{textos[x.campo]!.trim()}</Texto>)),
    pagina("encerramento", titulo("Fique atento", TriangleAlert), (
      <>
        <Texto>Fiquem atentos aos informativos e alertas emitidos por nossas fontes oficiais.</Texto>
        <div style={{ flex: "none", display: "flex", gap: 24 }}>
          {[["193", "Bombeiros"], ["199", "Defesa Civil"]].map(([n, q]) => (
            <div key={n} style={{ flex: 1, border: `3px solid ${COR.linha}`, borderRadius: 28, padding: "18px 34px" }}>
              <div style={{ fontWeight: 800, fontSize: 104, lineHeight: "108px", color: COR.laranja }}>{n}</div>
              <div style={{ fontWeight: 600, fontSize: 30 }}>{q}</div>
            </div>
          ))}
        </div>
        <div style={{ flex: "none", background: tema.fundo, color: "#fff", borderRadius: 28, padding: "24px 38px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 30, fontWeight: 500 }}>Siga nossas redes</span>
          <span style={{ fontSize: 44, fontWeight: 800 }}>@defesacivil_rj</span>
        </div>
      </>
    ), true),
  ];
}

export default function BriefingArte({ resposta, numero, textos, mapas }: Entrada) {
  const pronto = useDesenhoRj(); // sem o contorno do estado a arte sairia com o mapa em branco
  const folhas = useMemo(() => folhasBriefing({ resposta, numero, textos, mapas }), [resposta, numero, textos, mapas]);
  if (!pronto) return <p className="text-xs text-gray-500">Carregando o mapa das artes…</p>;
  return <Folhas folhas={folhas} largura={LARGURA} altura={ALTURA} escala={0.24} prefixo={`briefing-${numero.trim() || "sem-numero"}-${diaDoBriefing(resposta.data, resposta.periodo)}`} />;
}
