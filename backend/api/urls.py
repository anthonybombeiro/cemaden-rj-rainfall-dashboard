from django.urls import path
from rest_framework.routers import DefaultRouter

from .historico_producao import HistoricoProducaoView
from .alertas_views import AlertaAcaoView, AlertaModelosView, AlertaModeloView, AlertasListaView, AlertasOpcoesView, AlertasView, AlertaView
from .boletim_views import BoletimAcaoView, BoletimView, BoletinsView
from .pontos_apoio_views import PontoApoioView, PontosApoioView, ProtocoloMunicipioView, ProtocolosView, SireneProtocoloView, SirenesProtocoloView
from .briefing_views import BriefingEnvioView, BriefingParteView, BriefingView, PanoramaView, TendenciaEnvioView, TendenciaView
from .avisos_risco_views import AvisoRiscoAtualizarView, AvisosRiscoSituacaoView, AvisosRiscoView, BoletinsRiscoView, TelegramCanaisView, TelegramCanalView
from .contatos_views import ContatoMunicipioView, ContatoRedecView, ContatosLogView, ContatosView
from .resumo_observado_views import ResumoObservadoEnvioView, ResumoObservadoView
from .telegram_views import TelegramDestinosView, TelegramDestinoView, TelegramEncontrarView, TelegramEnvioAcaoView, TelegramEnvioImagemView, TelegramEnviosView, TelegramTiposView
from .usuarios_views import UsuarioConviteView, UsuarioSenhaView, UsuariosView, UsuarioView
from .nota_hidrologica_views import NotaHidrologicaRascunhoView, NotasHidrologicasView
from .admin_views import (
    AdminOpsView,
    AnaDiagnosticoSuperuserView,
    BoiasHistoricoSuperuserView,
    IneaPreencherSuperuserView,
    EnvCheckView,
    FixSirenesChuvaSobrepostaSuperuserView,
    ImportarAvisosMeteorologicosSuperuserView,
    LimparBaldesDuplicadosSuperuserView,
    AuditoriaChuvaSuperuserView,
    ImportarInformativosSuperuserView,
    ImportarBoletinsSuperuserView,
    ImportarResumosSuperuserView,
    ImportarTelegramSuperuserView,
    ImportarRecomendacoesSuperuserView,
    MigrateSuperuserView,
    NormalizarMunicipiosSuperuserView,
    PopulateSireneRefSuperuserView,
    SetRiscoSireneSuperuserView,
    SyncAvisosMauTempoSuperuserView,
)
from .auth_views import AgirComoView, ChangePasswordView, ConfirmarCadastroView, CsrfView, LoginView, LogoutView, MeView, ProfileUpdateView
from .inea_radar_views import INEARadarImageryView
from .radar_petropolis_views import RadarPetropolisImagemView, RadarPetropolisView
from .ingest_views import IngestStatusView, RemoteReadingsIngestView
from .monitoramento_views import (
    AutomacaoNmView,
    NiveisMonitoramentoView,
    PublicoMonitoramentoView,
    RegistrarNivelView,
    RegistrosNivelView,
    SugestoesNivelView,
)
from .dsat_imagery_views import DsatSateliteImageryView
from .wpc_views import WpcCatalogoView
from .cemaden_nacional_views import AlertasCemadenNacionalView, PrevisaoRiscoCemadenNacionalView
from .redemet_imagery_views import RedemetRadarImageryView, RedemetRadarMosaicoView, RedemetSateliteImageryView
from .floodhub_views import FloodHubEventosView, FloodHubValidacaoView, FloodHubView
from .previsao_publica_views import PublicoPrevisaoView
from .informativo_views import (InformativoAcaoView, InformativoAcompanhamentoView, InformativoDetalheView, InformativoEnvioItemView, InformativoEnviosView, InformativoEstatisticasView, InformativoExportarView, InformativoPreviaView, InformativosView, PublicoInformativoView)
from .resumo_views import Resumo24hView
from .suspensoes_views import SuspensaoAcaoView, SuspensoesView
from .meteorologia_views import (
    AcumuladosView,
    AvisoMeteorologicoAcaoView,
    AvisoMeteorologicoDetalheView,
    AvisosMeteorologicosView,
    ChuvaCalendarioView,
    LimiaresView,
    PublicoAvisosView,
    PendenciaTecnicaAcaoView,
    PendenciasTecnicasView,
    PlantaoChecklistView,
    PlantaoLivroEnviarView,
    PlantaoLivroView,
    RetiradaDevolverView,
    RetiradasAcumuladoView,
)
from .verificacao_views import DiferencasView, GravarVerificacaoView, ImportarVerificacaoView, VerificacaoView
from .sistemas_atuantes_views import SistemasAtuantesView, SistemasRelatorioView
from .sondagem_views import SondagemNumericaView
from .saude_views import FontesSaudeView
from .chuva_horario_views import ChuvaNoHorarioView
from .publico_boias_views import PublicoBoiaHistoricoView, PublicoBoiasView
from .publico_chuva_views import PublicoChuvaView
from .publico_rios_views import PublicoRiosView
from .publico_sirenes_views import PublicoSirenesView
from .informativo_apoio_views import ImportacaoRevisaoView, InformativoApoioView, InformativoRadarImagemView, InformativoVerificacaoView
from .refresh_views import RefreshNowView, RefreshRedemetView, RefreshSirenesView, SirenesStatusView
from .views import (
    AlertEventViewSet,
    AvisoMauTempoViewSet,
    PrevisaoViewSet,
    AcionamentoMunicipioViewSet,
    RecomendacaoAlarmeViewSet,
    RiskAlertViewSet,
    SourceViewSet,
    StationViewSet,
)

