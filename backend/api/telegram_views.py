"""Telegram do painel: grupos, o que vai para onde, envio, revisão e divulgação. Regras em core/difusao.py e docs/envio-telegram.md."""

from __future__ import annotations

from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api import permissoes as pm
from core import difusao, telegram
from core.models import DestinoTelegram, DifusaoTelegram, RotaTelegram

Estado = DifusaoTelegram.Estado
MAX_SO_TEXTO = 20_000  # boletim: até umas cinco mensagens seguidas
SEM_ROBO = "O envio ao Telegram ainda não foi configurado no servidor."


def _usuario(request) -> str:
    return (request.user.get_full_name() or request.user.get_username()).strip()


def _erro(texto: str, status: int = 400) -> Response:
    return Response({"detail": texto}, status=status)


def _pode_aprovar(request) -> bool:
    """A direção (administrador ou usuário avançado) ou quem edita a Meteorologia, depois do ok da direção no grupo."""
    return pm.pode(request, "meteorologia") or pm.tipo_efetivo(request) == "avancado"


def ler_ids(valor) -> list[int] | None:
    """`destinos` do envio: "1,2" (formulário com arquivo) ou lista. Ausente = todos os do tipo."""
    if valor is None:
        return None
    partes = valor if isinstance(valor, list) else str(valor).split(",")
    return [int(x) for x in partes if str(x).strip().isdigit()]


def ler_imagens(arquivos, maximo: int = telegram.MAX_FOTOS) -> list[bytes] | str:
    """Conteúdo das imagens recebidas, ou a mensagem de erro."""
    if not 1 <= len(arquivos) <= maximo:
        return f"Envie de 1 a {maximo} imagens."
    if any(a.size > telegram.LIMITE_IMAGEM for a in arquivos):
        return "Há imagem maior que 10 MB."
    fotos = [a.read() for a in arquivos]
    return fotos if all(telegram.eh_imagem(f) for f in fotos) else "Há arquivo que não é imagem PNG ou JPEG."


def serializa(d: DifusaoTelegram, request) -> dict:
    t = difusao.TIPOS.get(d.tipo)
    return {
        "id": d.id, "tipo": d.tipo, "rotulo": t.rotulo if t else d.tipo, "titulo": d.titulo, "legenda": d.legenda, "imagens": len(d.imagens), "estado": d.estado,
        "entregas": d.entregas, "criado_por": d.criado_por, "criado_em": d.criado_em, "aprovado_por": d.aprovado_por, "aprovado_em": d.aprovado_em,
        "pode_enviar": bool(t and pm.pode(request, t.area)),
    }


class TelegramTiposView(APIView):
    """GET: tipos de mensagem, com os destinos de cada um e se a pessoa pode enviar. Não traz o número dos grupos."""

    def get(self, request):
        nomes = {d.id: d.nome for d in DestinoTelegram.objects.filter(ativo=True)}
        por: dict[tuple[str, str], list[dict]] = {}
        for r in difusao.rotas():
            if r["destino"] in nomes:
                por.setdefault((r["tipo"], r["etapa"]), []).append({"id": r["destino"], "nome": nomes[r["destino"]]})
        if telegram.informativo_configurado():  # sem grupos cadastrados, o informativo segue para o grupo do .env
            por.setdefault(("informativo", difusao.DIVULGACAO), [{"id": 0, "nome": "Grupo configurado no servidor"}])
        return Response({
            "configurado": difusao.ligado(),
            "pode_aprovar": _pode_aprovar(request),
            "tipos": [
                {"tipo": k, "rotulo": t.rotulo, "exige_revisao": t.revisao, "pode": pm.pode(request, t.area),
                 "revisao": por.get((k, difusao.REVISAO), []) if t.revisao else [], "divulgacao": por.get((k, difusao.DIVULGACAO), [])}
                for k, t in difusao.TIPOS.items()
            ],
        })


