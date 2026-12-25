"""Avisos e alertas de risco: área própria de inserção, EM TESTE (login). Regras em core/avisos_risco.py; docs/avisos-alertas-modelagem.md.

Só há leitura e acréscimo: nenhuma rota edita ou apaga o que foi lançado, e nenhuma escreve em `RiskAlert`."""
from __future__ import annotations

import re

from django.conf import settings
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api import permissoes
from core import avisos_risco as ar
from core import avisos_telegram as tg
from core.models import AvisoRisco, AvisoRiscoAtualizacao, BoletimRisco, CanalTelegram, EnvioTelegram

POR_PAGINA = 20


def _autor(request) -> str:
    return (request.user.get_full_name() or request.user.get_username()).strip()[:150]


def _pagina(request) -> int:
    try:
        return max(int(request.query_params.get("pagina", 1)), 1)
    except ValueError:
        return 1


def _exigir(request, tipo) -> None:
    if tipo in ar.TIPOS and tipo not in permissoes.tipos_de_aviso(request):
        raise ar.RegraAviso("O seu tipo de acesso não lança este tipo de aviso.", status=403)


def _envio(e: EnvioTelegram) -> dict:
    return {"id": e.id, "redec": e.redec, "tipo": e.tipo, "texto": e.texto, "situacao": e.situacao, "detalhe": e.detalhe, "criado_em": e.criado_em}


def _erro(exc: ar.RegraAviso) -> Response:
    return Response({"erros": exc.erros}, status=exc.status)


def _boletim(b: BoletimRisco | None) -> dict | None:
    if b is None:
        return None
    return {"id": b.id, "numero": b.numero, "ativo": b.ativo_chave is not None, "riscos": b.riscos, "registrado_por": b.registrado_por, "registrado_em": b.registrado_em}


def _aviso(a: AvisoRisco) -> dict:
    ups = list(a.atualizacoes.all())
    return {
        "id": a.id, "tipo": a.tipo, "numero": a.numero, "redec": a.redec, "criado_em": a.criado_em, "encerrado_em": a.encerrado_em,
        "atualizacoes": [
            {"sequencia": u.sequencia, "risco": u.risco, "municipios": u.municipios, "registrado_por": u.registrado_por, "registrado_em": u.registrado_em, "texto": ar.texto_atualizacao(a, u)}
            for u in ups
        ],
    }


class AvisosRiscoSituacaoView(APIView):
    """GET /api/avisos-risco/ — situação dos 4 tipos no ambiente de teste e, ao lado, o que o painel antigo informa hoje."""

    def get(self, request):
        return Response(
            {
                "modo": ar.MODO,
                "gerado_em": timezone.now(),
                "avisos": {t: {"redecs": ar.situacao_avisos(t), "oficial": ar.oficial(t)} for t in AvisoRisco.Tipo.values},
                "boletins": {t: {"vigente": _boletim(BoletimRisco.objects.filter(ativo_chave=t).first()), "oficial": ar.oficial(t)} for t in BoletimRisco.Tipo.values},
            }
        )


class AvisosRiscoView(APIView):
    """GET /api/avisos-risco/avisos/?tipo=&redec=&pagina= — histórico. POST — abre um aviso: {tipo, redec, risco, municipios[]}."""

    def get(self, request):
        qs = AvisoRisco.objects.all()
        for campo in ("tipo", "redec"):
            if request.query_params.get(campo):
                qs = qs.filter(**{campo: request.query_params[campo]})
        p = _pagina(request)
        total = qs.count()
        lote = qs.order_by("-criado_em", "-id").prefetch_related(Prefetch("atualizacoes", AvisoRiscoAtualizacao.objects.order_by("sequencia")))
        return Response({"total": total, "pagina": p, "por_pagina": POR_PAGINA, "resultados": [_aviso(a) for a in lote[(p - 1) * POR_PAGINA : p * POR_PAGINA]]})

    def post(self, request):
        b = request.data
        try:
            _exigir(request, b.get("tipo"))
            aviso = ar.abrir_aviso(b.get("tipo"), b.get("redec"), b.get("risco"), b.get("municipios"), _autor(request))
        except ar.RegraAviso as exc:
            return _erro(exc)
        return Response({**_aviso(aviso), "telegram": [_envio(e) for e in tg.notificar_aviso(aviso)]}, status=201)


