"""Quem pode gravar o quê, no sistema inteiro (24/12/2026, regras definidas pelo usuário). Fonte única: servidor e telas usam esta tabela.

Todo usuário com login LÊ tudo, menos o que está em `SO_ADMIN_LE`. Gravar depende da área da rota (`ROTAS`) e do tipo de acesso (`TIPOS`).
Rota de gravação fora de `ROTAS` e de `LIVRES` é recusada: rota nova precisa ser classificada aqui (api/test_permissoes.py confere)."""
from __future__ import annotations

from rest_framework.permissions import SAFE_METHODS, BasePermission

from core.models import AvisoRisco, BoletimRisco, PerfilUsuario

ADMIN = "administrador"
OPERADOR = PerfilUsuario.Tipo.OPERADOR.value
AREAS = {
    "nivel": "Nível de Monitoramento",
    "meteorologia": "Meteorologia (previsão, informativos, checklist, Livro de Ocorrências e aviso)",
    "geologia": "Geologia",
    "hidrologia": "Hidrologia",
    "alertas": "Alertas à população pela Idap (preparar e registrar)",
    "alertas_aprovar": "Aprovar alertas à população",
    "aviso_hidrologico": "Aviso de risco hidrológico",
    "aviso_geologico": "Aviso de risco geológico",
    "aviso_meteorologico": "Severidade meteorológica",
    "aviso_incendio": "Incêndio florestal",
    "estacoes": "Suspender e reativar estações",
    "contatos": "Contatos das Defesas Civis e autonomia de envio",
    "administracao": "Usuários, Telegram e manutenção",
}
TIPOS: dict[str, list[str]] = {
    ADMIN: list(AREAS),
    OPERADOR: ["nivel", "estacoes", "contatos"],
    "geologo": ["nivel", "geologia", "alertas", "aviso_geologico", "estacoes"],
    "hidrologo": ["nivel", "hidrologia", "alertas", "aviso_hidrologico", "estacoes"],
    "meteorologista": ["nivel", "meteorologia", "alertas", "aviso_meteorologico", "aviso_incendio", "estacoes"],
    "tecnico": [a for a in AREAS if a not in ("administracao", "alertas_aprovar")],  # tudo que é dos especialistas, inclusive lançar avisos e alertas
    "avancado": [],
    "ligacao": ["alertas_aprovar"],  # aprova alerta na falta do diretor (PLANCON, item 2.6.4); no futuro, relatórios próprios
}
ROTULOS = {ADMIN: "Administrador", **dict(PerfilUsuario.Tipo.choices)}
VE_EDICAO = {OPERADOR}  # abre as telas de edição em modo de consulta

