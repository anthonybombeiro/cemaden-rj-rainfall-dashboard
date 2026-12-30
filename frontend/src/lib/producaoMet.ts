/** Produção da Meteorologia (03/11/2026): acumulados em 24 h, calendário de chuva, alertas de limiar, aviso meteorológico, checklist do plantão
 * e livro de ocorrências. Regras no backend (api/meteorologia_views.py, core/plantao.py). Documentação: docs/meteorologia-producao.md. */
import { API_BASE_URL, getJson } from "@/lib/api";

function csrf(): string | null {
  const m = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export async function enviar<T>(caminho: string, metodo: "POST" | "PATCH", corpo?: unknown): Promise<T> {
  const token = csrf();
  const res = await fetch(`${API_BASE_URL}${caminho}`, {
    method: metodo,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(token ? { "X-CSRFToken": token } : {}) },
    body: JSON.stringify(corpo ?? {}),
  });
  const dados = await res.json().catch(() => null);
  if (!res.ok) throw new Error(dados?.detail ?? `Falha na requisição: HTTP ${res.status}`);
  return dados as T;
}

/** "SUL II" -> "Sul II" (algarismos romanos ficam em maiúsculas). */
export const nomeRegiao = (r: string) => r.split(" ").map((p) => (p === "I" || p === "II" ? p : p.charAt(0) + p.slice(1).toLowerCase())).join(" ");
const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");
export const dataBr = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
export const dataCurta = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a.slice(2)}`;
};
/** Data em que começou o plantão em andamento: ele vai das 07 h às 07 h. */
export const plantaoAtual = () => new Date(Date.now() - 7 * 3_600_000).toLocaleDateString("sv-SE");
/** Valor para <input type="datetime-local"> (hora local do navegador). */
export const paraInputLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ---------------------------------------------------------------- acumulados 24 h
export type ItemAcumulado = { posicao: number; station_id: number; regiao: string; regiao_nome: string; municipio: string; estacao: string; valor: number; fonte: string; fonte_rotulo: string };
/** Dado tirado só da publicação (não é suspensão: o painel continua usando), com quem tirou e quem devolveu. Fica gravado no servidor. */
export type RetiradaAcumulado = {
  id: number; station_id: number | null; estacao: string; municipio: string; valor: number; janela_fim: string;
  tirado_por: string; tirado_em: string; devolvido_por: string; devolvido_em: string | null;
};
export type Acumulados = {
  ref: string; inicio: string; fim: string; janela_h: number; itens: ItemAcumulado[]; fora: RetiradaAcumulado[]; municipios_com_chuva: number;
  estacoes_acima_limiar: number; limiar_mm: number; tabela_recomendada: boolean; legenda: string;
};
export const fetchAcumulados = (ref?: string, n = 10) => getJson<Acumulados>(`/meteorologia/acumulados/?n=${n}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`);
export const tirarDaPublicacao = (ref: string, station_id: number) => enviar<RetiradaAcumulado>("/meteorologia/acumulados/retiradas/", "POST", { ref, station_id });
export const devolverAPublicacao = (id: number) => enviar<RetiradaAcumulado>(`/meteorologia/acumulados/retiradas/${id}/devolver/`, "POST");
export const fetchRetiradas = (dias = 90) => getJson<{ retiradas: RetiradaAcumulado[] }>(`/meteorologia/acumulados/retiradas/?dias=${dias}`).then((r) => r.retiradas);

export const fmtMm = (v: number) => v.toFixed(1).replace(".", ",");
/** "03/11/2026 | 06H00" — título da arte. */
export function tituloAcumulados(a: Acumulados): string {
  const d = new Date(a.ref);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} | ${pad(d.getHours())}H${pad(d.getMinutes())}`;
}
export function textoAcumulados(a: Acumulados): string {
  const linhas = a.itens.map((i) => `${i.posicao}. ${i.municipio} (${i.regiao_nome}) — ${fmtMm(i.valor)} mm/24h — ${i.fonte_rotulo}`);
  return [`Principais acumulados em 24h — ${tituloAcumulados(a).replace(" | ", " ")}`, ...linhas, "", a.legenda].join("\n");
}

