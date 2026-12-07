/** Tipografia e espaçamento comuns às tabelas de chuva (Precipitação, tabelas por fonte e CEMADEN/MCTIC) — 02/12/2026.
 * Referência: a tabela "Monitoramento dos rios" (fonte pequena e linhas baixas no celular, crescendo no tablet e no
 * computador; números com largura fixa de dígito para alinhar). Quatro degraus: celular (< 640 px), tablet (640–1023 px),
 * notebook/PC comum (1024–1535 px, ex.: 1280×720 e 1366×768) e monitor largo (≥ 1536 px, ex.: 1920×1080). */

/** Classe da <table>. Bordas finas; a fonte cresce com a tela. */
export const TABELA = "border-collapse text-[11px] leading-tight sm:text-xs lg:text-[13px] 2xl:text-sm [&_td]:border [&_td]:border-gray-200 [&_th]:border [&_th]:border-gray-300";

/** Cabeçalho: sem caixa alta (economiza largura e lê melhor), negrito, fixo no topo. */
export const TH = "sticky top-0 z-20 cursor-pointer select-none whitespace-normal break-words bg-gray-100 py-1 align-bottom text-[10px] font-semibold leading-tight text-gray-700 sm:py-1.5 sm:text-[11px] lg:text-xs 2xl:text-[13px]";

/** Texto numa linha só, cortado com "…" (o título da célula mostra tudo) — evita que uma coluna de texto lá no fim
 * (REDEC, Fonte) dobre a altura da linha inteira. */
export const TD_UMA_LINHA = "overflow-hidden text-ellipsis whitespace-nowrap px-1.5 py-0.5 align-middle sm:px-2 sm:py-1";

/** "BAIXADA LITORÂNEA" → "Baixada Litorânea"; "SUL I" → "Sul I" (mais estreito e mais legível que caixa alta). */
export function nomeRedec(r: string): string {
  if (!r) return "—";
  if (r.startsWith("OUTROS ESTADOS")) return r.replace("OUTROS ESTADOS", "Outros estados");
  return r
    .toLowerCase()
    .replace(/(^|[\s/-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(i{1,3})$/i, (x) => x.toUpperCase());
}

/** Cabeçalho da coluna que está ordenando a tabela. */
export const TH_ORDENADA = "bg-blue-100 text-blue-900";

/** Célula numérica (mm e outras grandezas). */
export const TD_NUM = "whitespace-nowrap px-1 py-0.5 text-right tabular-nums sm:px-1.5 sm:py-1";

/** Célula de texto. */
export const TD_TXT = "whitespace-normal break-words px-1.5 py-0.5 align-middle leading-tight sm:px-2 sm:py-1";

/** Data/hora curta: "01/12 22:24" (o título da célula mostra a data completa). */
export function horaCurta(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso)
      .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      .replace(",", "");
  } catch {
    return iso;
  }
}

export function horaCompleta(iso: string | null): string {
  if (!iso) return "sem leitura";
  try {
    return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return iso;
  }
}

/** Versão curta para colunas estreitas (imagens): "Outros · SP". */
export function nomeRedecCurto(r: string): string {
  return r.startsWith("OUTROS ESTADOS") ? r.replace("OUTROS ESTADOS", "Outros") : nomeRedec(r);
}
