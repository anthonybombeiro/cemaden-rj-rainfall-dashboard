"use client";

/** Suspensão manual de estações por dado espúrio (02/12/2026, pedido do usuário). Backend: api/suspensoes_views.py e core/suspensoes.py.
 * A estação suspensa continua nas tabelas, marcada e no fim da lista; some do mapa (no modo da variável suspensa) e fica fora dos
 * rankings, artes, limiares, mapa de calor, informativo e gatilhos de sirene (isso é feito no servidor). O NM automático não usa. */

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { usePode } from "@/lib/permissoes";
import { getJson, postComCsrf } from "@/lib/api";

export type VariavelSuspensao =
  | "todas"
  | "chuva"
  | "vento"
  | "temperatura"
  | "umidade"
  | "pressao"
  | "nivel"
  | "outras";

export const VARIAVEIS_SUSPENSAO: { id: VariavelSuspensao; rotulo: string }[] =
  [
    { id: "todas", rotulo: "Toda a estação" },
    { id: "chuva", rotulo: "Chuva" },
    { id: "vento", rotulo: "Vento" },
    { id: "temperatura", rotulo: "Temperatura" },
    { id: "umidade", rotulo: "Umidade" },
    { id: "pressao", rotulo: "Pressão" },
    { id: "nivel", rotulo: "Nível e vazão" },
    { id: "outras", rotulo: "Radiação, UV e orvalho" },
  ];

/** Durações oferecidas (horas); null = até reativar (lista negra). */
export const DURACOES_SUSPENSAO: { h: number | null; rotulo: string }[] = [
  { h: 6, rotulo: "6 h" },
  { h: 12, rotulo: "12 h" },
  { h: 24, rotulo: "24 h (um plantão)" },
  { h: 48, rotulo: "48 h" },
  { h: 72, rotulo: "3 dias" },
  { h: 168, rotulo: "7 dias" },
  { h: null, rotulo: "Até reativar (lista negra)" },
];

export const MOTIVOS_RAPIDOS = [
  "Dado espúrio",
  "Valor impossível",
  "Estação com defeito",
  "Leitura travada/repetida",
  "Município ou posição errados",
];

export type Suspensao = {
  id: number;
  station_id: number;
  estacao: string;
  municipio: string;
  fonte: string;
  external_id: string;
  variavel: VariavelSuspensao;
  variavel_rotulo: string;
  inicio: string;
  fim: string | null;
  fim_efetivo: string | null;
  motivo: string;
  criado_por: string;
  criado_em: string;
  encerrado_em: string | null;
  encerrado_por: string;
  dados_reais: boolean;
  ativa: boolean;
  indefinida: boolean;
};

/** Tipo de leitura -> variável da suspensão (mesmo mapa de core/suspensoes.py). */
export const VARIAVEL_DO_TIPO: Record<string, VariavelSuspensao> = {
  chuva_mm: "chuva",
  vento_ms: "vento",
  vento_rajada_ms: "vento",
  vento_dir_graus: "vento",
  temperatura_c: "temperatura",
  temperatura_max_c: "temperatura",
  temperatura_min_c: "temperatura",
  sensacao_termica_c: "temperatura",
  umidade_pct: "umidade",
  umidade_max_pct: "umidade",
  umidade_min_pct: "umidade",
  pressao_hpa: "pressao",
  pressao_nm_hpa: "pressao",
  nivel_m: "nivel",
  vazao_m3s: "nivel",
  mare_m: "nivel",
  ponto_orvalho_c: "outras",
  radiacao_wm2: "outras",
  uv_indice: "outras",
};

export async function fetchSuspensoes(
  todas = false,
  dias = 30,
): Promise<Suspensao[]> {
  const r = await getJson<{ itens: Suspensao[] }>(
    `/suspensoes/${todas ? `?estado=todas&dias=${dias}` : ""}`,
  );
  return r.itens;
}

export async function criarSuspensao(dados: {
  station_id: number;
  variaveis: VariavelSuspensao[];
  duracao_h: number | null;
  inicio?: string;
  motivo: string;
}) {
  return postComCsrf<{ itens: Suspensao[] }>("/suspensoes/", dados);
}

