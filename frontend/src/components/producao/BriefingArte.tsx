"use client";

import {
  ArrowDown, ArrowRight, ArrowUp, CloudAlert, CloudRain, Clock, Droplets, Flame, LucideIcon, Mountain, Thermometer, TriangleAlert, Waves, WavesArrowUp, Wind,
} from "lucide-react";
import { ReactNode, useMemo } from "react";

import { ALTURA, Cabecalho, COR, Folha as Pagina, LARGURA, PERFIS, Rodape } from "@/components/producao/ArteComum";
import Folhas, { TelegramDaArte, Folha } from "@/components/producao/Folhas";
import IconeTempo from "@/components/producao/IconeTempo";
import MapaRiscoBriefing, { useDesenhoRj } from "@/components/producao/MapaRiscoBriefing";
import { RISK_LEVEL_COLORS, RiskLevel } from "@/lib/api";
import { BriefingResposta, CampoBriefing, dataLonga, diaDoBriefing, extremosDoPeriodo, faixaHoras, Parte, Periodo, SECOES } from "@/lib/briefing";

/** Artes do briefing, 1080×1350, no modelo aprovado para o aviso e os acumulados (ArteComum): fundo branco, azul-marinho e laranja. O das 06 h tem a
 * faixa do título laranja; o das 18 h, azul. A capa mostra a imagem do tempo e a chamada do cenário futuro, escolhidas no panorama. Ordem: capa, cenários,
 * uma folha por seção com texto e encerramento. */
type Tema = { nome: string; fundo: string; destaque: string; ceu: string; tinta: string };
const TEMAS: Record<Periodo, Tema> = {
  dia: { nome: "Manhã", fundo: "linear-gradient(100deg,#fa5300,#ff7a1c)", destaque: COR.laranja, ceu: "linear-gradient(180deg,#6cc0f7 0%,#a9dcfb 55%,#e3f4fe 100%)", tinta: COR.marinho },
  noite: { nome: "Noite", fundo: "linear-gradient(100deg,#2563b8,#4a90dd)", destaque: "#2563b8", ceu: "linear-gradient(180deg,#294a9c 0%,#4a6fc4 55%,#93a9e4 100%)", tinta: "#fff" },
};
const ICONES: Record<CampoBriefing, LucideIcon> = {
  ressaca: Waves, aviso: TriangleAlert, incendio: Flame, severidade: CloudAlert, hidrologico: Droplets, hidro_previsao: Clock, transbordo: WavesArrowUp,
  deslizamento: Mountain, geo_previsao: Clock,
};
const NA_CAPA = 4;
const ESTRELAS = [[70, 130, 5], [330, 40, 4], [610, 128, 6], [905, 170, 5], [1010, 330, 4], [560, 500, 5], [980, 520, 6], [640, 760, 4], [480, 640, 4], [1030, 700, 5]];
const Pontos = () => <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 300, opacity: 0.22, backgroundImage: "radial-gradient(circle,#fff 2.8px,transparent 3.4px)", backgroundSize: "33px 32px" }} />;

/** Rótulo do horário, igual em todas as folhas: período e validade. */
const Horario = ({ tema, faixa, tamanho }: { tema: Tema; faixa: string; tamanho: number }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: 12, fontWeight: 600, fontSize: tamanho, lineHeight: 1.2, whiteSpace: "nowrap" }}>
    <Clock size={tamanho * 1.1} color="#fff" strokeWidth={2.4} /> {tema.nome} · {faixa}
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
const LINHA_NIVEL = /^(?:Risco|Severidade) (MUITO ALT[OA]|ALT[OA]|MODERAD[OA]): *(.+)$/;
const linhasDe = (texto: string) => texto.split("\n").map((l) => l.trim()).filter(Boolean);
const Etiqueta = ({ nome }: { nome: string }) => (
  <div style={{ flex: "none", width: 206, borderRadius: 14, padding: "7px 0", textAlign: "center", fontSize: 25, lineHeight: 1.28, fontWeight: 700, background: RISK_LEVEL_COLORS[NIVEIS[nome]], color: NIVEIS[nome] === "moderado" ? COR.marinho : "#fff" }}>
    {nome.charAt(0) + nome.slice(1).toLowerCase()}
  </div>
);
/** "Risco ALTO: regiões…" vira etiqueta colorida e lista; linha escrita de outro jeito sai como foi digitada. */
function Niveis({ linhas }: { linhas: string[] }) {
  return (
    <div data-ajuste="36,16" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10, lineHeight: 1.28 }}>
      {linhas.map((l, i) => {
        const m = l.match(LINHA_NIVEL);
        if (!m) return <div key={i} style={{ flex: "none", overflowWrap: "anywhere" }}>{l}</div>;
        return (
          <div key={i} style={{ flex: "none", display: "flex", alignItems: "center", gap: 20, padding: "8px 0" }}>
            <Etiqueta nome={m[1]} />
            <div style={{ minWidth: 0, fontWeight: 500 }}>{m[2].charAt(0).toUpperCase() + m[2].slice(1)}</div>
          </div>
        );
      })}
    </div>
  );
}

