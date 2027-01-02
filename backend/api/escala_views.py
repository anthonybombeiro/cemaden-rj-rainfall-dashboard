"""Escala do dia: formulário, escalas anteriores para copiar e envio só de texto ao Telegram. Regras em `core/escala.py`."""

from __future__ import annotations

import datetime as dt

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from api.permissoes import pode
from api.telegram_views import SEM_ROBO, ler_ids, serializa
from core import difusao, escala as regras, plantao, telegram
from core.models import EscalaDia


class EscalaView(APIView):
    """`GET /api/escala/?dia=AAAA-MM-DD` (padrão: a que vale agora) → a escala do dia e se ela está atrasada; para quem edita, também a da mesma turma, as anteriores e os usuários cadastrados.
    `POST` {dia, nomes: {campo: nome}} guarda, sem enviar."""

    def corpo(self, dia: dt.date, edita: bool = False) -> dict:
        e = EscalaDia.objects.filter(data=dia).first()
        corpo = {
            "dia": dia.isoformat(), "atual": plantao.turno_de().isoformat(), "atrasada": regras.atrasada(),
            "registro": e and {
                "nomes": regras.nomes_de(e), "faltam": regras.faltam(regras.nomes_de(e)), "enviado_em": _local(e.enviado_em), "enviado_por": e.enviado_por,
                "texto_enviado": e.texto_enviado, "atualizado_por": e.atualizado_por, "atualizado_em": _local(e.atualizado_em),
            },
        }
        if edita:
            corpo["cadastrados"] = regras.cadastrados()
            validos = {u["nome"] for u in corpo["cadastrados"]}
            copia = lambda x: x and {"dia": x.data.isoformat(), "nomes": regras.so_validos(regras.nomes_de(x), validos)}  # noqa: E731
            corpo["turma"] = copia(regras.da_mesma_turma(dia))
            corpo["anteriores"] = [copia(a) for a in EscalaDia.objects.filter(data__lt=dia)[:regras.ANTERIORES]]
        return corpo

    def get(self, request):
        try:
            dia = regras.ler_dia(request.query_params.get("dia"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(dia, edita=pode(request, "escala")))

    @staticmethod
    def ler(request) -> tuple[dt.date, dict[str, str]]:
        dados = request.data if isinstance(request.data, dict) else {}
        dia = regras.ler_dia(dados.get("dia"))
        regras.conferir_dia(dia)
        validos = {u["nome"] for u in regras.cadastrados()}
        if e := EscalaDia.objects.filter(data=dia).first():
            validos |= set(regras.nomes_de(e).values())  # quem já estava nesta escala pode continuar, mesmo que a conta tenha sido desativada
        return dia, regras.limpar_nomes(dados.get("nomes"), validos)

    def post(self, request):
        try:
            dia, nomes = self.ler(request)
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        EscalaDia.objects.update_or_create(data=dia, defaults={**nomes, "atualizado_por": _usuario(request)})
        return Response(self.corpo(dia))


class EscalaEnvioView(EscalaView):
    """`POST` {dia, nomes, destinos}: guarda a escala e manda o texto ao Telegram, sem revisão."""

    def get(self, request):
        return Response({"detail": "Use POST."}, status=405)

    def post(self, request):
        usuario = _usuario(request)
        try:
            dia, nomes = self.ler(request)
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        if dia < plantao.turno_de():
            return Response({"detail": "Esta escala já terminou: o envio é só da atual e das próximas."}, status=409)
        if not difusao.ligado():
            return Response({"detail": SEM_ROBO}, status=503)
        alvos = difusao.destinos(regras.TIPO, difusao.DIVULGACAO, ler_ids(request.data.get("destinos")))
        if not alvos:
            return Response({"detail": "Escolha pelo menos um grupo."}, status=400)
        EscalaDia.objects.update_or_create(data=dia, defaults={**nomes, "atualizado_por": usuario})  # antes do envio: se o Telegram falhar, nada se perde
        mensagem = regras.mensagem(dia, nomes)
        with transaction.atomic():  # a linha travada impede mandar duas vezes com dois cliques
            e = EscalaDia.objects.select_for_update().get(data=dia)
            if difusao.repetida(regras.TIPO, [], mensagem):
                return Response({"detail": "Esta escala acabou de ser enviada ao Telegram. Espere um minuto para reenviar."}, status=409)
            try:
                d = difusao.criar(regras.TIPO, f"Escala de {dia:%d/%m/%Y}", mensagem, [], usuario, alvos)
            except telegram.FalhaTelegram as exc:
                return Response({"detail": str(exc)}, status=502)
            e.texto_enviado, e.enviado_em, e.enviado_por = mensagem, timezone.now(), usuario
            e.save()
        return Response({**self.corpo(dia), "envio": serializa(d, request)})
