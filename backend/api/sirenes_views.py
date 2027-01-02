"""Consulta dos acionamentos das sirenes por período (core/sirenes.py): base das mensagens prontas e do histórico em Geologia. Só leitura."""

from __future__ import annotations

import datetime as dt

from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.response import Response
from rest_framework.views import APIView

from core import sirenes

MAX_DIAS = 370


class SirenesAcionamentosView(APIView):
    """GET sirenes/acionamentos/?de=AAAA-MM-DD&ate=AAAA-MM-DD&municipio=&tipo= — sem datas, as últimas 24 horas."""

    def get(self, request):
        q = request.query_params
        agora = timezone.now()
        if q.get("de") or q.get("ate"):
            try:
                de, ate = parse_date(q.get("de") or q.get("ate")), parse_date(q.get("ate") or q.get("de"))
            except ValueError:
                de = ate = None
            if not de or not ate or ate < de:
                return Response({"detail": "Período inválido."}, status=400)
            if (ate - de).days >= MAX_DIAS:
                return Response({"detail": "Escolha um período de até um ano."}, status=400)
            ini = timezone.make_aware(dt.datetime.combine(de, dt.time.min))
            fim = timezone.make_aware(dt.datetime.combine(ate + dt.timedelta(days=1), dt.time.min)) - dt.timedelta(microseconds=1)
        else:
            ini, fim = agora - dt.timedelta(hours=24), agora
        lista = sirenes.acionamentos(ini, fim)
        municipios = sorted({a.municipio for a in lista})
        if q.get("municipio"):
            lista = [a for a in lista if a.municipio == q["municipio"]]
        if q.get("tipo"):
            lista = [a for a in lista if a.tipo == q["tipo"]]
        grupos = sirenes.ocorrencias(lista)
        totais: dict[str, dict] = {}
        for o in grupos:
            t = totais.setdefault(o["tipo"], {"ocorrencias": 0, "comandos": 0, "comandos_de_cancela": 0})
            t["ocorrencias"] += 1
            t["comandos"] += o["comandos"]
            t["comandos_de_cancela"] += o["comandos_de_cancela"]
        return Response({
            "de": ini, "ate": fim, "ocorrencias": grupos, "totais": totais, "municipios": municipios,
            "tipos": sirenes.ROTULOS, "leitura": sirenes.situacao_do_log(),
        })