/* O aplicativo do Instagram aceita até 20 imagens por carrossel. Cada risco usa no máximo 2 cards e os rios, 2: o pior dia dá 16 (13 folhas + 3). */
const EM_FRASE = 20; // até aqui os nomes vão corridos, embaixo do mapa; acima, em colunas
const LISTA_LONGA = 6;
const LINHAS_COM_MAPA = 17.5; // o que cabe embaixo do mapa menor em letra legível (cerca de 50 nomes); acima disso a lista vai para o card seguinte
type Nivel = { linha: string; nivel?: string; nomes: string[]; longa: boolean };
/** "Itaboraí, Japeri e Magé; região Norte." → nomes, um a um; trecho que fala de região fica inteiro. */
const EH_REGIAO = /^(região|regiões|todo) /i;
const separar = (lista: string) =>
  lista.replace(/\.$/, "").split(/; */).flatMap((t) => (EH_REGIAO.test(t) ? [t] : t.split(/, *| e (?=[^,]*$)/))).map((n) => n.trim()).filter(Boolean);
/** Níveis do texto do risco e onde os nomes entram: corridos, em colunas com o mapa, ou no card seguinte. Nenhum nome fica de fora. */
function lerRisco(texto: string): { niveis: Nivel[]; modo: "frase" | "colunas" | "outro" } {
  const niveis = linhasDe(texto).map((linha): Nivel => {
    const m = linha.match(LINHA_NIVEL);
    const nomes = m ? separar(m[2]) : [];
    return { linha, nivel: m?.[1], nomes, longa: nomes.length > LISTA_LONGA };
  });
  if (niveis.reduce((s, x) => s + x.nomes.length, 0) <= EM_FRASE) return { niveis, modo: "frase" };
  const linhas = niveis.reduce((s, x) => s + (x.longa ? Math.ceil(x.nomes.length / 4) * 1.15 + 2 : Math.ceil(x.linha.length / 60) + 0.5), 0);
  return { niveis, modo: linhas <= LINHAS_COM_MAPA ? "colunas" : "outro" };
}
/** Linha do nível só com a quantidade: "Risco ALTO: 55 municípios". */
function soQuantidade({ linha, nomes, longa }: Nivel): string {
  if (!longa) return linha;
  const regioes = nomes.filter((n) => EH_REGIAO.test(n));
  return `${linha.slice(0, linha.indexOf(":"))}: ${[`${nomes.length - regioes.length} municípios`, ...regioes].join("; ")}`;
}
/** Reparte os nomes em colunas de altura parecida, contando que nome comprido ocupa duas linhas. */
function emColunas(nomes: string[], colunas: number): string[][] {
  const linhas = (n: string) => (n.length > (colunas === 4 ? 19 : 25) ? 2 : 1);
  const total = nomes.reduce((s, n) => s + linhas(n), 0);
  const saida: string[][] = Array.from({ length: colunas }, () => []);
  let soma = 0;
  for (const n of nomes) {
    saida[Math.min(colunas - 1, Math.floor(((soma + linhas(n) / 2) * colunas) / total))].push(n);
    soma += linhas(n);
  }
  return saida;
}
/** Nomes em ordem, de cima para baixo, em 3 ou 4 colunas; a letra se ajusta à quantidade. */
function Colunas({ niveis, letra }: { niveis: Nivel[]; letra: string }) {
  const colunas = niveis.reduce((s, g) => s + g.nomes.length, 0) > 36 ? 4 : 3;
  return (
    <div data-ajuste={letra} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-evenly", gap: 10, lineHeight: 1.18 }}>
      {niveis.map((g, i) => {
        if (!g.nivel) return <div key={i} style={{ flex: "none", overflowWrap: "anywhere" }}>{g.linha}</div>;
        const nomes = g.nomes.filter((n) => !EH_REGIAO.test(n)), regioes = g.nomes.filter((n) => EH_REGIAO.test(n));
        const frase = g.linha.slice(g.linha.indexOf(":") + 1).trim();
        return (
          <div key={i} style={{ flex: "none" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 26, fontWeight: 600 }}>
              <Etiqueta nome={g.nivel} /> <div style={{ minWidth: 0 }}>{g.longa ? [`${nomes.length} municípios`, ...regioes].join("; ") : frase.charAt(0).toUpperCase() + frase.slice(1)}</div>
            </div>
            {g.longa && (
              <div style={{ display: "flex", gap: 18, marginTop: 10, fontWeight: 500 }}>
                {emColunas(nomes, colunas).map((coluna, k) => (
                  <div key={k} style={{ flex: 1, minWidth: 0 }}>
                    {coluna.map((n) => (
                      <div key={n} style={{ display: "flex", gap: "0.35em", padding: "0.1em 0" }}><span style={{ color: RISK_LEVEL_COLORS[NIVEIS[g.nivel!]] }}>●</span><span style={{ minWidth: 0 }}>{n}</span></div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const RIOS_POR_CARD = 14;
/** Muitos rios com transbordo se dividem em dois cards, em vez de encolher demais a letra. */
function emCards(texto: string): string[] {
  const linhas = linhasDe(texto), meio = Math.ceil(linhas.length / 2);
  return linhas.length > RIOS_POR_CARD ? [linhas.slice(0, meio).join("\n"), linhas.slice(meio).join("\n")] : [texto];
}

type Entrada = { resposta: Pick<BriefingResposta, "data" | "periodo" | "inicio" | "fim" | "ano" | "panorama">; numero: string; textos: Parte["conteudo"]; mapas: Parte["mapas"] };

export function folhasBriefing({ resposta, numero, textos, mapas }: Entrada): Folha[] {
  const { data, periodo, inicio, fim, ano } = resposta;
  const c = resposta.panorama.conteudo;
  const tema = TEMAS[periodo];
  const noite = periodo === "noite";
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
        {/* geometricPrecision: sem isso a letra mede diferente na tela e no PNG, e uma linha pode quebrar só em um deles */}
        {corpo && <div style={{ textRendering: "geometricPrecision", flex: 1, minHeight: 0, padding: "26px 52px", display: "flex", flexDirection: "column", gap: 24 }}>{corpo}</div>}
        <Rodape altura={140}>
          {emergencia ? <div style={{ fontSize: 22, fontWeight: 600 }}>SEDEC-RJ/CEMADEN-RJ</div> : (
            <>
              <div style={{ fontSize: 19, lineHeight: "28px" }}>Siga nossas redes</div>
              {PERFIS.map((p) => <div key={p} style={{ fontSize: 24, fontWeight: 700, lineHeight: "30px" }}>{p}</div>)}
            </>
          )}
        </Rodape>
      </Pagina>
    ),
  });
  const titulo = (texto: string, Icone: LucideIcon, sobra = 0, tempo = "") => (
    <div style={{ flex: "none", position: "relative", background: tema.fundo, color: "#fff", padding: `26px 52px ${26 + sobra}px`, display: "flex", alignItems: "center", gap: 28 }}>
      <Pontos />
      <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
        <div data-linha="62,34" style={{ whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.15, letterSpacing: -0.5 }}>{texto}</div>
        <div style={{ marginTop: 8 }}><Horario tema={tema} faixa={faixa} tamanho={28} /></div>
      </div>
      {tempo ? (
        <div style={{ position: "relative", flex: "none", width: 168, height: 168, margin: "-14px 0", borderRadius: "50%", background: tema.ceu, border: "5px solid #fff", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <IconeTempo nome={tempo} noite={noite} tamanho={112} />
        </div>
      ) : <Icone size={116} color="#fff" strokeWidth={1.5} style={{ position: "relative", flex: "none" }} />}
    </div>
  );
  /** Sem panorama validado os campos vêm vazios: a folha não sai em branco. */
  const cenario = (nome: string, t: string, Icone: LucideIcon, tempo: string, dados: Dado[], texto: string) =>
    texto.trim() || dados.some((d) => d.valores.some((v) => v.texto.trim())) ? [pagina(nome, titulo(t, Icone, 52, tempo), <><Dados dados={dados} tema={tema} />{texto.trim() && <Texto>{texto.trim()}</Texto>}</>)] : [];

  const temperatura = c.futuro_temperatura.trim().match(/^(-?\d+(?:,\d+)?) ?°C\s*(.*)$/);
  // na capa, só o mais importante: muito alto e transbordo, depois os avisos, depois os riscos altos
  const destaques = secoes.flatMap((x): { t: string; I: LucideIcon; peso: number }[] => {
    if (x.campo === "transbordo") return [{ t: x.titulo, I: ICONES[x.campo], peso: 0 }];
    if (x.campo === "ressaca" || x.campo === "aviso") return [{ t: x.titulo, I: ICONES[x.campo], peso: 1 }];
    const nivel = x.mapa && textos[x.campo]!.match(/^(?:Risco|Severidade) (MUITO ALT[OA]|ALT[OA]):/m)?.[1];
    return nivel ? [{ t: `${x.titulo}: ${nivel.toLowerCase()}`, I: ICONES[x.campo], peso: nivel.startsWith("MUITO") ? 0 : 2 }] : [];
  }).sort((a, b) => a.peso - b.peso);
  return [
    pagina("capa", (
      <div style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden", background: tema.ceu, color: tema.tinta, padding: "40px 52px 34px", display: "flex", flexDirection: "column" }}>
        {noite && ESTRELAS.map(([x, y, r]) => <div key={`${x}-${y}`} style={{ position: "absolute", left: x, top: y, width: r, height: r, borderRadius: "50%", background: "#fff", opacity: 0.75 }} />)}
        <div style={{ flex: "none", position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 34 }}>Previsão do tempo</div>
          <div style={{ background: COR.laranja, color: "#fff", borderRadius: 40, padding: "10px 28px" }}><Horario tema={tema} faixa={faixa} tamanho={30} /></div>
        </div>
        <div data-ajuste="98,54" style={{ flex: "none", position: "relative", height: 270, marginTop: 14, display: "flex", flexDirection: "column", justifyContent: "center", fontWeight: 800, lineHeight: 1.08, letterSpacing: -1.5 }}>
          <div style={{ flex: "none", textWrap: "balance" }}>{c.chamada.trim() || `Como fica o tempo ${noite ? "nesta noite" : "neste dia"}?`}</div>
        </div>
        <div style={{ flex: 1, minHeight: 0, position: "relative", display: "flex", alignItems: "center", justifyContent: temperatura ? "space-between" : "center", gap: 20 }}>
          {temperatura && (
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 30 }}>{ext.futuro === "máxima" ? "Máxima prevista" : "Mínima prevista"}</div>
              <div data-linha="168,90" style={{ whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.05, letterSpacing: -4 }}>{temperatura[1]}°C</div>
              <div data-ajuste="32,20" style={{ height: 88, fontWeight: 600, lineHeight: 1.25 }}><div>{temperatura[2]}</div></div>
            </div>
          )}
          {c.futuro_icone && <IconeTempo nome={c.futuro_icone} noite={noite} tamanho={360} />}
        </div>
        <div style={{ flex: "none", position: "relative", marginTop: 16, background: "#fff", color: COR.texto, borderRadius: 28, padding: "22px 32px", boxShadow: "0 8px 28px rgba(10,30,80,.2)" }}>
          {destaques.length > 0 && (
            <>
              <div style={{ fontWeight: 700, fontSize: 28 }}>Fique atento</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 12px", margin: "12px 0 16px" }}>
                {destaques.slice(0, NA_CAPA).map(({ t, I }) => (
                  <div key={t} style={{ display: "flex", alignItems: "center", gap: 10, background: "#fff0e8", color: "#9c3300", borderRadius: 14, padding: "7px 16px", fontWeight: 600, fontSize: 22, whiteSpace: "nowrap" }}>
                    <I size={26} color={COR.laranja} strokeWidth={2.3} /> {t}
                  </div>
                ))}
                {destaques.length > NA_CAPA && <div style={{ alignSelf: "center", fontWeight: 600, fontSize: 22 }}>e mais {destaques.length - NA_CAPA}</div>}
              </div>
            </>
          )}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 700, fontSize: 30, color: COR.laranjaTexto }}>
            Veja a previsão completa <ArrowRight size={44} color={COR.laranja} strokeWidth={2.8} />
          </div>
        </div>
      </div>
    ), null),
    ...cenario("cenario-atual", "Cenário atual", Thermometer, c.atual_icone, [
      { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.atual_temperatura, seta: seta(ext.atual) }] },
      { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.atual_ventos }] },
      // como a equipe faz: de manhã, a chuva; à noite, a umidade
      periodo === "dia" ? { titulo: "Chuvas", Icone: CloudRain, valores: [{ texto: c.atual_chuvas }] } : { titulo: "Umidade", Icone: Droplets, valores: [{ texto: c.atual_umidade_max, seta: "sobe" }, { texto: c.atual_umidade_min, seta: "desce" }] },
    ], c.atual_texto),
    ...cenario("cenario-futuro", "Cenário futuro", CloudRain, c.futuro_icone, [
      { titulo: "Temperatura", Icone: Thermometer, valores: [{ texto: c.futuro_temperatura, seta: seta(ext.futuro) }] },
      { titulo: "Ventos", Icone: Wind, valores: [{ texto: c.futuro_ventos }] },
      { titulo: "Chuvas", Icone: CloudRain, valores: [{ texto: c.futuro_chuvas }] },
    ], c.futuro_texto),
    ...secoes.flatMap((x) => {
      const texto = textos[x.campo]!.trim();
      if (!x.mapa) {
        const cards = x.campo === "transbordo" ? emCards(texto) : [texto];
        return cards.map((t, k) => pagina(`${x.campo}${k ? "-2" : ""}`, titulo(x.titulo + (cards.length > 1 ? ` (${k + 1}/2)` : ""), ICONES[x.campo]), <Texto>{t}</Texto>));
      }
      const { niveis, modo } = lerRisco(texto);
      const mapa = (margem: number, largura?: number) => <div style={{ flex: "none", padding: `0 ${margem}px`, fontSize: 20, fontWeight: 600 }}><MapaRiscoBriefing mapa={mapas[x.campo] ?? {}} largura={largura} /></div>;
      const topo = titulo(x.titulo, ICONES[x.campo]);
      if (modo === "frase") return [pagina(x.campo, topo, <>{mapa(texto.length > 300 ? 110 : 38)}<Niveis linhas={niveis.map((n) => n.linha)} /></>)];
      if (modo === "colunas") return [pagina(x.campo, topo, <>{mapa(0, 520)}<Colunas niveis={niveis} letra="30,16" /></>)];
      return [
        pagina(x.campo, topo, <>{mapa(38)}<Niveis linhas={[...niveis.map(soQuantidade), "Veja os nomes no próximo card."]} /></>),
        pagina(`${x.campo}-lista`, titulo(`${x.titulo}: municípios`, ICONES[x.campo]), <Colunas niveis={niveis.filter((n) => n.longa)} letra="27,15" />),
      ];
    }),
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
          <div style={{ fontSize: 42, fontWeight: 800, lineHeight: 1.25, textAlign: "right" }}>{PERFIS.map((p) => <div key={p}>{p}</div>)}</div>
        </div>
      </>
    ), true),
  ];
}

export default function BriefingArte({ resposta, numero, textos, mapas, texto, telegram }: Entrada & { texto: string; telegram?: TelegramDaArte }) {
  const pronto = useDesenhoRj(); // sem o contorno do estado a arte sairia com o mapa em branco
  // só refaz as artes quando o conteúdo muda: a tela se atualiza sozinha a cada 2 min, e um envio pela metade ou as fotos já prontas não podem se perder
  const { data, periodo, inicio, fim, ano, panorama } = resposta;
  const conteudo = JSON.stringify({ resposta: { data, periodo, inicio, fim, ano, panorama }, numero, textos, mapas } satisfies Entrada);
  const folhas = useMemo(() => folhasBriefing(JSON.parse(conteudo)), [conteudo]);
  if (!pronto) return <p className="text-xs text-gray-500">Carregando o mapa das artes…</p>;
  return <Folhas folhas={folhas} largura={LARGURA} altura={ALTURA} escala={0.24} telegram={telegram} texto={texto} prefixo={`briefing-${numero.trim() || "sem-numero"}-${diaDoBriefing(resposta.data, resposta.periodo)}`} />;
}
