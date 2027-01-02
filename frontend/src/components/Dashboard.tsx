"use client";

import { AlertTriangle, Bell, BellOff, BookOpen, ClipboardCheck, ClipboardList, CloudSun, Database, Droplets, LogOut, Map, MapPin, Mountain, Phone, User, Waves, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import DataTable, { METEOROLOGICAL_READING_TYPES } from "@/components/DataTable";
import FilterToggleBar from "@/components/FilterToggleBar";
import Footer from "@/components/Footer";
import HidrologicaTable from "@/components/HidrologicaTable";
import type { Praia } from "@/lib/praias";
import MultiSelectFilter, { MultiSelectEmbutido } from "@/components/MultiSelectFilter";
import CemadenNacionalTable from "@/components/CemadenNacionalTable";
import RedeTable from "@/components/RedeTable";
import { EventosFHResposta, PostoFH, fetchFloodHub, fetchFloodHubEventos } from "@/lib/floodhub";
import PrevisaoAmanhaBanner from "@/components/PrevisaoAmanhaBanner";
import FaixaInformativo from "@/components/FaixaInformativo";
import FaixaFechavel from "@/components/FaixaFechavel";
import FaixaEscala from "@/components/FaixaEscala";
import SaudeFontesBanner from "@/components/SaudeFontesBanner";
import AvisosRecolhiveis from "@/components/AvisosRecolhiveis";
import { lerModoSalvo, ModoMapa, salvarModo } from "@/lib/mapaModos";
import { PreRecomendacao, preDeSirene } from "@/lib/recomendacoes";
import PrecipitationTable from "@/components/PrecipitationTable";
import MensagensSirene from "@/components/MensagensSirene";
import SirenesTable from "@/components/SirenesTable";
import { TableExportHandle } from "@/components/tableExportHandle";
import { ShareData } from "@/lib/shareExport";
import VentosTable from "@/components/VentosTable";
import { AreaEdicao, PermissoesProvider, usePode } from "@/lib/permissoes";
import { SuspensoesProvider, useSuspensoes, VariavelSuspensao } from "@/lib/suspensoes";
import {
  agirComo,
  AlertEvent,
  AuthUser,
  fetchActiveAlertEvents,
  fetchHidrologicas,
  fetchMunicipioRedecMap,
  fetchCemadenNacional,
  fetchRede,
  fetchPrecipitacao,
  fetchSirenes,
  fetchSirenesStatus,
  fetchStations,
  refreshRedemet,
  refreshSirenes,
  SirenesStatus,
  HidrologicaStation,
  normalizeMunicipioName,
  CemadenNacionalStation,
  RedeSource,
  RedeStation,
  PrecipitacaoStation,
  REDECS,
  REDECS_E_OUTROS,
  rotuloGrupoRedec,
  SireneStation,
  SOURCE_LABELS,
  STATION_TYPE_LABELS,
  Station,
} from "@/lib/api";
import { intervaloVisivel } from "@/lib/intervaloVisivel";
import { tela } from "@/lib/tela";

// Só o que aparece ao abrir o painel vem junto; o código das outras telas é baixado quando elas são abertas.
const ProducaoHub = tela(() => import("@/components/ProducaoHub"));
const AlertsPanel = tela(() => import("@/components/AlertsPanel"));
const MeteorologiaPanel = tela(() => import("@/components/MeteorologiaPanel"));
const MaresPanel = tela(() => import("@/components/MaresPanel"));
const FloodHubPanel = tela(() => import("@/components/FloodHubPanel"));
const ResumoPanel = tela(() => import("@/components/ResumoPanel"));
const StationHistoryPanel = tela(() => import("@/components/StationHistoryPanel"));
const ShareModal = tela(() => import("@/components/ShareModal"));
const RecomendacoesPanel = tela(() => import("@/components/RecomendacoesPanel"));
const RecomendacaoForm = tela(() => import("@/components/RecomendacaoForm"));
const AcionamentosMunicipioPanel = tela(() => import("@/components/AcionamentosMunicipioPanel"));
const PrevisaoMapa = tela(() => import("@/components/PrevisaoMapa"));
const SuspensoesPanel = tela(() => import("@/components/SuspensoesPanel"));
const Profile = tela(() => import("@/components/Profile"));
const NowcastingHidrologia = tela(() => import("@/components/NowcastingHidrologia"));
const MonitoramentoRios = tela(() => import("@/components/MonitoramentoRios"));
const SuspenderEstacaoModal = tela(() => import("@/components/SuspenderEstacaoModal"));
const GatilhosEmAndamento = tela(() => import("@/components/GatilhosEmAndamento"));

const BaciasRios = dynamic(() => import("@/components/BaciasRios"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-400">Carregando bacias…</div>,
});
const AguasPanel = dynamic(() => import("@/components/AguasPanel"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-400">Carregando rios e lagoas…</div>,
});
const MapaContatos = dynamic(() => import("@/components/mapa/MapaContatos"), {
  ssr: false,
  loading: () => <div className="p-6 text-center text-sm text-gray-400">Carregando mapa…</div>,
});
const MapaHidrologia = dynamic(() => import("@/components/mapa/MapaHidrologia"), {
  ssr: false,
  loading: () => <div className="flex h-full w-full items-center justify-center text-gray-400">Carregando mapa…</div>,
});

const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-gray-400">Carregando mapa…</div>
  ),
});

// "Riscos" deixou de ser aba própria (pedido do usuário, 2026-09-24: a
// "Visão Geral" dos 4 mapas agora mora DENTRO de "Alertas Ativos", como a
// 1ª das 5 sub-abas — ver AlertsPanel.tsx).
// Reagrupamento dos menus principais (pedido do usuário, 2026-09-29):
// Precipitação/Meteorológicos/Hidrológicos/Ventos viraram sub-abas de
// "Dados" (mesmo padrão de sub-aba que "Mapa" já tinha com
// Estações/Contatos) — 5 itens principais cabem bem tanto no menu
// horizontal do desktop quanto numa barra inferior fixa no celular/tablet.
type ViewMode = "mapa" | "meteorologia" | "dados" | "geologia" | "hidrologia" | "alertas" | "producao" | "resumo";
// Aba Geologia (22/10/2026): Sirenes (a antiga aba) + recomendações de alarme (consulta e cadastro).
type GeologiaSub = "sirenes" | "mensagens" | "recomendacoes" | "cadastro" | "acionamentos";
type DadosSub =
  | "precipitacao"
  | "cemaden"
  | "alerta_rio"
  | "niteroi"
  | "plugfield"
  | "macae"
  | "wunderground"
  | "inea"
  | "ana"
  | "inmet"
  | "ecowitt"
  | "redemet"
  | "cemaden_rj"
  | "floodhub"
  | "meteorologico" | "hidrologico" | "ventos" | "suspensas";

const VIEW_MODES: { key: ViewMode; label: string; Icone: typeof Map }[] = [
  { key: "mapa", label: "Mapa", Icone: Map },
  { key: "meteorologia", label: "Meteorologia", Icone: CloudSun },
  { key: "dados", label: "Dados", Icone: Database },
  { key: "geologia", label: "Geologia", Icone: Mountain },
  { key: "hidrologia", label: "Hidrologia", Icone: Droplets },
  { key: "alertas", label: "Alertas", Icone: AlertTriangle },
  { key: "producao", label: "Produção", Icone: ClipboardCheck },
  { key: "resumo", label: "Resumo", Icone: ClipboardList },
];

// Abas de rede com tabela individual (03/10/2026) -> fonte no backend.
const REDE_DE_SUB: Partial<Record<DadosSub, RedeSource>> = {
  alerta_rio: "alerta_rio",
  niteroi: "niteroi",
  plugfield: "plugfield",
  macae: "macae_ufrj",
  wunderground: "wunderground",
  inea: "inea",
  ana: "ana",
  inmet: "inmet",
  ecowitt: "ecowitt_paracambi",
  redemet: "redemet",
  cemaden_rj: "cemaden_rj_sirenes",
};
const NOME_REDE: Record<RedeSource, string> = {
  alerta_rio: "AlertaRio",
  niteroi: "DC Niterói",
  plugfield: "DCM/Plugfield",
  macae_ufrj: "DC Macaé",
  wunderground: "DCM/Wunderground",
  inea: "INEA",
  ana: "ANA",
  inmet: "INMET",
  ecowitt_paracambi: "DC Paracambi",
  redemet: "REDEMET",
  cemaden_rj_sirenes: "CEMADEN-RJ",
};

const DADOS_SUBS: { key: DadosSub; label: string }[] = [
  { key: "precipitacao", label: "Precipitação" },
  { key: "cemaden", label: "CEMADEN/MCTIC" },
  { key: "cemaden_rj", label: "CEMADEN-RJ" },
  { key: "alerta_rio", label: "AlertaRio" },
  { key: "niteroi", label: "DC Niterói" },
  { key: "plugfield", label: "DCM/Plugfield" },
  { key: "macae", label: "DC Macaé" },
  { key: "wunderground", label: "DCM/Wunderground" },
  { key: "inea", label: "INEA" },
  { key: "ana", label: "ANA" },
  { key: "inmet", label: "INMET" },
  { key: "ecowitt", label: "DC Paracambi" },
  { key: "redemet", label: "REDEMET" },
  { key: "meteorologico", label: "Meteorológicos" },
  { key: "floodhub", label: "Flood Hub" },
  { key: "ventos", label: "Ventos" },
  { key: "suspensas", label: "Suspensas" },
];

