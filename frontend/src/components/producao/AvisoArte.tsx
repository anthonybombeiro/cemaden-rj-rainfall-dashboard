"use client";

import {
  CalendarClock, CalendarDays, CloudLightning, CloudRain, CloudRainWind, Droplets, GlassWater, House, LucideIcon, MapPin, Mountain, Satellite, Shirt, Sun, Thermometer,
  Trees, TriangleAlert, Umbrella, Waves, Wind,
} from "lucide-react";
import { ReactNode, useMemo, useState } from "react";

import { Cabecalho, COR, Folha, juntar, Negrito, PERFIS, QuadroArte, Rodape } from "@/components/producao/ArteComum";
import { REDECS } from "@/lib/api";
import { AvisoMet, IconeAviso, LEGENDA_CHUVA_AVISO, nomeRegiao, numeroAviso, ResumoAviso, resumoPassouDoLimite } from "@/lib/producaoMet";

/** Arte do aviso meteorológico em leitura rápida (modelo aprovado em 24/12/2026), 1080×1350: perigo no título, validade, região e sistema, "O que
 * esperar" e "O que fazer". A imagem é um RESUMO: a publicação leva sempre, na legenda, o texto original do aviso (`textoAviso`). */
export const ICONES_ARTE: Record<string, { rotulo: string; Icone: LucideIcon }> = {
  chuva: { rotulo: "Chuva", Icone: CloudRainWind }, garoa: { rotulo: "Chuva fraca", Icone: CloudRain }, raio: { rotulo: "Raio", Icone: CloudLightning },
  vento: { rotulo: "Vento", Icone: Wind }, calor: { rotulo: "Sol", Icone: Sun }, temperatura: { rotulo: "Temperatura", Icone: Thermometer },
  umidade: { rotulo: "Umidade", Icone: Droplets }, encosta: { rotulo: "Encosta", Icone: Mountain }, mar: { rotulo: "Mar", Icone: Waves },
  data: { rotulo: "Data", Icone: CalendarDays }, alerta: { rotulo: "Atenção", Icone: TriangleAlert }, casa: { rotulo: "Abrigo", Icone: House },
  arvore: { rotulo: "Árvores", Icone: Trees }, agua: { rotulo: "Beber água", Icone: GlassWater }, roupa: { rotulo: "Roupa", Icone: Shirt },
  sombra: { rotulo: "Sombra", Icone: Umbrella },
};
const Icone = ({ nome, size, color, w }: { nome: string; size: number; color: string; w: number }) => {
  const I = (ICONES_ARTE[nome] ?? ICONES_ARTE.alerta).Icone;
  return <I size={size} color={color} strokeWidth={w} style={{ flex: "none" }} />;
};
const DO_AVISO: Record<IconeAviso, string> = { chuva: "chuva", vento: "vento", calor: "calor" };

/** Regiões do aviso; pares I/II são juntados ("Sul I/II") para caber. Nenhuma ou todas = todo o estado. */
export function regioesDaArte(regioes: string[]): string {
  if (!regioes.length || regioes.length === REDECS.length) return "Todo o estado do Rio de Janeiro";
  const out: string[] = [];
  for (const r of regioes) {
    if (r.endsWith(" II") && regioes.includes(r.slice(0, -1))) continue;
    out.push(r.endsWith(" I") && regioes.includes(`${r}I`) ? `${nomeRegiao(r)}/II` : nomeRegiao(r));
  }
  return juntar(out);
}
/** "Frente fria, convergência de umidade e ZCAS": só a primeira em maiúscula, sem mexer em siglas. */
const minuscula = (s: string) => (s.length > 1 && s[1] === s[1].toUpperCase() ? s : s.charAt(0).toLowerCase() + s.slice(1));
const sistemasDaArte = (nomes: string[]) => juntar(nomes.map((n, i) => (i ? minuscula(n) : n)));
const quando = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}, ${d.getHours()}h${d.getMinutes() ? p(d.getMinutes()) : ""}`;
};

function Quadro({ Ic, titulo, flex, primeiro, children }: { Ic: LucideIcon; titulo: string; flex: number; primeiro?: boolean; children: ReactNode }) {
  return (
    <div style={{ flex, minWidth: 0, padding: "0 22px", borderLeft: primeiro ? undefined : `2px solid ${COR.linha}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, color: COR.laranjaTexto, fontWeight: 700, fontSize: 20 }}>
        <Ic size={26} color={COR.laranja} strokeWidth={2.2} /> {titulo}
      </div>
      <div style={{ height: 92, marginTop: 5, overflow: "hidden" }}>{children}</div>
    </div>
  );
}

