"""Chuva de cada estação na janela que termina num horário dado — para comparar o quadro do radar/satélite com o
observado em solo (barra do tempo do Mapa, 21/12/2026)."""

from __future__ import annotations

import datetime as dt

from django.db.models import Sum
from rest_framework.response import Response
from rest_framework.views import APIView

from core.models import Reading, Station

LOTE = 300  # o índice das leituras começa pela estação: filtra station_id em lotes


class ChuvaNoHorarioView(APIView):
    """GET /api/chuva-no-horario/?t=ISO&minutos=60 → {"t", "minutos", "valores": {station_id: mm}}.

    Soma as leituras de chuva gravadas em (t − minutos, t]. As leituras já estão reconciliadas com o total oficial do dia
    (ver core/reconciliacao), então a soma é a chuva observada naquele intervalo. Só estações com leitura no intervalo."""

    def get(self, request):
        try:
            t = dt.datetime.fromisoformat(str(request.query_params.get("t", "")).replace("Z", "+00:00"))
            if t.tzinfo is None:
                t = t.replace(tzinfo=dt.timezone.utc)
            minutos = min(max(int(request.query_params.get("minutos", 60)), 10), 24 * 60)
        except ValueError:
            return Response({"detail": "Parâmetros inválidos: use t=AAAA-MM-DDTHH:MM:SSZ e minutos=10..1440."}, status=400)
        inicio = t - dt.timedelta(minutes=minutos)
        ids = list(Station.objects.values_list("id", flat=True))
        valores: dict[int, float] = {}
        for i in range(0, len(ids), LOTE):
            q = (
                Reading.objects.filter(station_id__in=ids[i : i + LOTE], reading_type="chuva_mm", timestamp__gt=inicio, timestamp__lte=t)
                .values("station_id")
                .annotate(mm=Sum("value"))
            )
            for linha in q:
                if linha["mm"] is not None:
                    valores[linha["station_id"]] = round(max(float(linha["mm"]), 0.0), 1)
        resposta = Response({"t": t.isoformat(), "minutos": minutos, "valores": valores})
        resposta["Cache-Control"] = "private, max-age=120"
        return resposta
