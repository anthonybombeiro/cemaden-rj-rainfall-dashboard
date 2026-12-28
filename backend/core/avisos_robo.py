"""Envio dos avisos do robô (previsão atrasada e fechamento do plantão): por e-mail, aos destinatários de `ConfiguracaoPontualidade`, e ao grupo do
Telegram de `TELEGRAM_ROBO_CHAT_ID`. O grupo recebe um resumo sem nomes; quem fez o quê e os acessos de cada pessoa vão só no e-mail."""

from __future__ import annotations

import datetime as dt
import logging

from django.conf import settings
from django.core.mail import EmailMessage

from core import telegram
from core.models import ConfiguracaoPontualidade

logger = logging.getLogger(__name__)


def _enviar_email(config: ConfiguracaoPontualidade, assunto: str, texto: str) -> bool:
    para = [l.strip() for l in config.destinatarios.splitlines() if l.strip()]
    if not para:
        return False
    if settings.EMAIL_BACKEND.endswith("smtp.EmailBackend") and not settings.EMAIL_HOST_PASSWORD:
        logger.warning("Aviso do robô não enviado: e-mail não configurado no servidor.")
        return False
    try:
        EmailMessage(subject=assunto, body=texto, from_email=settings.DEFAULT_FROM_EMAIL, to=para).send(fail_silently=False)
        return True
    except Exception:  # noqa: BLE001 - tenta de novo na próxima passada do cron
        logger.exception("Falha ao enviar o aviso do robô")
        return False


def _enviar_telegram(assunto: str, resumo: str) -> tuple[bool, str]:
    """(saiu, motivo da falha). Sem grupo configurado: (False, "")."""
    if not (settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_ROBO_CHAT_ID):
        return False, ""
    texto = f"{assunto}\n\n{resumo}".strip()
    if telegram.tamanho(texto) > telegram.LIMITE_CARACTERES:
        texto = f"{assunto}\n\nOs detalhes estão no e-mail."
    try:
        telegram.enviar_texto(settings.TELEGRAM_ROBO_CHAT_ID, texto)
        return True, ""
    except telegram.FalhaTelegram as e:
        logger.warning("Aviso do robô não confirmado no Telegram: %s", e)
        return False, str(e)


def enviar_uma_vez(registro, campo: str, agora: dt.datetime, config: ConfiguracaoPontualidade, assunto: str, texto: str, resumo: str) -> bool:
    """Manda `texto` por e-mail e `resumo` (sem nomes) ao Telegram e grava a hora em `registro.<campo>`. Reserva o envio no banco antes de mandar: duas
    passadas do cron ao mesmo tempo não mandam em dobro. Basta um dos dois sair para o aviso contar como dado (repetir duplicaria o que já chegou);
    se nenhum sair, libera para a próxima passada."""
    qs = type(registro).objects.filter(pk=registro.pk)
    if not qs.filter(**{f"{campo}__isnull": True}).update(**{campo: agora}):
        return False
    no_grupo, falha = _enviar_telegram(assunto, resumo)
    if falha:  # o log do servidor quase ninguém lê: o e-mail conta que o grupo ficou sem o aviso
        texto += f"\n\nEste aviso pode não ter chegado ao grupo do Telegram. {falha}"
    enviado = _enviar_email(config, assunto, texto) or no_grupo
    if enviado:
        setattr(registro, campo, agora)
    else:
        qs.update(**{campo: None})
    return enviado