// ---------------------------------------------------------------- calendário de dias com chuva
export type DiaChuva = {
  data: string; max_mm: number; n_estacoes: number; por_regiao: Record<string, { max_mm: number; n_estacoes: number }>;
  estacoes: { estacao: string; municipio: string; regiao: string; fonte: string; mm: number }[];
};
export type CalendarioChuva = { mes: string; limiar: number; dias: DiaChuva[] };
export const fetchCalendarioChuva = (mes: string, limiar = 10) => getJson<CalendarioChuva>(`/resumo/chuva-calendario/?mes=${mes}&limiar=${limiar}`);

// ---------------------------------------------------------------- alertas de limiar
export type EstacaoLimiar = { estacao: string; municipio: string; regiao: string; fonte: string; mm?: number; pct?: number };
export type Limiares = {
  gerado_em: string;
  limiares: { chuva_1h_mm: number; estacoes_24h_mm: number; estacoes_24h_n: number; umidade_pct: number };
  chuva_1h: { ativo: boolean; n: number; estacoes: EstacaoLimiar[] };
  acumulado_24h: { ativo: boolean; n: number; estacoes: EstacaoLimiar[] };
  umidade: { ativo: boolean; n: number; regioes: string[]; estacoes: EstacaoLimiar[] };
};
export const fetchLimiares = () => getJson<Limiares>("/meteorologia/limiares/");

export type AlertaLimiar = { chave: "chuva_1h" | "acumulado_24h" | "umidade"; cor: string; titulo: string; acao: string; texto: string };
const lista = (xs: EstacaoLimiar[], f: (e: EstacaoLimiar) => string) => xs.slice(0, 6).map(f).join("; ") + (xs.length > 6 ? "…" : "");
/** Alertas ativos, com a ação do protocolo e um texto pronto para copiar. */
export function alertasDeLimiar(l: Limiares): AlertaLimiar[] {
  const out: AlertaLimiar[] = [];
  if (l.chuva_1h.ativo)
    out.push({
      chave: "chuva_1h", cor: "#dc2626", titulo: `Chuva acima de ${l.limiares.chuva_1h_mm} mm em 1 h`, acao: "Reportar no grupo 00 e avisar a meteorologista.",
      texto: `Chuva forte em 1 h (acima de ${l.limiares.chuva_1h_mm} mm): ${lista(l.chuva_1h.estacoes, (e) => `${e.estacao} (${e.municipio}) ${(e.mm ?? 0).toFixed(1).replace(".", ",")} mm`)}.`,
    });
  if (l.acumulado_24h.ativo)
    out.push({
      chave: "acumulado_24h", cor: "#ea580c", titulo: `${l.acumulado_24h.n} estações com ${l.limiares.estacoes_24h_mm} mm ou mais em 24 h`, acao: "Fazer a tabela de maiores acumulados.",
      texto: `${l.acumulado_24h.n} estações com ${l.limiares.estacoes_24h_mm} mm ou mais em 24 h: ${lista(l.acumulado_24h.estacoes, (e) => `${e.municipio} ${(e.mm ?? 0).toFixed(1).replace(".", ",")} mm`)}.`,
    });
  if (l.umidade.ativo)
    out.push({
      chave: "umidade", cor: "#ca8a04", titulo: `Umidade abaixo de ${l.limiares.umidade_pct}% em ${l.umidade.n} estação(ões)`, acao: "Avaliar o SMS de baixa umidade (procedimento 07).",
      texto: `Umidade relativa abaixo de ${l.limiares.umidade_pct}%: ${lista(l.umidade.estacoes, (e) => `${e.estacao} (${e.municipio}) ${e.pct}%`)}.`,
    });
  return out;
}