export async function reativarSuspensao(id: number, dadosReais = false) {
  return postComCsrf<Suspensao>(`/suspensoes/${id}/reativar/`, {
    dados_reais: dadosReais,
  });
}

export async function prorrogarSuspensao(id: number, duracaoH: number | null) {
  return postComCsrf<Suspensao>(`/suspensoes/${id}/prorrogar/`, {
    duracao_h: duracaoH,
  });
}

/** "até 03/12 15:20", "até reativar" */
export function prazoSuspensao(
  s: Pick<Suspensao, "fim" | "indefinida">,
): string {
  if (s.indefinida || !s.fim) return "até reativar";
  const d = new Date(s.fim);
  return `até ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

type Ctx = {
  ativas: Suspensao[];
  recarregar: () => void;
  /** Suspensão ativa que cobre a variável (ou a estação inteira). Sem variável: qualquer suspensão ativa da estação. */
  suspensaoDe: (
    stationId: number,
    variavel?: VariavelSuspensao | VariavelSuspensao[],
  ) => Suspensao | null;
  /** Abre o formulário de suspensão (o Dashboard mostra o modal). */
  abrirSuspender: (alvo: {
    id: number;
    nome: string;
    municipio?: string;
    variavel?: VariavelSuspensao;
  }) => void;
  /** Pode suspender e reativar; false fora do painel (ex.: página avulsa /estacao) e para quem só consulta. */
  disponivel: boolean;
};

const SuspensoesContext = createContext<Ctx>({
  ativas: [],
  recarregar: () => {},
  suspensaoDe: () => null,
  abrirSuspender: () => {},
  disponivel: false,
});

export function useSuspensoes(): Ctx {
  return useContext(SuspensoesContext);
}

export function SuspensoesProvider({
  children,
  abrirSuspender,
}: {
  children: ReactNode;
  abrirSuspender: Ctx["abrirSuspender"];
}) {
  const edita = usePode("estacoes");
  const [ativas, setAtivas] = useState<Suspensao[]>([]);
  const [versao, setVersao] = useState(0);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  useEffect(() => {
    let vivo = true;
    const carregar = () =>
      fetchSuspensoes()
        .then((l) => vivo && setAtivas(l))
        .catch(() => {});
    carregar();
    const t = setInterval(carregar, 60_000); // vence sozinha no prazo: relê a cada minuto
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [versao]);

  const porEstacao = useMemo(() => {
    // o servidor só devolve as que valem agora; a lista é relida a cada minuto (a que vence some na releitura seguinte)
    const m = new Map<number, Suspensao[]>();
    for (const s of ativas) {
      m.set(s.station_id, [...(m.get(s.station_id) ?? []), s]);
    }
    return m;
  }, [ativas]);

  const suspensaoDe = useCallback(
    (stationId: number, variavel?: VariavelSuspensao | VariavelSuspensao[]) => {
      const lista = porEstacao.get(stationId);
      if (!lista) return null;
      if (!variavel) return lista[0];
      const vs = Array.isArray(variavel) ? variavel : [variavel];
      return (
        lista.find((s) => s.variavel === "todas" || vs.includes(s.variavel)) ??
        null
      );
    },
    [porEstacao],
  );

  const valor = useMemo(
    () => ({
      ativas,
      recarregar,
      suspensaoDe,
      abrirSuspender,
      disponivel: edita,
    }),
    [ativas, recarregar, suspensaoDe, abrirSuspender, edita],
  );
  return (
    <SuspensoesContext.Provider value={valor}>
      {children}
    </SuspensoesContext.Provider>
  );
}

/** Coloca as linhas suspensas no fim, mantendo a ordem do resto. */
export function suspensasNoFim<T>(
  lista: T[],
  suspensa: (x: T) => boolean,
): T[] {
  const ok: T[] = [];
  const fim: T[] = [];
  for (const x of lista) (suspensa(x) ? fim : ok).push(x);
  return fim.length ? [...ok, ...fim] : lista;
}
