"""Nota Hidrológica (22/12/2026): rascunho sugerido a partir do Monitoramento dos rios e registro das notas emitidas (nº/AAAA e atualizações).

Modelo da equipe (dez/2026):
    *_SEDEC-RJ_*
    *_CEMADEN-RJ_*

    _Nota Hidrológica - 05/12/2026 - 19h45_

    - REDECs Sul I, Serrana I…: permanecem em risco hidrológico ALTO os municípios banhados pelo Rio Paraíba do Sul…
    - REDEC Baixada Fluminense: elevação do nível do Rio Capivari em Duque de Caxias…

    O monitoramento permanece contínuo, com atenção às condições de precipitação e à evolução hidrológica da bacia.

O rascunho só traz os FATOS do painel (rios em atenção ou acima, onde e com que tendência); a análise (risco, causa, ressalvas) é do plantão."""

from __future__ import annotations

from collections import Counter, defaultdict

from django.db import IntegrityError, transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from core import nowcasting_hidrologia as nh
from core import rios_monitoramento as rm
from core.models import NotaHidrologica

FECHAMENTO = "O monitoramento permanece contínuo, com atenção às condições de precipitação e à evolução hidrológica da bacia."
ROMANOS = {"i", "ii", "iii", "iv", "v"}
CLASSE_TXT = {"atencao": "em cota de Atenção", "alerta": "em cota de Alerta", "transbordo": "acima da cota de Transbordo", "extrema": "em cota Extrema"}
TENDENCIA_RIO = {"subindo": "em elevação", "descendo": "em recessão", "estavel": "estável"}


def _regiao_bonita(regiao: str) -> str:
    """"SUL I" → "Sul I"; "BAIXADA FLUMINENSE" → "Baixada Fluminense"."""
    return " ".join(p.upper() if p.lower() in ROMANOS else p.capitalize() for p in (regiao or "").lower().split())


def _lista(nomes: list[str]) -> str:
    return nomes[0] if len(nomes) == 1 else ", ".join(nomes[:-1]) + " e " + nomes[-1]


def _usuario(request) -> str:
    u = getattr(request, "user", None)
    return (u.get_username() if u and u.is_authenticated else "")[:150]


def cabecalho(numero: int, ano: int, atualizacao: int, quando, negrito: bool = True) -> str:
    loc = timezone.localtime(quando)
    titulo = f"Nota Hidrológica nº {numero:02d}/{ano}" + (f" – Atualização {atualizacao:02d}" if atualizacao else "") + f" - {loc:%d/%m/%Y} - {loc:%H}h{loc:%M}"
    if negrito:
        return f"*_SEDEC-RJ_*\n*_CEMADEN-RJ_*\n\n_{titulo}_"
    return f"SEDEC-RJ\nCEMADEN-RJ\n\n{titulo}"


def topicos(dados: dict, agora) -> list[str]:
    """Um tópico por REDEC (e "MG" a montante) com os rios em atenção ou acima, os municípios e a tendência predominante."""
    por_local: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    ordem_local: dict[str, int] = {}
    for e in dados["estacoes"]:
        c = e["atual_classe"] or ""
        if nh.RANK.get(c, -1) < nh.RANK["atencao"] or not nh._recente(e, agora):
            continue
        uf = e.get("uf") or "RJ"
        regiao = _regiao_bonita(e["regiao"]) if e["regiao"] else ""
        local = f"{uf} (a montante da REDEC {regiao})" if uf != "RJ" and regiao else uf if uf != "RJ" else f"REDEC {regiao}" if regiao else "Sem REDEC"
        ordem_local.setdefault(local, (e["redec"] or 99) * 2 + (1 if uf != "RJ" else 0))
        rio = e["rio"] if e["rio"] and e["rio"] != rm.SEM_RIO else e["name"]
        por_local[local][rio].append(e)
    linhas = []
    for local in sorted(por_local, key=lambda k: ordem_local[k]):
        trechos = []
        rios = por_local[local]
        for rio in sorted(rios, key=lambda r: -max(nh.RANK[x["atual_classe"]] for x in rios[r])):
            ests = rios[rio]
            pior = max((x["atual_classe"] for x in ests), key=lambda c: nh.RANK[c])
            muns = sorted({x["municipality"] for x in ests})
            tend = Counter(x["tendencia"] for x in ests if x["tendencia"]).most_common(1)
            t = f", {TENDENCIA_RIO[tend[0][0]]}" if tend else ""
            trechos.append(f"{rio} {CLASSE_TXT[pior]} em {_lista(muns)}{t}")
        linhas.append(f"- {local}: " + "; ".join(trechos) + ".")
    return linhas