# Nome da rota (urls.py) → área. "aviso_*" = basta poder um dos tipos; a view confere qual. "telegram_*" = a view confere pelo tipo da mensagem. "alertas_*" = prepara ou aprova.
ROTAS = {
    "monitoramento-registrar": "nivel", "monitoramento-automatico": "nivel",
    "previsao-list": "meteorologia", "previsao-detail": "meteorologia", "previsao-texto-geral": "meteorologia", "previsao-adiar": "meteorologia", "sistemas-atuantes": "meteorologia",
    "meteorologia-acumulados-retiradas": "meteorologia", "meteorologia-acumulados-devolver": "meteorologia",
    "avisos-meteorologicos": "meteorologia", "avisos-meteorologicos-detalhe": "meteorologia", "avisos-meteorologicos-acao": "meteorologia",
    "plantao-checklist": "meteorologia", "plantao-livro": "meteorologia", "plantao-livro-enviar": "meteorologia",
    "plantao-pendencias": "meteorologia", "plantao-pendencias-acao": "meteorologia",
    "informativos": "meteorologia", "informativos-detalhe": "meteorologia", "informativos-acao": "meteorologia", "informativos-envios": "meteorologia",
    "informativos-envio": "meteorologia", "informativos-envio-validar": "meteorologia", "informativos-importacao-revisao": "meteorologia",
    "recomendacao-list": "geologia", "recomendacao-detail": "geologia", "acionamento-municipio-list": "geologia", "acionamento-municipio-detail": "geologia",
    "notas-hidrologicas": "hidrologia",
    # Briefing: cada área valida a sua parte; número e envio são da Meteorologia.
    "panoramas": "meteorologia", "briefings": "meteorologia", "briefings-envio": "meteorologia", "briefings-met": "meteorologia",
    "briefings-hidro": "hidrologia", "briefings-geo": "geologia", "tendencias": "meteorologia", "tendencias-envio": "meteorologia",
    "boletins": "meteorologia", "boletins-detalhe": "meteorologia", "boletins-acao": "meteorologia",
    # A view confere: aprovar e devolver pedem "alertas_aprovar"; o resto, "alertas".
    "alertas": "alertas", "alertas-detalhe": "alertas", "alertas-acao": "alertas_*", "alertas-modelos": "alertas", "alertas-modelo": "alertas",
    "pontos-apoio": "geologia", "pontos-apoio-detalhe": "geologia", "sirenes-protocolo": "geologia", "sirenes-protocolo-detalhe": "geologia", "protocolo-municipio": "geologia",
    "resumo-observado": "meteorologia", "resumo-observado-envio": "meteorologia",
    "suspensoes": "estacoes", "suspensoes-acao": "estacoes",
    "contatos-municipio": "contatos", "contatos-redec": "contatos",
    "telegram-envios": "telegram_*", "telegram-envio-acao": "telegram_*",
    "avisos-risco-avisos": "aviso_*", "avisos-risco-atualizar": "aviso_*", "avisos-risco-boletins": "aviso_*",
}
SO_ADMIN_LE = {"usuarios", "usuario", "usuario-senha", "usuario-convite", "avisos-risco-telegram", "avisos-risco-telegram-canal", "telegram-destinos", "telegram-destino", "telegram-encontrar"}
# Não gravam dado do painel (coleta, prévia de texto), são da própria conta ou têm chave própria.
LIVRES = {
    "informativos-previa", "refresh-now", "refresh-redemet", "refresh-sirenes", "ingest-readings", "admin-run",
    "auth-login", "auth-logout", "auth-confirmar", "auth-profile", "auth-change-password", "auth-agir-como",
}


def area_da_rota(nome: str | None) -> str | None:
    """Área exigida para GRAVAR na rota; "" = livre; None = não classificada (recusar)."""
    nome = nome or ""
    if nome in LIVRES:
        return ""
    if nome in SO_ADMIN_LE or nome.startswith("admin-"):
        return "administracao"
    return ROTAS.get(nome)


def tipo_do_usuario(user) -> str:
    """Tipo da conta. Sem perfil (contas antigas) = Operador CEMADEN-RJ."""
    if user.is_superuser:
        return ADMIN
    perfil = getattr(user, "perfil", None)
    return perfil.tipo if perfil and perfil.tipo in TIPOS else OPERADOR


def tipo_efetivo(request) -> str:
    """Tipo que vale agora: o administrador pode agir como outro tipo (só na sessão dele)."""
    real = tipo_do_usuario(request.user)
    if real != ADMIN:
        return real
    escolhido = getattr(request, "session", {}).get("agir_como")
    return escolhido if escolhido in TIPOS else ADMIN


def areas(request) -> list[str]:
    return TIPOS[tipo_efetivo(request)]


def pode(request, area: str) -> bool:
    if area == "telegram_*":
        return tipo_efetivo(request) != "ligacao"
    minhas = areas(request)
    if area == "alertas_*":
        return "alertas" in minhas or "alertas_aprovar" in minhas
    return any(a.startswith("aviso_") for a in minhas) if area == "aviso_*" else area in minhas


def tipos_de_aviso(request) -> list[str]:
    return [t for t in (*AvisoRisco.Tipo.values, *BoletimRisco.Tipo.values) if pode(request, f"aviso_{t}")]


class PermissaoPorArea(BasePermission):
    """Permissão padrão da API (settings.REST_FRAMEWORK)."""

    message = "O seu tipo de acesso não permite fazer esta alteração."

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        nome = getattr(request.resolver_match, "url_name", None)
        if request.method in SAFE_METHODS and nome not in SO_ADMIN_LE:
            return True
        area = area_da_rota(nome)
        return area == "" or (area is not None and pode(request, area))
