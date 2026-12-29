/** Tipos e utilitários pro recurso "Compartilhar" (2026-09-29, pedido do
 * usuário: "gerar tabelas exportáveis para Telegram e WhatsApp, no modelo
 * print ou no modelo texto"). Cada tabela monta seu próprio `ShareData`
 * (colunas + linhas JÁ curadas — poucas colunas, top N pela ordenação
 * atual) e entrega pro <ShareModal> genérico, que sabe gerar a imagem
 * (html-to-image sobre o card renderizado) e o texto (monoespaçado,
 * pronto pra colar). Ver ShareModal.tsx. */

export type ShareColuna = {
  chave: string;
  rotulo: string;
  alinhamento?: "left" | "right" | "center";
  /** Largura da coluna na IMAGEM, em % da tabela (2026-10-01, pedido do
   * usuário: município/estação legíveis, o resto mais compacto). Sem
   * isso, o ShareModal divide a largura igualmente entre as colunas. */
  larguraPct?: number;
};
export type ShareLinha = {
  valores: Record<string, string>;
  /** Cor de fundo da linha (mesma lógica das tabelas, ex: faixa de chuva/vento/gatilho). */
  bg?: string;
  text?: string;
  /** Imagem (URL) a mostrar no começo de uma célula: `{ chave da coluna: src }`. O texto copiado continua usando `valores` (com emoji). */
  icones?: Record<string, string>;
};
/** Um grupo pro texto WhatsApp/Telegram agrupado (ex: faixas de rajada —
 * Muito forte/Forte/Moderada/Fraca/Atrasada). `chave` tem que bater com o
 * valor de `linhas[i].valores[agruparPor.chave]`. */
export type ShareGrupo = { chave: string; rotulo: string; emoji: string };
export type Proporcao = "1:1" | "4:3" | "3:4";
export const ALTURA_POR_PROPORCAO: Record<Proporcao, number> = { "1:1": 760, "4:3": 570, "3:4": 1013 };

