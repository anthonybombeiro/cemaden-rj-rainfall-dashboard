/** Boletim extraordinário: contrato da API (backend: core/boletim.py e api/boletim_views.py) e texto pronto. Documentação: docs/boletim-extraordinario.md. */
import { pedir } from "@/lib/avisosRisco";
import { ConteudoPanorama, MapaRisco } from "@/lib/briefing";
import { fmtMm } from "@/lib/producaoMet";

export type ModoChuva = "24h" | "1h";
export type ItemChuva = { station_id: number; municipio: string; estacao: string; regiao: string; valor: number; fonte_rotulo: string };
export type ChuvaBoletim = {
  modo: ModoChuva; inicio: string; fim: string; faixas: { rotulo: string; itens: ItemChuva[] }[];
  fora: { station_id: number; estacao: string; municipio: string; valor: number; modo?: ModoChuva; por: string; em: string }[];
  /** Estações com leitura no período: zero = rede sem dado, e não falta de chuva. */
  com_leitura: number;
  /** `mudou`: chegou ou foi corrigida leitura depois da validação. */
  validada: { por: string; em: string } | null; mudou: boolean;
};
/** `texto` é o que sai; `painel`, o que o painel sugere agora. Risco novo no servidor aparece aqui sem mudar a tela. */
export type SecaoBoletim = { grupo: "risco" | "atividade"; campo: string; titulo: string; texto: string; painel: string; editado: boolean; nota: string; mapa: MapaRisco | null };
export type ResumoBoletim = { id: number; numero: number | null; ano: number; data: string; referencia: string; enviado_em: string | null; importado: boolean };
export type Boletim = ResumoBoletim & {
  texto_original: string; enviado_por: string; atualizado_por: string; atualizado_em: string; repetido_em: string | null;
  /** Ausentes nos importados do Telegram, que só têm o texto. */
  panorama?: { inicio: string; fim: string; conteudo: ConteudoPanorama; por: string; em: string } | null; secoes?: SecaoBoletim[]; chuva?: ChuvaBoletim;
};
export type BoletinsDoDia = { data: string; boletins: ResumoBoletim[]; aberto: ResumoBoletim | null; ano: number; proximo: number };

const RAIZ = "/boletins/";
export const fetchBoletins = (data?: string) => pedir<BoletinsDoDia>(data ? `?data=${data}` : "", undefined, "GET", RAIZ);
export const fetchBoletim = (id: number) => pedir<Boletim>(`${id}/`, undefined, "GET", RAIZ);
export const criarBoletim = () => pedir<Boletim>("", {}, "POST", RAIZ);
export const mudarBoletim = (id: number, d: { numero?: string; chuva_modo?: ModoChuva; chuva_fim?: string | null; textos?: Record<string, string | null> }) => pedir<Boletim>(`${id}/`, d, "PATCH", RAIZ);
export const descartarBoletim = (id: number) => pedir<null>(`${id}/`, {}, "DELETE", RAIZ);
export const acaoBoletim = (id: number, acao: "atualizar" | "tirar" | "devolver" | "validar" | "enviar" | "desfazer", d: { station_id?: number } = {}) => pedir<Boletim>(`${id}/${acao}/`, d, "POST", RAIZ);

export const horaH = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h").replace(/h00$/, "h");
const horaMin = (iso: string) => `${new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h")}min`;
const diaMesDe = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const mesmoDia = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();
/** "até as 06h" ou, em outro dia, "até as 06h de 31/12" */
export const ateAs = (fim: string, base: string) => `até as ${horaH(fim)}${mesmoDia(fim, base) ? "" : ` de ${diaMesDe(fim)}`}`;
export const numeroBoletim = (b: Pick<ResumoBoletim, "numero" | "ano">) => (b.numero ? `nº ${b.numero}/${b.ano}` : `sem número (${b.ano})`);
export const tituloChuva = (c: ChuvaBoletim, base: string) => `Acumulados em ${c.modo === "1h" ? "1 hora" : "24 horas"} (${ateAs(c.fim, base)})`;

/** Título da faixa como a equipe escreve: "ACUMULADOS ACIMA DE 100 mm/24h"; se a janela não termina na hora do boletim, diz qual é. */
const tituloFaixa = (rotulo: string, c: ChuvaBoletim, base: string) => {
  const janela = new Date(c.fim).getTime() === new Date(base).getTime() ? "" : ` (${c.modo === "1h" ? `das ${horaH(c.inicio)} às ${horaH(c.fim)}` : ateAs(c.fim, base)})`;
  return `ACUMULADOS ${rotulo.replace(/ mm$/, "").toUpperCase()} mm/${c.modo}${janela}:`;
};

/** Texto no modelo do nº 43/2026. `*negrito*` é do WhatsApp; no envio ao Telegram os asteriscos saem. Seção sem conteúdo não entra. */
export function textoBoletim(b: Boletim): string {
  const { panorama: p, secoes = [], chuva: c } = b;
  const bloco = (titulo: string, texto: string) => (texto.trim() ? [`*${titulo}*`, texto.trim(), ""] : []);
  const doGrupo = (grupo: SecaoBoletim["grupo"]) => secoes.filter((s) => s.grupo === grupo).flatMap((s) => bloco(s.titulo.toUpperCase().replace("(DCA/CELL BROADCAST)", "(DCA/Cell Broadcast)"), s.texto));
  const faixas = (c?.faixas ?? []).filter((f) => f.itens.length);
  const redes = faixas.flatMap((f) => f.itens.map((i) => i.fonte_rotulo));
  return [
    "SEDEC-RJ", "CEMADEN-RJ", "", `*BOLETIM EXTRAORDINÁRIO ${b.numero ? `Nº ${b.numero}/${b.ano}` : ""}*`, `DATA: ${new Date(b.referencia).toLocaleDateString("pt-BR")}`, `HORA: ${horaMin(b.referencia)}`, "",
    ...(p ? [...bloco("CENÁRIO ATUAL", p.conteudo.atual_texto), ...bloco(`CENÁRIO FUTURO ATÉ AS ${ateAs(p.fim, b.referencia).slice(7)}`, p.conteudo.futuro_texto)] : []),
    ...doGrupo("risco"),
    ...faixas.flatMap((f) => bloco(tituloFaixa(f.rotulo, c!, b.referencia), f.itens.map((i) => `${i.regiao} - ${i.municipio} - ${fmtMm(i.valor)} mm - ${i.fonte_rotulo}`).join("\n"))),
    ...doGrupo("atividade"), `FONTE: ${[...new Set(["CEMADEN-RJ", ...redes])].join("; ")}`,
  ].join("\n");
}
