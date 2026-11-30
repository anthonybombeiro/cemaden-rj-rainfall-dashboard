"""Tabela "Monitoramento dos rios" para a página pública /rios (sem login, só leitura)."""

from __future__ import annotations

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core import rios_monitoramento


class PublicoRiosView(APIView):
    """GET /api/publico/rios/?horas=12|24|48 — SEM login: mesmos dados da aba Hidrologia > Monitoramento dos rios (estações automáticas do INEA e da ANA:
    nível e vazão horários, cota de transbordo e tendência). Não traz coordenadas, metadados internos nem dados manuais."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        try:
            horas = int(request.query_params.get("horas", 12))
            dados = rios_monitoramento.montar(horas)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
        resposta = Response(dados)
        resposta["Cache-Control"] = "public, max-age=120"
        return resposta