export type ShareData = {
  titulo: string;
  /** Ex: "22/09/2026 17:23:15" — já formatado, fuso America/Sao_Paulo. Pro
   * texto/imagem — usar o horário real do DADO (última leitura), não o
   * horário em que o usuário clicou em "Compartilhar" (2026-10-01, pedido
   * do usuário: a legenda não pode mostrar "hora do envio"). */
  dataHora: string;
  colunas: ShareColuna[];
  linhas: ShareLinha[];
  legenda?: { cor: string; rotulo: string }[];
  /** Texto de rodapé, ex: "Fonte: INMET, REDEMET, Wunderground". */
  fonteTexto: string;
  /** Nome de arquivo sugerido (sem extensão) pra imagem/texto baixados. */
  nomeArquivo: string;
  /** Formato de texto WhatsApp-nativo (2026-10-01, pedido do usuário: o
   * bloco monoespaçado "fica horrível" no celular — quebra linha e perde o
   * alinhamento). Quando definido, `gerarTextoCompartilhavel` agrupa as
   * linhas por `valores[chave]`, com um cabeçalho emoji por grupo, e cada
   * linha vira uma entrada compacta (sem tabela) usando só as colunas de
   * `colunasTexto` (se não vier, usa as mesmas de `colunas`). Sem isso, cai
   * no formato antigo (tabela monoespaçada entre ```), ainda usado pelas
   * tabelas que não migraram pro formato novo. */
  agruparPor?: { chave: string; grupos: ShareGrupo[] };
  colunasTexto?: ShareColuna[];
  /** Limita quantas das `linhas` (já ordenadas) entram no texto agrupado
   * (2026-10-01, pedido do usuário: a IMAGEM pode ter quantas linhas
   * couberem bem no card — mais do que cabe de forma legível num texto de
   * WhatsApp/Telegram). Sem isso, usa todas as `linhas`. Não afeta a
   * imagem/tabela, só o texto. */
  limiteTexto?: number;
  /** Compartilhar um GRÁFICO (07/10/2026): quando vem, o card mostra este conteúdo no lugar da
   * tabela e `textoPronto` é o texto para copiar/enviar (`gerarTextoCompartilhavel` é ignorado). */
  corpo?: import("react").ReactNode;
  textoPronto?: string;
  /** Segundo texto, curto, só para colar sem imagem (botões "texto curto"). O `textoPronto` atual continua como está. */
  textoCurto?: string;
  /** Rótulo antes de `dataHora` no cabeçalho do card (padrão "Dados de"). */
  rotuloData?: string;
  /** Formatos oferecidos para a imagem (o primeiro é o padrão): 1:1 (760×760), 4:3 (760×570) e 3:4 (760×1013). Com `corpoPor`, o corpo se adapta ao formato. */
  proporcoes?: Proporcao[];
  corpoPor?: (p: Proporcao) => import("react").ReactNode;
  /** Cabeçalho do card com duas linhas de texto próprias (no lugar de título e data), ex.: o título do painel. */
  cabecalho?: [string, string];
  /** Cabeçalho do card com letras maiores (título 24 px, data 18 px), para artes lidas de longe, como o informativo. */
  cabecalhoGrande?: boolean;
  /** No celular, o botão de compartilhar a imagem leva junto o texto como legenda (WhatsApp/Telegram). */
  textoComImagem?: boolean;
  /** Controles acima da prévia (ex.: escolha do radar). */
  topo?: import("react").ReactNode;
  /** Prévia reduzida para caber na tela, sem barras de rolagem (a imagem exportada continua no tamanho real). */
  semRolagem?: boolean;
  /** Botão "Enviar ao Telegram" (EnvioTelegram.tsx): tipo da mensagem, que define os grupos. `legenda`: texto que vai junto (padrão: o do compartilhar, quando
   * `textoComImagem`). `impedido`: por que ainda não dá para enviar. `enviar`: troca o envio padrão. */
  telegram?: { tipo: import("@/lib/telegram").TipoTelegram; titulo?: string; legenda?: string; impedido?: string; rotulo?: string; aviso?: string; enviar?: (imagens: Blob[], destinos: number[]) => Promise<import("@/lib/telegram").Difusao | null> };
  /** Botões extras na barra de ações do modal (ex.: "Registrar envio"). */
  acoes?: import("react").ReactNode;
  /** Texto de destaque acima da tabela (ex.: texto geral do estado na previsão): aparece num cartão no card e abre o texto copiado. */
  destaque?: string;
};

/** Texto WhatsApp-nativo: negrito (*texto*), emojis de círculo por grupo
 * (mesma cor da legenda, sem precisar de imagem) e uma linha compacta por
 * estação — pensado pra ser lido direto no celular, sem monoespaçado. */
function gerarTextoAgrupado(data: ShareData): string {
  const { chave, grupos } = data.agruparPor!;
  const colunas = data.colunasTexto ?? data.colunas;
  const linhas = [`*${data.titulo}*`, `🕐 Dados de: ${data.dataHora}`, ""];
  const linhasFonte = data.limiteTexto ? data.linhas.slice(0, data.limiteTexto) : data.linhas;

  for (const grupo of grupos) {
    const doGrupo = linhasFonte.filter((l) => l.valores[chave] === grupo.chave);
    if (doGrupo.length === 0) continue;
    linhas.push(`${grupo.emoji} *${grupo.rotulo}*`);
    for (const l of doGrupo) {
      const partes = colunas.map((c) => l.valores[c.chave] ?? "").filter(Boolean);
      // Primeira coluna = destaque (ex: município), resto em itálico — só
      // a ÚLTIMA (ex: rajada) fica em negrito, pra chamar atenção no scan
      // rápido do grupo (todo mundo já sabe a faixa pelo cabeçalho acima).
      if (partes.length === 0) continue;
      const [primeira, ...resto] = partes;
      const destaque = resto.pop();
      const meio = resto.length > 0 ? ` (${resto.join(", ")})` : "";
      linhas.push(`▪️ *${primeira}*${meio}${destaque ? ` — ${destaque}` : ""}`);
    }
    linhas.push("");
  }

  linhas.push(`📡 ${data.fonteTexto}`);
  return linhas.join("\n");
}

