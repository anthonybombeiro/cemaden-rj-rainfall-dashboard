"""Panorama, briefing e tendência. Regras em `core/panorama.py` e `core/briefing.py`; aqui só
se registra: as artes vão ao Telegram pela rota comum (`api/telegram_views.py`)."""

from __future__ import annotations

import datetime as dt

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from api.permissoes import pode
from core import briefing, panorama, plantao
from core.models import Briefing, ItemPlantao, PanoramaMeteorologico, Tendencia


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


def _recusar_importado(p) -> None:
    if p and p.texto_original:
        raise ValueError("Este registro veio do Telegram e fica como saiu: não pode ser alterado no painel.")


class _ProdutoView(APIView):
    """GET (registro do turno, sugestão e numeração) e POST (salva), iguais para os dois produtos."""

    modelo = None

    def chave(self, dados) -> dict:
        return {"data": _data(dados)}

    def codigo(self, chave: dict) -> str:
        return "tendencia"

    def campos(self, p) -> dict:
        raise NotImplementedError

    def aplicar(self, p, dados: dict, usuario: str) -> None:
        raise NotImplementedError

    def sugestao(self, chave: dict) -> dict:
        raise NotImplementedError

    def corpo(self, chave: dict, p, com_sugestao: bool = False) -> dict:
        codigo = self.codigo(chave)
        registro = p and {
            "numero": p.numero, "texto_original": p.texto_original, **self.campos(p), "enviado_em": _local(p.enviado_em), "enviado_por": p.enviado_por,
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
        p = self.modelo.objects.filter(**chave).first()
        return Response(self.corpo(chave, p, com_sugestao=not (p and p.texto_original)))

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            chave = self.chave(dados)
            with transaction.atomic():
                p = self.salvar(chave, dados, _usuario(request))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(chave, p))

    def salvar(self, chave: dict, dados: dict, usuario: str):
        """Trava o registro: duas pessoas podem gravar partes diferentes do mesmo briefing ao mesmo tempo."""
        codigo = self.codigo(chave)
        p = self.modelo.objects.select_for_update().filter(**chave).first()
        _recusar_importado(p)
        if not p:
            p = self.modelo(**chave, ano=briefing.ano_de(codigo, chave["data"]), criado_por=usuario)
            item = ItemPlantao.objects.filter(data=chave["data"], codigo=codigo).first()
            if item:  # já marcado no checklist antes de o produto existir no painel
                p.numero, p.enviado_em, p.enviado_por = item.numero, item.feito_em, item.feito_por
        if "numero" in dados:
            p.numero = briefing.limpar_numero(dados["numero"])
            if p.enviado_em and not p.numero:
                raise ValueError("Este produto já foi marcado como enviado: o número não pode ficar vazio.")
        self.aplicar(p, dados, usuario)
        p.atualizado_por = usuario
        p.save()
        briefing.para_o_checklist(p, codigo)
        return p