router = DefaultRouter()
router.register("sources", SourceViewSet, basename="source")
router.register("stations", StationViewSet, basename="station")
router.register("alerts", AlertEventViewSet, basename="alert")
router.register("previsoes", PrevisaoViewSet, basename="previsao")
router.register("recomendacoes", RecomendacaoAlarmeViewSet, basename="recomendacao")
router.register("acionamentos-municipio", AcionamentoMunicipioViewSet, basename="acionamento-municipio")
router.register("risk-alerts", RiskAlertViewSet, basename="risk-alert")
router.register("avisos-mau-tempo", AvisoMauTempoViewSet, basename="aviso-mau-tempo")

urlpatterns = [
    path("sistemas-atuantes/", SistemasAtuantesView.as_view(), name="sistemas-atuantes"),
    path("verificacao/", VerificacaoView.as_view(), name="verificacao"),
    path("verificacao/diferencas/", DiferencasView.as_view(), name="verificacao-diferencas"),
    path("admin/verificacao/gravar/", GravarVerificacaoView.as_view(), name="admin-verificacao-gravar"),
    path("admin/verificacao/importar/", ImportarVerificacaoView.as_view(), name="admin-verificacao-importar"),
    path("sistemas-atuantes/relatorio/", SistemasRelatorioView.as_view(), name="sistemas-atuantes-relatorio"),
    path("ingest/status/", IngestStatusView.as_view(), name="ingest-status"),
    path("ingest/readings/", RemoteReadingsIngestView.as_view(), name="ingest-readings"),
    path("admin/env-check/", EnvCheckView.as_view(), name="admin-env-check"),
    path("admin/migrate/", MigrateSuperuserView.as_view(), name="admin-migrate"),
    path("admin/ana/", AnaDiagnosticoSuperuserView.as_view(), name="admin-ana"),
    path("admin/boias/historico/", BoiasHistoricoSuperuserView.as_view(), name="admin-boias-historico"),
    path("admin/inea/preencher/", IneaPreencherSuperuserView.as_view(), name="admin-inea-preencher"),
    path("admin/importar-recomendacoes/", ImportarRecomendacoesSuperuserView.as_view(), name="admin-importar-recomendacoes"),
    path("admin/importar-informativos/", ImportarInformativosSuperuserView.as_view(), name="admin-importar-informativos"),
    path("admin/importar-resumos/", ImportarResumosSuperuserView.as_view(), name="admin-importar-resumos"),
    path("admin/importar-boletins/", ImportarBoletinsSuperuserView.as_view(), name="admin-importar-boletins"),
    path("admin/importar-telegram/", ImportarTelegramSuperuserView.as_view(), name="admin-importar-telegram"),
    path("admin/importar-avisos-meteorologicos/", ImportarAvisosMeteorologicosSuperuserView.as_view(), name="admin-importar-avisos-meteorologicos"),
    path("admin/limpar-baldes-duplicados/", LimparBaldesDuplicadosSuperuserView.as_view(), name="admin-limpar-baldes-duplicados"),
    path("admin/auditoria-chuva/", AuditoriaChuvaSuperuserView.as_view(), name="admin-auditoria-chuva"),
    path("admin/normalizar-municipios/", NormalizarMunicipiosSuperuserView.as_view(), name="admin-normalizar-municipios"),
    path("admin/populate-sirene-ref/", PopulateSireneRefSuperuserView.as_view(), name="admin-populate-sirene-ref"),
    path("admin/set-risco-sirene/", SetRiscoSireneSuperuserView.as_view(), name="admin-set-risco-sirene"),
    path(
        "admin/sync-avisos-mau-tempo/",
        SyncAvisosMauTempoSuperuserView.as_view(),
        name="admin-sync-avisos-mau-tempo",
    ),
    path(
        "admin/fix-sirenes-chuva-sobreposta/",
        FixSirenesChuvaSobrepostaSuperuserView.as_view(),
        name="admin-fix-sirenes-chuva-sobreposta",
    ),
    path("admin/run/", AdminOpsView.as_view(), name="admin-run"),
    path("auth/csrf/", CsrfView.as_view(), name="auth-csrf"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/confirmar/", ConfirmarCadastroView.as_view(), name="auth-confirmar"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("auth/agir-como/", AgirComoView.as_view(), name="auth-agir-como"),
    path("auth/profile/", ProfileUpdateView.as_view(), name="auth-profile"),
    path("auth/change-password/", ChangePasswordView.as_view(), name="auth-change-password"),
    path("refresh/", RefreshNowView.as_view(), name="refresh-now"),
    path("refresh/redemet/", RefreshRedemetView.as_view(), name="refresh-redemet"),
    path("refresh/sirenes/", RefreshSirenesView.as_view(), name="refresh-sirenes"),
    path("sirenes/status/", SirenesStatusView.as_view(), name="sirenes-status"),
    path("fontes/saude/", FontesSaudeView.as_view(), name="fontes-saude"),
    path("resumo/", Resumo24hView.as_view(), name="resumo-24h"),
    path("suspensoes/", SuspensoesView.as_view(), name="suspensoes"),
    path("suspensoes/<int:pk>/<str:acao>/", SuspensaoAcaoView.as_view(), name="suspensoes-acao"),
    path("resumo/chuva-calendario/", ChuvaCalendarioView.as_view(), name="resumo-chuva-calendario"),
    path("meteorologia/acumulados/", AcumuladosView.as_view(), name="meteorologia-acumulados"),
    path("meteorologia/acumulados/retiradas/", RetiradasAcumuladoView.as_view(), name="meteorologia-acumulados-retiradas"),
    path("meteorologia/acumulados/retiradas/<int:pk>/devolver/", RetiradaDevolverView.as_view(), name="meteorologia-acumulados-devolver"),
    path("meteorologia/limiares/", LimiaresView.as_view(), name="meteorologia-limiares"),
    path("avisos-meteorologicos/", AvisosMeteorologicosView.as_view(), name="avisos-meteorologicos"),
    path("avisos-risco/", AvisosRiscoSituacaoView.as_view(), name="avisos-risco"),
    path("avisos-risco/avisos/", AvisosRiscoView.as_view(), name="avisos-risco-avisos"),
    path("avisos-risco/avisos/<int:pk>/atualizar/", AvisoRiscoAtualizarView.as_view(), name="avisos-risco-atualizar"),
    path("telegram/tipos/", TelegramTiposView.as_view(), name="telegram-tipos"),
    path("telegram/envios/", TelegramEnviosView.as_view(), name="telegram-envios"),
    path("telegram/envios/<int:pk>/imagem/<int:n>/", TelegramEnvioImagemView.as_view(), name="telegram-envio-imagem"),
    path("telegram/envios/<int:pk>/<str:acao>/", TelegramEnvioAcaoView.as_view(), name="telegram-envio-acao"),
    path("telegram/destinos/", TelegramDestinosView.as_view(), name="telegram-destinos"),
    path("telegram/destinos/<int:pk>/", TelegramDestinoView.as_view(), name="telegram-destino"),
    path("telegram/encontrar/", TelegramEncontrarView.as_view(), name="telegram-encontrar"),
    path("contatos/", ContatosView.as_view(), name="contatos"),
    path("contatos/registro/", ContatosLogView.as_view(), name="contatos-registro"),
    path("contatos/municipios/<int:pk>/", ContatoMunicipioView.as_view(), name="contatos-municipio"),
    path("contatos/redecs/<int:pk>/", ContatoRedecView.as_view(), name="contatos-redec"),
    path("usuarios/", UsuariosView.as_view(), name="usuarios"),
    path("usuarios/<int:pk>/", UsuarioView.as_view(), name="usuario"),
    path("usuarios/<int:pk>/convite/", UsuarioConviteView.as_view(), name="usuario-convite"),
    path("usuarios/<int:pk>/redefinir-senha/", UsuarioSenhaView.as_view(), name="usuario-senha"),
    path("avisos-risco/telegram/", TelegramCanaisView.as_view(), name="avisos-risco-telegram"),
    path("avisos-risco/telegram/<int:pk>/", TelegramCanalView.as_view(), name="avisos-risco-telegram-canal"),
    path("avisos-risco/boletins/", BoletinsRiscoView.as_view(), name="avisos-risco-boletins"),
    path("notas-hidrologicas/", NotasHidrologicasView.as_view(), name="notas-hidrologicas"),
    path("notas-hidrologicas/rascunho/", NotaHidrologicaRascunhoView.as_view(), name="notas-hidrologicas-rascunho"),
    path("avisos-meteorologicos/<int:pk>/", AvisoMeteorologicoDetalheView.as_view(), name="avisos-meteorologicos-detalhe"),
    path("avisos-meteorologicos/<int:pk>/<str:acao>/", AvisoMeteorologicoAcaoView.as_view(), name="avisos-meteorologicos-acao"),
    path("producao/historico/", HistoricoProducaoView.as_view(), name="producao-historico"),
    path("panoramas/", PanoramaView.as_view(), name="panoramas"),
    path("briefings/", BriefingView.as_view(), name="briefings"),
    path("briefings/met/", BriefingParteView.as_view(area="met"), name="briefings-met"),
    path("briefings/hidro/", BriefingParteView.as_view(area="hidro"), name="briefings-hidro"),
    path("briefings/geo/", BriefingParteView.as_view(area="geo"), name="briefings-geo"),
    path("briefings/envio/", BriefingEnvioView.as_view(), name="briefings-envio"),
    path("resumo-observado/", ResumoObservadoView.as_view(), name="resumo-observado"),
    path("resumo-observado/envio/", ResumoObservadoEnvioView.as_view(), name="resumo-observado-envio"),
    path("tendencias/", TendenciaView.as_view(), name="tendencias"),
    path("tendencias/envio/", TendenciaEnvioView.as_view(), name="tendencias-envio"),
    path("alertas/", AlertasView.as_view(), name="alertas"),
    path("alertas/opcoes/", AlertasOpcoesView.as_view(), name="alertas-opcoes"),
    path("alertas/lista/", AlertasListaView.as_view(), name="alertas-lista"),
    path("alertas/modelos/", AlertaModelosView.as_view(), name="alertas-modelos"),
    path("alertas/modelos/<int:pk>/", AlertaModeloView.as_view(), name="alertas-modelo"),
    path("alertas/<int:pk>/", AlertaView.as_view(), name="alertas-detalhe"),
    path("alertas/<int:pk>/<str:acao>/", AlertaAcaoView.as_view(), name="alertas-acao"),
    path("pontos-apoio/", PontosApoioView.as_view(), name="pontos-apoio"),
    path("pontos-apoio/<int:pk>/", PontoApoioView.as_view(), name="pontos-apoio-detalhe"),
    path("sirenes-protocolo/", SirenesProtocoloView.as_view(), name="sirenes-protocolo"),
    path("sirenes-protocolo/<int:pk>/", SireneProtocoloView.as_view(), name="sirenes-protocolo-detalhe"),
    path("protocolo-sirenes/", ProtocolosView.as_view(), name="protocolo-sirenes"),
    path("protocolo-sirenes/<int:pk>/", ProtocoloMunicipioView.as_view(), name="protocolo-municipio"),
    path("boletins/", BoletinsView.as_view(), name="boletins"),
    path("boletins/<int:pk>/", BoletimView.as_view(), name="boletins-detalhe"),
    path("boletins/<int:pk>/<str:acao>/", BoletimAcaoView.as_view(), name="boletins-acao"),
    path("plantao/checklist/", PlantaoChecklistView.as_view(), name="plantao-checklist"),
    path("plantao/livro/", PlantaoLivroView.as_view(), name="plantao-livro"),
    path("plantao/pendencias/", PendenciasTecnicasView.as_view(), name="plantao-pendencias"),
    path("plantao/pendencias/<int:pk>/<str:acao>/", PendenciaTecnicaAcaoView.as_view(), name="plantao-pendencias-acao"),
    path("plantao/livro/enviar/", PlantaoLivroEnviarView.as_view(), name="plantao-livro-enviar"),
    path("sondagem/numerica/", SondagemNumericaView.as_view(), name="sondagem-numerica"),
    path("cemaden-nacional/alertas/", AlertasCemadenNacionalView.as_view(), name="cemaden-nacional-alertas"),
    path("cemaden-nacional/previsao/", PrevisaoRiscoCemadenNacionalView.as_view(), name="cemaden-nacional-previsao"),
    path("floodhub/", FloodHubView.as_view(), name="floodhub"),
    path("floodhub/eventos/", FloodHubEventosView.as_view(), name="floodhub-eventos"),
    path("floodhub/validacao/", FloodHubValidacaoView.as_view(), name="floodhub-validacao"),
    path("imagery/satelite/", RedemetSateliteImageryView.as_view(), name="imagery-satelite"),
    path("imagery/dsat/", DsatSateliteImageryView.as_view(), name="imagery-dsat"),
    path("imagery/wpc/", WpcCatalogoView.as_view(), name="imagery-wpc"),
    path("imagery/radar/", RedemetRadarImageryView.as_view(), name="imagery-radar"),
    path("monitoramento/niveis/", NiveisMonitoramentoView.as_view(), name="monitoramento-niveis"),
    path("monitoramento/registrar/", RegistrarNivelView.as_view(), name="monitoramento-registrar"),
    path("monitoramento/registros/", RegistrosNivelView.as_view(), name="monitoramento-registros"),
    path("monitoramento/sugestoes/", SugestoesNivelView.as_view(), name="monitoramento-sugestoes"),
    path("monitoramento/automatico/", AutomacaoNmView.as_view(), name="monitoramento-automatico"),
    path("publico/monitoramento/", PublicoMonitoramentoView.as_view(), name="publico-monitoramento"),
    path("publico/previsao/", PublicoPrevisaoView.as_view(), name="publico-previsao"),
    path("publico/avisos/", PublicoAvisosView.as_view(), name="publico-avisos"),
    path("informativos/", InformativosView.as_view(), name="informativos"),
    path("informativos/previa/", InformativoPreviaView.as_view(), name="informativos-previa"),
    path("informativos/acompanhamento/", InformativoAcompanhamentoView.as_view(), name="informativos-acompanhamento"),
    path("informativos/estatisticas/", InformativoEstatisticasView.as_view(), name="informativos-estatisticas"),
    path("informativos/apoio/", InformativoApoioView.as_view(), name="informativos-apoio"),
    path("informativos/verificacao/", InformativoVerificacaoView.as_view(), name="informativos-verificacao"),
    path("informativos/importacao-revisao/", ImportacaoRevisaoView.as_view(), name="informativos-importacao-revisao"),
    path("informativos/radar/imagem/", InformativoRadarImagemView.as_view(), name="informativos-radar-imagem"),
    path("informativos/exportar/", InformativoExportarView.as_view(), name="informativos-exportar"),
    path("informativos/envios/<int:eid>/", InformativoEnvioItemView.as_view(), name="informativos-envio"),
    path("informativos/envios/<int:eid>/validar/", InformativoEnvioItemView.as_view(), name="informativos-envio-validar"),
    path("informativos/<int:pk>/envios/", InformativoEnviosView.as_view(), name="informativos-envios"),
    path("informativos/<int:pk>/", InformativoDetalheView.as_view(), name="informativos-detalhe"),
    path("informativos/<int:pk>/<str:acao>/", InformativoAcaoView.as_view(), name="informativos-acao"),
    path("publico/informativo/", PublicoInformativoView.as_view(), name="publico-informativo"),
    path("publico/sirenes/", PublicoSirenesView.as_view(), name="publico-sirenes"),
    path("publico/rios/", PublicoRiosView.as_view(), name="publico-rios"),
    path("publico/chuva/", PublicoChuvaView.as_view(), name="publico-chuva"),
    path("publico/boias/", PublicoBoiasView.as_view(), name="publico-boias"),
    path("publico/boias/<str:codigo>/", PublicoBoiaHistoricoView.as_view(), name="publico-boia-historico"),
    path("chuva-no-horario/", ChuvaNoHorarioView.as_view(), name="chuva-no-horario"),
    path("imagery/radar-mosaico/", RedemetRadarMosaicoView.as_view(), name="imagery-radar-mosaico"),
    path("imagery/radar-inea/", INEARadarImageryView.as_view(), name="imagery-radar-inea"),
    path("imagery/radar-petropolis/", RadarPetropolisView.as_view(), name="imagery-radar-petropolis"),
    path("imagery/radar-petropolis/img/<str:nome>", RadarPetropolisImagemView.as_view(), name="imagery-radar-petropolis-img"),
] + router.urls
