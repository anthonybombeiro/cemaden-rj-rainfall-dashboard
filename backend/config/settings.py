"""
Configuração do projeto Painel Meteorológico/Hidrológico CEMADEN-RJ.

Mantida deliberadamente simples (sem GeoDjango/PostGIS) para rodar sem
dependências nativas pesadas (GDAL/GEOS) tanto em desenvolvimento local
no Windows quanto no servidor HostGator. Localização das estações é
guardada como latitude/longitude (float) — suficiente para mapa e para
filtros por distância feitos em Python. Se no futuro for necessário
PostGIS para consultas geoespaciais avançadas, é uma migração incremental.
"""

import os
import sys
from pathlib import Path

import dj_database_url
from dotenv import load_dotenv

# PyMySQL no lugar de mysqlclient: o driver "nativo" do Django para MySQL
# (mysqlclient) precisa compilar contra headers do libmysqlclient, que não
# existem em hospedagem compartilhada sem root (como o HostGator). PyMySQL
# é puro Python e esse shim faz o Django enxergá-lo como se fosse o
# mysqlclient. Só importa se o pacote estiver instalado — não quebra em
# ambientes que usam só SQLite/Postgres.
try:
    import pymysql

    pymysql.install_as_MySQLdb()
except ImportError:
    pass

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
# Segredos adicionados depois do setup inicial (ex.: INMET_API_TOKEN) ficam neste
# arquivo separado, fora do git, pra não precisar reescrever o .env de produção
# (override=True: o .env pode trazer a mesma chave vazia, copiada do .env.example).
load_dotenv(BASE_DIR / ".env.local", override=True)

SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-insecure-key")
DEBUG = os.environ.get("DEBUG", "True") == "True"
ALLOWED_HOSTS = [
    h.strip() for h in os.environ.get("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()
]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "corsheaders",
    "core",
    "api",
    "ingestion",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
if DATABASE_URL:
    DATABASES = {"default": dj_database_url.parse(DATABASE_URL, conn_max_age=600)}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

if DATABASES["default"]["ENGINE"] == "django.db.backends.mysql":
    DATABASES["default"]["ENGINE"] = "config.mysql_compat"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Painel inteiro exige login (pedido do usuário, 2026-09-23: "acesso
# restrito" — é ferramenta interna da Defesa Civil, não pro público em
# geral). `IsAuthenticated` é o padrão global; os únicos endpoints
# abertos são os que já tinham seu PRÓPRIO mecanismo de segurança (login/
# csrf, e os dois de automação protegidos por segredo compartilhado —
# `AdminOpsView`/`RemoteReadingsIngestView` — que declaram
# `permission_classes`/`authentication_classes` próprios e por isso não
# são afetados por essa troca).
REST_FRAMEWORK = {
    "DEFAULT_PAGINATION_CLASS": "api.pagination.SafeLimitOffsetPagination",
    "PAGE_SIZE": 200,
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["api.permissoes.PermissaoPorArea"],
}

CORS_ALLOWED_ORIGINS = [
    o.strip() for o in os.environ.get("CORS_ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()
]
# Necessário pro cookie de sessão (login) viajar em requisições cross-origin
# do frontend em dev local (localhost:3000 → localhost:8000) — em produção
# frontend e backend são o MESMO domínio (cemadenrj.preserve.rio.br), então
# nem chega a ser CORS de verdade lá, isso só importa pro dev local.
CORS_ALLOW_CREDENTIALS = True

# HTTPS em produção (HostGator serve com certificado válido) — cookie de
# sessão/CSRF só viaja em requisição segura. Em dev local (HTTP puro) isso
# teria que ficar False, daí o default seguir o mesmo DEBUG usado acima.
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
# Só para teste local com o frontend em outra porta (em produção front e back são o mesmo domínio e isto fica vazio).
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]

# --- Ingestão de dados de fontes externas -----------------------------------
REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
CELERY_TIMEZONE = TIME_ZONE

# Segredo compartilhado para o endpoint /api/ingest/readings/ — usado pelo
# worker do GitHub Actions (.github/workflows/scrape-inmet.yml) para enviar
# leituras raspadas com um Chrome real, já que o HostGator não tem Chrome.
# Gere um valor aleatório longo (ex: `openssl rand -hex 32`) e configure o
# MESMO valor aqui e no secret INGEST_SHARED_SECRET do repositório GitHub.
INGEST_SHARED_SECRET = os.environ.get("INGEST_SHARED_SECRET", "")

# Segredo compartilhado para o endpoint /api/admin/run/ — existe porque o
# HostGator (hospedagem compartilhada) não dá acesso a shell, então rodar
# `migrate`/`collectstatic`/ingestão precisa ser feito via HTTP (chamado
# manualmente na primeira vez, depois pelos Cron Jobs do cPanel). Gere um
# valor aleatório longo (ex: `openssl rand -hex 32`) — NUNCA reaproveitar o
# INGEST_SHARED_SECRET aqui, são segredos com poderes bem diferentes.
ADMIN_TRIGGER_SECRET = os.environ.get("ADMIN_TRIGGER_SECRET", "")

# Conta institucional CEMADEN-RJ na Plugfield (estações meteorológicas
# municipais). NUNCA colocar esses valores direto no código — só aqui,
# lidos do .env (que é gitignored).
PLUGFIELD_API_KEY = os.environ.get("PLUGFIELD_API_KEY", "")
PLUGFIELD_USERNAME = os.environ.get("PLUGFIELD_USERNAME", "")
PLUGFIELD_PASSWORD = os.environ.get("PLUGFIELD_PASSWORD", "")

# Chave PESSOAL do usuário (não a chave pública embutida no site), obtida
# via wunderground.com/member/api-keys (conta gratuita, autoatendimento).
# Usada só para consultar estações PWS específicas cujo código já é
# conhecido (passado pelas Defesas Civis municipais) — nunca para
# descobrir/enumerar a rede. Ver docs/fontes-de-dados.md.
WUNDERGROUND_API_KEY = os.environ.get("WUNDERGROUND_API_KEY", "")
# Pausa das consultas: a IBM respondeu "API key is throttled" (401) de 29/10 a 03/11, até os novos termos de uso serem aceitos
# e a chave trocada. Retomado em 03/11/2026. Para pausar de novo: WUNDERGROUND_PAUSADO=1 no ambiente ou trocar o padrão abaixo.
WUNDERGROUND_PAUSADO = os.environ.get("WUNDERGROUND_PAUSADO", "0") not in ("0", "false", "False", "")

# Conta institucional (Defesa Civil de Niterói) na API Alerta Nit/Tecal —
# fornecida pelo diretor do CEMADEN-RJ. Ver ingestion/connectors/niteroi.py.
NITEROI_API_USERNAME = os.environ.get("NITEROI_API_USERNAME", "")
NITEROI_API_PASSWORD = os.environ.get("NITEROI_API_PASSWORD", "")

# E-mail de saída (envio do Livro de ocorrências pelo painel): conta da própria hospedagem (HostGator). A senha só vem do .env (nunca no código);
# nos testes o Django troca sozinho para a caixa em memória, então nada é enviado de verdade.
EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND", "django.core.mail.backends.smtp.EmailBackend")
EMAIL_FILE_PATH = os.environ.get("EMAIL_FILE_PATH") or None  # só no teste local: grava o e-mail em arquivo em vez de enviar
EMAIL_HOST = os.environ.get("EMAIL_HOST", "mail.preserve.rio.br")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "465") or 465)
EMAIL_USE_SSL = os.environ.get("EMAIL_USE_SSL", "1") not in ("0", "false", "False", "")
EMAIL_USE_TLS = False
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "cemadenrj@preserve.rio.br")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_TIMEOUT = 25
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", f"CEMADEN-RJ <{EMAIL_HOST_USER}>")

# Chave que cifra os contatos das Defesas Civis no banco (core/contatos.py). Só no .env; sem ela os contatos não abrem nem são gravados.
CONTATOS_CHAVE = os.environ.get("CONTATOS_CHAVE", "")

