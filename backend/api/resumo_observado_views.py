"""Resumo das condições observadas (06h30): formulário, sugestão à parte e envio só de texto ao Telegram. Regras em `core/resumo_observado.py`."""

from __future__ import annotations

import datetime as dt

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from api.telegram_views import SEM_ROBO, ler_ids, serializa
from core import difusao, resumo_observado as regras, telegram
from core.models import DifusaoTelegram, ItemPlantao, ResumoObservado


class ResumoObservadoView(APIView):
    """`GET /api/resumo-observado/?dia=AAAA-MM-DD` (o dia em que o resumo sai; padrão: hoje) → registro, marca do checklist e sugestão do painel.
    `POST` {dia, hora, texto} guarda o texto, sem enviar."""

    def corpo(self, dia: dt.date, com_sugestao: bool = False) -> dict:
        r = ResumoObservado.objects.filter(data=regras.turno(dia)).first()
        item = ItemPlantao.objects.filter(data=regras.turno(dia), codigo=regras.CODIGO).first()
        return {
            "dia": dia.isoformat(), "pode_enviar": regras.pode_enviar(dia),
            "registro": r and {
                "texto": r.texto, "hora": r.hora, "texto_enviado": r.texto_enviado, "enviado_em": _local(r.enviado_em), "enviado_por": r.enviado_por, "importado": r.importado,
                "atualizado_por": r.atualizado_por, "atualizado_em": _local(r.atualizado_em),
            },
            "no_checklist": item and {"em": _local(item.feito_em), "por": item.feito_por},
            **({"sugestao": regras.sugerir(dia)} if com_sugestao and not (r and r.importado) else {}),
        }

    def get(self, request):
        try:
            dia = regras.ler_dia(request.query_params.get("dia"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(dia, com_sugestao=True))

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            dia = regras.ler_dia(dados.get("dia"))
            self.gravar(dia, regras.ler_hora(dados.get("hora")), regras.limpar_texto(dados.get("texto")), _usuario(request))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(dia))

    @staticmethod
    def gravar(dia: dt.date, hora: str, texto: str, usuario: str) -> None:
        if ResumoObservado.objects.filter(data=regras.turno(dia), importado=True).exists():
            raise ValueError("Este resumo veio do Telegram e fica como saiu: não pode ser alterado no painel.")
        ResumoObservado.objects.update_or_create(data=regras.turno(dia), defaults={"hora": hora, "texto": texto, "atualizado_por": usuario})


class ResumoObservadoEnvioView(ResumoObservadoView):
    """`POST` {dia, hora, texto, destinos}: guarda o texto, manda ao Telegram (sem imagem e sem revisão) e, com a confirmação de pelo menos um grupo, marca o item
    do checklist, de onde sai a linha do livro de ocorrências."""

    def get(self, request):
        return Response({"detail": "Use POST."}, status=405)

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        usuario = _usuario(request)
        try:
            dia = regras.ler_dia(dados.get("dia"))
            hora = regras.ler_hora(dados.get("hora"))
            texto = regras.limpar_texto(dados.get("texto"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        if not regras.pode_enviar(dia):
            return Response({"detail": "O envio é só do resumo de hoje, a partir das 04h."}, status=409)
        if not difusao.ligado():
            return Response({"detail": SEM_ROBO}, status=503)
        alvos = difusao.destinos(regras.TIPO, difusao.DIVULGACAO, ler_ids(dados.get("destinos")))
        if not alvos:
            return Response({"detail": "Escolha pelo menos um grupo."}, status=400)
        try:
            self.gravar(dia, hora, texto, usuario)  # antes do envio: se o Telegram falhar, o texto não se perde
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        mensagem = regras.mensagem(dia, hora, texto)
        with transaction.atomic():  # a linha travada impede mandar duas vezes com dois cliques
            r = ResumoObservado.objects.select_for_update().get(data=regras.turno(dia))
            if difusao.repetida(regras.TIPO, [], mensagem):
                return Response({"detail": "Este texto acabou de ser enviado ao Telegram. Espere um minuto para reenviar."}, status=409)
            try:
                d: DifusaoTelegram = difusao.criar(regras.TIPO, f"Resumo das condições observadas de {dia:%d/%m/%Y}", mensagem, [], usuario, alvos)
            except telegram.FalhaTelegram as e:
                return Response({"detail": str(e)}, status=502)
            agora = timezone.now()
            r.texto_enviado, r.enviado_em, r.enviado_por = mensagem, agora, usuario
            r.save()
            # num reenvio, ou se a pessoa já tinha marcado à mão, vale a primeira hora
            ItemPlantao.objects.get_or_create(data=r.data, codigo=regras.CODIGO, defaults={"feito_por": usuario, "feito_em": agora})
        return Response({**self.corpo(dia), "envio": serializa(d, request)})
