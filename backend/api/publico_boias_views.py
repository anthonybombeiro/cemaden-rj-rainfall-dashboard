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


def _data(valor: str | None, padrao):
    """Aceita data/hora ISO (com ou sem fuso; sem fuso = UTC) ou só a data (AAAA-MM-DD)."""
    import datetime as dt

    from django.utils import timezone

    if not valor:
        return padrao
    try:
        d = dt.datetime.fromisoformat(valor.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if timezone.is_aware(d) else d.replace(tzinfo=dt.timezone.utc)


class PublicoBoiaHistoricoView(APIView):
    """GET /api/publico/boias/<codigo>/?inicio=ISO&fim=ISO (ou ?horas=72) — SEM login: medições gravadas de uma boia do
    SiMCosta no período (no máximo `simcosta.MAX_DIAS_CONSULTA` dias por consulta). Ficha e página da boia."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request, codigo: str):
        import datetime as dt

        from django.utils import timezone

        codigo = codigo.upper()
        if codigo not in simcosta.BOIAS:
            return Response({"detail": "boia desconhecida"}, status=404)
        agora = timezone.now()
        horas = request.query_params.get("horas")
        if horas:
            try:
                h = min(max(int(horas), 1), 24 * simcosta.MAX_DIAS_CONSULTA)
            except ValueError:
                return Response({"detail": "horas inválido"}, status=400)
            inicio, fim = agora - dt.timedelta(hours=h), agora
        else:
            fim = _data(request.query_params.get("fim"), agora)
            inicio = _data(request.query_params.get("inicio"), (fim or agora) - dt.timedelta(hours=72))
            if inicio is None or fim is None or inicio >= fim:
                return Response({"detail": "período inválido"}, status=400)
            if fim - inicio > dt.timedelta(days=simcosta.MAX_DIAS_CONSULTA):
                return Response({"detail": f"período maior que {simcosta.MAX_DIAS_CONSULTA} dias"}, status=400)
        resposta = Response(simcosta.historico(codigo, inicio, fim))
        resposta["Cache-Control"] = "public, max-age=300"
        return resposta
