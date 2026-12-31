"""Boletim extraordinário: lista do dia, criação, correções e ações. Regras em `core/boletim.py`."""

from __future__ import annotations

import datetime as dt

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from core import boletim, briefing
from core.models import BoletimExtraordinario as Boletim


def _erro(texto: str, status: int = 400) -> Response:
    return Response({"detail": texto}, status=status)


def _resumo(b: Boletim) -> dict:
    return {"id": b.id, "numero": b.numero, "ano": b.ano, "data": b.data.isoformat(), "referencia": _local(b.referencia), "enviado_em": _local(b.enviado_em), "importado": bool(b.texto_original)}


def _corpo(b: Boletim) -> dict:
    iguais = Boletim.objects.filter(ano=b.ano, numero=b.numero).exclude(pk=b.pk).order_by("-referencia") if b.numero else Boletim.objects.none()
    outro = iguais.first()
    return {
        **_resumo(b), "texto_original": b.texto_original, "enviado_por": b.enviado_por, "atualizado_por": b.atualizado_por, "atualizado_em": _local(b.atualizado_em),
        "repetido_em": outro.data.isoformat() if outro else None, **({} if b.texto_original else boletim.montar(b)),
    }


def _aberto() -> Boletim | None:
    return Boletim.objects.filter(enviado_em=None).first()


class BoletinsView(APIView):
    """`GET /api/boletins/?data=AAAA-MM-DD` (padrão: hoje): os boletins do dia, o rascunho em aberto e o próximo número. `POST`: abre um rascunho com o
    número seguinte e a hora de agora; se já houver rascunho, devolve o que existe (não gasta outro número)."""

    def get(self, request):
        try:
            data = dt.date.fromisoformat(request.query_params["data"]) if request.query_params.get("data") else timezone.localdate()
        except ValueError:
            return _erro("data deve ser AAAA-MM-DD")
        aberto = _aberto()
        return Response({
            "data": data.isoformat(), "boletins": [_resumo(b) for b in Boletim.objects.filter(data=data).order_by("referencia", "id")],
            "aberto": aberto and _resumo(aberto), "ano": timezone.localdate().year, "proximo": boletim.proximo_numero(timezone.localdate().year),
        })

    def post(self, request):
        with transaction.atomic():
            list(Boletim.objects.select_for_update().order_by("-id").values_list("id", flat=True)[:1])  # dois cliques ao mesmo tempo: o segundo espera
            b = _aberto()
            novo = b is None
            if novo:
                b = Boletim(ano=0, criado_por=_usuario(request), atualizado_por=_usuario(request))
                boletim.definir_hora(b, timezone.now())
                b.save()
        return Response(_corpo(b), status=201 if novo else 200)


class _Rascunho(APIView):
    """Trava o boletim e só deixa mudar rascunho."""

    def alterar(self, request, pk: int, mudar, em_rascunho: bool = True):
        with transaction.atomic():
            b = Boletim.objects.select_for_update().filter(pk=pk).first()
            if not b:
                return _erro("Boletim não encontrado.", 404)
            if b.texto_original:
                return _erro("Este boletim veio do Telegram e fica como saiu: não pode ser alterado no painel.")
            if em_rascunho and b.enviado_em:
                return _erro("Este boletim já foi marcado como enviado. Desfaça o envio para corrigir.", 409)
            try:
                mudar(b)
            except ValueError as e:
                return _erro(str(e))
            if b.pk:
                b.atualizado_por = _usuario(request)
                b.save()
        return Response(_corpo(b)) if b.pk else Response(status=204)