class TelegramEnviosView(APIView):
    """GET: em revisão ou aprovados à espera, e os 30 últimos. POST (multipart): `tipo`, `titulo`, `legenda`, `imagens`, `destinos` (ids; ausente = todos) e `como_arquivo`."""

    def get(self, request):
        abertos = list(DifusaoTelegram.objects.filter(estado__in=[Estado.REVISAO, Estado.APROVADO])[:50])
        ultimos = DifusaoTelegram.objects.exclude(estado__in=[Estado.REVISAO, Estado.APROVADO])[:30]
        return Response({"abertos": [serializa(d, request) for d in abertos], "ultimos": [serializa(d, request) for d in ultimos]})

    def post(self, request):
        d = request.data
        tipo = str(d.get("tipo") or "")
        if tipo not in difusao.TIPOS or tipo == "informativo":  # o informativo tem a própria ação, que registra o envio
            return _erro("Tipo de mensagem inválido.")
        if tipo == "ressaca":  # só texto, montado pelo robô (core/alertas_ressaca.py)
            return _erro("O alerta de ressaca é montado pelo robô e chega para revisão sozinho.")
        if not pm.pode(request, difusao.TIPOS[tipo].area):
            return _erro("O seu tipo de acesso não permite enviar esta mensagem.", 403)
        if not difusao.ligado():
            return _erro(SEM_ROBO, 503)
        alvos = difusao.destinos(tipo, difusao.primeira_etapa(tipo), ler_ids(d.get("destinos")))
        if not alvos:
            return _erro("Escolha pelo menos um grupo.")
        so_texto = difusao.TIPOS[tipo].so_texto
        fotos = [] if so_texto else ler_imagens(request.FILES.getlist("imagens"), difusao.TIPOS[tipo].maximo)
        if isinstance(fotos, str):
            return _erro(fotos)
        legenda = str(d.get("legenda") or "").replace("\r\n", "\n").strip()
        if so_texto and not legenda:
            return _erro("O texto está vazio.")
        if telegram.tamanho(legenda) > (MAX_SO_TEXTO if so_texto else telegram.LIMITE_CARACTERES - 50):
            return _erro("O texto passa do limite. Encurte e tente de novo." if so_texto else "O texto passa do limite do Telegram (4.096 caracteres). Encurte e tente de novo.")
        if difusao.repetida(tipo, fotos, legenda):
            return _erro("Esta mensagem acabou de ser enviada ao Telegram. Espere um minuto para reenviar.", 409)
        try:
            nova = difusao.criar(tipo, str(d.get("titulo") or difusao.TIPOS[tipo].rotulo).strip(), legenda, fotos, _usuario(request), alvos, como_arquivo=d.get("como_arquivo") == "true")
        except telegram.FalhaTelegram as exc:
            return _erro(str(exc), 502)
        return Response(serializa(nova, request), status=201)


class TelegramEnvioAcaoView(APIView):
    """POST `<id>/<acao>/`: `aprovar`, `descartar`, `divulgar` (só aprovado; `destinos` opcional) e `repetir` (só os destinos que falharam)."""

    def post(self, request, pk, acao):
        usuario = _usuario(request)
        with transaction.atomic():  # a linha travada impede divulgar duas vezes com dois cliques
            d = DifusaoTelegram.objects.select_for_update().filter(pk=pk).first()
            if not d or d.tipo not in difusao.TIPOS:
                return _erro("Envio não encontrado.", 404)
            if acao in ("aprovar", "descartar"):
                if not _pode_aprovar(request):
                    return _erro("O seu tipo de acesso não permite aprovar.", 403)
                if d.estado not in ((Estado.REVISAO,) if acao == "aprovar" else (Estado.REVISAO, Estado.APROVADO)):
                    return _erro("Este envio não está mais em revisão. Atualize a página.", 409)
                if acao == "aprovar":
                    d.estado, d.aprovado_por, d.aprovado_em = Estado.APROVADO, usuario, timezone.now()
                else:
                    d.estado = Estado.DESCARTADO
                d.save()
                return Response(serializa(d, request))
            if acao not in ("divulgar", "repetir"):
                return _erro("Ação inválida.", 404)
            if not pm.pode(request, difusao.TIPOS[d.tipo].area):
                return _erro("O seu tipo de acesso não permite enviar esta mensagem.", 403)
            if not difusao.ligado():
                return _erro(SEM_ROBO, 503)
            if acao == "divulgar":
                if d.estado != Estado.APROVADO:
                    return _erro("Só dá para divulgar depois de marcar como aprovado pela direção, e uma vez só.", 409)
                grupos = [(difusao.DIVULGACAO, difusao.destinos(d.tipo, difusao.DIVULGACAO, ler_ids(request.data.get("destinos"))))]
            else:
                if d.estado == Estado.DESCARTADO:
                    return _erro("Este envio foi descartado.", 409)
                falhas = [(e["etapa"], e["destino"]) for e in d.entregas if not e["ok"]]
                grupos = [(etapa, list(DestinoTelegram.objects.filter(ativo=True, id__in=[i for x, i in falhas if x == etapa]))) for etapa in difusao.ETAPAS]
            if not any(alvos for _, alvos in grupos):
                return _erro("Nenhum grupo para enviar.")
            for etapa, alvos in grupos:
                difusao.entregar(d, etapa, alvos, usuario)
            if acao == "divulgar" and any(e["ok"] for e in d.entregas if e["etapa"] == difusao.DIVULGACAO):
                d.estado = Estado.DIVULGADO
            d.save()
        return Response(serializa(d, request))


