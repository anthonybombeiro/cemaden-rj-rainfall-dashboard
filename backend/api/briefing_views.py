"""Briefing e tendência do plantão da meteorologia. Regras em `core/briefing.py`; o painel não envia nada, só registra."""

from __future__ import annotations

import datetime as dt

from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from core import briefing, plantao
from core.models import Briefing, ItemPlantao, Tendencia


def _data(dados) -> dt.date:
    txt = str(dados.get("data") or "")
    try:
        return dt.date.fromisoformat(txt) if txt else plantao.turno_de()
    except ValueError:
        raise ValueError("data deve ser AAAA-MM-DD")


def _periodo(dados) -> str:
    p = str(dados.get("periodo") or "")
    if p not in briefing.CODIGO:
        raise ValueError('periodo deve ser "noite" ou "dia"')
    return p


class _ProdutoView(APIView):
    """GET (registro do turno, sugestão e numeração) e POST (salva), iguais para os dois produtos."""

    modelo = None

    def chave(self, dados) -> dict:
        return {"data": _data(dados)}

    def codigo(self, chave: dict) -> str:
        return "tendencia"

    def campos(self, p) -> dict:
        raise NotImplementedError

    def aplicar(self, p, dados: dict) -> None:
        raise NotImplementedError

    def sugestao(self, chave: dict) -> dict:
        raise NotImplementedError

    def corpo(self, chave: dict, p, com_sugestao: bool = False) -> dict:
        codigo = self.codigo(chave)
        registro = p and {
            "numero": p.numero, **self.campos(p), "enviado_em": _local(p.enviado_em), "enviado_por": p.enviado_por,
            "atualizado_por": p.atualizado_por, "atualizado_em": _local(p.atualizado_em),
        }
        item = None if p else ItemPlantao.objects.filter(data=chave["data"], codigo=codigo).first()
        return {
            **{k: v.isoformat() if isinstance(v, dt.date) else v for k, v in chave.items()}, "ano": briefing.ano_de(codigo, chave["data"]), "registro": registro,
            # Marcado no checklist sem nada salvo aqui: a tela aproveita o número e a hora.
            "no_checklist": item and {"numero": item.numero, "em": _local(item.feito_em), "por": item.feito_por},
            "numeracao": briefing.numeracao(codigo, chave["data"], p.numero if p else None), **({"sugestao": self.sugestao(chave)} if com_sugestao else {}),
        }

    def get(self, request):
        try:
            chave = self.chave(request.query_params)
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(chave, self.modelo.objects.filter(**chave).first(), com_sugestao=True))

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            chave = self.chave(dados)
            codigo = self.codigo(chave)
            p = self.modelo.objects.filter(**chave).first()
            if not p:
                p = self.modelo(**chave, ano=briefing.ano_de(codigo, chave["data"]), criado_por=_usuario(request))
                item = ItemPlantao.objects.filter(data=chave["data"], codigo=codigo).first()
                if item:  # já marcado no checklist antes de o produto existir no painel
                    p.numero, p.enviado_em, p.enviado_por = item.numero, item.feito_em, item.feito_por
            if "numero" in dados:
                p.numero = briefing.limpar_numero(dados["numero"])
            if p.enviado_em and not p.numero:
                raise ValueError("Este produto já foi marcado como enviado: o número não pode ficar vazio.")
            self.aplicar(p, dados)
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        p.atualizado_por = _usuario(request)
        with transaction.atomic():
            p.save()
            briefing.para_o_checklist(p, codigo)
        return Response(self.corpo(chave, p))


class BriefingView(_ProdutoView):
    """`GET /api/briefings/?data=&periodo=noite|dia` (data do turno; padrão: o turno em andamento) e `POST` {data, periodo, numero, conteudo}."""

    modelo = Briefing

    def chave(self, dados):
        return {"data": _data(dados), "periodo": _periodo(dados)}

    def codigo(self, chave):
        return briefing.CODIGO[chave["periodo"]]

    def campos(self, p):
        return {"conteudo": briefing.limpar_conteudo(p.conteudo)}

    def aplicar(self, p, dados):
        if "conteudo" in dados:
            p.conteudo = briefing.limpar_conteudo(dados["conteudo"])

    def sugestao(self, chave):
        return briefing.sugerir_briefing(chave["data"], chave["periodo"])


class TendenciaView(_ProdutoView):
    """`GET /api/tendencias/?data=` e `POST` {data, numero, resumo, dias}."""

    modelo = Tendencia

    def campos(self, p):
        return {"resumo": p.resumo, "dias": p.dias}

    def aplicar(self, p, dados):
        if "resumo" in dados:
            p.resumo = str(dados["resumo"] or "").strip()[:1500]
        if "dias" in dados:
            p.dias = briefing.limpar_dias(dados["dias"])

    def sugestao(self, chave):
        return briefing.sugerir_tendencia(chave["data"])


class _EnvioMixin:
    """`POST` {data[, periodo], enviado}: marca (ou desmarca) como enviado, junto com o item do checklist. Exige o número."""

    def get(self, request):
        return Response({"detail": "Use POST."}, status=405)

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            chave = self.chave(dados)
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        p = self.modelo.objects.filter(**chave).first()
        if not p:
            return Response({"detail": "Salve antes de marcar como enviado."}, status=404)
        enviado = bool(dados.get("enviado", True))
        if enviado and not p.numero:
            return Response({"detail": "Digite o número antes de marcar como enviado."}, status=400)
        with transaction.atomic():
            briefing.marcar_envio(p, self.codigo(chave), enviado, _usuario(request))
        return Response(self.corpo(chave, p))


class BriefingEnvioView(_EnvioMixin, BriefingView):
    pass


class TendenciaEnvioView(_EnvioMixin, TendenciaView):
    pass