const TITULO_TOOLTIP =
  "Agregação de estações públicas (INMET, CEMADEN nacional, Alerta Rio/GeoRio, Wunderground, COR/Escritório de " +
  "Dados Rio) para apoio à decisão. Não substitui os canais oficiais de emissão de alerta da Defesa Civil.";

type PropsDashboard = { user: AuthUser; onLogout: () => void; onUserUpdated: (user: AuthUser) => void };

/** Suspensão de estações (02/12/2026): o provider guarda as suspensões ativas para tabelas, mapa e histórico; o modal é aberto de qualquer
 * lugar por `abrirSuspender`. */
export default function Dashboard(props: PropsDashboard) {
  const [alvo, setAlvo] = useState<{ id: number; nome: string; municipio?: string; variavel?: VariavelSuspensao } | null>(null);
  const abrirSuspender = useCallback((a: { id: number; nome: string; municipio?: string; variavel?: VariavelSuspensao }) => setAlvo(a), []);
  return (
    <PermissoesProvider user={props.user}>
      <SuspensoesProvider abrirSuspender={abrirSuspender}>
        <DashboardPainel {...props} />
        {alvo && <ModalSuspender alvo={alvo} onFechar={() => setAlvo(null)} />}
      </SuspensoesProvider>
    </PermissoesProvider>
  );
}

function ModalSuspender({ alvo, onFechar }: { alvo: { id: number; nome: string; municipio?: string; variavel?: VariavelSuspensao }; onFechar: () => void }) {
  const { recarregar } = useSuspensoes();
  return <SuspenderEstacaoModal alvo={alvo} onFechar={onFechar} onSalvo={recarregar} />;
}