// ---------------------------------------------------------------- aviso meteorológico
export type EstadoAviso = "rascunho" | "emitido" | "cancelado";
export type IconeAviso = "chuva" | "vento" | "calor";
/** Resumo que vai na imagem do aviso. O texto original (`texto`) é o oficial e vai na legenda da publicação. */
export type ResumoAviso = { titulo: string; linha: string; esperar: { icone: string; titulo: string; texto: string }[]; fazer: { icone: string; texto: string }[] };
export const RESUMO_VAZIO: ResumoAviso = { titulo: "", linha: "", esperar: [], fazer: [] };
/** Limites do resumo (os mesmos do backend, `_resumo_aviso`): é o que cabe na imagem com letra legível. */
export const LIMITES_RESUMO = { titulo: 40, linha: 70, esperarN: 4, esperarTitulo: 45, esperarTexto: 170, fazerN: 3, fazerTexto: 60 };
/** Tamanho do texto como sai na imagem (sem as marcas de negrito). */
export const tamanhoResumo = (t: string) => t.replace(/\*\*/g, "").trim().length;
export const resumoPassouDoLimite = (r: ResumoAviso) => {
  const L = LIMITES_RESUMO;
  return (
    tamanhoResumo(r.titulo) > L.titulo || tamanhoResumo(r.linha) > L.linha || r.esperar.some((e) => tamanhoResumo(e.titulo) > L.esperarTitulo || tamanhoResumo(e.texto) > L.esperarTexto) ||
    r.fazer.some((f) => tamanhoResumo(f.texto) > L.fazerTexto)
  );
};
export type AvisoMet = {
  id: number; numero: number; ano: number; estado: EstadoAviso; vigencia_inicio: string; vigencia_fim: string; regioes: string[]; sistemas: string[];
  icones: IconeAviso[]; texto: string; resumo: Partial<ResumoAviso>; sms_texto: string; tv_texto: string; idap_enviado: boolean; idap_municipios: string[]; idap_protocolo: string;
  idap_enviado_em: string | null; motivo_cancelamento: string; criado_por: string; criado_em: string; emitido_por: string; emitido_em: string | null;
  historico: { em: string; por: string; acao: string }[];
};
export type EntradaAviso = Partial<Pick<AvisoMet, "vigencia_inicio" | "vigencia_fim" | "regioes" | "sistemas" | "icones" | "texto" | "resumo" | "sms_texto" | "tv_texto" | "idap_enviado" | "idap_municipios" | "idap_protocolo">>;
export const fetchAvisosMet = (ano?: number) => getJson<{ avisos: AvisoMet[] }>(`/avisos-meteorologicos/${ano ? `?ano=${ano}` : ""}`).then((r) => r.avisos);
export const fetchAvisoMet = (id: number) => getJson<AvisoMet>(`/avisos-meteorologicos/${id}/`);
export const criarAvisoMet = (d: EntradaAviso) => enviar<AvisoMet>("/avisos-meteorologicos/", "POST", d);
export const salvarAvisoMet = (id: number, d: EntradaAviso) => enviar<AvisoMet>(`/avisos-meteorologicos/${id}/`, "PATCH", d);
export const acaoAvisoMet = (id: number, acao: "emitir" | "cancelar" | "reabrir", motivo?: string) => enviar<AvisoMet>(`/avisos-meteorologicos/${id}/${acao}/`, "POST", { motivo });