class BoletimView(_Rascunho):
    """`GET`, `PATCH` e `DELETE /api/boletins/<id>/`. PATCH aceita `numero` (só para corrigir), `chuva_modo` (24h | 1h), `chuva_fim` (hora em que a janela da
    chuva termina; vazio = a do boletim) e `textos` {campo: texto, ou null para voltar ao do painel}. DELETE descarta o rascunho."""

    def get(self, request, pk):
        b = Boletim.objects.filter(pk=pk).first()
        return Response(_corpo(b)) if b else _erro("Boletim não encontrado.", 404)

    def patch(self, request, pk):
        dados = request.data if isinstance(request.data, dict) else {}

        def mudar(b: Boletim) -> None:
            if "numero" in dados:
                n = briefing.limpar_numero(dados["numero"])
                if not n:
                    raise ValueError("O número não pode ficar vazio.")
                if n != b.numero and Boletim.objects.filter(ano=b.ano, numero=n).exclude(pk=b.pk).exists():
                    raise ValueError(f"O número {n}/{b.ano} já foi usado em outro boletim.")
                b.numero = n
            antes = (b.chuva_modo, boletim.janela_chuva(b))
            if "chuva_modo" in dados:
                if dados["chuva_modo"] not in boletim.MODOS_CHUVA:
                    raise ValueError('chuva_modo deve ser "24h" ou "1h".')
                b.chuva_modo = dados["chuva_modo"]
            if "chuva_fim" in dados:
                b.chuva_fim = self._fim(dados["chuva_fim"], b)
            if (b.chuva_modo, boletim.janela_chuva(b)) != antes:
                b.chuva_validada = None
            if isinstance(dados.get("textos"), dict):
                for campo, texto in dados["textos"].items():
                    if campo not in boletim.campos_de_texto():
                        raise ValueError("Seção desconhecida.")
                    b.textos = {k: v for k, v in b.textos.items() if k != campo}
                    if texto is not None:
                        b.textos[campo] = str(texto).strip()[: boletim.MAX_TEXTO]

        return self.alterar(request, pk, mudar)

    def _fim(self, valor, b: Boletim) -> dt.datetime | None:
        if not valor:
            return None
        try:
            fim = parse_datetime(str(valor).replace(" ", "T"))
        except ValueError:
            fim = None
        if fim is None:
            raise ValueError("Hora da chuva inválida.")
        fim = timezone.make_aware(fim) if timezone.is_naive(fim) else fim
        if not b.referencia - dt.timedelta(hours=24) <= fim <= b.referencia:
            raise ValueError("A chuva precisa terminar nas 24 horas antes do boletim, até a hora dele.")
        return fim

    def delete(self, request, pk):
        return self.alterar(request, pk, lambda b: b.delete())


class BoletimAcaoView(_Rascunho):
    """`POST /api/boletins/<id>/<acao>/`: `atualizar` (data e hora de agora), `tirar` e `devolver` {station_id} (só deste boletim; não suspende a estação),
    `validar` (os acumulados como estão), `enviar` (guarda como saiu) e `desfazer`."""

    ACOES = ("atualizar", "tirar", "devolver", "validar", "enviar", "desfazer")

    def post(self, request, pk, acao):
        if acao not in self.ACOES:
            return _erro("Ação inválida.", 404)
        dados = request.data if isinstance(request.data, dict) else {}
        return self.alterar(request, pk, lambda b: getattr(self, f"_{acao}")(b, dados, _usuario(request)), em_rascunho=acao != "desfazer")

    def _atualizar(self, b, dados, usuario):
        boletim.definir_hora(b, timezone.now())
        b.chuva_fim, b.chuva_validada = None, None

    def _estacao(self, dados) -> int:
        try:
            return int(dados.get("station_id"))
        except (TypeError, ValueError):
            raise ValueError("Informe a estação.")

    def _tirar(self, b, dados, usuario):
        sid = self._estacao(dados)
        e = boletim.valor_da_estacao(b, sid)
        if not e:
            raise ValueError("Estação não encontrada.")
        if all(x["station_id"] != sid for x in b.fora):
            b.fora = [*b.fora, {"station_id": sid, **e, "modo": b.chuva_modo, "por": usuario, "em": _local(timezone.now())}]
            b.chuva_validada = None

    def _devolver(self, b, dados, usuario):
        sid = self._estacao(dados)
        b.fora = [x for x in b.fora if x["station_id"] != sid]
        b.chuva_validada = None

    def _validar(self, b, dados, usuario):
        b.chuva_validada = {"faixas": boletim.chuva(b)[0], "por": usuario, "em": _local(timezone.now())}

    def _enviar(self, b, dados, usuario):
        b.conteudo = boletim.montar(b)
        b.enviado_em, b.enviado_por = timezone.now(), usuario

    def _desfazer(self, b, dados, usuario):
        if Boletim.objects.filter(enviado_em=None).exists():
            raise ValueError("Há outro boletim em rascunho. Termine ou descarte antes de reabrir este.")
        b.conteudo, b.enviado_em, b.enviado_por = None, None, ""