/** Bloco de texto monoespaçado com colunas alinhadas por padding — formato
 * antigo, mantido pras tabelas que ainda não migraram pro agrupado (ver
 * `agruparPor` acima). */
function gerarTextoTabela(data: ShareData): string {
  const larguras = data.colunas.map((c) =>
    Math.max(c.rotulo.length, ...data.linhas.map((l) => (l.valores[c.chave] ?? "").length)),
  );
  const pad = (texto: string, largura: number, alinhamento: ShareColuna["alinhamento"] = "left") => {
    const falta = Math.max(0, largura - texto.length);
    if (alinhamento === "right") return " ".repeat(falta) + texto;
    if (alinhamento === "center") {
      const esq = Math.floor(falta / 2);
      return " ".repeat(esq) + texto + " ".repeat(falta - esq);
    }
    return texto + " ".repeat(falta);
  };

  const linhaCabecalho = data.colunas.map((c, i) => pad(c.rotulo, larguras[i], c.alinhamento)).join(" | ");
  const separador = larguras.map((l) => "-".repeat(l)).join("-+-");
  const linhasTexto = data.linhas.map((l) =>
    data.colunas.map((c, i) => pad(l.valores[c.chave] ?? "", larguras[i], c.alinhamento)).join(" | "),
  );

  return [
    `*${data.titulo}*`,
    data.dataHora,
    "```",
    linhaCabecalho,
    separador,
    ...linhasTexto,
    "```",
    data.fonteTexto,
  ].join("\n");
}

export function gerarTextoCompartilhavel(data: ShareData): string {
  if (data.textoPronto) return data.textoPronto;
  const base = data.agruparPor ? gerarTextoAgrupado(data) : gerarTextoTabela(data);
  return data.destaque ? `${data.destaque}\n\n${base}` : base;
}

export async function copiarParaAreaDeTransferencia(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Copia a IMAGEM (PNG) pra área de transferência (pedido do usuário,
 * 2026-10-01: colar direto no WhatsApp Web/Telegram Desktop com Ctrl+V,
 * sem precisar baixar e anexar o arquivo manualmente). Suporte: Chrome/Edge
 * desktop e Android de boa; Firefox e Safari antigo não implementam
 * `ClipboardItem` com imagem — `false` aí, UI cai pro "Baixar imagem". */
export async function copiarImagemParaAreaDeTransferencia(blob: Blob): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined") return false;
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Mobile de verdade (toque, não só viewport estreito) — a Web Share API
 * com arquivo EXISTE em alguns navegadores desktop (Edge/Chrome), mas não
 * tem pra onde mandar (não abre o WhatsApp Desktop/Telegram Desktop como
 * "app" de destino), então o botão só confunde lá (pedido do usuário,
 * 2026-10-01: "não funciona corretamente no desktop"). */
export function ehDispositivoMovel(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** Folga para diferença de relógio entre a fonte e o aparelho de quem compartilha. */
const FOLGA_FUTURO_MS = 2 * 60_000;

/** Hora de leitura adiantada em relação a agora (05/12/2026: o CEMADEN Nacional publicou leituras até 26 min no futuro e o cabeçalho das
 * imagens saía com essa hora). Nenhum compartilhamento deve usar nem mostrar uma hora assim. */
export function horaNoFuturo(iso: string | null | undefined): boolean {
  return !!iso && Date.parse(iso) > Date.now() + FOLGA_FUTURO_MS;
}