export function ArteAviso({ aviso, resumo, nomeSistema, legenda }: { aviso: AvisoMet; resumo: ResumoAviso; nomeSistema: (id: string) => string; legenda: boolean }) {
  const [i1, i2] = aviso.icones.slice(0, 2);
  const valor = { fontWeight: 600, lineHeight: 1.3 } as const;
  return (
    <Folha>
      <Cabecalho altura={150}>
        <div style={{ fontWeight: 600, fontSize: 25, letterSpacing: 1 }}>Aviso meteorológico</div>
        <div style={{ fontWeight: 800, fontSize: 42, lineHeight: "46px" }}>Nº {numeroAviso(aviso)}</div>
      </Cabecalho>
      <div style={{ flex: "none", position: "relative", background: "linear-gradient(100deg,#fa5300,#ff6a14)", color: "#fff", padding: "28px 52px 72px", display: "flex", alignItems: "center", gap: 28 }}>
        <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 264, opacity: 0.22, backgroundImage: "radial-gradient(circle,#fff 2.8px,transparent 3.4px)", backgroundSize: "33px 32px" }} />
        <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
          <div data-linha="82,30" style={{ whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.1, letterSpacing: -0.5 }}>{resumo.titulo}</div>
          {resumo.linha && <div data-celula="29,24" style={{ fontWeight: 500, lineHeight: 1.18, marginTop: 10 }}>{resumo.linha}</div>}
        </div>
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 4 }}>
          {i1 && <Icone nome={DO_AVISO[i1]} size={i2 ? 118 : 160} color="#fff" w={1.4} />}
          {i2 && <Icone nome={DO_AVISO[i2]} size={100} color="#fff" w={1.4} />}
        </div>
      </div>
      <div style={{ flex: "none", position: "relative", margin: "-48px 52px 0", background: "#fff", borderRadius: 24, boxShadow: "0 8px 28px rgba(10,30,80,.2)", display: "flex", padding: "16px 0 12px" }}>
        <Quadro Ic={CalendarClock} titulo="Validade" flex={1} primeiro>
          <div style={{ ...valor, fontSize: 22 }}>
            {quando(aviso.vigencia_inicio)}
            <br />
            até {quando(aviso.vigencia_fim)}
          </div>
        </Quadro>
        <Quadro Ic={MapPin} titulo="Região" flex={1.12}>
          <div data-ajuste="22,15" style={{ ...valor, height: "100%" }}><div>{regioesDaArte(aviso.regioes)}</div></div>
        </Quadro>
        <Quadro Ic={Satellite} titulo={aviso.sistemas.length > 1 ? "Sistemas" : "Sistema"} flex={1.12}>
          <div data-ajuste="22,15" style={{ ...valor, height: "100%" }}><div>{aviso.sistemas.length ? sistemasDaArte(aviso.sistemas.map(nomeSistema)) : "Não informado"}</div></div>
        </Quadro>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: "18px 52px 0", display: "flex", flexDirection: "column" }}>
        <div style={{ fontWeight: 700, fontSize: 30 }}>O que esperar</div>
        <div data-ajuste="28,18" style={{ flex: 1, minHeight: 0, overflow: "hidden", lineHeight: 1.36, display: "flex", flexDirection: "column", justifyContent: "space-evenly" }}>
          {resumo.esperar.map((e, i) => (
            <div key={i} style={{ flex: "none", display: "flex", gap: 20, alignItems: "flex-start" }}>
              <div style={{ width: 62, height: 62, borderRadius: 18, background: COR.claro, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
                <Icone nome={e.icone} size={38} color={COR.texto} w={2} />
              </div>
              <div>
                <b style={{ display: "block", fontWeight: 700 }}>{e.titulo}</b>
                <Negrito texto={e.texto} />
              </div>
            </div>
          ))}
        </div>
      </div>
      {legenda && (
        <div style={{ flex: "none", margin: "8px 52px 0", display: "flex", justifyContent: "space-between", fontSize: 17, borderTop: `2px solid ${COR.linha}`, paddingTop: 10, whiteSpace: "nowrap" }}>
          {LEGENDA_CHUVA_AVISO.map((l) => (
            <div key={l.curta} style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ width: 16, height: 16, borderRadius: "50%", background: l.cor }} />
              <span><b>{l.curta}</b> {l.nomeCurto}</span>
            </div>
          ))}
          <span>mm/h</span>
        </div>
      )}
      {resumo.fazer.length > 0 ? (
        <div style={{ flex: "none", margin: "14px 52px 20px", background: COR.claro, borderRadius: 24, padding: "16px 24px 18px" }}>
          <div style={{ fontWeight: 700, fontSize: 26, marginBottom: 8 }}>O que fazer</div>
          <div style={{ display: "flex", gap: 22 }}>
            {resumo.fazer.map((f, i) => (
              <div key={i} style={{ flex: 1, minWidth: 0, display: "flex", gap: 12, alignItems: "center", fontWeight: 500, fontSize: 21, lineHeight: "27px" }}>
                <Icone nome={f.icone} size={46} color={COR.laranja} w={2} />
                <span style={{ minWidth: 0 }}>{f.texto}</span>
              </div>
            ))}
          </div>
        </div>
      ) : <div style={{ flex: "none", height: 18 }} />}
      <Rodape altura={158} fonte>
        <div style={{ fontSize: 19, fontWeight: 500 }}>Emergência, ligue:</div>
        <div style={{ display: "flex", gap: 26, marginTop: 2 }}>
          {[["193", "Bombeiros"], ["199", "Defesa Civil"]].map(([n, q]) => (
            <div key={n}>
              <div style={{ fontWeight: 800, fontSize: 46, lineHeight: "48px", color: "#ff8a4a" }}>{n}</div>
              <div style={{ fontSize: 18 }}>{q}</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 18, marginTop: 4, whiteSpace: "nowrap" }}>Siga: <b>{PERFIS.join("  ·  ")}</b></div>
      </Rodape>
    </Folha>
  );
}