# Convite de usuário novo (core/convite_usuario.py): endereço usado no link, validade do link e senha padrão da confirmação.
# A senha padrão fica só no .env (repositório público); vazia = convite desligado, e o cadastro mostra uma senha provisória sorteada.
SITE_URL = os.environ.get("SITE_URL", "https://cemadenrj.preserve.rio.br").rstrip("/")
SENHA_PADRAO_USUARIOS = os.environ.get("SENHA_PADRAO_USUARIOS", "")
PASSWORD_RESET_TIMEOUT = 7 * 24 * 3600

# Conta institucional (Defesa Civil de Paracambi) na API oficial da Ecowitt
# (2 estações GW3000B cedidas por eles) — fornecida pela própria Defesa
# Civil de Paracambi. Ver ingestion/connectors/ecowitt_paracambi.py.
ECOWITT_PARACAMBI_APPLICATION_KEY = os.environ.get("ECOWITT_PARACAMBI_APPLICATION_KEY", "")
ECOWITT_PARACAMBI_API_KEY = os.environ.get("ECOWITT_PARACAMBI_API_KEY", "")

# Login de SERVIÇO (criado especificamente pra essa automação, não é a
# conta pessoal do diretor) pra área autenticada do portal de sirenes do
# CEMADEN-RJ (sirene.cbmerj.rj.gov.br, hospedado no domínio do CBMERJ —
# ver docstring de cemaden_rj_pluviometros.py) — dá acesso ao mapa das 225
# estações de alerta/alarme (sirenes) e status de acionamento, que as 85
# estações pluviométricas públicas não mostram. Criado em 2026-09-23.
CEMADEN_RJ_SIRENES_USERNAME = os.environ.get("CEMADEN_RJ_SIRENES_USERNAME", "")
CEMADEN_RJ_SIRENES_PASSWORD = os.environ.get("CEMADEN_RJ_SIRENES_PASSWORD", "")

# Login institucional (Defesa Civil de Macaé) na rede de telemetria da
# UFRJ (telemetria.macae.ufrj.br) — fornecido pela própria Defesa Civil
# de Macaé. Ver ingestion/connectors/macae_ufrj.py.
MACAE_UFRJ_USERNAME = os.environ.get("MACAE_UFRJ_USERNAME", "")
MACAE_UFRJ_PASSWORD = os.environ.get("MACAE_UFRJ_PASSWORD", "")

INMET_API_TOKEN = os.environ.get("INMET_API_TOKEN", "")
# ANA HidroWebService (Hidrotelemetria) — credenciais só no .env do servidor; ver docs/ana-hidrowebservice.md
ANA_HIDRO_IDENTIFICADOR = os.environ.get("ANA_HIDRO_IDENTIFICADOR", "")
ANA_HIDRO_SENHA = os.environ.get("ANA_HIDRO_SENHA", "")

# RESERVA (desligada por padrão desde 2026-09-25, quando o token da API do INMET
# passou a ser o método primário): faz scraping da tabela
# pública (sem login) tempo.inmet.gov.br/TabelaEstacoes/{codigo} com um
# Chrome real via Selenium. Exige Google Chrome instalado na máquina que
# roda a ingestão — NÃO funciona no HostGator compartilhado (sem root para
# instalar Chrome). Ver docs/fontes-de-dados.md.
INMET_SCRAPE_ENABLED = os.environ.get("INMET_SCRAPE_ENABLED", "False") == "True"
INMET_SCRAPE_HEADLESS = os.environ.get("INMET_SCRAPE_HEADLESS", "True") == "True"
CEMADEN_NACIONAL_BASE_URL = os.environ.get(
    "CEMADEN_NACIONAL_BASE_URL", "http://150.163.255.240/CEMADEN/resources/parceiros"
)

