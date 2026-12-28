"""Contatos das Defesas Civis: lista (sem dado pessoal), ficha decifrada um município por vez, edição e conferência trimestral.

Leitura: qualquer pessoa com login. Gravação: área "contatos" (api/permissoes.py). Nenhuma resposta pode ficar em cache."""
from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from core import contatos as ct
from core.models import ContatoLog, ContatoMunicipio, ContatoRedec
from core.niveis_monitoramento import municipios_redec

CAMPOS_AUTONOMIA = {"autonomo_sms": "autonomia no SMS", "autonomo_dca": "autonomia no Cell Broadcast"}


def _cabecalho(o) -> dict:
    return {"conferido_em": o.conferido_em, "conferido_por": o.conferido_por, "versao": o.versao, "tem_dados": bool(o.dados)}


def _municipio(o) -> dict:
    return {"id": o.id, "municipio": o.municipio, "redec": municipios_redec()[o.municipio]["redec"], "autonomo_sms": o.autonomo_sms, "autonomo_dca": o.autonomo_dca, **_cabecalho(o)}


class _SemCache(APIView):
    def finalize_response(self, request, response, *args, **kwargs):
        r = super().finalize_response(request, response, *args, **kwargs)
        r["Cache-Control"] = "no-store, private"
        return r

    def handle_exception(self, exc):
        if isinstance(exc, ct.ContatosIndisponiveis):
            exc_resposta = Response({"erros": [str(exc)]}, status=503)
            exc_resposta.exception = True
            return exc_resposta
        return super().handle_exception(exc)


class ContatosView(_SemCache):
    """GET /api/contatos/ — municípios e REDECs com a autonomia e a data da última conferência. Não traz nome, telefone nem e-mail."""

    def get(self, request):
        nomes = {d["redec"]: d["regiao"] for d in municipios_redec().values()}
        redecs = {r.redec: r for r in ContatoRedec.objects.all()}
        return Response(
            {
                "prazo_dias": ct.PRAZO_DIAS,
                "disponivel": ct.disponivel(),
                "redecs": [{"redec": i, "nome": nomes[i], "sede": sede, **_cabecalho(redecs.get(i) or ContatoRedec(redec=i))} for i, sede in ct.SEDES.items()],
                "municipios": [_municipio(o) for o in ContatoMunicipio.objects.all() if o.municipio in municipios_redec()],
            }
        )


class ContatosLogView(_SemCache):
    """GET /api/contatos/registro/ — últimas 100 alterações (quem, quando, quais campos)."""

    def get(self, request):
        return Response(list(ContatoLog.objects.values("id", "alvo", "acao", "campos", "autor", "criado_em")[:100]))


class _Ficha(_SemCache):
    """GET a ficha decifrada; PATCH {versao, contato, …} grava e já conta como conferência; POST {versao} só confirma que está tudo certo."""

    def _obter(self, pk: int, travar: bool = False):
        raise NotImplementedError

    def _dados(self, o) -> dict:
        raise NotImplementedError

    def _aplicar(self, o, b: dict) -> tuple[list[str], list[str]]:
        """Devolve (campos mudados, erros)."""
        raise NotImplementedError

    def get(self, request, pk: int):
        o = self._obter(pk)
        return Response({**self._dados(o), "contato": ct.decifrar(o.dados)} if o else {"erros": ["Contato não encontrado."]}, status=200 if o else 404)

    def _gravar(self, request, pk: int, acao: str):
        with transaction.atomic():
            o = self._obter(pk, travar=True)
            if o is None:
                return Response({"erros": ["Contato não encontrado."]}, status=404)
            if request.data.get("versao") != o.versao:
                return Response({"erros": ["Outra pessoa alterou este contato depois que você abriu a tela. Abra de novo para ver a versão atual."]}, status=409)
            mudou: list[str] = []
            if acao == "Editar":
                mudou, erros = self._aplicar(o, request.data)
                if erros:
                    return Response({"erros": erros}, status=400)
            elif not o.dados:
                return Response({"erros": ["Não há contato gravado para conferir."]}, status=400)
            o.conferido_em, o.conferido_por = timezone.now(), request.user.get_full_name().strip() or request.user.get_username()
            o.versao += 1
            o.save()
            ContatoLog.objects.create(alvo=str(o), acao=acao if mudou or acao != "Editar" else "Conferir", campos=", ".join(mudou)[:300], autor=request.user.get_username())
        return Response({**self._dados(o), "contato": ct.decifrar(o.dados)})

    def patch(self, request, pk: int):
        return self._gravar(request, pk, "Editar")

    def post(self, request, pk: int):
        return self._gravar(request, pk, "Conferir")


class ContatoMunicipioView(_Ficha):
    """/api/contatos/municipios/<id>/ — PATCH aceita também autonomo_sms e autonomo_dca."""

    def _obter(self, pk, travar=False):
        qs = ContatoMunicipio.objects.select_for_update() if travar else ContatoMunicipio.objects
        return qs.filter(pk=pk).first()

    def _dados(self, o):
        return _municipio(o)

    def _aplicar(self, o, b):
        limpo, erros = ct.limpar_municipio(b.get("contato"))
        for campo in CAMPOS_AUTONOMIA:
            if not isinstance(b.get(campo), bool):
                erros.append("Informe se o município é autônomo.")
        if erros:
            return [], erros
        mudou = ct.campos_mudados(ct.decifrar(o.dados), limpo)
        for campo, rotulo in CAMPOS_AUTONOMIA.items():
            if getattr(o, campo) != b[campo]:
                setattr(o, campo, b[campo])
                mudou.append(f"{rotulo}: {'sim' if b[campo] else 'não'}")
        o.dados = ct.cifrar(limpo)
        return mudou, []


class ContatoRedecView(_Ficha):
    """/api/contatos/redecs/<número>/ — coordenador da REDEC."""

    def _obter(self, pk, travar=False):
        if pk not in ct.SEDES:
            return None
        if travar:
            ContatoRedec.objects.get_or_create(redec=pk)
            return ContatoRedec.objects.select_for_update().get(redec=pk)
        return ContatoRedec.objects.filter(redec=pk).first() or ContatoRedec(redec=pk)

    def _dados(self, o):
        return {"redec": o.redec, **_cabecalho(o)}

    def _aplicar(self, o, b):
        limpo, erros = ct.limpar_redec(b.get("contato"))
        if erros:
            return [], erros
        mudou = ct.campos_mudados(ct.decifrar(o.dados), limpo)
        o.dados = ct.cifrar(limpo)
        return mudou, []