class PanoramaView(APIView):
    """`GET /api/panoramas/?inicio=&fim=` (ISO) → registro, sugestão do painel e os panoramas recentes; `POST` {inicio, fim, conteudo} valida (cria ou
    corrige o panorama daquele horário)."""

    def corpo(self, inicio, fim, com_sugestao: bool) -> dict:
        p = PanoramaMeteorologico.objects.filter(inicio=inicio).first()
        fim = p.fim if p else fim
        return {
            "inicio": _local(inicio), "fim": _local(fim),
            "registro": p and {"conteudo": panorama.limpar_conteudo(p.conteudo), "por": p.validado_por, "em": _local(p.validado_em)},
            "recentes": [
                {"inicio": _local(x.inicio), "fim": _local(x.fim), "por": x.validado_por}
                for x in PanoramaMeteorologico.objects.filter(inicio__gte=timezone.now() - dt.timedelta(days=3))[:12]
            ],
            **({"sugestao": panorama.sugerir(inicio, fim)} if com_sugestao else {}),
        }

    def get(self, request):
        try:
            inicio, fim = panorama.validade(request.query_params.get("inicio"), request.query_params.get("fim"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(inicio, fim, com_sugestao=True))

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            inicio, fim = panorama.validade(dados.get("inicio"), dados.get("fim"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        conteudo = panorama.limpar_conteudo(dados.get("conteudo"))
        if not (conteudo["atual_texto"] and conteudo["futuro_texto"]):
            return Response({"detail": "Preencha o texto do cenário atual e do cenário futuro antes de validar."}, status=400)
        PanoramaMeteorologico.objects.update_or_create(inicio=inicio, defaults={"fim": fim, "conteudo": conteudo, "validado_por": _usuario(request), "validado_em": timezone.now()})
        return Response(self.corpo(inicio, fim, com_sugestao=False))


class BriefingView(_ProdutoView):
    """`GET /api/briefings/?data=&periodo=noite|dia` (data do turno; padrão: o turno em andamento). `POST` {data, periodo, numero} grava o número.
    As partes são validadas em `BriefingParteView`."""

    modelo = Briefing

    def chave(self, dados):
        return {"data": _data(dados), "periodo": _periodo(dados)}

    def codigo(self, chave):
        return briefing.CODIGO[chave["periodo"]]

    def corpo(self, chave, p, com_sugestao=False):
        inicio, fim = briefing.janela(**chave)
        return {
            **super().corpo(chave, p, com_sugestao), "inicio": _local(inicio), "fim": _local(fim),
            # depois de enviado vale o que saiu; antes, o panorama mais recente
            "panorama": p.panorama if p and p.enviado_em and p.panorama else briefing.panorama_do_briefing(**chave),
        }

    def campos(self, p):
        return {"partes": p.partes}

    def aplicar(self, p, dados, usuario):
        pass  # o número já foi gravado em `salvar`

    def sugestao(self, chave):
        return briefing.sugerir_briefing(**chave)


class BriefingParteView(BriefingView):
    """`POST /api/briefings/<met|hidro|geo>/` {data, periodo, conteudo, mapas}: valida a parte de uma área, sem tocar nas outras nem no número. Uma rota
    por área, para `api/permissoes.py` deixar cada especialista gravar só a sua."""

    area = ""

    def salvar(self, chave, dados, usuario):
        return super().salvar(chave, {k: v for k, v in dados.items() if k != "numero"}, usuario)

    def aplicar(self, p, dados, usuario):
        p.partes = {**p.partes, self.area: {**briefing.limpar_parte(self.area, dados), "por": usuario, "em": timezone.now().isoformat()}}


class TendenciaView(_ProdutoView):
    """`GET /api/tendencias/?data=` e `POST` {data, numero, resumo, dias}."""

    modelo = Tendencia

    def campos(self, p):
        return {"resumo": p.resumo, "dias": p.dias}

    def aplicar(self, p, dados, usuario):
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
        enviado = bool(dados.get("enviado", True))
        with transaction.atomic():
            p = self.modelo.objects.select_for_update().filter(**chave).first()
            if not p:
                return Response({"detail": "Salve antes de marcar como enviado."}, status=404)
            try:
                _recusar_importado(p)
            except ValueError as e:
                return Response({"detail": str(e)}, status=400)
            if enviado and not p.numero:
                return Response({"detail": "Digite o número antes de marcar como enviado."}, status=400)
            if enviado:
                self.guardar(p, dados)
            briefing.marcar_envio(p, self.codigo(chave), enviado, _usuario(request))
        return Response(self.corpo(chave, p))

    def guardar(self, p, dados: dict) -> None:
        pass


class BriefingEnvioView(_EnvioMixin, BriefingView):
    """Também aceita `panorama` (conteúdo) e `partes` {área: {conteudo, mapas}} como estavam na tela, para guardar o que ninguém validou. Das
    áreas que a pessoa não edita, vale o que o painel sugere, não o que veio da tela."""

    PERMISSAO = {"met": "meteorologia", "hidro": "hidrologia", "geo": "geologia"}

    def guardar(self, p, dados):
        partes = dados.get("partes") if isinstance(dados.get("partes"), dict) else {}
        briefing.guardar_como_saiu(p, dados.get("panorama"), {a: x for a, x in partes.items() if a in self.PERMISSAO and pode(self.request, self.PERMISSAO[a])})


class TendenciaEnvioView(_EnvioMixin, TendenciaView):
    pass
