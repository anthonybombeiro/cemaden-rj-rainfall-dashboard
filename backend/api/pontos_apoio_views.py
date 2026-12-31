"""Pontos de apoio, sirenes e respostas do protocolo por município (aba Geologia). Dados carregados por `importar_pontos_apoio`; nada disso fica no repositório."""

from __future__ import annotations

from django.db import transaction
from django.db.models import Count, Q
from rest_framework.response import Response

from api.contatos_views import _SemCache
from api.meteorologia_views import _local, _usuario
from core import contatos as ct
from core import pontos_apoio as pa
from core.models import PontoApoio, ProtocoloMunicipio, SireneProtocolo


def _erro(texto: str, status: int = 400) -> Response:
    return Response({"detail": texto}, status=status)


def _ponto(p: PontoApoio) -> dict:
    campos = ("id", "municipio", "nome", "endereco", "lat", "lon", "capacidade", "capacidade_nota", "conferir", "observacao", "fonte", "ativo", "versao", "atualizado_por")
    return {**{c: getattr(p, c) for c in campos}, "atualizado_em": _local(p.atualizado_em), "sirenes": [{"id": s.id, "nome": s.nome} for s in p.sirenes.all()]}


def _sirene(s: SireneProtocolo) -> dict:
    campos = ("id", "municipio", "nome", "comunidades", "moradores", "moradores_nota", "rota_sinalizada", "conferir", "fonte", "ativa", "versao", "atualizado_por")
    return {**{c: getattr(s, c) for c in campos}, "atualizado_em": _local(s.atualizado_em), "pontos": [{"id": p.id, "nome": p.nome} for p in s.pontos.all() if p.ativo]}


class PontosApoioView(_SemCache):
    """`GET /api/pontos-apoio/`: pontos, sirenes e resumo por município (sem o nome do responsável). `POST`: ponto novo."""

    def get(self, request):
        pontos = [_ponto(p) for p in PontoApoio.objects.filter(ativo=True).prefetch_related("sirenes")]
        sirenes = [_sirene(s) for s in SireneProtocolo.objects.filter(ativa=True).prefetch_related("pontos")]
        nomes = sorted({x["municipio"] for x in (*pontos, *sirenes)} | set(ProtocoloMunicipio.objects.values_list("municipio", flat=True)))
        return Response({"municipios": nomes, "pontos": pontos, "sirenes": sirenes, "responsaveis_disponiveis": ct.disponivel()})

    def post(self, request):
        p = PontoApoio(fonte="Incluído no painel")
        try:
            with transaction.atomic():
                pa.gravar_ponto(p, request.data if isinstance(request.data, dict) else {}, _usuario(request))
        except ValueError as e:
            return _erro(str(e))
        return Response(_detalhe(p), status=201)


def _detalhe(p: PontoApoio) -> dict:
    corpo = {**_ponto(p), "historico": p.historico, "responsavel": "", "responsavel_erro": ""}
    try:
        corpo["responsavel"] = ct.decifrar(p.dados).get("responsavel", "")
    except ct.ContatosIndisponiveis as e:
        corpo["responsavel_erro"] = str(e)
    return corpo


class _Registro(_SemCache):
    modelo = None

    def mudar(self, request, pk: int, gravar, corpo):
        dados = request.data if isinstance(request.data, dict) else {}
        with transaction.atomic():
            o = self.modelo.objects.select_for_update().filter(pk=pk).first()
            if not o:
                return _erro("Registro não encontrado.", 404)
            if dados.get("versao") != o.versao:
                return _erro("Outra pessoa alterou este registro. Abra de novo para ver como ficou.", 409)
            try:
                gravar(o, dados, _usuario(request))
            except ValueError as e:
                transaction.set_rollback(True)
                return _erro(str(e))
        return Response(corpo(o))


class PontoApoioView(_Registro):
    """`GET`, `PATCH` {versao, …} e `DELETE /api/pontos-apoio/<id>/`. DELETE tira da lista e guarda o registro."""

    modelo = PontoApoio

    def get(self, request, pk):
        p = PontoApoio.objects.filter(pk=pk).first()
        return Response(_detalhe(p)) if p else _erro("Registro não encontrado.", 404)

    def patch(self, request, pk):
        return self.mudar(request, pk, pa.gravar_ponto, _detalhe)

    def delete(self, request, pk):
        p = PontoApoio.objects.filter(pk=pk, ativo=True).first()
        if not p:
            return _erro("Registro não encontrado.", 404)
        p.ativo, p.versao, p.atualizado_por = False, p.versao + 1, _usuario(request)
        pa.anotar(p, "Retirado", [], p.atualizado_por)
        p.save()
        return Response(status=204)


class SirenesProtocoloView(_SemCache):
    """`POST /api/sirenes-protocolo/`: sirene nova no protocolo."""

    def post(self, request):
        s = SireneProtocolo(fonte="Incluída no painel")
        try:
            with transaction.atomic():
                pa.gravar_sirene(s, request.data if isinstance(request.data, dict) else {}, _usuario(request))
        except ValueError as e:
            return _erro(str(e))
        return Response(_sirene(s), status=201)


class SireneProtocoloView(_Registro):
    """`PATCH` e `DELETE /api/sirenes-protocolo/<id>/`."""

    modelo = SireneProtocolo

    def patch(self, request, pk):
        return self.mudar(request, pk, pa.gravar_sirene, _sirene)

    def delete(self, request, pk):
        s = SireneProtocolo.objects.filter(pk=pk, ativa=True).first()
        if not s:
            return _erro("Registro não encontrado.", 404)
        s.ativa, s.versao, s.atualizado_por = False, s.versao + 1, _usuario(request)
        pa.anotar(s, "Retirada", [], s.atualizado_por)
        s.save()
        return Response(status=204)


def _protocolo(p: ProtocoloMunicipio) -> dict:
    return {"id": p.id, "municipio": p.municipio, "respostas": p.respostas, "observacao": p.observacao, "fonte": p.fonte, "versao": p.versao, "atualizado_por": p.atualizado_por, "atualizado_em": _local(p.atualizado_em)}


class ProtocolosView(_SemCache):
    """`GET /api/protocolo-sirenes/`: respostas dos municípios no anexo do protocolo e a contagem de sirenes e pontos."""

    def get(self, request):
        contagem = {}
        for m, n, com in SireneProtocolo.objects.filter(ativa=True).values_list("municipio").annotate(n=Count("id", distinct=True), com=Count("id", distinct=True, filter=Q(pontos__ativo=True))):
            contagem[m] = {"sirenes": n, "com_ponto": com}
        return Response({"municipios": [{**_protocolo(p), **contagem.get(p.municipio, {"sirenes": 0, "com_ponto": 0})} for p in ProtocoloMunicipio.objects.all()]})


class ProtocoloMunicipioView(_Registro):
    """`PATCH /api/protocolo-sirenes/<id>/` {versao, respostas, observacao}."""

    modelo = ProtocoloMunicipio

    def patch(self, request, pk):
        return self.mudar(request, pk, pa.gravar_protocolo, _protocolo)