/** Editor do resumo (`children`) ao lado da imagem, que muda enquanto se digita, e a legenda embaixo. O botão baixa a imagem E copia a legenda, para as
 * duas saírem sempre juntas. */
export default function AvisoArte({ aviso, resumo, legendaTexto, nomeSistema, children }: { aviso: AvisoMet; resumo: ResumoAviso; legendaTexto: string; nomeSistema: (id: string) => string; children: ReactNode }) {
  const [escala, setEscala] = useState<boolean | null>(null);
  const [copiada, setCopiada] = useState<"sim" | "falhou" | null>(null);
  const comEscala = escala ?? aviso.icones.includes("chuva");
  const arte = useMemo(() => <ArteAviso aviso={aviso} resumo={resumo} nomeSistema={nomeSistema} legenda={comEscala} />, [aviso, resumo, nomeSistema, comEscala]);
  const bloqueio = !aviso.texto.trim()
    ? "Escreva o texto original do aviso: ele vai na legenda da publicação."
    : !resumo.titulo.trim() || !resumo.esperar.some((e) => e.texto.trim())
      ? "Preencha ao lado o resumo da imagem (título e pelo menos um item de “O que esperar”)."
      : resumoPassouDoLimite(resumo)
        ? "Há texto acima do limite no resumo (contador em vermelho). Encurte para liberar a imagem."
        : null;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(legendaTexto);
      setCopiada("sim");
    } catch {
      setCopiada("falhou");
    }
  };
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="min-w-[300px] flex-1 basis-[420px]">{children}</div>
      <QuadroArte
        telegram={{ tipo: "aviso", titulo: `Aviso meteorológico nº ${aviso.numero}/${aviso.ano}`, legenda: legendaTexto }}
        arquivo={`aviso-meteorologico-${aviso.numero}-${aviso.ano}.png`} rotulo="Baixar imagem e copiar legenda" bloqueio={bloqueio} aoBaixar={copiar}
        avisoEstouro="O resumo não coube na imagem. Encurte os textos de “O que esperar” ou tire um item."
      >
        {arte}
      </QuadroArte>
      <div className="w-full space-y-2 text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={comEscala} onChange={(e) => setEscala(e.target.checked)} /> Mostrar a escala de chuva na imagem
        </label>
        <div className="flex items-center justify-between">
          <span className="font-semibold">Legenda da publicação <span className="font-normal text-gray-500">(texto original do aviso)</span></span>
          <button type="button" onClick={copiar} className="rounded border px-2 py-0.5 font-semibold hover:bg-gray-50">Copiar legenda</button>
        </div>
        {copiada === "sim" && <p className="text-emerald-700">Legenda copiada. Cole na publicação junto com a imagem.</p>}
        {copiada === "falhou" && <p className="text-red-600">O navegador não deixou copiar. Selecione o texto abaixo e copie.</p>}
        <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap rounded border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed text-gray-800">{legendaTexto}</pre>
        <p className={legendaTexto.length > 2200 ? "font-semibold text-red-600" : "text-gray-500"}>
          {legendaTexto.length} caracteres (o Instagram aceita até 2.200){legendaTexto.length > 2200 ? ": passou do limite" : ""}
        </p>
      </div>
    </div>
  );
}
