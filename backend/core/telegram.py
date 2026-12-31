"""Envio de texto e imagem a um grupo ou canal do Telegram pelo robô do painel.

O token fica só no `.env` do servidor e faz parte do endereço da chamada: nunca registrar a exceção nem a URL em log ou resposta."""

from __future__ import annotations

import json

import requests
from django.conf import settings

LIMITE_CARACTERES = 4096  # máximo do Telegram por mensagem, contado em unidades UTF-16
LIMITE_IMAGEM = 10 * 1024 * 1024  # máximo do Telegram para foto
LIMITE_LEGENDA = 1024  # legenda maior segue como mensagem de texto, logo depois da imagem
PNG = b"\x89"  # primeiro byte de um PNG
MAX_FOTOS = 10  # imagens por álbum
ARQUIVO = "doc:"  # antes do file_id de imagem enviada como arquivo, sem a compressão que o Telegram faz nas fotos


class FalhaTelegram(Exception):
    """A mensagem não foi confirmada pelo Telegram; o texto da exceção pode ser mostrado ao usuário.
    `novo_chat`: o grupo virou supergrupo e este é o número que passou a valer."""

    novo_chat = ""


def informativo_configurado() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN and settings.TELEGRAM_INFORMATIVO_CHAT_ID)


def tamanho(texto: str) -> int:
    return len(texto.encode("utf-16-le")) // 2


def eh_imagem(dados: bytes) -> bool:
    """PNG ou JPEG, pelos primeiros bytes (o tipo informado pelo navegador não é garantia)."""
    return dados.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"))


def enviar_texto(chat_id: str, texto: str) -> None:
    _chamar("sendMessage", timeout=8, json={"chat_id": chat_id, "text": texto, "disable_web_page_preview": True})


def dividir(texto: str) -> list[str]:
    """Texto maior que o limite sai em mais de uma mensagem, cortado em fim de linha (ou de palavra, numa linha enorme)."""
    partes = []
    while tamanho(texto) > LIMITE_CARACTERES:
        pedaco = texto[: LIMITE_CARACTERES // 2] if tamanho(texto[:LIMITE_CARACTERES]) > LIMITE_CARACTERES else texto[:LIMITE_CARACTERES]
        corte = max(pedaco.rfind("\n"), 0) or max(pedaco.rfind(" "), 0) or len(pedaco)
        partes.append(texto[:corte].rstrip())
        texto = texto[corte:].lstrip()
    return [*partes, texto]


def enviar_imagem(chat_id: str, imagem: bytes, legenda: str = "") -> None:
    _chamar("sendPhoto", timeout=(8, 25), data={"chat_id": chat_id, "caption": legenda}, files={"photo": ("informativo.png", imagem)})


def enviar_fotos(chat_id: str, fotos: list, legenda: str = "", como_arquivo: bool = False) -> tuple[list[str], str]:
    """De 1 a 10 imagens: `bytes` (envia o arquivo) ou `str` (file_id de uma imagem que o robô já enviou; o Telegram repete a mesma imagem, sem novo envio
    do arquivo). `como_arquivo`: qualidade original; vale também para os file_ids que começam por `ARQUIVO`. Devolve os file_ids e um aviso, vazio se
    tudo chegou."""
    como_arquivo = como_arquivo or (isinstance(fotos[0], str) and fotos[0].startswith(ARQUIVO))
    tipo, metodo = ("document", "sendDocument") if como_arquivo else ("photo", "sendPhoto")
    fotos = [f.removeprefix(ARQUIVO) if isinstance(f, str) else f for f in fotos]
    longa = tamanho(legenda) > LIMITE_LEGENDA
    na_foto = "" if longa else legenda
    arquivos = {f"i{k}": (f"imagem{k + 1}.{'png' if f[:1] == PNG else 'jpg'}", f) for k, f in enumerate(fotos) if isinstance(f, bytes)}
    refs = [f"attach://i{k}" if isinstance(f, bytes) else f for k, f in enumerate(fotos)]
    if len(fotos) == 1:
        dados = {"chat_id": chat_id, "caption": na_foto, **({} if arquivos else {tipo: fotos[0]})}
        mensagens = [_chamar(metodo, timeout=(8, 25), data=dados, files={tipo: arquivos["i0"]} if arquivos else None)]
    else:
        media = [{"type": tipo, "media": x} for x in refs]
        media[-1 if como_arquivo else 0]["caption"] = na_foto  # onde o Telegram mostra a legenda de cada tipo de álbum
        mensagens = _chamar("sendMediaGroup", timeout=(8, 60), data={"chat_id": chat_id, "media": json.dumps(media)}, files=arquivos or None)
    if como_arquivo:
        ids = [ARQUIVO + m["document"]["file_id"] for m in mensagens or [] if m and m.get("document")]
    else:
        ids = [m["photo"][-1]["file_id"] for m in mensagens or [] if m and m.get("photo")]
    if longa:
        try:
            enviar_texto(chat_id, legenda)
        except FalhaTelegram:
            return ids, "A imagem chegou, mas o texto que vai junto não foi confirmado."
    return ids, ""


def consultar(metodo: str, **parametros):
    """Consulta que não publica nada (getUpdates, getChat, getChatMember)."""
    return _chamar(metodo, timeout=8, json=parametros)


def baixar(file_id: str) -> bytes:
    """Conteúdo de uma imagem que o robô já enviou."""
    caminho = (_chamar("getFile", timeout=8, json={"file_id": file_id.removeprefix(ARQUIVO)}) or {}).get("file_path", "")
    try:
        r = requests.get(f"https://api.telegram.org/file/bot{settings.AVISOS_TELEGRAM_BOT_TOKEN}/{caminho}", timeout=15)
    except requests.RequestException:
        raise FalhaTelegram("Não foi possível buscar a imagem no Telegram.") from None
    if r.status_code != 200:
        raise FalhaTelegram("O Telegram não devolveu a imagem.")
    return r.content


def _chamar(metodo: str, **corpo):
    try:
        r = requests.post(f"https://api.telegram.org/bot{settings.AVISOS_TELEGRAM_BOT_TOKEN}/{metodo}", **corpo)
    except requests.ConnectTimeout:
        raise FalhaTelegram("O servidor não conseguiu falar com o Telegram. Nada foi enviado.") from None
    except requests.RequestException:
        # a conexão pode ter caído depois de o Telegram receber a mensagem
        raise FalhaTelegram("O Telegram não confirmou o envio. Confira no grupo se a mensagem chegou antes de tentar de novo.") from None
    try:
        dados = r.json()
    except ValueError:
        dados = {}
    if r.status_code == 200:
        return dados.get("result")
    motivo = str(dados.get("description", ""))
    falha = FalhaTelegram(f"O Telegram recusou a mensagem (HTTP {r.status_code}{': ' + motivo[:150] if motivo else ''}). Nada foi enviado.")
    falha.novo_chat = str((dados.get("parameters") or {}).get("migrate_to_chat_id") or "")
    raise falha