def rascunho(numero: int, ano: int, atualizacao: int, negrito: bool = True, agora=None) -> str:
    agora = agora or timezone.now()
    dados = rm.montar(12, agora)
    corpo = topicos(dados, agora) or ["- Nenhum rio monitorado em cota de atenção ou acima neste momento."]
    return "\n\n".join([cabecalho(numero, ano, atualizacao, agora, negrito), "\n\n".join(corpo), FECHAMENTO])


def _dict(n: NotaHidrologica) -> dict:
    return {
        "id": n.id,
        "numero": n.numero,
        "ano": n.ano,
        "atualizacao": n.atualizacao,
        "emitida_em": n.emitida_em.isoformat(),
        "texto": n.texto,
        "criado_por": n.criado_por,
    }


def _proximo_numero(ano: int) -> int:
    return (NotaHidrologica.objects.filter(ano=ano).aggregate(m=Max("numero"))["m"] or 0) + 1


class NotasHidrologicasView(APIView):
    """`GET /api/notas-hidrologicas/?ano=` lista; `POST {texto, atualiza: <id da nota>|null}` registra (número reservado na hora)."""

    def get(self, request):
        qs = NotaHidrologica.objects.all()
        if request.query_params.get("ano"):
            qs = qs.filter(ano=int(request.query_params["ano"]))
        return Response({"notas": [_dict(n) for n in qs[:200]]})

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        texto = str(dados.get("texto") or "").strip()
        if not texto:
            return Response({"detail": "O texto da nota está vazio."}, status=400)
        base = None
        if dados.get("atualiza"):
            base = NotaHidrologica.objects.filter(pk=dados["atualiza"]).first()
            if not base:
                return Response({"detail": "Nota a atualizar não encontrada."}, status=404)
        agora = timezone.now()
        for _ in range(5):
            try:
                with transaction.atomic():
                    if base:
                        ult = NotaHidrologica.objects.filter(ano=base.ano, numero=base.numero).aggregate(m=Max("atualizacao"))["m"] or 0
                        n = NotaHidrologica(numero=base.numero, ano=base.ano, atualizacao=ult + 1, emitida_em=agora, texto=texto, criado_por=_usuario(request))
                    else:
                        ano = timezone.localdate().year
                        n = NotaHidrologica(numero=_proximo_numero(ano), ano=ano, atualizacao=0, emitida_em=agora, texto=texto, criado_por=_usuario(request))
                    n.save()
                return Response(_dict(n), status=201)
            except IntegrityError:
                continue
        return Response({"detail": "Não foi possível reservar o número; tente de novo."}, status=409)


class NotaHidrologicaRascunhoView(APIView):
    """`GET /api/notas-hidrologicas/rascunho/?atualiza=<id>&negrito=0` → texto sugerido com o próximo número (ou a próxima atualização)."""

    def get(self, request):
        q = request.query_params
        negrito = q.get("negrito", "1") not in ("0", "false")
        if q.get("atualiza"):
            base = NotaHidrologica.objects.filter(pk=q["atualiza"]).first()
            if not base:
                return Response({"detail": "Nota a atualizar não encontrada."}, status=404)
            numero, ano = base.numero, base.ano
            atualizacao = (NotaHidrologica.objects.filter(ano=ano, numero=numero).aggregate(m=Max("atualizacao"))["m"] or 0) + 1
        else:
            ano = timezone.localdate().year
            numero, atualizacao = _proximo_numero(ano), 0
        return Response({"numero": numero, "ano": ano, "atualizacao": atualizacao, "texto": rascunho(numero, ano, atualizacao, negrito)})
