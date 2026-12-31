"""Alertas → Ressaca: previsão de onda por município do litoral, com o motivo de cada nível (docs/alertas-ressaca.md)."""

from __future__ import annotations

import logging

import requests
from rest_framework.response import Response
from rest_framework.views import APIView

from core import alertas_ressaca

log = logging.getLogger(__name__)


class RessacaView(APIView):
    """GET /api/ressaca/ (com login): a avaliação que o robô usa, guardada por 1 h. Só leitura: não grava alerta nem envia mensagem."""

    def get(self, request):
        try:
            return Response(alertas_ressaca.tela())
        except (requests.RequestException, ValueError):
            log.exception("previsão de ondas indisponível")
            return Response({"detail": "A previsão de ondas (Open-Meteo) não respondeu agora. Tente de novo em alguns minutos."}, status=503)