# Chave PESSOAL obtida por autoatendimento em
# api-redemet.decea.mil.br/cadastro-api/ (ver docs/redemet-cadastro-rascunho.md).
# Usada pelo RedemetConnector (METAR dos aeródromos do RJ) e pelas views de
# proxy de imagem de satélite/radar em api/redemet_imagery_views.py — NUNCA
# exposta ao frontend, só o backend chama a API-REDEMET diretamente.
REDEMET_API_KEY = os.environ.get("REDEMET_API_KEY", "")

# Google Flood Hub (Flood Forecasting API, floodforecasting.googleapis.com) — chave do projeto no Google
# Cloud; usada só no servidor (ingestion/floodhub.py), nunca enviada ao navegador.
FLOODHUB_API_KEY = os.environ.get("FLOODHUB_API_KEY", "")
# Robô do Telegram, um só para todos: informativo (core/telegram.py) e avisos de risco (core/avisos_telegram.py, que só enviam fora do modo teste).
AVISOS_TELEGRAM_BOT_TOKEN = os.environ.get("AVISOS_TELEGRAM_BOT_TOKEN", "")
# Grupo que recebe o informativo meteorológico. Sem ele ou sem o token, o botão de envio não aparece.
TELEGRAM_INFORMATIVO_CHAT_ID = os.environ.get("TELEGRAM_INFORMATIVO_CHAT_ID", "")
# Grupo que recebe os avisos do robô (core/avisos_robo.py: previsão atrasada, livro e checklist). Vazio = o robô avisa só por e-mail.
TELEGRAM_ROBO_CHAT_ID = os.environ.get("TELEGRAM_ROBO_CHAT_ID", "")
# Alerta de ressaca por município (core/alertas_ressaca.py, docs/alertas-ressaca.md). Desligado: o robô não consulta a previsão nem manda nada.
# Ligado: de hora em hora (carona no cron do INEA) avalia as praias e, se houver alerta novo, manda ao grupo de revisão do tipo "ressaca"
# (Produção → Telegram). A divulgação aos demais grupos continua dependendo de alguém aprovar e apertar o botão.
ALERTAS_RESSACA_LIGADO = os.environ.get("ALERTAS_RESSACA_LIGADO", "").lower() in ("1", "true", "sim")

# Radar meteorológico de Petrópolis (radar-morin, CEMADEN-RJ): o equipamento envia por FTP um PNG transparente (máximo de refletividade) a cada 5 min
# para esta pasta do próprio servidor; api/radar_petropolis_views.py lista e serve os quadros. Para testar fora do servidor, aponte a variável de ambiente.
RADAR_PETROPOLIS_DIR = os.environ.get("RADAR_PETROPOLIS_DIR", "/home2/prese257/preserve.rio.br/radar_petropolis/Mapa_Morin/max_png")

# Alertas do Cemaden Nacional (ingestion/connectors/cemaden_nacional_alertas.py). Desligado por padrão: o site da fonte pede que robôs não o leiam;
# ligar em produção depende de decisão do usuário (docs/avisos-outros-orgaos.md).
CEMADEN_NACIONAL_ALERTAS_LIGADO = os.environ.get("CEMADEN_NACIONAL_ALERTAS_LIGADO", "0") == "1"

# Pasta pública do site onde ingestion/seirhi.py grava a balneabilidade e as águas interiores do INEA para o painel.
# Onde ela não existe (desenvolvimento), a coleta fica desligada.
SEIRHI_DIR = os.environ.get("SEIRHI_DIR", "/home2/prese257/cemadenrj.preserve.rio.br")

# Em produção cada requisição é um processo novo (CGI): o cache em memória ("default") não passa de uma chamada para outra. O cache "arquivo" passa, e
# serve aos cálculos pesados pedidos sem parar (core/calculo_compartilhado.py). A pasta fica ao lado do código, fora do site público. Nos testes, em memória.
CACHES = {
    "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"},
    "arquivo": {"BACKEND": "django.core.cache.backends.filebased.FileBasedCache", "LOCATION": str(BASE_DIR / "cache_arquivo")},
}
if "test" in sys.argv:
    CACHES["arquivo"] = {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "arquivo"}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {
        "ingestion": {"handlers": ["console"], "level": "INFO", "propagate": False},
    },
}