class TelegramEnvioImagemView(APIView):
    """GET: a imagem enviada, buscada no Telegram (o servidor não guarda cópia)."""

    def get(self, request, pk, n):
        d = DifusaoTelegram.objects.filter(pk=pk).first()
        if not d or n >= len(d.imagens):
            return _erro("Imagem não encontrada.", 404)
        try:
            r = HttpResponse(telegram.baixar(d.imagens[n]), content_type="image/jpeg")
        except telegram.FalhaTelegram as exc:
            return _erro(str(exc), 502)
        r["Cache-Control"] = "private, max-age=86400"
        return r


# ---------------------------------------------------------------- só administrador (api/permissoes.py)
def _tela() -> dict:
    return {
        "configurado": difusao.ligado(),
        "destinos": [{"id": d.id, "nome": d.nome, "chat_id": d.chat_id, "ativo": d.ativo} for d in DestinoTelegram.objects.all()],
        "rotas": difusao.rotas(),
        "tipos": [{"tipo": k, "rotulo": t.rotulo, "exige_revisao": t.revisao} for k, t in difusao.TIPOS.items()],
    }


class TelegramDestinosView(APIView):
    """GET: grupos e rotas. POST {nome, chat_id}: cadastra. PUT {tipo, etapa, destino, ligado}: marca ou desmarca o que vai para onde."""

    def get(self, request):
        return Response(_tela())

    def post(self, request):
        nome, chat = (str(request.data.get(c) or "").strip() for c in ("nome", "chat_id"))
        if not nome or not (chat.lstrip("-").isdigit() or chat.startswith("@")) or len(chat) > 60:
            return _erro("Informe o nome e o número do grupo (ou o @nome do canal).")
        _, novo = DestinoTelegram.objects.get_or_create(chat_id=chat, defaults={"nome": nome[:120], "criado_por": _usuario(request)})
        return Response(_tela(), status=201) if novo else _erro("Este grupo já está cadastrado.", 409)

    def put(self, request):
        d = request.data
        tipo, etapa = str(d.get("tipo")), str(d.get("etapa"))
        if tipo not in difusao.TIPOS or etapa not in difusao.ETAPAS or (etapa == difusao.REVISAO and not difusao.TIPOS[tipo].revisao):
            return _erro("Tipo de mensagem ou etapa inválida.")
        destino = DestinoTelegram.objects.filter(pk=d.get("destino") if isinstance(d.get("destino"), int) else 0).first()
        if not destino:
            return _erro("Grupo não encontrado.", 404)
        chave = {"tipo": tipo, "etapa": etapa, "destino": destino}
        if d.get("ligado") is True:
            RotaTelegram.objects.get_or_create(**chave)
        else:
            RotaTelegram.objects.filter(**chave).delete()
        return Response(_tela())


class TelegramDestinoView(APIView):
    """GET: confere se o robô pode publicar no grupo (não manda nada). PATCH {nome, ativo}. DELETE: tira o grupo e as marcações dele."""

    def _obter(self, pk):
        return DestinoTelegram.objects.filter(pk=pk).first()

    def get(self, request, pk):
        d = self._obter(pk)
        if not d:
            return _erro("Grupo não encontrado.", 404)
        if not difusao.ligado():
            return _erro(SEM_ROBO, 503)
        try:
            ok, texto = difusao.conferir(d)
        except telegram.FalhaTelegram as exc:
            ok, texto = False, str(exc).replace("a mensagem", "a consulta").replace(" Nada foi enviado.", "")
        return Response({"ok": ok, "texto": texto})

    def patch(self, request, pk):
        d = self._obter(pk)
        if not d:
            return _erro("Grupo não encontrado.", 404)
        if "nome" in request.data:
            d.nome = str(request.data["nome"] or "").strip()[:120] or d.nome
        if isinstance(request.data.get("ativo"), bool):
            d.ativo = request.data["ativo"]
        d.save()
        return Response(_tela())

    def delete(self, request, pk):
        DestinoTelegram.objects.filter(pk=pk).delete()
        return Response(_tela())


class TelegramEncontrarView(APIView):
    """GET: grupos e canais em que o robô foi visto nas últimas 24 h e que ainda não estão cadastrados."""

    def get(self, request):
        if not difusao.ligado():
            return _erro(SEM_ROBO, 503)
        try:
            return Response(difusao.encontrar())
        except telegram.FalhaTelegram as exc:
            return _erro(str(exc).replace("a mensagem", "a consulta").replace(" Nada foi enviado.", ""), 502)
