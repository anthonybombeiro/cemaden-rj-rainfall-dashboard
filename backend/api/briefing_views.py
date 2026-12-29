"""Panorama, briefing e tendência. Regras em `core/panorama.py` e `core/briefing.py`; o painel só envia as artes ao
grupo do Telegram, quando alguém aperta o botão; o resto só registra."""

from __future__ import annotations

import datetime as dt

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from api.permissoes import pode
from core import briefing, panorama, plantao, telegram
from core.models import Briefing, ItemPlantao, PanoramaMeteorologico, Tendencia


JPEG = b"\xff"  # primeiro byte de um JPEG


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


def _telegram(p) -> dict | None:
    """Último envio das artes ao grupo do Telegram."""
    return p.telegram_em and {"em": _local(p.telegram_em), "por": p.telegram_por}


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
            with transaction.atomic():
                p = self.salvar(chave, dados, _usuario(request))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(self.corpo(chave, p))

    def salvar(self, chave: dict, dados: dict, usuario: str):
        """Trava o registro: duas pessoas podem gravar partes diferentes do mesmo briefing ao mesmo tempo."""
        codigo = self.codigo(chave)
        p = self.modelo.objects.select_for_update().filter(**chave).first()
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
            **super().corpo(chave, p, com_sugestao), "telegram_configurado": telegram.briefing_configurado(), "inicio": _local(inicio), "fim": _local(fim),
            # depois de enviado vale o que saiu; antes, o panorama mais recente
            "panorama": p.panorama if p and p.enviado_em and p.panorama else briefing.panorama_do_briefing(**chave),
        }

    def campos(self, p):
        return {"partes": p.partes, "telegram": _telegram(p)}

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

    def corpo(self, chave, p, com_sugestao=False):
        return {**super().corpo(chave, p, com_sugestao), "telegram_configurado": telegram.tendencia_configurada()}

    def campos(self, p):
        return {"resumo": p.resumo, "dias": p.dias, "telegram": _telegram(p)}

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


class _TelegramMixin:
    """`POST` (multipart) {data[, periodo], lote, lotes, inicio, total, reenviar, como_arquivo, imagens}: manda as artes ao grupo do Telegram, até 10 por
    vez. A tela divide o carrossel em lotes e manda um de cada vez; só o último registra o envio. Não marca o produto como enviado: isso é a
    publicação, feita pelo técnico."""

    ESPERA = dt.timedelta(minutes=1)
    MINIMO = 1
    ARQUIVO = NOME = ""

    def configurado(self) -> bool:
        raise NotImplementedError

    def grupo(self) -> str:
        raise NotImplementedError

    def titulo(self, p) -> str:
        raise NotImplementedError

    def get(self, request):
        return Response({"detail": "Use POST."}, status=405)

    def post(self, request):
        if not self.configurado():
            return Response({"detail": "O envio ao Telegram ainda não foi configurado no servidor."}, status=503)
        d = request.data
        try:
            chave = self.chave(d)
            lote, lotes, inicio, total = (int(d.get(c) or 0) for c in ("lote", "lotes", "inicio", "total"))
        except (TypeError, ValueError):
            return Response({"detail": "Dados do envio inválidos."}, status=400)
        arquivos = request.FILES.getlist("imagens")
        if not (1 <= lote <= lotes <= 4 and self.MINIMO <= len(arquivos) <= telegram.MAX_ALBUM and 1 <= inicio and inicio + len(arquivos) - 1 <= total <= 40):
            return Response({"detail": f"Envie de {self.MINIMO} a {telegram.MAX_ALBUM} imagens por vez."}, status=400)
        if any(a.size > telegram.LIMITE_IMAGEM for a in arquivos):
            return Response({"detail": "Há imagem maior que 10 MB."}, status=400)
        conteudos = [a.read() for a in arquivos]
        imagens = [(f"{self.ARQUIVO}-{inicio + k:02d}.{'jpg' if x[:1] == JPEG else 'png'}", x) for k, x in enumerate(conteudos)]
        if not all(telegram.eh_imagem(x) for _, x in imagens):
            return Response({"detail": "Há arquivo que não é imagem PNG ou JPEG."}, status=400)
        p = self.modelo.objects.filter(**chave).first()
        if not p or not p.numero:
            return Response({"detail": f"Salve o número {self.NOME} antes de enviar."}, status=400)
        reenvio = bool(p.telegram_em)
        if lote == 1 and reenvio:
            if timezone.now() - p.telegram_em < self.ESPERA:
                return Response({"detail": "O envio ao Telegram acabou de ser feito. Espere um minuto para reenviar."}, status=409)
            if d.get("reenviar") != "true":
                return Response({"detail": f"O envio ao Telegram já foi feito por {p.telegram_por}. Atualize a página para reenviar."}, status=409)
        cards = [f"Cards {inicio} a {inicio + len(imagens) - 1} de {total}"] if total > 1 else []
        legenda = "\n".join([*(["🔁 REENVIO"] if reenvio else []), self.titulo(p), *cards])
        try:
            telegram.enviar_album(self.grupo(), imagens, legenda, como_arquivo=d.get("como_arquivo") == "true")
        except telegram.FalhaTelegram as exc:
            return Response({"detail": str(exc)}, status=502)
        if lote == lotes:
            p.telegram_em, p.telegram_por = timezone.now(), _usuario(request)
            # só estes campos: outra pessoa pode ter gravado o resto durante o envio
            self.modelo.objects.filter(pk=p.pk).update(telegram_em=p.telegram_em, telegram_por=p.telegram_por)
            p.refresh_from_db()
        return Response(self.corpo(chave, p))


class BriefingTelegramView(_TelegramMixin, BriefingView):
    MINIMO, ARQUIVO, NOME = 2, "briefing", "do briefing"

    def configurado(self):
        return telegram.briefing_configurado()

    def grupo(self):
        return settings.TELEGRAM_BRIEFING_CHAT_ID

    def titulo(self, p):
        return f"Briefing nº {p.numero}/{p.ano} · {briefing.dia_do_briefing(p.data, p.periodo):%d/%m/%Y} · {'Noite (18h)' if p.periodo == 'noite' else 'Manhã (06h)'}"


class TendenciaTelegramView(_TelegramMixin, TendenciaView):
    ARQUIVO, NOME = "tendencia", "da tendência"

    def configurado(self):
        return telegram.tendencia_configurada()

    def grupo(self):
        return settings.TELEGRAM_TENDENCIA_CHAT_ID

    def titulo(self, p):
        dias = [f"{dt.date.fromisoformat(d['data']):%d/%m/%Y}" for d in (p.dias[:1] + p.dias[1:][-1:])]
        return " · ".join([f"Tendência nº {p.numero}/{p.ano}", *([" a ".join(dias)] if dias else [])])


class TendenciaEnvioView(_EnvioMixin, TendenciaView):
    pass
