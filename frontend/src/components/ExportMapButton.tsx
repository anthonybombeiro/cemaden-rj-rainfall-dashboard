"use client";

import { RefObject, useRef, useState } from "react";

import BotaoCompartilhar from "@/components/BotaoCompartilhar";
import RiskChoroplethMap, { NomesRisco, OPCOES_NOMES, RiskMapHandle, Selecao } from "@/components/RiskChoroplethMap";
import ShareModal from "@/components/ShareModal";
import { RISK_ALERT_TIPO_FILE_CODE, RiskAlert, RiskAlertTipo } from "@/lib/api";
import { ShareData } from "@/lib/shareExport";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "A", "A e B", "A, B e C". */
function listaComE(itens: string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** Linhas da legenda do texto: quem está em risco muito alto e alto (na Geologia, também moderado). Geológico e hidrológico têm risco por município; meteorológico e incêndio só por regional (REDEC). */
function linhasDeRisco(tipo: RiskAlertTipo, redecAlerts: RiskAlert[], municipioAlerts: RiskAlert[]): string {
  const porMunicipio = tipo === "geologico" || tipo === "hidrologico";
  const fonte = porMunicipio ? municipioAlerts : redecAlerts;
  const nome = (a: RiskAlert) => (porMunicipio ? a.municipio : a.redec);
  const lista = (risco: RiskAlert["risco"]) => Array.from(new Set(fonte.filter((a) => a.risco === risco).map(nome))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const muitoAlto = lista("muito_alto");
  const alto = lista("alto");
  const moderado = tipo === "geologico" ? lista("moderado") : [];
  const onde = porMunicipio ? "" : " (regionais)";
  const linhas: string[] = [];
  if (muitoAlto.length) linhas.push(`Risco Muito Alto${onde}: ${listaComE(muitoAlto)}`);
  if (alto.length) linhas.push(`Risco Alto${onde}: ${listaComE(alto)}`);
  if (moderado.length) linhas.push(`Risco Moderado: ${listaComE(moderado)}`);
  if (!linhas.length) linhas.push(porMunicipio ? `Nenhum município em risco ${tipo === "geologico" ? "moderado, " : ""}alto ou muito alto.` : "Nenhuma regional em risco alto ou muito alto.");
  return linhas.join("\n");
}

const CHIP = "rounded-full px-3 py-1 font-semibold";
const CHIP_SOLTO = "bg-gray-100 text-gray-700 hover:bg-gray-200";

/** Zoom e nomes do mapa da imagem: ficam acima da prévia, fora do cartão exportado. */
function ControlesImagem({ mapa, nomes, onNomes }: { mapa: RefObject<RiskMapHandle | null>; nomes: NomesRisco; onNomes: (n: NomesRisco) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-gray-500">Zoom:</span>
      <button type="button" aria-label="Reduzir o mapa" onClick={() => mapa.current?.zoom(1 / 1.4)} className={`${CHIP} ${CHIP_SOLTO}`}>−</button>
      <button type="button" aria-label="Ampliar o mapa" onClick={() => mapa.current?.zoom(1.4)} className={`${CHIP} ${CHIP_SOLTO}`}>+</button>
      <button type="button" onClick={() => mapa.current?.todo()} className={`${CHIP} ${CHIP_SOLTO}`}>estado todo</button>
      <span className="ml-1 text-gray-500">Nomes:</span>
      {OPCOES_NOMES.map((o) => (
        <button key={o.rotulo} type="button" aria-pressed={nomes === o.valor} onClick={() => onNomes(o.valor)} className={`${CHIP} ${nomes === o.valor ? "bg-blue-600 text-white" : CHIP_SOLTO}`}>{o.rotulo}</button>
      ))}
    </div>
  );
}

/** Botão "Exportar" dos mapas de risco: abre o mesmo modal "Compartilhar" das demais artes (informativo, recomendação, tabelas),
 * com cabeçalho azul e logos, mapa no corpo, legenda e rodapé padrão; dali baixa/copia a imagem, copia o texto ou compartilha.
 * O mapa abre com o zoom, os nomes e a seleção de REDEC ou município que estão na tela, e dá para mudar o zoom e os nomes ali mesmo (roda, arrastar
 * ou botões) antes de baixar, copiar ou enviar. `teste`: mapa de Produção → Avisos e alertas, que sai marcado como sem validade operacional. */
export default function ExportMapButton({
  mapa,
  titulo,
  tipo,
  legendaItens,
  atualizadoTexto,
  redecAlerts,
  municipioAlerts,
  municipioRedecMap,
  selecao = null,
  teste = false,
  disabled = false,
  texto,
}: {
  mapa: () => RiskMapHandle | null;
  titulo: string;
  /** Usado só pro nome do arquivo baixado (código curto: hidro/geo/meteoro/fogo). */
  tipo: RiskAlertTipo;
  legendaItens: { cor: string; rotulo: string }[];
  atualizadoTexto: string;
  /** Alertas por REDEC e por município do tipo exportado: servem para listar, no texto, quem está em risco alto e muito alto. */
  redecAlerts: RiskAlert[];
  municipioAlerts: RiskAlert[];
  municipioRedecMap: Record<string, string>;
  selecao?: Selecao;
  teste?: boolean;
  disabled?: boolean;
  /** Texto que vai com a imagem no lugar da lista de riscos (ex.: o do aviso que acabou de ser registrado). */
  texto?: string;
}) {
  const [inicial, setInicial] = useState<ReturnType<RiskMapHandle["estado"]> | null>(null);
  const [nomes, setNomes] = useState<NomesRisco>(null);
  const mapaImagem = useRef<RiskMapHandle>(null);
  const [erro, setErro] = useState<string | null>(null);

  const abrir = () => {
    const estado = mapa()?.estado();
    if (!estado) { setErro("Mapa ainda não carregou"); return; }
    setErro(null);
    setNomes(estado.nomes);
    setInicial(estado);
  };

  const dados: ShareData | null = inicial === null ? null : (() => {
    const agora = new Date();
    const stamp = [agora.getFullYear(), pad2(agora.getMonth() + 1), pad2(agora.getDate()), pad2(agora.getHours()), pad2(agora.getMinutes())].join("-");
    const nomeTitulo = `${teste ? "TESTE: " : ""}Monitoramento ${tipo === "meteorologico" ? "da" : "do"} ${titulo}`; // "da Severidade Meteorológica", "do Risco …"
    const emDia = /^Atualizad/i.test(atualizadoTexto); // senão, é o aviso de risco desatualizado (RiscoDefasado.tsx)
    const dataHora = atualizadoTexto.replace(/^Atualizado em\s*/i, "");
    return {
      titulo: nomeTitulo,
      dataHora,
      rotuloData: emDia ? "Atualizado em" : "Pode estar desatualizado",
      colunas: [],
      linhas: [],
      fonteTexto: teste ? "CEMADEN-RJ - SEDEC · ambiente de teste, sem validade operacional" : "Fonte: CEMADEN-RJ - SEDEC",
      telegram: { tipo: "risco", ...(teste ? { aviso: "Este mapa é do ambiente de teste e sai marcado assim na imagem e no texto. Confira os grupos antes de enviar." } : {}) },
      nomeArquivo: `cemaden-rj-${RISK_ALERT_TIPO_FILE_CODE[tipo]}${teste ? "-teste" : ""}-${stamp}`,
      proporcoes: ["1:1", "4:3"],
      semRolagem: true,
      textoComImagem: true,
      corpoPor: () => (
        <div className="flex h-full flex-col">
          {teste && <p className="mb-2 shrink-0 rounded border-2 border-amber-500 bg-amber-50 py-1 text-center text-[17px] font-bold text-amber-900">EM TESTE, sem validade operacional</p>}
          <div className="min-h-0 flex-1">
            <RiskChoroplethMap ref={mapaImagem} compact zoom semControles tipo={tipo} redecAlerts={redecAlerts} municipioAlerts={municipioAlerts} municipioRedecMap={municipioRedecMap} selecao={selecao} onSelecaoChange={() => {}} vistaInicial={inicial.vista} nomes={nomes} escalaRotulo={1.35} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-5 gap-y-1 pt-2 text-[15px] text-gray-700">
            {legendaItens.map((l) => (
              <span key={l.rotulo} className="flex items-center gap-1.5">
                <span className="inline-block h-4 w-4 rounded-sm border border-black/10" style={{ background: l.cor }} />
                {l.rotulo}
              </span>
            ))}
          </div>
        </div>
      ),
      textoPronto: texto ?? `*${nomeTitulo}*
${emDia ? atualizadoTexto : `⚠️ Pode estar desatualizado. ${atualizadoTexto}.`}

${linhasDeRisco(tipo, redecAlerts, municipioAlerts)}${teste ? "\n\nEm teste, sem validade operacional." : ""}`,
      topo: <ControlesImagem mapa={mapaImagem} nomes={nomes} onNomes={setNomes} />,
    };
  })();

  return (
    <div className="relative">
      <BotaoCompartilhar disabled={disabled} onClick={abrir} title="Gerar imagem e texto deste mapa para compartilhar no Telegram/WhatsApp" />
      {erro && <div className="absolute right-0 z-30 mt-1 w-44 rounded bg-red-50 p-1.5 text-[10px] text-red-600 shadow">{erro}</div>}
      {dados && <ShareModal data={dados} onClose={() => setInicial(null)} />}
    </div>
  );
}
