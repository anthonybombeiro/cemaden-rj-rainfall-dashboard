"""Suspensão manual de estações por dado espúrio (02/12/2026). Regras em `core/suspensoes.py`.

* `GET  /api/suspensoes/?estado=ativas|todas&dias=30` — lista (ativas por padrão; `todas` traz também as encerradas dos últimos `dias`).
* `POST /api/suspensoes/` — suspende: {station_id, variaveis: [...], duracao_h (ou null = até reativar), inicio (opcional, AAAA-MM-DDTHH:MM), motivo}.
  Se a estação já tem suspensão ativa da mesma variável, ela é atualizada (prazo e motivo) em vez de duplicar.
* `POST /api/suspensoes/<id>/reativar/` — {dados_reais: bool}: encerra agora; com `dados_reais` o período volta a contar nos cálculos.
* `POST /api/suspensoes/<id>/prorrogar/` — {duracao_h (ou null = até reativar)}: novo prazo contado a partir de agora.
Qualquer usuário logado do painel pode usar (é tarefa do plantão)."""

from __future__ import annotations

import datetime as dt

from django.core.cache import cache
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from rest_framework.views import APIView

from core import suspensoes
from core.calculo_compartilhado import esquecer
from core.informativo_apoio import CHAVE_CHUVA_ATUAL
from core.models import Station, SuspensaoEstacao

RETROATIVO_MAX = dt.timedelta(days=31)
CACHES_AFETADOS = ("meteorologia:limiares", "resumo:rolling", "resumo:hoje")


def _usuario(request) -> str:
    return (request.user.get_full_name() or request.user.get_username()).strip()


def _limpar_caches():
    for chave in CACHES_AFETADOS:
        cache.delete(chave)
    esquecer(CHAVE_CHUVA_ATUAL)
    esquecer("publico:chuva")


def _duracao(valor):
    """Horas (número) ou None (= até reativar). Levanta ValueError."""
    if valor in (None, "", "indefinida"):
        return None
    h = float(valor)
    if not 0 < h <= 24 * 90:
        raise ValueError("a duração deve ficar entre alguns minutos e 90 dias")
    return dt.timedelta(hours=h)


class SuspensoesView(APIView):
    def get(self, request):
        agora = timezone.now()
        if request.query_params.get("estado") == "todas":
            try:
                dias = max(1, min(365, int(request.query_params.get("dias") or 30)))
            except ValueError:
                dias = 30
            qs = SuspensaoEstacao.objects.select_related("station", "station__source").filter(criado_em__gte=agora - dt.timedelta(days=dias))
            itens = [suspensoes.para_dict(s, agora) for s in qs] + [
                suspensoes.para_dict(s, agora) for s in suspensoes.ativas(agora).filter(criado_em__lt=agora - dt.timedelta(days=dias))
            ]
        else:
            itens = [suspensoes.para_dict(s, agora) for s in suspensoes.ativas(agora)]
        itens.sort(key=lambda x: (not x["ativa"], x["estacao"].lower()))
        return Response({"gerado_em": agora, "itens": itens, "variaveis": [{"id": v, "rotulo": r} for v, r in SuspensaoEstacao.Variavel.choices]})

    def post(self, request):
        d = request.data or {}
        agora = timezone.now()
        try:
            station = Station.objects.get(pk=int(d.get("station_id")))
        except (TypeError, ValueError, Station.DoesNotExist):
            return Response({"detail": "estação não encontrada"}, status=400)
        validas = {v for v, _ in SuspensaoEstacao.Variavel.choices}
        variaveis = [v for v in (d.get("variaveis") or []) if v in validas]
        if not variaveis:
            return Response({"detail": "escolha ao menos uma variável (ou a estação inteira)"}, status=400)
        if SuspensaoEstacao.Variavel.TODAS in variaveis:
            variaveis = [SuspensaoEstacao.Variavel.TODAS]
        motivo = str(d.get("motivo") or "").strip()
        if len(motivo) < 3:
            return Response({"detail": "escreva o motivo da suspensão"}, status=400)
        try:
            duracao = _duracao(d.get("duracao_h"))
        except (TypeError, ValueError) as e:
            return Response({"detail": f"duração inválida: {e}"}, status=400)
        inicio = agora
        if d.get("inicio"):
            ini = parse_datetime(str(d["inicio"]).replace(" ", "T"))
            if ini is None:
                return Response({"detail": "início deve ser AAAA-MM-DDTHH:MM"}, status=400)
            ini = timezone.make_aware(ini) if timezone.is_naive(ini) else ini
            if ini > agora + dt.timedelta(minutes=5):
                return Response({"detail": "o início não pode ficar no futuro"}, status=400)
            if agora - ini > RETROATIVO_MAX:
                return Response({"detail": "o início pode recuar no máximo 31 dias"}, status=400)
            inicio = min(ini, agora)
        fim = agora + duracao if duracao is not None else None
        usuario = _usuario(request)
        criadas = []
        for var in variaveis:
            existente = suspensoes.ativas(agora).filter(station=station, variavel=var).first()
            if existente:
                existente.fim = fim
                existente.motivo = motivo[:300]
                existente.inicio = min(existente.inicio, inicio)
                existente.save(update_fields=["fim", "motivo", "inicio"])
                criadas.append(existente)
            else:
                criadas.append(
                    SuspensaoEstacao.objects.create(station=station, variavel=var, inicio=inicio, fim=fim, motivo=motivo[:300], criado_por=usuario)
                )
        _limpar_caches()
        return Response({"itens": [suspensoes.para_dict(s, agora) for s in criadas]}, status=201)


class SuspensaoAcaoView(APIView):
    def post(self, request, pk: int, acao: str):
        agora = timezone.now()
        try:
            s = SuspensaoEstacao.objects.select_related("station", "station__source").get(pk=pk)
        except SuspensaoEstacao.DoesNotExist:
            return Response({"detail": "suspensão não encontrada"}, status=404)
        d = request.data or {}
        if acao == "reativar":
            if not s.ativa(agora) and not d.get("dados_reais"):
                return Response({"detail": "esta suspensão já não está valendo"}, status=400)
            if s.encerrado_em is None:
                s.encerrado_em = max(agora, s.inicio)
                s.encerrado_por = _usuario(request)
            s.dados_reais = bool(d.get("dados_reais"))
            s.save(update_fields=["encerrado_em", "encerrado_por", "dados_reais"])
        elif acao == "prorrogar":
            if not s.ativa(agora):
                return Response({"detail": "só dá para prorrogar uma suspensão que está valendo"}, status=400)
            try:
                duracao = _duracao(d.get("duracao_h"))
            except (TypeError, ValueError) as e:
                return Response({"detail": f"duração inválida: {e}"}, status=400)
            s.fim = agora + duracao if duracao is not None else None
            s.save(update_fields=["fim"])
        else:
            return Response({"detail": "ação desconhecida"}, status=404)
        _limpar_caches()
        return Response(suspensoes.para_dict(s, agora))
