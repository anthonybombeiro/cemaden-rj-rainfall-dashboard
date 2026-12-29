"""Envio de texto e imagem a um grupo ou canal do Telegram pelo robô do painel.

O token fica só no `.env` do servidor e faz parte do endereço da chamada: nunca registrar a exceção nem a URL em log ou resposta."""

from __future__ import annotations

import json

import requests
from django.conf import settings

LIMITE_CARACTERES = 4096  # máximo do Telegram por mensagem, contado em unidades UTF-16
LIMITE_IMAGEM = 10 * 1024 * 1024  # máximo do Telegram para foto
MAX_ALBUM = 10  # imagens por álbum (sendMediaGroup aceita de 2 a 10)


class FalhaTelegram(Exception):
    """A mensagem não foi confirmada pelo Telegram; o texto da exceção pode ser mostrado ao usuário."""


def informativo_configurado() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_INFORMATIVO_CHAT_ID)


def briefing_configurado() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_BRIEFING_CHAT_ID)


def tendencia_configurada() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_TENDENCIA_CHAT_ID)


def tamanho(texto: str) -> int:
    return len(texto.encode("utf-16-le")) // 2


def eh_imagem(dados: bytes) -> bool:
    """PNG ou JPEG, pelos primeiros bytes (o tipo informado pelo navegador não é garantia)."""
    return dados.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"))


def enviar_texto(chat_id: str, texto: str) -> None:
    _chamar("sendMessage", timeout=8, json={"chat_id": chat_id, "text": texto, "disable_web_page_preview": True})


def enviar_imagem(chat_id: str, imagem: bytes, legenda: str = "") -> None:
    _chamar("sendPhoto", timeout=(8, 25), data={"chat_id": chat_id, "caption": legenda}, files={"photo": ("informativo.png", imagem)})


def enviar_album(chat_id: str, imagens: list[tuple[str, bytes]], legenda: str = "", como_arquivo: bool = False) -> None:
    """Até 10 imagens (nome, conteúdo) em um só álbum, na ordem; uma sozinha vai como mensagem comum. `como_arquivo`: sem a compressão que o Telegram
    faz nas fotos."""
    tipo = "document" if como_arquivo else "photo"
    if len(imagens) == 1:
        _chamar("sendDocument" if como_arquivo else "sendPhoto", timeout=(8, 60), data={"chat_id": chat_id, "caption": legenda}, files={tipo: imagens[0]})
        return
    media = [{"type": tipo, "media": f"attach://i{k}"} for k in range(len(imagens))]
    media[-1 if como_arquivo else 0]["caption"] = legenda  # onde cada tipo de álbum mostra a legenda
    _chamar("sendMediaGroup", timeout=(8, 60), data={"chat_id": chat_id, "media": json.dumps(media)}, files={f"i{k}": x for k, x in enumerate(imagens)})


def _chamar(metodo: str, **corpo) -> None:
    try:
        r = requests.post(f"https://api.telegram.org/bot{settings.AVISOS_TELEGRAM_BOT_TOKEN}/{metodo}", **corpo)
    except requests.ConnectTimeout:
        raise FalhaTelegram("O servidor não conseguiu falar com o Telegram. Nada foi enviado.") from None
    except requests.RequestException:
        # a conexão pode ter caído depois de o Telegram receber a mensagem
        raise FalhaTelegram("O Telegram não confirmou o envio. Confira no grupo se a mensagem chegou antes de tentar de novo.") from None
    if r.status_code == 200:
        return
    try:
        motivo = str(r.json().get("description", ""))
    except ValueError:
        motivo = ""
    raise FalhaTelegram(f"O Telegram recusou a mensagem (HTTP {r.status_code}{': ' + motivo[:150] if motivo else ''}). Nada foi enviado.")