class AvisoRiscoAtualizarView(APIView):
    """POST /api/avisos-risco/avisos/<id>/atualizar/ — {risco, municipios[], esperada}. Risco muito_baixo encerra o aviso."""

    def post(self, request, pk: int):
        b = request.data
        try:
            _exigir(request, AvisoRisco.objects.filter(pk=pk).values_list("tipo", flat=True).first())
            aviso = ar.atualizar_aviso(pk, b.get("risco"), b.get("municipios"), b.get("esperada"), _autor(request))
        except ar.RegraAviso as exc:
            return _erro(exc)
        return Response({**_aviso(aviso), "telegram": [_envio(e) for e in tg.notificar_aviso(aviso)]}, status=201)


class BoletinsRiscoView(APIView):
    """GET /api/avisos-risco/boletins/?tipo=&pagina= — histórico. POST — {tipo, riscos: {REDEC: risco}, esperado}."""

    def get(self, request):
        qs = BoletimRisco.objects.all()
        if request.query_params.get("tipo"):
            qs = qs.filter(tipo=request.query_params["tipo"])
        p = _pagina(request)
        return Response({"total": qs.count(), "pagina": p, "por_pagina": POR_PAGINA, "resultados": [_boletim(b) for b in qs[(p - 1) * POR_PAGINA : p * POR_PAGINA]]})

    def post(self, request):
        b = request.data
        try:
            _exigir(request, b.get("tipo"))
            boletim = ar.emitir_boletim(b.get("tipo"), b.get("riscos"), b.get("esperado"), _autor(request))
        except ar.RegraAviso as exc:
            return _erro(exc)
        return Response({**_boletim(boletim), "telegram": [_envio(e) for e in tg.notificar_boletim(boletim)]}, status=201)


def _canal(c: CanalTelegram) -> dict:
    return {"id": c.id, "redec": c.redec, "chat_id": c.chat_id, "link": c.link, "ativo": c.ativo, "atualizado_por": c.atualizado_por, "atualizado_em": c.atualizado_em}


class TelegramCanaisView(APIView):
    """GET /api/avisos-risco/telegram/ — canais das 11 REDECs e últimas mensagens (administrador). Do token só se informa se existe."""

    def get(self, request):
        canais = {c.redec: c for c in CanalTelegram.objects.all()}
        return Response(
            {
                "modo": ar.MODO,
                "token_configurado": bool(settings.AVISOS_TELEGRAM_BOT_TOKEN),
                "canais": [_canal(canais[r]) for r in ar.municipios_por_redec() if r in canais],
                "envios": [_envio(e) for e in EnvioTelegram.objects.all()[:50]],
            }
        )


class TelegramCanalView(APIView):
    """PATCH /api/avisos-risco/telegram/<id>/ — {chat_id, link, ativo}."""

    def patch(self, request, pk: int):
        c = CanalTelegram.objects.filter(pk=pk).first()
        if c is None:
            return Response({"erros": ["Canal não encontrado."]}, status=404)
        chat, link, ativo = str(request.data.get("chat_id") or "").strip(), str(request.data.get("link") or "").strip(), request.data.get("ativo")
        erros = []
        if re.match(r"^\d+:", chat):
            erros.append("Isto parece o token do bot. O token não é cadastrado aqui: fica só no servidor.")
        elif chat and not re.fullmatch(r"@[A-Za-z]\w{3,31}|-?\d{6,20}", chat):
            erros.append("ID do canal inválido: use @nome (canal público) ou o número, por exemplo -1001234567890.")
        if link and not re.fullmatch(r"https://t\.me/[\w+/-]{3,100}", link):
            erros.append("O link deve começar com https://t.me/.")
        if not isinstance(ativo, bool):
            erros.append("Informe se o canal está ligado.")
        if erros:
            return Response({"erros": erros}, status=400)
        c.chat_id, c.link, c.ativo, c.atualizado_por = chat, link, ativo, _autor(request)
        c.save()
        return Response(_canal(c))