function DashboardPainel({ user, onLogout, onUserUpdated }: PropsDashboard) {
  const { suspensaoDe, ativas: suspensasAtivas } = useSuspensoes();
  const editaNivel = usePode("nivel");
  const editaMeteorologia = usePode("meteorologia");
  const editaEscala = usePode("escala");
  const [showProfile, setShowProfile] = useState(!!user.trocar_senha); // senha provisória: abre direto na troca
  const [showManual, setShowManual] = useState(false);

  // Refs pra chamar "exportar()" de dentro de cada tabela a partir do
  // botão único que agora vive na barra de filtro flutuante (pedido do
  // usuário, 2026-09-23: "Exportar CSV" saiu de dentro de cada tabela pra
  // economizar altura — ver FilterToggleBar.tsx/tableExportHandle.ts).
  const precipitacaoTableRef = useRef<TableExportHandle>(null);
  const cemadenTableRef = useRef<TableExportHandle>(null);
  const redeTableRef = useRef<TableExportHandle>(null);
  const meteorologicoTableRef = useRef<TableExportHandle>(null);
  const hidrologicoTableRef = useRef<TableExportHandle>(null);
  const ventosTableRef = useRef<TableExportHandle>(null);
  const sirenesTableRef = useRef<TableExportHandle>(null);

  // Painel de histórico de estação IN-APP (pedido do usuário, 2026-09-29):
  // clicar numa estação nas tabelas não navega mais pra rota separada —
  // só abre esse painel por cima do conteúdo da aba atual, mantendo
  // cabeçalho/menu/filtros exatamente como estavam. `null` = fechado.
  const [painelEstacaoId, setPainelEstacaoId] = useState<number | null>(null);
  // Modal "Compartilhar" (pedido do usuário, 2026-09-29: resumo pronto pra
  // Telegram/WhatsApp) — cada tabela monta seu próprio ShareData curado e
  // chama isso; o modal em si é genérico (ver ShareModal.tsx).
  const [shareData, setShareData] = useState<ShareData | null>(null);

  const [stations, setStations] = useState<Station[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Multi-seleção (2026-09-23, pedido do usuário: antes eram `<select>` de
  // escolha única — lista vazia = "todos", igual ao "Todos"/"Todas" de antes.
  const [municipalityFilter, setMunicipalityFilter] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [redecFilter, setRedecFilter] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>("mapa");
  const [geoSub, setGeoSub] = useState<GeologiaSub>("sirenes");
  const [recargaRec, setRecargaRec] = useState(0);
  // recomendação pré-preenchida a partir do gatilho atingido (tabela de sirenes) — `recPreVersao` recria o formulário
  const [recPre, setRecPre] = useState<PreRecomendacao | null>(null);
  const [recPreVersao, setRecPreVersao] = useState(0);
  const abrirRecomendacao = (pre: PreRecomendacao | null) => {
    setRecPre(pre);
    setRecPreVersao((v) => v + 1);
    setViewMode("geologia");
    setGeoSub("cadastro");
  };
  // Nível de Monitoramento: municípios escolhidos em Alertas seguem para o lançamento na aba Produção (`selecaoNmVersao` recria o painel)
  const [selecaoNm, setSelecaoNm] = useState<string[]>([]);
  const [selecaoNmVersao, setSelecaoNmVersao] = useState(0);
  const [equipeProducao, setEquipeProducao] = useState<"nm" | "escala">("nm");
  const abrirProducao = (municipios: string[], equipe: "nm" | "escala" = "nm") => {
    setEquipeProducao(equipe);
    setSelecaoNm(municipios);
    setSelecaoNmVersao((v) => v + 1);
    setViewMode("producao");
  };
  // Previsão de amanhã incompleta (aviso a partir das 16 h): o botão abre Meteorologia > Cadastro já no dia seguinte
  const [cadastroPrevisao, setCadastroPrevisao] = useState<{ data: string; versao: number } | null>(null);
  const [previsaoAmanhaPendente, setPrevisaoAmanhaPendente] = useState(false);
  const abrirCadastroPrevisao = (data: string) => {
    setCadastroPrevisao((a) => ({ data, versao: (a?.versao ?? 0) + 1 }));
    setViewMode("meteorologia");
  };
  // a antiga aba "Sirenes" agora é a sub-aba Sirenes de Geologia
  const sirenesAtivo = viewMode === "geologia" && geoSub === "sirenes";
  const [dadosSubEscolhida, setDadosSub] = useState<DadosSub>("precipitacao");
  // Aba Hidrologia (21/11/2026): a tabela de estações hidrológicas saiu de "Dados" e vive na aba própria. Ela reaproveita toda a lógica de Dados
  // (filtros, carga, atualização a cada 5 min, exportação), por isso nessa aba a sub-aba efetiva é sempre "hidrologico".
  const dadosSub: DadosSub = viewMode === "hidrologia" ? "hidrologico" : dadosSubEscolhida;
  const emDados = viewMode === "dados" || viewMode === "hidrologia";
  // Sub-aba "Praias e mar" (18/12/2026, pedido do usuário): marés, condições de praia (ondas, água, vento, UV) e busca das 351 praias
  // saíram de Meteorologia > Marés e passaram a viver aqui, na Hidrologia. Levantamento do app SeaSpot em docs/seaspot-levantamento.md.
  const [hidroSub, setHidroSub] = useState<"rios" | "nowcasting" | "bacias" | "estacoes" | "praias" | "aguas">("rios");
  // Painel de filtros flutuante sobre o mapa — pedido do usuário: no mapa o
  // filtro precisa ficar sobre o mapa (não empurrando layout), escondível
  // por um botão que funcione em mouse (desktop) e touch (celular/tablet).
  // "Hidrologia" (24/12/2026, antes "Mar") reúne praias, rios e lagoas e bacias; link direto de ficha (?ficha=agua:...) abre nela.
  // Sub-abas da aba Mapa (pedido do usuário, 2026-09-24): "Estações" (mapa
  // antigo) e "Contatos" (mapa de REDECs com contatos de prefeitos/gestores; link direto ?ficha=contato:...).
  const [mapaSub, setMapaSub] = useState<"estacoes" | "hidrologia" | "contatos" | "previsao">(() => (/^(boia|praia|bal|agua|rio):/.test(typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("ficha") ?? "")) ? "hidrologia" : typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ficha")?.startsWith("contato:") ? "contatos" : "estacoes"));
  // Praia escolhida no mapa da Hidrologia: abre Hidrologia → Praias e mar já nela (21/12/2026).
  const [praiaAberta, setPraiaAberta] = useState<Praia | null>(null);
  // Visualização das bolinhas do mapa (botão "Estações", 08/10/2026): por rede (padrão), sirenes,
  // chuva 1 h, chuva 24 h ou rajada de vento. A escolha fica salva no navegador.
  const [modoMapa, setModoMapa] = useState<ModoMapa>("redes");
  const [modoMapaLoading, setModoMapaLoading] = useState(false);
  const [floodhubMapa, setFloodhubMapa] = useState<PostoFH[]>([]);
  const [floodhubEventos, setFloodhubEventos] = useState<EventosFHResposta | null>(null);
  const [floodhubTodosMapa, setFloodhubTodosMapa] = useState(false); // inclui postos NÃO verificados no mapa
  const [floodhubContagem, setFloodhubContagem] = useState("");
  const floodhubExportRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    setModoMapa(lerModoSalvo());
  }, []);
  const trocarModoMapa = (m: ModoMapa) => {
    setModoMapa(m);
    salvarModo(m);
  };

  // Município → REDEC — hoje só existia do lado dos alertas (AlertsPanel);
  // busca 1x aqui e reusa pra agregar/filtrar Precipitação e Dados
  // Meteorológicos por REDEC também (pedido do usuário).
  const [municipioRedecMap, setMunicipioRedecMap] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    fetchMunicipioRedecMap()
      .then((mapa) => {
        if (!cancelled) setMunicipioRedecMap(mapa);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const redecOf = (municipality: string): string =>
    municipioRedecMap[normalizeMunicipioName(municipality)] ?? "";

  const [precipitacao, setPrecipitacao] = useState<PrecipitacaoStation[]>([]);
  const [precipitacaoLoading, setPrecipitacaoLoading] = useState(false);
  const [precipitacaoError, setPrecipitacaoError] = useState<string | null>(null);
  const [precipitacaoLoaded, setPrecipitacaoLoaded] = useState(false);

  // Aba "CEMADEN Nacional" (03/10/2026): acumulados oficiais da fonte.
  const [cemadenNac, setCemadenNac] = useState<CemadenNacionalStation[]>([]);
  const [cemadenNacLoading, setCemadenNacLoading] = useState(false);
  const [cemadenNacError, setCemadenNacError] = useState<string | null>(null);
  const [cemadenNacLoaded, setCemadenNacLoaded] = useState(false);

  // Abas Plugfield / Macaé / Wunderground: uma tabela por rede, carregada sob demanda.
  const redeSourceAtual: RedeSource | null = REDE_DE_SUB[dadosSub] ?? null;
  const [rede, setRede] = useState<Partial<Record<RedeSource, RedeStation[]>>>({});
  const [redeLoading, setRedeLoading] = useState(false);
  const [redeError, setRedeError] = useState<string | null>(null);

  // Aba dedicada de estações HIDROLÓGICAS (nível de rio) — pedido do
  // usuário (2026-09-23): nível primeiro, chuva depois, mesmos filtros
  // globais das outras abas (Município/Tipo/Fonte/REDEC).
  const [hidrologicas, setHidrologicas] = useState<HidrologicaStation[]>([]);
  const [hidrologicasLoading, setHidrologicasLoading] = useState(false);
  const [hidrologicasError, setHidrologicasError] = useState<string | null>(null);
  const [hidrologicasLoaded, setHidrologicasLoaded] = useState(false);

  // Aba dedicada só das sirenes (pedido do usuário, 2026-09-23: "consulta
  // por estações" igual ao portal do CBMERJ) — filtros próprios (Município/
  // REDEC vêm direto do cadastro da sirene, não da tabela de risco
  // geológico; Status/Acionamento não existem em mais nenhuma outra aba).
  const [sirenes, setSirenes] = useState<SireneStation[]>([]);
  const [sirenesLoading, setSirenesLoading] = useState(false);
  const [sirenesError, setSirenesError] = useState<string | null>(null);
  const [sirenesLoaded, setSirenesLoaded] = useState(false);
  const [sirenesMunicipioFilter, setSirenesMunicipioFilter] = useState<string[]>([]);
  const [sirenesRedecFilter, setSirenesRedecFilter] = useState<string[]>([]);
  const [sirenesStatusFilter, setSirenesStatusFilter] = useState<string[]>([]);
  const [sirenesAcionamentoFilter, setSirenesAcionamentoFilter] = useState<string[]>([]);

  const [activeAlertEvents, setActiveAlertEvents] = useState<AlertEvent[]>([]);

  // "Ativar push" (pedido do usuário, 2026-09-23, mesmo botão do header do
  // SIGPLAN-SEDEC) — implementação real com a Notification API do próprio
  // navegador (sem infraestrutura de push server): pede permissão 1x, e a
  // partir daí toda vez que uma sirene NOVA aparece tocando (comparando com
  // a leitura anterior do polling de 1min abaixo) dispara uma notificação
  // desktop, mesmo com o painel em outra aba/minimizado.
  const [pushEnabled, setPushEnabled] = useState(false);
  const idsTocandoAnteriores = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPushEnabled(Notification.permission === "granted");
    }
  }, []);
  const handleTogglePush = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "granted") {
      setPushEnabled((v) => !v);
      return;
    }
    const permissao = await Notification.requestPermission();
    setPushEnabled(permissao === "granted");
  };

  // Sirene tocando é dado de segurança em tempo real, não meteorológico
  // passivo — busca de novo sozinho a cada 1 minuto (bem mais frequente
  // que o resto do painel, que hoje só busca 1x ao carregar), em
  // qualquer aba, pra não depender do operador estar olhando o mapa no
  // momento exato do acionamento.
  useEffect(() => {
    let cancelled = false;
    const carregar = () => {
      fetchActiveAlertEvents()
        .then((data) => {
          if (cancelled) return;
          setActiveAlertEvents(data);
          if (pushEnabled && typeof window !== "undefined" && "Notification" in window) {
            const idsAtuais = new Set(data.map((e) => e.id));
            const novos = data.filter((e) => !idsTocandoAnteriores.current.has(e.id));
            if (novos.length > 0 && idsTocandoAnteriores.current.size > 0) {
              new Notification("🔊 Sirene tocando — CEMADEN-RJ", {
                body: novos.map((e) => e.station_name).join(", "),
              });
            }
            idsTocandoAnteriores.current = idsAtuais;
          }
        })
        .catch(() => {
          // Falha aqui não deve quebrar o resto do painel — só fica sem
          // o destaque de sirene até a próxima tentativa.
        });
    };
    carregar();
    const intervalo = intervaloVisivel(carregar, 60_000, pushEnabled ? 180_000 : null);
    return () => {
      cancelled = true;
      intervalo();
    };
  }, [pushEnabled]);

  const reloadStations = () => fetchStations().then(setStations).catch(() => {});

  // Segurança do toque de sirene (pedido do usuário, 03/10/2026: "NUNCA podem
  // falhar — salva vidas"). (1) O painel aberto pede um sync de sirenes a cada
  // 2 min como REFORÇO do cron do cPanel (que roda a cada 15 min); o servidor
  // limita a frequência real. (2) Consulta a idade do último sync a cada 1 min
  // e, se estiver velha (ou o servidor não responder), mostra alerta
  // vermelho — senão "0 sirenes tocando" seria um falso "tudo normal".
  const [sirenesStatus, setSirenesStatus] = useState<SirenesStatus | null>(null);
  const [sirenesStatusErro, setSirenesStatusErro] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const consultar = () =>
      fetchSirenesStatus()
        .then((s) => {
          if (cancelled) return;
          setSirenesStatus(s);
          setSirenesStatusErro(false);
        })
        .catch(() => {
          if (!cancelled) setSirenesStatusErro(true);
        });
    const reforcar = () => {
      refreshSirenes()
        .catch(() => {})
        .finally(() => {
          if (!cancelled) consultar();
        });
    };
    reforcar();
    const idConsulta = intervaloVisivel(consultar, 60_000);
    const idReforco = intervaloVisivel(reforcar, 120_000);
    return () => {
      cancelled = true;
      idConsulta();
      idReforco();
    };
  }, []);

  // Sem Cron Job pra REDEMET no cPanel (o usuário não consegue adicionar), o
  // próprio painel aberto dispara a ingestão a cada 15min — METAR sai de
  // hora em hora, então é mais que suficiente — e recarrega as estações.
  useEffect(() => {
    let cancelled = false;
    const atualizar = () =>
      refreshRedemet()
        .then(() => {
          if (!cancelled) reloadStations();
        })
        .catch(() => {});
    atualizar();
    const intervalo = intervaloVisivel(atualizar, 15 * 60_000);
    return () => {
      cancelled = true;
      intervalo();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchStations()
      .then((data) => {
        if (!cancelled) setStations(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Erro desconhecido");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Busca sob demanda (só quando a aba é aberta pela 1ª vez) — o cálculo de
  // acumulados no backend varre até 96h de leituras, então evita fazer isso
  // toda vez que o painel carrega se o operador nunca abrir essa aba.
  useEffect(() => {
    if (!emDados || dadosSub !== "precipitacao" || precipitacaoLoaded) return;
    let cancelled = false;
    setPrecipitacaoLoading(true);
    fetchPrecipitacao()
      .then((data) => {
        if (!cancelled) {
          setPrecipitacao(data);
          setPrecipitacaoLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled) setPrecipitacaoError(err instanceof Error ? err.message : "Erro desconhecido");
      })
      .finally(() => {
        if (!cancelled) setPrecipitacaoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [emDados, dadosSub, precipitacaoLoaded]);

  useEffect(() => {
    if (!emDados || dadosSub !== "cemaden" || cemadenNacLoaded) return;
    let cancelled = false;
    setCemadenNacLoading(true);
    fetchCemadenNacional()
      .then((data) => {
        if (!cancelled) {
          setCemadenNac(data);
          setCemadenNacLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled) setCemadenNacError(err instanceof Error ? err.message : "Erro desconhecido");
      })
      .finally(() => {
        if (!cancelled) setCemadenNacLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [emDados, dadosSub, cemadenNacLoaded]);

  const redeAtualCarregada = redeSourceAtual ? rede[redeSourceAtual] !== undefined : false;
  useEffect(() => {
    if (!emDados || !redeSourceAtual || redeAtualCarregada) return;
    let cancelled = false;
    setRedeLoading(true);
    setRedeError(null);
    fetchRede(redeSourceAtual)
      .then((data) => {
        if (!cancelled) setRede((prev) => ({ ...prev, [redeSourceAtual]: data }));
      })
      .catch((err) => {
        if (!cancelled) setRedeError(err instanceof Error ? err.message : "Erro desconhecido");
      })
      .finally(() => {
        if (!cancelled) setRedeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [emDados, redeSourceAtual, redeAtualCarregada]);

  useEffect(() => {
    if (!emDados || dadosSub !== "hidrologico" || hidrologicasLoaded) return;
    let cancelled = false;
    setHidrologicasLoading(true);
    fetchHidrologicas()
      .then((data) => {
        if (!cancelled) {
          setHidrologicas(data);
          setHidrologicasLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled) setHidrologicasError(err instanceof Error ? err.message : "Erro desconhecido");
      })
      .finally(() => {
        if (!cancelled) setHidrologicasLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [emDados, dadosSub, hidrologicasLoaded]);

  // Igual à Precipitação: busca sob demanda na 1ª vez que a aba é aberta.
  // Diferente dela, também refaz a cada 1min ENQUANTO a aba estiver aberta
  // (mesma cadência do banner de sirene tocando no topo) — status de
  // acionamento é dado de segurança em tempo real, não faz sentido essa
  // tela específica ficar parada até o operador trocar de aba e voltar.
  useEffect(() => {
    // Também carrega (e atualiza a cada 1 min) quando o mapa está no modo "Sirenes".
    if (!sirenesAtivo && !(viewMode === "mapa" && modoMapa === "sirenes")) return;
    let cancelled = false;
    const carregar = (primeiraVez: boolean) => {
      if (primeiraVez) setSirenesLoading(true);
      fetchSirenes()
        .then((data) => {
          if (!cancelled) {
            setSirenes(data);
            setSirenesLoaded(true);
            setSirenesError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setSirenesError(err instanceof Error ? err.message : "Erro desconhecido");
        })
        .finally(() => {
          if (!cancelled && primeiraVez) setSirenesLoading(false);
        });
    };
    carregar(!sirenesLoaded);
    const intervalo = intervaloVisivel(() => carregar(false), 60_000);
    return () => {
      cancelled = true;
      intervalo();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, modoMapa, sirenesAtivo]);

  // Modos "Chuva em 1 h/24 h" do mapa: carrega a tabela de precipitação (já com o valor oficial
  // das fontes que o informam) e atualiza a cada 5 min enquanto o modo estiver ativo.
  useEffect(() => {
    if (viewMode !== "mapa" || (modoMapa !== "chuva1h" && modoMapa !== "chuva24h")) return;
    let cancelled = false;
    const carregar = (primeira: boolean) => {
      if (primeira && !precipitacaoLoaded) setModoMapaLoading(true);
      fetchPrecipitacao()
        .then((d) => {
          if (!cancelled) {
            setPrecipitacao(d);
            setPrecipitacaoLoaded(true);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setModoMapaLoading(false);
        });
    };
    carregar(true);
    const id = intervaloVisivel(() => carregar(false), 300_000);
    return () => {
      cancelled = true;
      id();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, modoMapa]);

  // Modo "Flood Hub" do mapa: postos verificados do Google (atualiza a cada 10 min)
  useEffect(() => {
    if (viewMode !== "mapa" || modoMapa !== "floodhub") return;
    let cancelled = false;
    const carregar = () => {
      setModoMapaLoading(true);
      fetchFloodHubEventos()
        .then((e) => {
          if (!cancelled) setFloodhubEventos(e);
        })
        .catch(() => {});
      fetchFloodHub({ todos: floodhubTodosMapa })
        .then((d) => {
          if (!cancelled) setFloodhubMapa(d.postos);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setModoMapaLoading(false);
        });
    };
    carregar();
    const id = intervaloVisivel(carregar, 600_000);
    return () => {
      cancelled = true;
      id();
    };
  }, [viewMode, modoMapa, floodhubTodosMapa]);

  // Modo "Rios (nível e cotas)" do mapa: carrega as hidrológicas (nível, cota, tendência) e atualiza a cada 5 min
  useEffect(() => {
    if (viewMode !== "mapa" || (modoMapa !== "hidrologia" && modoMapa !== "vazao")) return;
    let cancelled = false;
    const carregar = () =>
      fetchHidrologicas()
        .then((d) => {
          if (!cancelled) {
            setHidrologicas(d);
            setHidrologicasLoaded(true);
          }
        })
        .catch(() => {});
    carregar();
    const id = intervaloVisivel(carregar, 300_000);
    return () => {
      cancelled = true;
      id();
    };
  }, [viewMode, modoMapa]);

  // Sirenes na visualização do mapa: só os filtros de município/REDEC do mapa (os filtros da aba
  // Sirenes são outros).
  const sirenesDoMapa = useMemo(
    () =>
      sirenes.filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (redecFilter.length === 0 || redecFilter.includes(s.redec)),
      ),
    [sirenes, municipalityFilter, redecFilter],
  );

  const municipalities = useMemo(
    () => Array.from(new Set(stations.map((s) => s.municipality).filter(Boolean))).sort(),
    [stations],
  );

  const sources = useMemo(
    () => Array.from(new Set(stations.map((s) => s.source).filter(Boolean))).sort(),
    [stations],
  );

  const filteredStations = useMemo(
    () =>
      stations.filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (typeFilter.length === 0 || typeFilter.includes(s.station_type)) &&
          (sourceFilter.length === 0 || sourceFilter.includes(s.source)) &&
          (redecFilter.length === 0 || redecFilter.includes(redecOf(s.municipality))),
      ),
    [stations, municipalityFilter, typeFilter, sourceFilter, redecFilter, municipioRedecMap],
  );

  const filteredPrecipitacao = useMemo(
    () =>
      precipitacao.filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (typeFilter.length === 0 || typeFilter.includes(s.station_type)) &&
          (sourceFilter.length === 0 || sourceFilter.includes(s.source)) &&
          (redecFilter.length === 0 || redecFilter.includes(redecOf(s.municipality))),
      ),
    [precipitacao, municipalityFilter, typeFilter, sourceFilter, redecFilter, municipioRedecMap],
  );

  const filteredCemadenNac = useMemo(
    () =>
      cemadenNac.filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (redecFilter.length === 0 || redecFilter.includes(redecOf(s.municipality))),
      ),
    [cemadenNac, municipalityFilter, redecFilter, municipioRedecMap],
  );

  const filteredRede = useMemo(
    () =>
      (redeSourceAtual ? (rede[redeSourceAtual] ?? []) : []).filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (redecFilter.length === 0 || redecFilter.includes(redecOf(s.municipality))),
      ),
    [rede, redeSourceAtual, municipalityFilter, redecFilter, municipioRedecMap],
  );

  const filteredHidrologicas = useMemo(
    () =>
      hidrologicas.filter(
        (s) =>
          (municipalityFilter.length === 0 || municipalityFilter.includes(s.municipality)) &&
          (typeFilter.length === 0 || typeFilter.includes(s.station_type)) &&
          (sourceFilter.length === 0 || sourceFilter.includes(s.source)) &&
          (redecFilter.length === 0 || redecFilter.includes(redecOf(s.municipality))),
      ),
    [hidrologicas, municipalityFilter, typeFilter, sourceFilter, redecFilter, municipioRedecMap],
  );

  // Mapa (02/12/2026): a estação suspensa sai do modo da variável suspensa (no modo "por rede", só a suspensa por inteiro).
  const VARIAVEL_DO_MODO: Partial<Record<ModoMapa, VariavelSuspensao>> = {
    chuva1h: "chuva", chuva24h: "chuva", vento: "vento", temperatura: "temperatura", tmax: "temperatura", tmin: "temperatura",
    umax: "umidade", umin: "umidade", hidrologia: "nivel", vazao: "nivel",
  };
  const variavelDoMapa = VARIAVEL_DO_MODO[modoMapa];
  const stationsDoMapa = useMemo(
    () => (suspensasAtivas.length ? filteredStations.filter((s) => !suspensaoDe(s.id, variavelDoMapa ?? "todas")) : filteredStations),
    [filteredStations, suspensasAtivas, suspensaoDe, variavelDoMapa],
  );
  const precipitacaoDoMapa = useMemo(
    () => (suspensasAtivas.length ? filteredPrecipitacao.filter((s) => !suspensaoDe(s.id, "chuva")) : filteredPrecipitacao),
    [filteredPrecipitacao, suspensasAtivas, suspensaoDe],
  );
  const hidrologicasDoMapa = useMemo(
    () => (suspensasAtivas.length ? filteredHidrologicas.filter((s) => !suspensaoDe(s.id, "nivel")) : filteredHidrologicas),
    [filteredHidrologicas, suspensasAtivas, suspensaoDe],
  );

  const meteorologicalTypeSet = useMemo(() => new Set(METEOROLOGICAL_READING_TYPES), []);
  const meteorologicalStations = useMemo(
    () =>
      filteredStations.filter((s) => s.latest_readings.some((r) => meteorologicalTypeSet.has(r.reading_type))),
    [filteredStations, meteorologicalTypeSet],
  );

  // Município/REDEC das sirenes vêm do PRÓPRIO cadastro delas (raw_metadata
  // no backend), não do municipioRedecMap (que é baseado nos avisos
  // geológicos) — evita depender de duas fontes de verdade diferentes pra
  // essa aba, e a grafia bate exatamente com o que o portal de sirenes usa.
  const sirenesMunicipalities = useMemo(
    () => Array.from(new Set(sirenes.map((s) => s.municipality).filter(Boolean))).sort(),
    [sirenes],
  );
  const sirenesRedecs = useMemo(
    () => Array.from(new Set(sirenes.map((s) => s.redec).filter(Boolean))).sort(),
    [sirenes],
  );

  const filteredSirenes = useMemo(
    () =>
      sirenes.filter(
        (s) =>
          (sirenesMunicipioFilter.length === 0 || sirenesMunicipioFilter.includes(s.municipality)) &&
          (sirenesRedecFilter.length === 0 || sirenesRedecFilter.includes(s.redec)) &&
          (sirenesStatusFilter.length === 0 || sirenesStatusFilter.includes(s.status_estacao)) &&
          (sirenesAcionamentoFilter.length === 0 ||
            sirenesAcionamentoFilter.includes(s.tocando ? "tocando" : "normal")),
      ),
    [sirenes, sirenesMunicipioFilter, sirenesRedecFilter, sirenesStatusFilter, sirenesAcionamentoFilter],
  );

  // Resumo online/offline/tocando (mesma conta de antes, só que agora
  // calculada aqui pra alimentar o `extraSummary` da barra de filtro
  // flutuante em vez de morar dentro de SirenesTable).
  const sirenesOnline = useMemo(
    () => filteredSirenes.filter((s) => s.status_estacao === "ativa").length,
    [filteredSirenes],
  );
  const sirenesOffline = useMemo(
    () => filteredSirenes.filter((s) => s.status_estacao === "inativa").length,
    [filteredSirenes],
  );
  const sirenesTocando = useMemo(() => filteredSirenes.filter((s) => s.tocando).length, [filteredSirenes]);

  const sirenesFilterControls = (
    <>
      <MultiSelectFilter
        label="Município"
        options={sirenesMunicipalities.map((m) => ({ value: m, label: m }))}
        selected={sirenesMunicipioFilter}
        onChange={setSirenesMunicipioFilter}
      />
      <MultiSelectFilter
        label="REDEC"
        options={sirenesRedecs.map((r) => ({ value: r, label: r }))}
        selected={sirenesRedecFilter}
        onChange={setSirenesRedecFilter}
      />
      <MultiSelectFilter
        label="Status"
        options={[
          { value: "ativa", label: "Online" },
          { value: "inativa", label: "Offline" },
          { value: "desconhecido", label: "Desconhecido" },
        ]}
        selected={sirenesStatusFilter}
        onChange={setSirenesStatusFilter}
      />
      <MultiSelectFilter
        label="Acionamento"
        options={[
          { value: "tocando", label: "Tocando agora" },
          { value: "normal", label: "Normal" },
        ]}
        selected={sirenesAcionamentoFilter}
        onChange={setSirenesAcionamentoFilter}
      />
    </>
  );

  const sirenesFilterStatusText = sirenesLoading
    ? "Carregando sirenes…"
    : `${filteredSirenes.length} de ${sirenes.length} sirenes`;

  // Controles de filtro reusados nos dois layouts (barra acima da tabela nas
  // abas Precipitação/Dados Meteorológicos/Hidrológico; painel flutuante
  // sobre o mapa na aba Mapa) — pedido do usuário (2026-09-23): filtro
  // nunca mais ao lado da tabela, e escolha múltipla em vez de único valor.
  const filterControls = (
    <>
      <MultiSelectFilter
        label="Município"
        options={municipalities.map((m) => ({ value: m, label: m }))}
        selected={municipalityFilter}
        onChange={setMunicipalityFilter}
      />
      <MultiSelectFilter
        label="Tipo de estação"
        options={Object.entries(STATION_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
        selected={typeFilter}
        onChange={setTypeFilter}
      />
      <MultiSelectFilter
        label="Fonte"
        options={sources.map((s) => ({ value: s, label: SOURCE_LABELS[s] ?? s }))}
        selected={sourceFilter}
        onChange={setSourceFilter}
      />
      <MultiSelectFilter
        label="REDEC"
        options={REDECS_E_OUTROS.map((r) => ({ value: r, label: (REDECS as readonly string[]).includes(r) ? r : rotuloGrupoRedec(r) }))}
        selected={redecFilter}
        onChange={setRedecFilter}
      />
    </>
  );

  const ventosStationsCount = useMemo(
    () =>
      filteredStations.filter((s) =>
        s.latest_readings.some((r) => r.reading_type === "vento_ms" || r.reading_type === "vento_rajada_ms" || r.reading_type === "vento_dir_graus"),
      ).length,
    [filteredStations],
  );

  // ---- Aba Dados: atualização automática (5 min) e "hora do dado" (12/11/2026) ----
  // Antes, cada tabela de Dados carregava só na 1ª vez que a sub-aba abria e ficava parada (só "Atualizar agora" recarregava), então duas telas
  // da mesma estação podiam mostrar valores de horas diferentes. Agora recarregam a cada 5 min enquanto a aba está aberta e mostram a hora do dado.
  const [cargaEm, setCargaEm] = useState<Record<string, number>>({});
  const [agoraMs, setAgoraMs] = useState(() => Date.now());
  const refrescarRef = useRef<() => void>(() => {});
  const chaveCarga = redeSourceAtual ?? (dadosSub === "meteorologico" || dadosSub === "ventos" ? "stations" : dadosSub);
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => { if (precipitacao.length) setCargaEm((p) => ({ ...p, precipitacao: Date.now() })); }, [precipitacao]);
  useEffect(() => { if (cemadenNac.length) setCargaEm((p) => ({ ...p, cemaden: Date.now() })); }, [cemadenNac]);
  useEffect(() => { if (hidrologicas.length) setCargaEm((p) => ({ ...p, hidrologico: Date.now() })); }, [hidrologicas]);
  useEffect(() => { if (stations.length) setCargaEm((p) => ({ ...p, stations: Date.now() })); }, [stations]);
  useEffect(() => { if (redeSourceAtual && rede[redeSourceAtual]) setCargaEm((p) => ({ ...p, [redeSourceAtual]: Date.now() })); }, [rede, redeSourceAtual]);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!emDados || dadosSub === "floodhub" || dadosSub === "suspensas") return;
    const recarrega = setInterval(() => { if (document.visibilityState === "visible") refrescarRef.current(); }, 5 * 60_000);
    const relogio = setInterval(() => setAgoraMs(Date.now()), 30_000);
    return () => { clearInterval(recarrega); clearInterval(relogio); };
  }, [emDados, dadosSub]);
  // maisNovo ignora hora no futuro (relógio errado na fonte: 9 estações do CEMADEN/MCTIC chegaram a +53 min em 12/11/2026)
  const rotuloIdadeDados = (() => {
    if (!emDados || dadosSub === "floodhub" || dadosSub === "suspensas") return "";
    const maisNovo = (xs: (string | null | undefined)[]) => xs.reduce<number>((m, v) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) && t > m && t <= agoraMs + 10 * 60_000 ? t : m; }, 0);
    const ts =
      dadosSub === "precipitacao" ? maisNovo(precipitacao.map((x) => x.updated_at))
      : dadosSub === "cemaden" ? maisNovo(cemadenNac.map((x) => x.referencia))
      : dadosSub === "hidrologico" ? maisNovo(hidrologicas.map((x) => x.updated_at))
      : redeSourceAtual ? maisNovo((rede[redeSourceAtual] ?? []).map((x) => x.referencia ?? x.ultima_leitura))
      : maisNovo(stations.flatMap((x) => x.latest_readings.map((r) => r.timestamp)));
    const carga = cargaEm[chaveCarga];
    const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    const min = (ms: number) => Math.max(0, Math.round((agoraMs - ms) / 60_000));
    const partes: string[] = [];
    if (ts) partes.push(`dados de ${hora(ts)} · há ${min(ts)} min`);
    if (carga) partes.push(`tabela atualizada às ${hora(carga)}${min(carga) > 7 ? ` ⚠ há ${min(carga)} min` : ""}`);
    return partes.length ? ` · ${partes.join(" · ")}` : "";
  })();

  const filterStatusBase =
    !emDados
      ? loading
        ? "Carregando estações…"
        : `${filteredStations.length} de ${stations.length} estações`
      : dadosSub === "floodhub"
        ? floodhubContagem || "Flood Hub"
      : dadosSub === "suspensas"
        ? `${suspensasAtivas.length} suspensões valendo agora`
      : dadosSub === "precipitacao"
        ? precipitacaoLoading
          ? "Carregando precipitação…"
          : `${filteredPrecipitacao.length} estações pluviométricas`
        : redeSourceAtual
          ? redeLoading
            ? `Carregando ${NOME_REDE[redeSourceAtual]}…`
            : `${filteredRede.length} estações — ${NOME_REDE[redeSourceAtual]}`
        : dadosSub === "cemaden"
          ? cemadenNacLoading
            ? "Carregando CEMADEN Nacional…"
            : `${filteredCemadenNac.length} estações do CEMADEN Nacional`
        : dadosSub === "hidrologico"
          ? hidrologicasLoading
            ? "Carregando estações hidrológicas…"
            : `${filteredHidrologicas.length} estações hidrológicas`
          : dadosSub === "meteorologico"
            ? loading
              ? "Carregando estações…"
              : `${meteorologicalStations.length} estações meteorológicas`
            : loading
              ? "Carregando estações…"
              : `${ventosStationsCount} estações com dado de vento`;
  const filterStatusText = filterStatusBase + rotuloIdadeDados;

  // "Atualizar agora" (item 10, pedido do usuário) — depois que o backend
  // termina de rodar TODAS as fontes, recarrega os dados da aba/sub-aba
  // atual (as outras recarregam sozinhas na próxima vez que forem abertas,
  // igual ao comportamento normal de "buscar sob demanda").
  const handleRefreshDone = () => {
    if (emDados) {
      if (dadosSub === "precipitacao") fetchPrecipitacao().then(setPrecipitacao).catch(() => {});
      else if (dadosSub === "cemaden") fetchCemadenNacional().then(setCemadenNac).catch(() => {});
      else if (redeSourceAtual)
        fetchRede(redeSourceAtual)
          .then((d) => setRede((prev) => ({ ...prev, [redeSourceAtual]: d })))
          .catch(() => {});
      else if (dadosSub === "meteorologico" || dadosSub === "ventos") reloadStations();
      else if (dadosSub === "hidrologico") fetchHidrologicas().then(setHidrologicas).catch(() => {});
    } else if (sirenesAtivo) fetchSirenes().then(setSirenes).catch(() => {});
  };

  useEffect(() => { refrescarRef.current = handleRefreshDone; }); // o intervalo de 5 min sempre chama a versão mais recente

  if (showProfile) {
    return (
      <Profile
        user={user}
        onBack={() => setShowProfile(false)}
        onUserUpdated={(updated) => {
          onUserUpdated(updated);
        }}
      />
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      {/* h-dvh (altura dinâmica da janela): com h-screen (100vh) o navegador do celular mede
          a janela COM a barra de endereço escondida e a base da tela — inclusive os botões
          inferiores do mapa — ficava cortada, ainda mais com a faixa de saúde no topo. */}
      {/* Cabeçalho no mesmo esquema visual do SIGPLAN-SEDEC (pedido do
          usuário, 2026-09-23, inspecionado ao vivo em
          sigplan-sedec.vercel.app/dashboard): barra escura (gray-900),
          logo, título com tooltip (o texto de apoio que antes era um
          parágrafo visível vira `title` — aparece no hover depois de
          alguns segundos, comportamento nativo do navegador), botões de
          ação à direita (push/manual/perfil/sair) e uma 2ª fileira com as
          abas do painel. */}
      <header className="shrink-0 bg-gray-900 text-white shadow-lg">
        <div className="flex items-center justify-between gap-3 px-4 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/logo-cemadenrj-leve.webp" alt="CEMADEN-RJ" className="h-8 w-auto shrink-0" />
            <div className="min-w-0" title={TITULO_TOOLTIP}>
              <h1 className="truncate text-sm font-bold sm:text-base">Painel Integrado de Monitoramento</h1>
              <p className="truncate text-[11px] text-gray-400">CEMADEN-RJ / SEDEC</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={handleTogglePush}
              title="Ativar notificações do navegador quando uma sirene tocar"
              className="flex items-center gap-1.5 text-xs text-gray-300 hover:text-white"
            >
              {pushEnabled ? <Bell size={16} /> : <BellOff size={16} />}
              <span className="hidden sm:inline">{pushEnabled ? "Push ativo" : "Ativar push"}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowManual(true)}
              title="Manual de utilização"
              className="text-gray-300 hover:text-white"
            >
              <BookOpen size={16} />
            </button>
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              title="Meu Perfil"
              className="flex items-center gap-1.5 text-xs text-gray-300 hover:text-white"
            >
              <User size={16} />
              <span className="hidden sm:inline">{user.first_name || user.username}</span>
              <span className="hidden max-w-[11rem] truncate rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] text-white sm:inline">
                {user.perfil}
              </span>
            </button>
            <button type="button" onClick={onLogout} title="Sair" className="text-gray-300 hover:text-white">
              <LogOut size={16} />
            </button>
          </div>
        </div>
        {user.admin_real && user.role !== "admin" && (
          <div role="status" className="flex flex-wrap items-center gap-2 bg-blue-700 px-3 py-1 text-xs font-semibold text-white sm:px-4">
            Você está agindo como {user.perfil}.
            <button type="button" onClick={() => agirComo("").then(onUserUpdated).catch(() => {})} className="rounded bg-white px-2 py-0.5 text-blue-800 hover:bg-blue-50">Voltar a administrador</button>
          </div>
        )}
        {(sirenesStatusErro || sirenesStatus?.obsoleto) && (
          // Aviso de segurança: pode ser fechado, mas volta em 15 min se o problema continuar.
          <FaixaFechavel id="sirenes-desatualizadas" chave="desatualizado" voltaEmMin={15} className="bg-amber-500 px-3 py-1 text-[11px] font-bold leading-tight text-black sm:px-4 sm:py-1.5 sm:text-sm">
            ⚠ ATENÇÃO: o status das sirenes está DESATUALIZADO
            {sirenesStatus?.idade_s != null
              ? ` há ${Math.round(sirenesStatus.idade_s / 60)} min`
              : sirenesStatusErro
                ? " (sem resposta do servidor)"
                : ""}
            . O painel pode NÃO estar mostrando toques de sirene — confirme pelo portal do CBMERJ.
          </FaixaFechavel>
        )}
        <AvisosRecolhiveis recolher={viewMode === "mapa"}>
        <SaudeFontesBanner />
        <FaixaInformativo />
        {editaEscala && <FaixaEscala onAbrir={() => abrirProducao([], "escala")} />}
        {editaMeteorologia && <PrevisaoAmanhaBanner onCadastrar={abrirCadastroPrevisao} onPendente={setPrevisaoAmanhaPendente} />}
        </AvisosRecolhiveis>
        {activeAlertEvents.length > 0 && (
          // Fechar vale enquanto o conjunto de sirenes tocando for o mesmo; se mudar (ou em 30 min), a faixa volta.
          <FaixaFechavel id="sirenes-tocando" chave={activeAlertEvents.map((e) => e.station_name).sort().join("|")} voltaEmMin={30} className="bg-red-600 px-4 py-1.5 text-sm font-bold text-white">
            🔊 {activeAlertEvents.length === 1 ? "1 sirene tocando agora" : `${activeAlertEvents.length} sirenes tocando agora`}
            : {activeAlertEvents.map((e) => e.station_name).join(", ")}
          </FaixaFechavel>
        )}
        {/* Menu horizontal — só desktop/tablet largo (pedido do usuário,
            2026-09-29: no celular/tablet estreito vira barra inferior fixa,
            ver <nav> logo após o </header>, mais parecido com app nativo). */}
        <nav className="hidden border-t border-gray-800 md:!block">
          <BarraDeslizante ativo={viewMode} className="[--barra-fundo:var(--color-gray-900)] [--barra-seta:#fff]" linha="gap-1 px-3 py-1.5">
          {VIEW_MODES.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              data-ativo={viewMode === key}
              onClick={() => setViewMode(key)}
              title={key === "meteorologia" && previsaoAmanhaPendente ? "Previsão de amanhã incompleta" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                viewMode === key ? "bg-sedec-600 text-white" : "text-gray-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {label}
              {key === "meteorologia" && previsaoAmanhaPendente && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-400" aria-label="Previsão de amanhã incompleta" />}
            </button>
          ))}
          </BarraDeslizante>
        </nav>
      </header>

      {/* Barra inferior fixa — só celular/tablet (< md), estilo app nativo
          (ícone + rótulo curto), pedido do usuário 2026-09-29. O conteúdo
          principal ganha padding-bottom nesse breakpoint pra essa barra
          nunca cobrir nada (ver <div className="flex flex-1..."> abaixo). */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-gray-800 bg-gray-900 pb-[env(safe-area-inset-bottom)] md:!hidden">
        {VIEW_MODES.map(({ key, label, Icone }) => (
          <button
            key={key}
            type="button"
            onClick={() => setViewMode(key)}
            className={`flex flex-1 flex-col items-center gap-0.5 whitespace-nowrap py-2 text-[10px] font-medium ${
              viewMode === key ? "text-white" : "text-gray-400"
            }`}
          >
            <span className="relative">
              <Icone size={20} strokeWidth={viewMode === key ? 2.5 : 2} />
              {key === "meteorologia" && previsaoAmanhaPendente && <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-amber-400" aria-label="Previsão de amanhã incompleta" />}
            </span>
            {label}
          </button>
        ))}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:!pb-0">
        {/* Barra de filtro flutuante (pedido do usuário, 2026-09-23: a barra
            antiga com os 4 filtros sempre abertos + Exportar CSV numa linha
            separada tomava quase metade da tela no celular — escolhida a
            opção "painel flutuante, igual ao Mapa": barra fina sempre
            visível com Filtros/Atualizar/contagem/Exportar, e só o GRUPO de
            filtros vira um painel que aparece por cima da tabela ao clicar
            em "Filtros"). Não aparece no Mapa (tem o próprio painel
            flutuante) nem em Alertas Ativos (não filtra por essas
            dimensões — tem os próprios filtros de REDEC/município). */}
        {emDados && !(viewMode === "hidrologia" && hidroSub !== "estacoes") && (
          <FilterToggleBar
            filterControls={filterControls}
            statusText={filterStatusText}
            onRefreshDone={handleRefreshDone}
            onExport={() => {
              if (dadosSub === "precipitacao") precipitacaoTableRef.current?.exportar();
              else if (dadosSub === "cemaden") cemadenTableRef.current?.exportar();
              else if (redeSourceAtual) redeTableRef.current?.exportar();
              else if (dadosSub === "meteorologico") meteorologicoTableRef.current?.exportar();
              else if (dadosSub === "hidrologico") hidrologicoTableRef.current?.exportar();
              else if (dadosSub === "ventos") ventosTableRef.current?.exportar();
              else if (dadosSub === "floodhub") floodhubExportRef.current?.();
            }}
            onShare={
              dadosSub === "ventos"
                ? () => ventosTableRef.current?.compartilhar?.()
                : dadosSub === "precipitacao" // 03/12/2026: compartilhar as tabelas de chuva (todas as fontes e cada rede)
                  ? () => precipitacaoTableRef.current?.compartilhar?.()
                  : dadosSub === "cemaden"
                    ? () => cemadenTableRef.current?.compartilhar?.()
                    : redeSourceAtual && redeSourceAtual !== "redemet"
                      ? () => redeTableRef.current?.compartilhar?.()
                      : undefined
            }
            errors={
              <>
                {error && (
                  <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                    Não foi possível carregar dados da API ({error}). Verifique se o backend está rodando.
                  </div>
                )}
                {precipitacaoError && (
                  <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                    Não foi possível carregar precipitação ({precipitacaoError}).
                  </div>
                )}
                {redeError && redeSourceAtual && (
                  <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                    Não foi possível carregar {NOME_REDE[redeSourceAtual]} ({redeError}).
                  </div>
                )}
                {cemadenNacError && (
                  <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                    Não foi possível carregar o CEMADEN Nacional ({cemadenNacError}).
                  </div>
                )}
                {hidrologicasError && (
                  <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                    Não foi possível carregar estações hidrológicas ({hidrologicasError}).
                  </div>
                )}
              </>
            }
          />
        )}
        {viewMode === "geologia" && (
          <BarraDeslizante ativo={geoSub} className="shrink-0 border-b border-gray-200 bg-white" linha="gap-1 px-3 py-1.5" rotulo="Geologia">
            {(
              [
                ["sirenes", "Sirenes"],
                ["mensagens", "Mensagens de sirene"],
                ["recomendacoes", "Recomendações"],
                ["cadastro", "Cadastrar recomendação"],
                ["acionamentos", "Acionamentos do município"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                data-ativo={geoSub === k}
                onClick={() => setGeoSub(k)}
                className={`rounded-full px-3 py-1 text-sm font-medium ${geoSub === k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
              >
                {l}
              </button>
            ))}
          </BarraDeslizante>
        )}
        {/* Filtros próprios da aba Sirenes (Município/REDEC/Status/
            Acionamento não existem nas outras abas) — mesmo padrão. */}
        {sirenesAtivo && (
          <FilterToggleBar
            filterControls={sirenesFilterControls}
            statusText={sirenesFilterStatusText}
            onRefreshDone={handleRefreshDone}
            onExport={() => sirenesTableRef.current?.exportar()}
            onShare={() => sirenesTableRef.current?.compartilhar?.()}
            extraSummary={
              <div className="flex items-center gap-3 text-xs text-gray-600">
                <span className="flex items-center gap-1 font-semibold text-red-600">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-600" />
                  {sirenesTocando} tocando agora
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  {sirenesOnline} online
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-gray-400" />
                  {sirenesOffline} offline
                </span>
              </div>
            }
            errors={
              sirenesError && (
                <div className="mt-2 w-full rounded bg-red-50 p-2 text-xs text-red-600">
                  Não foi possível carregar as sirenes ({sirenesError}).
                </div>
              )
            }
          />
        )}

        <main className="relative flex-1 overflow-hidden">
          {viewMode === "mapa" && (
            // `isolate`: contém os z-index do Leaflet e dos controles (até 1000) dentro do mapa, para o painel
            // de histórico da estação (z-40) ficar POR CIMA dele (antes o mapa aparecia sobre os dados).
            <div className="isolate flex h-full w-full flex-col">
              <BarraDeslizante ativo={mapaSub} className="shrink-0 border-b border-gray-200 bg-white" linha="gap-1 px-2 py-1 sm:px-3 sm:py-1.5" rotulo="Mapa">
                {([
                  ["estacoes", "Estações", MapPin],
                  ["hidrologia", "Hidrologia", Waves],
                  ["previsao", "Previsão", CloudSun],
                  ["contatos", "Contatos", Phone],
                ] as const).map(([k, l, Icone]) => (
                  <button
                    key={k}
                    type="button"
                    data-ativo={mapaSub === k}
                    onClick={() => setMapaSub(k)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium sm:px-3 sm:py-1 sm:text-sm ${
                      mapaSub === k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    <Icone size={14} aria-hidden />
                    {l}
                  </button>
                ))}
              </BarraDeslizante>
              {mapaSub === "hidrologia" ? (
                <div className="min-h-0 flex-1">
                  <MapaHidrologia
                    onOpenStation={setPainelEstacaoId}
                    comFicha
                    onAbrirPraia={(p) => {
                      setPraiaAberta(p);
                      setHidroSub("praias");
                      setViewMode("hidrologia");
                    }}
                  />
                </div>
              ) : mapaSub === "contatos" ? (
                <div className="min-h-0 flex-1">
                  <MapaContatos />
                </div>
              ) : mapaSub === "previsao" ? (
                <div className="min-h-0 flex-1">
                  <PrevisaoMapa />
                </div>
              ) : (
                <div className="relative min-h-0 flex-1">
              <MapView
                stations={stationsDoMapa}
                activeAlertEvents={activeAlertEvents}
                redecFilter={redecFilter}
                municipalityFilter={municipalityFilter}
                modo={modoMapa}
                onModoChange={trocarModoMapa}
                precipitacao={precipitacaoDoMapa}
                sirenes={sirenesDoMapa}
                floodhub={floodhubMapa}
                hidrologicas={hidrologicasDoMapa}
                floodhubTodos={floodhubTodosMapa}
                floodhubEventos={floodhubEventos}
                onFloodhubTodos={setFloodhubTodosMapa}
                carregandoModo={
                  (modoMapa === "sirenes" && sirenesLoading) ||
                  ((modoMapa === "chuva1h" || modoMapa === "chuva24h" || modoMapa === "floodhub") && modoMapaLoading) ||
                  ((modoMapa === "hidrologia" || modoMapa === "vazao") && hidrologicasLoading)
                }
                onOpenStation={setPainelEstacaoId}
                filtrosAtivos={redecFilter.length > 0 || municipalityFilter.length > 0 || typeFilter.length > 0 || sourceFilter.length > 0}
                painelFiltros={
                  <MultiSelectEmbutido.Provider value={true}>
                    <div className="flex flex-col gap-3">
                      {filterControls}
                      <div className="w-full text-xs text-gray-500">{filterStatusText}</div>
                      {error && <div className="w-full rounded bg-red-50 p-2 text-xs text-red-600">{error}</div>}
                    </div>
                  </MultiSelectEmbutido.Provider>
                }
              />
                </div>
              )}
            </div>
          )}
          {viewMode === "dados" && (
            <div className="flex h-full w-full flex-col">
              <BarraDeslizante ativo={dadosSub} className="shrink-0 border-b border-gray-200 bg-white" linha="gap-1 px-2 py-1 sm:px-3 sm:py-1.5" rotulo="Dados">
                {DADOS_SUBS.map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    data-ativo={dadosSub === key}
                    onClick={() => setDadosSub(key)}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium sm:px-3 sm:py-1 sm:text-sm ${
                      dadosSub === key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {label}
                    {key === "suspensas" && suspensasAtivas.length > 0 && ` (${suspensasAtivas.length})`}
                  </button>
                ))}
              </BarraDeslizante>
              <div className="min-h-0 flex-1">
                {dadosSub === "precipitacao" && (
                  <PrecipitationTable
                    ref={precipitacaoTableRef}
                    stations={filteredPrecipitacao}
                    municipioRedecMap={municipioRedecMap}
                    onOpenStation={setPainelEstacaoId}
                  />
                )}
                {redeSourceAtual && (
                  <RedeTable
                    key={redeSourceAtual}
                    ref={redeTableRef}
                    source={redeSourceAtual}
                    stations={filteredRede}
                    municipioRedecMap={municipioRedecMap}
                    onOpenStation={setPainelEstacaoId}
                  />
                )}
                {dadosSub === "cemaden" && (
                  <CemadenNacionalTable
                    ref={cemadenTableRef}
                    stations={filteredCemadenNac}
                    municipioRedecMap={municipioRedecMap}
                    onOpenStation={setPainelEstacaoId}
                  />
                )}
                {dadosSub === "meteorologico" && (
                  <DataTable
                    ref={meteorologicoTableRef}
                    stations={filteredStations}
                    readingTypes={METEOROLOGICAL_READING_TYPES}
                    defaultSortKey="temperatura_c"
                    municipioRedecMap={municipioRedecMap}
                    onOpenStation={setPainelEstacaoId}
                  />
                )}
                {dadosSub === "floodhub" && (
                  <FloodHubPanel
                    onOpenStation={setPainelEstacaoId}
                    municipalityFilter={municipalityFilter}
                    redecFilter={redecFilter}
                    redecOf={redecOf}
                    exportRef={floodhubExportRef}
                    onContagem={setFloodhubContagem}
                  />
                )}
                {dadosSub === "suspensas" && <SuspensoesPanel estacoes={stations} />}
                {dadosSub === "ventos" && (
                  <VentosTable
                    ref={ventosTableRef}
                    stations={filteredStations}
                    municipioRedecMap={municipioRedecMap}
                    onOpenStation={setPainelEstacaoId}
                    onShare={setShareData}
                  />
                )}
              </div>
            </div>
          )}
          {sirenesAtivo && (
            <SirenesTable
              ref={sirenesTableRef}
              stations={filteredSirenes}
              onOpenStation={setPainelEstacaoId}
              onShare={setShareData}
              onRecomendar={(s) => abrirRecomendacao(preDeSirene(s, sirenes))}
            />
          )}
          {viewMode === "hidrologia" && (
            <div className="flex h-full w-full flex-col">
              <BarraDeslizante ativo={hidroSub} className="shrink-0 border-b border-gray-200 bg-white" linha="gap-1 px-2 py-1 sm:px-3 sm:py-1.5" rotulo="Hidrologia">
                {([["rios", "Monitoramento dos rios"], ["nowcasting", "Nowcasting"], ["bacias", "Bacias e rios"], ["estacoes", "Estações hidrológicas"], ["praias", "Praias e mar"], ["aguas", "Rios, lagoas e reservatórios"]] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    data-ativo={hidroSub === key}
                    onClick={() => setHidroSub(key)}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium sm:px-3 sm:py-1 sm:text-sm ${hidroSub === key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
                  >
                    {label}
                  </button>
                ))}
              </BarraDeslizante>
              <div className="min-h-0 flex-1">
                {hidroSub === "rios" ? (
                  <MonitoramentoRios />
                ) : hidroSub === "nowcasting" ? (
                  <NowcastingHidrologia />
                ) : hidroSub === "bacias" ? (
                  <BaciasRios onOpenStation={setPainelEstacaoId} />
                ) : hidroSub === "aguas" ? (
                  <AguasPanel />
                ) : hidroSub === "praias" ? (
                  <MaresPanel key={praiaAberta ? `${praiaAberta.n}-${praiaAberta.lat}` : "praias"} stations={stations} praiaInicial={praiaAberta} />
                ) : (
                  <HidrologicaTable ref={hidrologicoTableRef} stations={filteredHidrologicas} municipioRedecMap={municipioRedecMap} onOpenStation={setPainelEstacaoId} />
                )}
              </div>
            </div>
          )}
          {viewMode === "geologia" && geoSub === "recomendacoes" && <RecomendacoesPanel admin={user.role === "admin"} responsavelPadrao={user.first_name || user.username} recarregar={recargaRec} />}
          {viewMode === "geologia" && geoSub === "mensagens" && <MensagensSirene />}
          {viewMode === "geologia" && geoSub === "acionamentos" && <AcionamentosMunicipioPanel admin={user.role === "admin"} />}
          {viewMode === "geologia" && geoSub === "cadastro" && (
            <div className="h-full overflow-auto bg-gray-50 p-2 sm:p-3">
              <GatilhosEmAndamento onUsar={abrirRecomendacao} recarregar={recargaRec} />
              <AreaEdicao area="geologia"><RecomendacaoForm key={recPreVersao} preenchimento={recPre} responsavelPadrao={user.first_name || user.username} onSalvo={() => setRecargaRec((n) => n + 1)} /></AreaEdicao>
            </div>
          )}
          {viewMode === "meteorologia" && <MeteorologiaPanel key={cadastroPrevisao?.versao ?? 0} abrirCadastro={cadastroPrevisao?.data ?? null} />}
          {viewMode === "alertas" && <AlertsPanel onLancar={editaNivel ? abrirProducao : undefined} />}
          {viewMode === "producao" && <ProducaoHub key={selecaoNmVersao} selecaoInicial={selecaoNm} equipeInicial={equipeProducao} onUserUpdated={onUserUpdated} />}
          {viewMode === "resumo" && <ResumoPanel onOpenStation={(id) => setPainelEstacaoId(id)} />}

          {/* Painel de histórico de estação IN-APP — por cima do conteúdo da
              aba atual (mesmo <main>), NÃO do cabeçalho/menu (pedido do
              usuário: cabeçalho e menu nunca somem). "Voltar" só fecha o
              painel (setPainelEstacaoId(null)) — nada é perdido, a aba e os
              filtros continuam exatamente como estavam. */}
          {painelEstacaoId !== null && (
            <div className="absolute inset-0 z-40 overflow-auto bg-gray-50">
              <StationHistoryPanel
                stationId={painelEstacaoId}
                topo={
                  <button
                    type="button"
                    onClick={() => setPainelEstacaoId(null)}
                    className="flex items-center gap-1.5 text-sm font-medium text-sedec-600 hover:underline"
                  >
                    <X size={16} /> Fechar e voltar ao painel
                  </button>
                }
              />
            </div>
          )}
        </main>
      </div>

      <Footer />

      {showManual && (
        <div
          className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40 px-4"
          onClick={() => setShowManual(false)}
        >
          <div
            className="max-w-md rounded-xl bg-sedec-600 p-5 text-sm leading-relaxed text-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-2 text-base font-bold">📖 Manual de utilização</h2>
            <p className="mb-2">
              <strong>Mapa</strong>: visão geral de todas as estações no estado, coloridas por fonte; sirenes
              tocando pulsam em vermelho.
            </p>
            <p className="mb-2">
              <strong>Precipitação</strong>: acumulado de chuva em ~20 janelas por estação, da mais recente até 1
              mês.
            </p>
            <p className="mb-2">
              <strong>Dados Meteorológicos</strong>: temperatura, umidade, vento e maré por estação.
            </p>
            <p className="mb-2">
              <strong>Hidrológico</strong>: nível de rio (atual/máx/mín 24h) e chuva das estações com esse sensor.
            </p>
            <p className="mb-2">
              <strong>Sirenes</strong>: status (online/offline) e acionamento em tempo real das 225 sirenes de
              alarme.
            </p>
            <p className="mb-4">
              Use <strong>Atualizar agora</strong> pra forçar a busca do dado mais recente sem esperar o próximo
              ciclo automático.
            </p>
            <button
              type="button"
              onClick={() => setShowManual(false)}
              className="text-sedec-200 underline underline-offset-2 hover:text-white"
            >
              Entendi
            </button>
          </div>
        </div>
      )}

      {shareData && <ShareModal data={shareData} onClose={() => setShareData(null)} />}
    </div>
  );
}
