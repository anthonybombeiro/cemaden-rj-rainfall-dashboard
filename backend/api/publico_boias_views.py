"""Boias do SiMCosta (medição real do mar) — rota pública, só leitura (21/12/2026)."""

from __future__ import annotations

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ingestion import simcosta


class PublicoBoiasView(APIView):
    """GET /api/publico/boias/?horas=48 — SEM login: última leitura e série das boias do SiMCosta no RJ (dado público da FURG)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        try:
            horas = min(max(int(request.query_params.get("horas", 48)), 1), 24 * 7)
        except ValueError:
            return Response({"detail": "horas inválido"}, status=400)
        resposta = Response(simcosta.montar(horas))
        resposta["Cache-Control"] = "public, max-age=300"
        return resposta
