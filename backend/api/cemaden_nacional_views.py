"""Cemaden Nacional em Alertas → "Avisos e alertas de outros órgãos": alertas por município e previsão de riscos geo-hidrológicos. Só leitura.

O navegador não consegue ler as duas páginas direto (outra origem), então o servidor lê e guarda por alguns minutos para todos os usuários. A falha
também é guardada, para a fonte fora do ar não segurar um processo do servidor a cada consulta."""
from __future__ import annotations

import logging
import time

from django.conf import settings
from rest_framework.response import Response
from rest_framework.views import APIView

from core.calculo_compartilhado import compartilhado, esquecer
from ingestion.connectors import cemaden_nacional_alertas as cn

logger = logging.getLogger("ingestion")
VALIDADE_ALERTAS_S = 5 * 60
VALIDADE_PREVISAO_S = 15 * 60
VALIDADE_FALHA_S = 60


def _guardado(chave: str, buscar, validade_s: int) -> dict:
    def calcular() -> dict:
        try:
            return {"ok": buscar()}
        except Exception as exc:  # noqa: BLE001 - fonte externa: a tela mostra "indisponível" e o resto do painel segue
            logger.warning("Cemaden Nacional (%s): %s", chave, exc)
            return {"erro": time.time()}

    r = compartilhado(chave, calcular, validade_s, 2 * validade_s)
    if "erro" in r and time.time() - r["erro"] > VALIDADE_FALHA_S:  # falha não espera a validade toda: tenta de novo depois de 1 min
        esquecer(chave)
        r = compartilhado(chave, calcular, validade_s, 2 * validade_s)
    return r


class AlertasCemadenNacionalView(APIView):
    """GET /api/cemaden-nacional/alertas/ → {ligado, atualizado, alertas: [...]} (Brasil inteiro, só os abertos)."""

    def get(self, request):
        if not settings.CEMADEN_NACIONAL_ALERTAS_LIGADO:
            return Response({"ligado": False, "atualizado": "", "alertas": []})
        r = _guardado("cemaden-nacional:alertas", cn.buscar_alertas, VALIDADE_ALERTAS_S)
        if "ok" not in r:
            return Response({"detail": "O Painel de Alertas do Cemaden Nacional não respondeu."}, status=502)
        return Response({"ligado": True, **r["ok"]})


class PrevisaoRiscoCemadenNacionalView(APIView):
    """GET /api/cemaden-nacional/previsao/?item=<boletim> → {boletins: [{item, titulo, atualizacao}], boletim}. Sem `item`, o mais novo. Só abre os da lista."""

    def get(self, request):
        lista = _guardado("cemaden-nacional:previsao", cn.buscar_lista, VALIDADE_PREVISAO_S)
        if "ok" not in lista:
            return Response({"detail": "A página de previsão do Cemaden Nacional não respondeu."}, status=502)
        boletins = lista["ok"]
        item = request.query_params.get("item") or boletins[0]["item"]
        if item not in {b["item"] for b in boletins}:
            return Response({"detail": "Boletim não encontrado."}, status=404)
        r = _guardado(f"cemaden-nacional:previsao:{item}", lambda: cn.buscar_boletim(item), VALIDADE_PREVISAO_S)
        if "ok" not in r:
            return Response({"detail": "O boletim do Cemaden Nacional não pôde ser lido."}, status=502)
        return Response({"boletins": boletins, "boletim": r["ok"]})
