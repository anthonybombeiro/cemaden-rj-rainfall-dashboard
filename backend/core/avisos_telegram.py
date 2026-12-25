"""Telegram dos avisos de risco: um canal por REDEC, um bot para todos (como no painel antigo). EM TESTE: só simula.

Painel antigo (visto nos canais públicos em 23/12/2026): cada lançamento manda na hora uma mensagem de uma linha.
  - "Panorama do Risco Hidrológico N° 3538 - Risco: ALTO - Acompanhe pelo link: …"  → canal da REDEC do aviso
  - "Panorama do Risco de Deslizamento N° 2046 - Risco: BAIXO - …"                  → canal da REDEC do aviso
  - "Atualização do 🌧 Nível de Severidade Meteorológica - …" / "Atualização do Risco de Incêndio Florestal - …" → os 11 canais
Aqui o texto é o mesmo, mais os municípios atingidos (o antigo dizia "Risco: ALTO" sem dizer onde) e o nível da REDEC nos boletins.

Só envia de verdade com as três condições: core.avisos_risco.MODO == "producao", token no .env e canal ativo."""
from __future__ import annotations

import logging

import requests
from django.conf import settings

from core import avisos_risco as ar
from core.models import CanalTelegram, EnvioTelegram, RiskAlert

logger = logging.getLogger(__name__)
LINK = "https://cemadenrj.preserve.rio.br/publico/"
TITULO = {
    "hidrologico": "Panorama do Risco Hidrológico",
    "geologico": "Panorama do Risco de Deslizamento",
    "meteorologico": "Atualização do 🌧 Nível de Severidade Meteorológica",
    "incendio": "Atualização do Risco de Incêndio Florestal",
}


def _risco(r: str) -> str:
    return RiskAlert.Risco(r).label.upper()


def _montar(partes: list[str]) -> str:
    texto = " - ".join([*partes, f"Acompanhe pelo link: {LINK}"])
    return texto if ar.MODO == "producao" else f"{ar.MARCA_TESTE}\n{texto}"


def texto_aviso(aviso, atualizacao) -> str:
    onde = ", ".join(atualizacao.municipios) if atualizacao.municipios else "toda a REDEC"
    return _montar([f"{TITULO[aviso.tipo]} N° {aviso.numero}", f"Risco: {_risco(atualizacao.risco)}", f"Municípios: {onde}"])


def texto_boletim(boletim, redec: str) -> str:
    return _montar([TITULO[boletim.tipo], f"Risco: {_risco(boletim.riscos[redec])}"])


def _enviar(chat_id: str, texto: str) -> str:
    """Chama o Telegram; devolve "" se deu certo ou o motivo da falha. O endereço leva o token: nunca registrar a exceção nem a URL."""
    try:
        r = requests.post(
            f"https://api.telegram.org/bot{settings.AVISOS_TELEGRAM_BOT_TOKEN}/sendMessage",
            json={"chat_id": chat_id, "text": texto, "disable_web_page_preview": True},
            timeout=6,
        )
        if r.status_code == 200:
            return ""
        try:
            motivo = str(r.json().get("description", ""))
        except ValueError:
            motivo = ""
        return f"HTTP {r.status_code} {motivo}".strip()[:200]
    except requests.RequestException as exc:
        return f"Sem resposta do Telegram ({type(exc).__name__})"


def _destinar(tipo: str, textos: dict[str, str]) -> list[EnvioTelegram]:
    canais = {c.redec: c for c in CanalTelegram.objects.filter(redec__in=textos)}
    envios = []
    for redec, texto in textos.items():
        canal = canais.get(redec)
        situacao, detalhe = EnvioTelegram.Situacao.SIMULADO, "Área em teste: nada foi enviado."
        if canal is None or not canal.ativo or not canal.chat_id:
            situacao, detalhe = EnvioTelegram.Situacao.SEM_CANAL, "Canal desligado ou sem ID."
        elif ar.MODO == "producao":
            detalhe = _enviar(canal.chat_id, texto) if settings.AVISOS_TELEGRAM_BOT_TOKEN else "Falta o token do bot no servidor."
            situacao = EnvioTelegram.Situacao.FALHOU if detalhe else EnvioTelegram.Situacao.ENVIADO
        envios.append(EnvioTelegram.objects.create(redec=redec, tipo=tipo, texto=texto, situacao=situacao, detalhe=detalhe))
    return envios


def _seguro(tipo: str, textos: dict[str, str]) -> list[EnvioTelegram]:
    """O aviso já está gravado: problema no Telegram não pode virar erro para quem lançou."""
    try:
        return _destinar(tipo, textos)
    except Exception:  # noqa: BLE001
        logger.error("Falha ao preparar o Telegram do aviso (%s)", tipo)
        return []


def notificar_aviso(aviso) -> list[EnvioTelegram]:
    return _seguro(aviso.tipo, {aviso.redec: texto_aviso(aviso, aviso.atualizacoes.order_by("-sequencia").first())})


def notificar_boletim(boletim) -> list[EnvioTelegram]:
    return _seguro(boletim.tipo, {r: texto_boletim(boletim, r) for r in boletim.riscos})
