"""Envio de texto a um grupo ou canal do Telegram pelo robô do painel.

O token fica só no `.env` do servidor e faz parte do endereço da chamada: nunca registrar a exceção nem a URL em log ou resposta."""

from __future__ import annotations

import requests
from django.conf import settings

LIMITE_CARACTERES = 4096  # máximo do Telegram por mensagem, contado em unidades UTF-16


class FalhaTelegram(Exception):
    """A mensagem não foi confirmada pelo Telegram; o texto da exceção pode ser mostrado ao usuário."""


def informativo_configurado() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_INFORMATIVO_CHAT_ID)


def tamanho(texto: str) -> int:
    return len(texto.encode("utf-16-le")) // 2


def enviar_texto(chat_id: str, texto: str) -> None:
    try:
        r = requests.post(
            f"https://api.telegram.org/bot{settings.AVISOS_TELEGRAM_BOT_TOKEN}/sendMessage",
            json={"chat_id": chat_id, "text": texto, "disable_web_page_preview": True},
            timeout=8,
        )
    except requests.ConnectTimeout:
        raise FalhaTelegram("O servidor não conseguiu falar com o Telegram. Nada foi enviado.") from None
    except requests.RequestException:
        # a conexão pode ter caído depois de o Telegram receber o texto
        raise FalhaTelegram("O Telegram não confirmou o envio. Confira no grupo se a mensagem chegou antes de tentar de novo.") from None
    if r.status_code == 200:
        return
    try:
        motivo = str(r.json().get("description", ""))
    except ValueError:
        motivo = ""
    raise FalhaTelegram(f"O Telegram recusou a mensagem (HTTP {r.status_code}{': ' + motivo[:150] if motivo else ''}). Nada foi enviado.")
