"""Envio por e-mail dos avisos do robô (previsão atrasada e fechamento do plantão), aos destinatários de `ConfiguracaoPontualidade`."""

from __future__ import annotations

import datetime as dt
import logging

from django.conf import settings
from django.core.mail import EmailMessage

from core.models import ConfiguracaoPontualidade

logger = logging.getLogger(__name__)


def _enviar(config: ConfiguracaoPontualidade, assunto: str, texto: str) -> bool:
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


def enviar_uma_vez(registro, campo: str, agora: dt.datetime, config: ConfiguracaoPontualidade, assunto: str, texto: str) -> bool:
    """Manda o aviso e grava a hora em `registro.<campo>`. Reserva o envio no banco antes de mandar: duas passadas do cron ao mesmo tempo não mandam em dobro. Se falhar, libera para a próxima."""
    qs = type(registro).objects.filter(pk=registro.pk)
    if not qs.filter(**{f"{campo}__isnull": True}).update(**{campo: agora}):
        return False
    enviado = _enviar(config, assunto, texto)
    if enviado:
        setattr(registro, campo, agora)
    else:
        qs.update(**{campo: None})
    return enviado