export const numeroAviso = (a: Pick<AvisoMet, "numero" | "ano">) => `${pad(a.numero)}/${a.ano}`;
export const LEGENDA_CHUVA_AVISO = [
  { faixa: "0 – 4,9 mm", curta: "0 a 4,9", nomeCurto: "chuvisco e fraca", nome: "Chuvisco e chuva fraca", cor: "#9bd3f5" },
  { faixa: "5 – 24,9 mm", curta: "5 a 24,9", nomeCurto: "moderada", nome: "Chuva moderada", cor: "#4fa3e0" },
  { faixa: "25 – 49,9 mm", curta: "25 a 49,9", nomeCurto: "forte", nome: "Chuva forte", cor: "#f5a623" },
  { faixa: "≥ 50 mm", curta: "50 ou mais", nomeCurto: "muito forte", nome: "Chuva muito forte", cor: "#d0021b" },
];
/** "VÁLIDO A PARTIR DAS 09H DE 14/09/2026 ATÉ AS 09H DO DIA 15/09/2026" */
export function vigenciaAviso(a: Pick<AvisoMet, "vigencia_inicio" | "vigencia_fim">): string {
  const f = (iso: string) => {
    const d = new Date(iso);
    return { h: `${pad(d.getHours())}H${d.getMinutes() ? pad(d.getMinutes()) : ""}`, d: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` };
  };
  const i = f(a.vigencia_inicio);
  const fim = f(a.vigencia_fim);
  return `VÁLIDO A PARTIR DAS ${i.h} DE ${i.d} ATÉ AS ${fim.h} DO DIA ${fim.d}`;
}
/** Texto simples (sem os ** do negrito) para copiar. */
export function textoAviso(a: AvisoMet, nomeSistema: (id: string) => string): string {
  const regiao = a.regioes.length ? a.regioes.join(", ") : "TODO ESTADO DO RJ";
  const sist = a.sistemas.map(nomeSistema).join(", ");
  return [
    `AVISO METEOROLÓGICO Nº ${numeroAviso(a)}`, vigenciaAviso(a), `REGIÃO: ${regiao}`, ...(sist ? [`Sistema atuante: ${sist}`] : []), "", a.texto.replace(/\*\*/g, ""), "",
    "193 – Corpo de Bombeiros | 199 – Defesa Civil", "FONTE: SEDEC-RJ/CEMADEN-RJ",
  ].join("\n");
}

// ---------------------------------------------------------------- checklist do plantão
export type ItemChecklist = {
  codigo: string; hora: string | null; titulo: string; detalhe: string | null; condicional: boolean; prazo: string | null; atrasado: boolean;
  /** Briefing e tendência: o técnico digita o número da equipe e, se quiser, a hora do Instagram, depois de marcar. */
  numerado: boolean;
  feito: { por: string; em: string; observacao: string; numero: number | null; instagram_hora: string } | null;
};
export type Checklist = {
  data: string; inicio: string; fim: string; agora: string; itens: ItemChecklist[]; proximo: string | null;
  pendencias_anteriores: { data: string; codigo: string; hora: string | null; titulo: string }[];
};
export const fetchChecklist = (data?: string) => getJson<Checklist>(`/plantao/checklist/${data ? `?data=${data}` : ""}`);
export const marcarItem = (data: string, codigo: string, feito: boolean, observacao = "") =>
  enviar<{ codigo: string; feito: ItemChecklist["feito"] }>("/plantao/checklist/", "POST", { data, codigo, feito, observacao });

export const completarItem = (data: string, codigo: string, campos: { numero?: string; instagram_hora?: string }) => enviar<{ codigo: string; feito: ItemChecklist["feito"] }>("/plantao/checklist/", "POST", { data, codigo, ...campos });

// ---------------------------------------------------------------- livro de ocorrências
export type Bloco = "dia" | "noite"; // 07h-19h | 19h-07h
/** Linha que o painel preenche sozinho (backend: core/livro.py). `texto` vem sem a hora e sem o ponto final; `hora` "HH:MM", vazia = conferir. */
export type LinhaAutomatica = { chave: string; texto: string; hora: string; mostra_hora: boolean; bloco: Bloco; nota: string };
export type AjusteLinha = { hora?: string; texto?: string; oculta?: boolean };
/** Envio feito sem informativo nem aviso. `regioes` = municípios não autônomos delas; ou `municipios` escolhidos um a um. */
export type EnvioAvulso = { canal: string; assunto: string; regioes: string[]; municipios: string[] };
export type OcorrenciaLivre = { tipo: string; texto: string; hora?: string; bloco?: Bloco | ""; envio?: EnvioAvulso };
export type RegistroLivro = {
  plantao: string; operador: string; tecnico_encerra: string; hora_encerra: string; tecnico_inicia: string; hora_inicia: string;
  ocorrencias: OcorrenciaLivre[]; texto: string; atualizado_por: string; atualizado_em: string;
  /** 1 = livros antigos (texto único, mostrado como foi salvo); 2 = duas seções. */
  formato: number; operador_noite: string; ajustes: Record<string, AjusteLinha>; observacao: string; texto_enviado: string;
  enviado_em?: string | null; enviado_por?: string; enviado_para?: string[];
};
/** Problema de infraestrutura que passa de um turno para o outro até ser resolvido. `resolvida` só vem se foi até o fim do turno mostrado. */
export type PendenciaTecnica = {
  id: number; categoria_rotulo: string; descricao: string; desde: string; criada_por: string; resolvida: { em: string; por: string; solucao: string } | null;
};
export type LivroResposta = {
  data: string; inicio: string; fim: string; registro: RegistroLivro | null; destinatarios: string[]; assinatura: string; linhas: LinhaAutomatica[];
  /** Municípios que enviam pela própria conta: `autonomos` no Cell Broadcast, `autonomos_sms` na Idap (SMS e SMS+TV). */
  autonomos: string[]; autonomos_sms: string[];
  /** Nome de quem está logado (vazio para quem só consulta) e dos técnicos cadastrados. */
  usuario_atual: string; tecnicos: string[];
  pendencias_tecnicas: PendenciaTecnica[]; categorias_pendencia: { id: string; rotulo: string }[];
  pendencias: { chave: string; tipo: "falta" | "numero"; texto: string }[];
};
export const fetchLivro = (data?: string) => getJson<LivroResposta>(`/plantao/livro/${data ? `?data=${data}` : ""}`);
export const enviarLivro = (d: { data: string; assunto: string; texto: string; teste?: boolean; reenviar?: boolean }) =>
  enviar<{ enviado_para: string[]; teste: boolean; enviado_em: string | null }>("/plantao/livro/enviar/", "POST", d);
export const salvarLivro = (d: Partial<RegistroLivro> & { data: string }) => enviar<{ registro: RegistroLivro; criado: boolean }>("/plantao/livro/", "POST", d);

export const fetchPendencias = () => getJson<{ pendencias: PendenciaTecnica[] }>("/plantao/pendencias/");
export const criarPendencia = (d: { data: string; categoria: string; descricao: string; desde: string }) => enviar<PendenciaTecnica>("/plantao/pendencias/", "POST", d);
export const acaoPendencia = (id: number, acao: "resolver" | "reabrir", solucao = "") => enviar<PendenciaTecnica>(`/plantao/pendencias/${id}/${acao}/`, "POST", { solucao });

export const TIPOS_OCORRENCIA = [
  { id: "pagina", rotulo: "Página fora do ar / com problema" },
  { id: "tabela", rotulo: "Planilha de acumulados elaborada" },
  { id: "demanda", rotulo: "Demanda solicitada" },
  { id: "pluviometro", rotulo: "Problema em pluviômetro ou radar (avisei a meteorologista)" },
  { id: "envio", rotulo: "Envio de SMS, TV ou Cell Broadcast" },
  { id: "outra", rotulo: "Outra ocorrência" },
];

export const CELL_BROADCAST = "Cell Broadcast";
export const CANAIS_ENVIO = ["Idap (SMS)", "Idap (SMS+TV)", CELL_BROADCAST]; // iguais aos de core/livro.py
const listaPt = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
/** Frase do envio avulso, sem a hora (a linha do livro acrescenta). As 10 regiões fora a Capital, cujo único município é autônomo, são o estado todo. */
export function fraseEnvio(e: EnvioAvulso): string {
  const destino = e.municipios.length
    ? `${e.municipios.length === 1 ? "o município" : "os municípios"} ${listaPt(e.municipios)}`
    : e.regioes.length >= 10 ? "todos os municípios não autônomos do estado"
    : `os municípios não autônomos ${e.regioes.length === 1 ? "da região" : "das regiões"} ${listaPt(e.regioes.map(nomeRegiao))}`;
  return `${e.canal} sobre ${e.assunto} para ${destino}, enviado`;
}

/** Bloco da linha: pela hora, quando há; senão o informado. */
export const blocoDaHora = (hora: string | undefined, padrao: Bloco): Bloco => (hora ? (hora >= "07:00" && hora < "19:00" ? "dia" : "noite") : padrao);
/** Minutos desde as 07 h (a madrugada vem depois da noite); sem hora vai para o fim do bloco. */
const ordemHora = (hora: string) => (hora ? (Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3)) - 420 + 1440) % 1440 : 1440);

export type LinhaLivro = { id: string; hora: string; texto: string; bloco: Bloco; mostraHora: boolean; oculta: boolean; auto?: LinhaAutomatica; indice?: number };
/** Linhas automáticas (com as correções do técnico) e livres do turno, em ordem de hora. */
export function linhasLivro(f: RegistroLivro, automaticas: LinhaAutomatica[]): LinhaLivro[] {
  const autos = automaticas.map((l): LinhaLivro => {
    const a = f.ajustes[l.chave] ?? {};
    const hora = a.hora ?? l.hora;
    return { id: l.chave, hora, texto: a.texto ?? l.texto, bloco: blocoDaHora(hora, l.bloco), mostraHora: l.mostra_hora, oculta: !!a.oculta, auto: l };
  });
  const livres = f.ocorrencias.map((o, i): LinhaLivro => ({ id: `livre:${i}`, hora: o.hora ?? "", texto: o.texto, bloco: blocoDaHora(o.hora, o.bloco || "dia"), mostraHora: true, oculta: false, indice: i }));
  return [...autos, ...livres].sort((x, y) => ordemHora(x.hora) - ordemHora(y.hora)); // sort estável: empate mantém a ordem acima
}

export const semPonto = (t: string) => t.trim().replace(/\.$/, "");
/** "- Internet: instável (desde 22/10/2026)." ou, no turno em que foi resolvida, "…; resolvida em 23/10/2026 às 14h10: roteador trocado)." */
function linhaPendencia(p: PendenciaTecnica): string {
  const r = p.resolvida;
  const fim = r ? `; resolvida em ${dataBr(r.em)} às ${hhmm(r.em).replace(":", "h")}${r.solucao ? `: ${semPonto(r.solucao)}` : ""}` : "";
  return `- ${p.categoria_rotulo}: ${semPonto(p.descricao)} (desde ${dataBr(`${p.desde}T12:00:00`)}${fim}).`;
}
/** Técnico em Meteorologia (campo `operador`) em branco = quem está preenchendo (cada um entra com o próprio login). À noite, no turno em andamento, só preenche o da noite se for outra
 * pessoa: em branco já vale o mesmo do dia. É sugestão: o técnico pode trocar. */
export function comOperadorPadrao(f: RegistroLivro, nome: string, emAndamento: boolean, agora = new Date()): RegistroLivro {
  if (!nome || (f.formato === 1 && f.texto)) return f;
  if (!f.operador.trim()) return { ...f, operador: nome };
  const noite = agora.getHours() >= 19 || agora.getHours() < 7;
  return emAndamento && noite && !f.operador_noite.trim() && f.operador.trim() !== nome ? { ...f, operador_noite: nome } : f;
}
const MARCA_NOME = /<\s*nome d[oa] t[ée]cnic[oa]\s*>/gi;
/** Texto do e-mail do L.O. no formato dos e-mails reais da equipe: duas seções, linhas em ordem de hora, frases de troca, pendências técnicas, Obs. e
 * assinatura, com a marca <nome do técnico> trocada por `assinante`, quem está logado e envia (o servidor confere em core/livro_email.py). */
export function textoLivro(f: RegistroLivro, r: Pick<LivroResposta, "data" | "linhas" | "assinatura" | "pendencias_tecnicas">, assinante: string): string {
  const { data, linhas: automaticas, assinatura } = r;
  const linhas = linhasLivro(f, automaticas).filter((l) => !l.oculta && l.texto.trim());
  const dia = f.operador.trim() || "—";
  const noite = f.operador_noite.trim() || dia; // em geral o mesmo técnico cobre as 24 h
  const secao = (bloco: Bloco, plantao: string, operador: string, proximo: string, plantaoProximo: string) => [
    `Data: ${dataBr(`${data}T12:00:00`)}`, `Plantão: ${plantao}`, `Técnico em Meteorologia: ${operador}`, "Ocorrências:",
    ...linhas.filter((l) => l.bloco === bloco).map((l) => `- ${semPonto(l.texto)}${l.mostraHora && l.hora ? ` às ${l.hora.replace(":", "h")}` : ""}.`),
    `- Técnico(a) ${operador} encerrando o plantão das ${plantao.replace("-", " - ")}.`,
    `- Técnico(a) ${proximo} iniciando o plantão das ${plantaoProximo.replace("-", " - ")}.`,
  ];
  return [
    ...secao("dia", "07h-19h", dia, noite, "19h-07h"), "", ...secao("noite", "19h-07h", noite, f.tecnico_inicia.trim() || "—", "07h-19h"),
    ...(r.pendencias_tecnicas.length ? ["", "Pendências técnicas:", ...r.pendencias_tecnicas.map(linhaPendencia)] : []),
    ...(f.observacao.trim() ? [`Obs.: ${f.observacao.trim()}`] : []), ...(assinatura ? ["", assinatura.replace(MARCA_NOME, () => assinante || "—")] : []),
  ].join("\n");
}
/** O que conferir antes de enviar (só avisa). Número: não vale para linha oculta ou com o texto já corrigido pelo técnico. */
export function pendenciasLivro(f: RegistroLivro, r: LivroResposta): string[] {
  const semHora = linhasLivro(f, r.linhas).filter((l) => l.auto && l.mostraHora && !l.hora && !l.oculta);
  return [
    ...(f.operador.trim() ? [] : ["Técnico em Meteorologia não informado."]),
    ...(f.tecnico_inicia.trim() ? [] : ["Técnico que inicia o próximo plantão não informado."]),
    ...r.pendencias.filter((p) => p.tipo === "falta" || !(f.ajustes[p.chave]?.oculta || f.ajustes[p.chave]?.texto)).map((p) => p.texto),
    ...semHora.map((l) => `Sem hora: ${l.texto}.`),
  ];
}
/** Assunto com a data em que o turno começou (não a do envio). */
export const assuntoLivro = (data: string) => `Ocorrências Gerais - ${dataBr(`${data}T12:00:00`)} - 07h / 07h.`;
