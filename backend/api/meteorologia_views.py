"""Produção da Meteorologia (03/11/2026): maiores acumulados em 24 h (base 06 h), calendário de dias com chuva, alertas de limiar,
aviso meteorológico (nº/AAAA), checklist do plantão (07 h → 07 h) e livro de ocorrências.

O painel NÃO envia nada (Telegram, Idap, e-mail, redes): entrega texto e arte prontos e registra o que a equipe fez.
Regras e decisões: docs/meteorologia-producao.md."""

from __future__ import annotations

import datetime as dt
from collections import defaultdict

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import DateTimeField, ExpressionWrapper, F, Max, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from rest_framework.views import APIView

from api.permissoes import pode
from core import briefing
from core import livro
from core import plantao
from core import suspensoes
from core.models import (
    AvisoMeteorologico,
    ConfiguracaoPlantao,
    InformativoEnvio,
    InformativoMeteorologico,
    ItemPlantao,
    OcorrenciaPlantao,
    PendenciaTecnica,
    Previsao,
    Reading,
    RetiradaAcumulado,
    RiskAlert,
    Station,
)
from core.municipios import _chave, canonico_ou_original
from core.sistemas_atuantes import IDS as SISTEMAS_IDS

# Limiares do protocolo (decididos em 03/11/2026): 25 mm em 1 h; 3 ou mais estações com 40 mm em 24 h; umidade abaixo de 30 %.
LIMIAR_CHUVA_1H_MM = 25.0
LIMIAR_ESTACOES_24H_MM = 40.0
LIMIAR_ESTACOES_24H_N = 3
LIMIAR_UMIDADE_PCT = 30.0
CHUVA_BALDE_MAX_MM = 200.0  # leitura individual acima disso é erro de sensor, não chuva
CACHE_LIMIARES_S = 120

# Redes que não vão para arte pública (Weather Underground: uso interno, os termos proíbem redistribuir os dados).
FONTES_FORA_DA_ARTE = {"wunderground", "rio_chuva_bairro"}
ROTULO_FONTE_ARTE = {
    "inmet": "INMET", "ana": "ANA", "inea": "INEA", "alerta_rio": "Alerta Rio", "redemet": "REDEMET",
    "cemaden_mctic": "CEMADEN/MCTIC", "cemaden_nacional": "CEMADEN/MCTIC", "cemaden_rj": "CEMADEN-RJ", "cemaden_rj_sirenes": "CEMADEN-RJ",
    "niteroi": "DC Niterói", "ecowitt_paracambi": "DC Paracambi", "macae_ufrj": "DC Macaé",
}


def _usuario(request) -> str:
    return (request.user.get_full_name() or request.user.get_username()).strip()


def _local(d: dt.datetime | None):
    return timezone.localtime(d).isoformat() if d else None


def nome_regiao(regiao: str) -> str:
    """"SUL II" -> "Sul II"; "COSTA VERDE" -> "Costa Verde" (algarismos romanos ficam em maiúsculas)."""
    return " ".join(p if p in ("I", "II") else p.capitalize() for p in (regiao or "").split())


def rotulo_fonte(slug: str, municipio: str) -> str:
    if slug == "plugfield":
        return f"DC {municipio}"
    return ROTULO_FONTE_ARTE.get(slug, slug)


def _redec_por_municipio() -> dict[str, str]:
    """REDEC de cada município (chave sem acento) a partir dos alertas de risco, como o Resumo 24 h."""
    out = {}
    for mun, redec in RiskAlert.objects.exclude(redec="").exclude(municipio="").values_list("municipio", "redec"):
        out[_chave(mun)] = redec.strip().upper()
    return out


def _estacoes_rj() -> dict[int, dict]:
    """Estações com município de alguma REDEC do RJ (o resto, como as de Minas, fica de fora das contas do estado)."""
    redec_de = _redec_por_municipio()
    out = {}
    for s in Station.objects.values("id", "name", "municipality", "source__slug"):
        municipio = canonico_ou_original(s["municipality"]) or ""
        regiao = redec_de.get(_chave(municipio), "")
        if regiao:
            out[s["id"]] = {"id": s["id"], "estacao": s["name"], "municipio": municipio, "regiao": regiao, "fonte": s["source__slug"]}
    return out


def _chuva_validas(estacoes, **filtros):
    """Leituras de chuva válidas das estações dadas. O filtro por `station_id` é essencial: sem ele o MySQL varre a tabela inteira de leituras (o
    único índice é por estação + tipo + hora) e a consulta passa de 80 s em produção; com ele usa o índice por estação."""
    qs = (
        Reading.objects.filter(station_id__in=list(estacoes), reading_type=Reading.ReadingType.CHUVA_MM, value__gte=0, value__lte=CHUVA_BALDE_MAX_MM, **filtros)
        .exclude(qualidade__qualidade="invalido")
    )
    # 02/12/2026: leituras dentro de uma suspensão manual (dado espúrio) ficam fora dos rankings, do calendário e dos limiares
    return suspensoes.excluir_leituras(qs, "chuva", filtros.get("timestamp__gt") or filtros.get("timestamp__gte"))


# ------------------------------------------------------------------ maiores acumulados (arte)

def _janela_24h(ref_txt: str | None):
    """(início, fim, referência local) da janela de 24 h que termina às 06 h. Sem `ref`, a última 06 h já passada."""
    agora = timezone.now()
    if ref_txt:
        ref = parse_datetime(ref_txt.replace(" ", "T"))
        if ref is None:
            raise ValueError("ref deve ser AAAA-MM-DDTHH:MM (hora local)")
        if timezone.is_naive(ref):
            ref = timezone.make_aware(ref)
    else:
        loc = timezone.localtime(agora)
        ref = loc.replace(hour=6, minute=0, second=0, microsecond=0)
        if ref > loc:
            ref -= dt.timedelta(days=1)
    fim = min(ref, agora)
    return fim - dt.timedelta(hours=24), fim, timezone.localtime(ref)


def _totais_da_janela(estacoes, ini, fim) -> dict[int, float]:
    """Soma da chuva de cada estação na janela, só das redes que podem ir para a arte."""
    return {
        r["station_id"]: r["total"]
        for r in _chuva_validas(estacoes, timestamp__gt=ini, timestamp__lte=fim)
        .exclude(station__source__slug__in=FONTES_FORA_DA_ARTE)
        .values("station_id")
        .annotate(total=Sum("value"))
        if r["station_id"] in estacoes
    }


def _usuario_com_login(request) -> str:
    """Nome e login: dois usuários podem ter o mesmo nome, e o registro precisa dizer qual foi."""
    nome, login = _usuario(request), request.user.get_username()
    return nome if nome == login else f"{nome} ({login})"


def _retirada_dict(r: RetiradaAcumulado) -> dict:
    return {
        "id": r.id, "station_id": r.station_id, "estacao": r.estacao_nome, "municipio": r.municipio, "valor": r.valor_mm, "janela_fim": _local(r.janela_fim),
        "tirado_por": r.tirado_por, "tirado_em": _local(r.tirado_em), "devolvido_por": r.devolvido_por, "devolvido_em": _local(r.devolvido_em),
    }


class RetiradasAcumuladoView(APIView):
    """`GET /api/meteorologia/acumulados/retiradas/?dias=90`: registro de quem tirou e devolveu dados da publicação dos acumulados.
    `POST` {ref, station_id}: tira a estação só da publicação da janela que termina em `ref`. Nada mais no painel muda."""

    def get(self, request):
        try:
            dias = max(1, min(3650, int(request.query_params.get("dias") or 90)))
        except ValueError:
            return Response({"detail": "dias deve ser um número"}, status=400)
        qs = RetiradaAcumulado.objects.filter(tirado_em__gte=timezone.now() - dt.timedelta(days=dias))[:500]
        return Response({"retiradas": [_retirada_dict(r) for r in qs]})

    def post(self, request):
        d = request.data or {}
        try:
            sid = int(d.get("station_id"))
            if not d.get("ref"):
                raise ValueError("informe a janela (ref)")
            ini, fim, ref = _janela_24h(str(d["ref"]))
        except (TypeError, ValueError) as e:
            return Response({"detail": str(e)}, status=400)
        estacoes = _estacoes_rj()
        if sid not in estacoes:
            return Response({"detail": "Estação não encontrada."}, status=404)
        e = {sid: estacoes[sid]}
        r = RetiradaAcumulado.objects.filter(janela_fim=ref, station_id=sid, devolvido_em=None).first()
        if r:  # outra pessoa já tirou: fica o registro de quem tirou primeiro
            return Response(_retirada_dict(r))
        r = RetiradaAcumulado.objects.create(
            janela_fim=ref, station_id=sid, estacao_nome=e[sid]["estacao"][:255], municipio=e[sid]["municipio"][:120],
            valor_mm=round(_totais_da_janela(e, ini, fim).get(sid, 0.0), 1), tirado_por=_usuario_com_login(request),
        )
        return Response(_retirada_dict(r), status=201)


class RetiradaDevolverView(APIView):
    """`POST /api/meteorologia/acumulados/retiradas/<id>/devolver/`: o dado volta para a publicação; o registro fica, com quem devolveu."""

    def post(self, request, pk: int):
        r = RetiradaAcumulado.objects.filter(pk=pk).first()
        if r is None:
            return Response({"detail": "Registro não encontrado."}, status=404)
        # devolve de uma vez também uma eventual retirada em dobro (duas pessoas no mesmo instante)
        RetiradaAcumulado.objects.filter(janela_fim=r.janela_fim, station_id=r.station_id, devolvido_em=None).update(
            devolvido_em=timezone.now(), devolvido_por=_usuario_com_login(request)
        )
        r.refresh_from_db()
        return Response(_retirada_dict(r))


class AcumuladosView(APIView):
    """`GET /api/meteorologia/acumulados/?ref=AAAA-MM-DDTHH:MM&n=10`: os maiores acumulados em 24 h até `ref` (padrão: a última 06 h), UM por
    município (a estação de maior valor), no modelo da arte de 19/10/2026. Soma das leituras de chuva da janela (início exclusivo, fim inclusive:
    a leitura carimbada às 06 h fecha o período). Weather Underground fica de fora (arte é pública). Estação tirada desta
    publicação (`RetiradaAcumulado`, dado suspeito) sai da conta: entra a próxima do mesmo município ou o próximo município, e ela aparece em `fora`.
    Não é uma suspensão: o resto do painel continua usando o dado."""

    def get(self, request):
        try:
            ini, fim, ref = _janela_24h(request.query_params.get("ref"))
            n = max(1, min(50, int(request.query_params.get("n") or 10)))
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        estacoes = _estacoes_rj()
        totais = _totais_da_janela(estacoes, ini, fim)
        fora = {r.station_id: r for r in RetiradaAcumulado.objects.filter(janela_fim=ref, devolvido_em=None)}
        for sid in fora:
            totais.pop(sid, None)
        por_municipio: dict[str, dict] = {}
        for sid, total in totais.items():
            e = estacoes[sid]
            atual = por_municipio.get(e["municipio"])
            if atual is None or total > atual["valor"]:
                por_municipio[e["municipio"]] = {**e, "valor": round(total, 1)}
        ordenados = sorted(por_municipio.values(), key=lambda x: (-x["valor"], x["municipio"]))
        itens = [
            {
                "posicao": i, "station_id": x["id"], "regiao": x["regiao"], "regiao_nome": nome_regiao(x["regiao"]), "municipio": x["municipio"], "estacao": x["estacao"],
                "valor": x["valor"], "fonte": x["fonte"], "fonte_rotulo": rotulo_fonte(x["fonte"], x["municipio"]),
            }
            for i, x in enumerate(ordenados[:n], 1)
        ]
        ge = sum(1 for v in totais.values() if v >= LIMIAR_ESTACOES_24H_MM)
        return Response(
            {
                "ref": ref.isoformat(), "inicio": _local(ini), "fim": _local(fim), "janela_h": 24, "itens": itens,
                "fora": sorted((_retirada_dict(r) for r in fora.values()), key=lambda x: (-x["valor"], x["estacao"])),
                "municipios_com_chuva": sum(1 for x in ordenados if x["valor"] > 0),
                "estacoes_acima_limiar": ge, "limiar_mm": LIMIAR_ESTACOES_24H_MM, "tabela_recomendada": ge >= LIMIAR_ESTACOES_24H_N,
                "legenda": "Os maiores acumulados em 24h no estado do Rio de Janeiro.",
            }
        )


# ------------------------------------------------------------------ calendário de dias com chuva

class ChuvaCalendarioView(APIView):
    """`GET /api/resumo/chuva-calendario/?mes=AAAA-MM&limiar=10`: dias do mês (dia civil local) em que alguma estação do estado somou `limiar` mm
    (padrão 10) ou mais, com a maior estação, quantas passaram do limiar e o mesmo por REDEC (o filtro por REDEC é feito na tela)."""

    def get(self, request):
        hoje = timezone.localdate()
        try:
            ano, mes = (int(x) for x in (request.query_params.get("mes") or f"{hoje:%Y-%m}").split("-"))
            primeiro = dt.date(ano, mes, 1)
            limiar = float(request.query_params.get("limiar") or 10)
        except ValueError:
            return Response({"detail": "mes deve ser AAAA-MM e limiar numérico"}, status=400)
        limiar = max(0.5, min(500.0, limiar))
        proximo = (primeiro.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
        ini = timezone.make_aware(dt.datetime.combine(primeiro, dt.time.min))
        fim = min(timezone.make_aware(dt.datetime.combine(proximo, dt.time.min)), timezone.now())
        if fim <= ini:
            return Response({"mes": f"{ano:04d}-{mes:02d}", "limiar": limiar, "dias": []})
        deslocamento = timezone.localtime(ini + dt.timedelta(days=14)).utcoffset()
        estacoes = _estacoes_rj()
        dia_local = TruncDate(ExpressionWrapper(F("timestamp") + deslocamento, output_field=DateTimeField()), tzinfo=dt.timezone.utc)
        linhas = (
            _chuva_validas(estacoes, timestamp__gte=ini, timestamp__lt=fim)
            .annotate(dia=dia_local)
            .values("station_id", "dia")
            .annotate(total=Sum("value"))
            .filter(total__gte=limiar)
        )
        por_dia: dict[dt.date, list[dict]] = defaultdict(list)
        for r in linhas:
            e = estacoes.get(r["station_id"])
            if e:
                por_dia[r["dia"]].append({**e, "mm": round(r["total"], 1)})
        dias = []
        for dia in sorted(por_dia):
            lista = sorted(por_dia[dia], key=lambda x: -x["mm"])
            por_regiao: dict[str, dict] = {}
            for x in lista:
                g = por_regiao.setdefault(x["regiao"], {"max_mm": x["mm"], "n_estacoes": 0})
                g["n_estacoes"] += 1
            dias.append(
                {
                    "data": dia.isoformat(), "max_mm": lista[0]["mm"], "n_estacoes": len(lista), "por_regiao": por_regiao,
                    "estacoes": [
                        {"estacao": x["estacao"], "municipio": x["municipio"], "regiao": x["regiao"], "fonte": x["fonte"], "mm": x["mm"]} for x in lista[:80]
                    ],
                }
            )
        return Response({"mes": f"{ano:04d}-{mes:02d}", "limiar": limiar, "dias": dias})


# ------------------------------------------------------------------ alertas de limiar

class LimiaresView(APIView):
    """`GET /api/meteorologia/limiares/`: os três alertas do protocolo, calculados na hora (cache de 2 min): chuva acima de 25 mm em 1 h em qualquer
    estação; 3 ou mais estações com 40 mm ou mais em 24 h; umidade abaixo de 30 % (último valor da última hora e meia). Soma das leituras
    (não usa o valor oficial da fonte, que só existe para a janela terminada agora)."""

    def get(self, request):
        cached = cache.get("meteorologia:limiares")
        if cached is not None:
            return Response(cached)
        agora = timezone.now()
        estacoes = _estacoes_rj()
        h1_ini = agora - dt.timedelta(hours=1)
        chuva: dict[int, dict] = {}
        for r in (
            _chuva_validas(estacoes, timestamp__gte=agora - dt.timedelta(hours=24))
            .values("station_id")
            .annotate(h24=Sum("value"), h1=Sum("value", filter=Q(timestamp__gte=h1_ini)))
        ):
            if r["station_id"] in estacoes:
                chuva[r["station_id"]] = {"h1": r["h1"] or 0.0, "h24": r["h24"] or 0.0}

        def item(sid, **extra):
            e = estacoes[sid]
            return {"estacao": e["estacao"], "municipio": e["municipio"], "regiao": e["regiao"], "fonte": e["fonte"], **extra}

        h1 = sorted(((s, v["h1"]) for s, v in chuva.items() if v["h1"] > LIMIAR_CHUVA_1H_MM), key=lambda x: -x[1])
        h24 = sorted(((s, v["h24"]) for s, v in chuva.items() if v["h24"] >= LIMIAR_ESTACOES_24H_MM), key=lambda x: -x[1])

        ultima: dict[int, tuple[dt.datetime, float]] = {}
        for r in (
            suspensoes.excluir_leituras(
                Reading.objects.filter(station_id__in=list(estacoes), reading_type=Reading.ReadingType.UMIDADE_PCT, value__gte=1, value__lte=100, timestamp__gte=agora - dt.timedelta(minutes=90))
                .exclude(qualidade__qualidade="invalido"),
                "umidade", agora - dt.timedelta(minutes=90),
            )
            .values("station_id", "timestamp", "value")
        ):
            if r["station_id"] in estacoes and (r["station_id"] not in ultima or r["timestamp"] > ultima[r["station_id"]][0]):
                ultima[r["station_id"]] = (r["timestamp"], r["value"])
        seca = sorted(((s, v) for s, (_t, v) in ultima.items() if v < LIMIAR_UMIDADE_PCT), key=lambda x: x[1])

        payload = {
            "gerado_em": agora,
            "limiares": {"chuva_1h_mm": LIMIAR_CHUVA_1H_MM, "estacoes_24h_mm": LIMIAR_ESTACOES_24H_MM, "estacoes_24h_n": LIMIAR_ESTACOES_24H_N, "umidade_pct": LIMIAR_UMIDADE_PCT},
            "chuva_1h": {"ativo": bool(h1), "n": len(h1), "estacoes": [item(s, mm=round(v, 1)) for s, v in h1[:15]]},
            "acumulado_24h": {"ativo": len(h24) >= LIMIAR_ESTACOES_24H_N, "n": len(h24), "estacoes": [item(s, mm=round(v, 1)) for s, v in h24[:15]]},
            "umidade": {
                "ativo": bool(seca), "n": len(seca), "regioes": sorted({estacoes[s]["regiao"] for s, _ in seca}),
                "estacoes": [item(s, pct=round(v)) for s, v in seca[:15]],
            },
        }
        cache.set("meteorologia:limiares", payload, CACHE_LIMIARES_S)
        return Response(payload)


# ------------------------------------------------------------------ aviso meteorológico

def _aviso_dict(a: AvisoMeteorologico) -> dict:
    return {
        "id": a.id, "numero": a.numero, "ano": a.ano, "estado": a.estado, "vigencia_inicio": _local(a.vigencia_inicio), "vigencia_fim": _local(a.vigencia_fim),
        "regioes": a.regioes, "sistemas": a.sistemas, "icones": a.icones, "texto": a.texto, "resumo": a.resumo,
        "sms_texto": a.sms_texto, "tv_texto": a.tv_texto,
        "idap_enviado": a.idap_enviado, "idap_municipios": a.idap_municipios, "idap_protocolo": a.idap_protocolo, "idap_enviado_em": _local(a.idap_enviado_em),
        "motivo_cancelamento": a.motivo_cancelamento, "criado_por": a.criado_por, "criado_em": _local(a.criado_em), "emitido_por": a.emitido_por,
        "emitido_em": _local(a.emitido_em), "historico": a.historico,
    }


def _historico(a: AvisoMeteorologico | PendenciaTecnica, usuario: str, acao: str):
    a.historico = [*a.historico, {"em": timezone.now().isoformat(), "por": usuario, "acao": acao}]


def _data(valor, nome: str) -> dt.datetime:
    d = parse_datetime(str(valor or "").replace(" ", "T"))
    if d is None:
        raise ValueError(f"{nome} deve ser uma data e hora (AAAA-MM-DDTHH:MM)")
    return timezone.make_aware(d) if timezone.is_naive(d) else d


# Resumo da arte do aviso (modelo aprovado em 24/12/2026): limites para o texto caber na imagem.
ICONES_AVISO = ("chuva", "vento", "calor")
RESUMO_TITULO_MAX, RESUMO_LINHA_MAX = 40, 70
RESUMO_ESPERAR_N, RESUMO_ESPERAR_TITULO_MAX, RESUMO_ESPERAR_TEXTO_MAX = 4, 45, 170
RESUMO_FAZER_N, RESUMO_FAZER_TEXTO_MAX = 3, 60


def _resumo_aviso(dados) -> dict:
    """Valida o resumo da arte. Texto acima do limite é recusado (nunca cortado): a imagem não pode perder um pedaço do aviso."""
    if not isinstance(dados, dict):
        raise ValueError("O resumo da arte está em formato inválido.")

    def texto(valor, limite, nome):
        t = str(valor or "").strip()
        if len(t.replace("**", "")) > limite:
            raise ValueError(f"{nome} do resumo passa de {limite} caracteres.")
        return t

    def lista(chave, maximo, nome):
        itens = dados.get(chave) or []
        if not isinstance(itens, list) or any(not isinstance(i, dict) for i in itens):
            raise ValueError("O resumo da arte está em formato inválido.")
        if len(itens) > maximo:
            raise ValueError(f'"{nome}" aceita no máximo {maximo} itens.')
        return itens

    return {
        "titulo": texto(dados.get("titulo"), RESUMO_TITULO_MAX, "O título"),
        "linha": texto(dados.get("linha"), RESUMO_LINHA_MAX, "A frase abaixo do título"),
        "esperar": [
            {
                "icone": str(i.get("icone") or "")[:20], "titulo": texto(i.get("titulo"), RESUMO_ESPERAR_TITULO_MAX, 'Um título de "O que esperar"'),
                "texto": texto(i.get("texto"), RESUMO_ESPERAR_TEXTO_MAX, 'Um texto de "O que esperar"'),
            }
            for i in lista("esperar", RESUMO_ESPERAR_N, "O que esperar")
        ],
        "fazer": [
            {"icone": str(i.get("icone") or "")[:20], "texto": texto(i.get("texto"), RESUMO_FAZER_TEXTO_MAX, 'Um item de "O que fazer"')}
            for i in lista("fazer", RESUMO_FAZER_N, "O que fazer")
        ],
    }


def _aplicar_aviso(a: AvisoMeteorologico, dados: dict, so_idap: bool = False):
    """Valida e aplica os campos recebidos; levanta ValueError com a mensagem para o usuário."""
    if not so_idap:
        if "vigencia_inicio" in dados:
            a.vigencia_inicio = _data(dados["vigencia_inicio"], "vigencia_inicio")
        if "vigencia_fim" in dados:
            a.vigencia_fim = _data(dados["vigencia_fim"], "vigencia_fim")
        if a.vigencia_fim <= a.vigencia_inicio:
            raise ValueError("O fim da vigência precisa ser depois do início.")
        if "regioes" in dados:
            ruins = [r for r in dados["regioes"] if r not in Previsao.REGIOES]
            if ruins:
                raise ValueError(f"REDEC desconhecida: {', '.join(map(str, ruins))}")
            a.regioes = list(dados["regioes"])
        if "sistemas" in dados:
            ruins = [s for s in dados["sistemas"] if s not in SISTEMAS_IDS]
            if ruins:
                raise ValueError(f"Sistema atuante desconhecido: {', '.join(map(str, ruins))}")
            a.sistemas = list(dados["sistemas"])
        if "icones" in dados:
            if any(i not in ICONES_AVISO for i in dados["icones"]):
                raise ValueError('Ícones aceitos: "chuva", "vento" e "calor".')
            a.icones = list(dados["icones"])
        if "texto" in dados:
            a.texto = str(dados["texto"] or "")[:4000]
    if "resumo" in dados:  # também depois de emitido: é só o resumo da arte; o texto oficial continua travado
        a.resumo = _resumo_aviso(dados["resumo"])
    if "sms_texto" in dados:
        if len(dados["sms_texto"] or "") > 146:
            raise ValueError("O SMS do Idap aceita no máximo 146 caracteres.")
        a.sms_texto = dados["sms_texto"] or ""
    if "tv_texto" in dados:
        if len(dados["tv_texto"] or "") > 62:
            raise ValueError("A mensagem de TV do Idap aceita no máximo 62 caracteres.")
        a.tv_texto = dados["tv_texto"] or ""
    if "idap_enviado" in dados:
        a.idap_enviado = bool(dados["idap_enviado"])
        if a.idap_enviado and not a.idap_enviado_em:
            a.idap_enviado_em = timezone.now()
        if not a.idap_enviado:
            a.idap_enviado_em = None
    if "idap_municipios" in dados:
        a.idap_municipios = [str(m)[:60] for m in dados["idap_municipios"]][:100]
    if "idap_protocolo" in dados:
        a.idap_protocolo = str(dados["idap_protocolo"] or "")[:80]


class AvisosMeteorologicosView(APIView):
    """`GET /api/avisos-meteorologicos/?ano=&estado=&vigentes=1` lista; `POST` cria o rascunho e já reserva o próximo número do ano."""

    def get(self, request):
        qs = AvisoMeteorologico.objects.all()
        if request.query_params.get("ano"):
            qs = qs.filter(ano=int(request.query_params["ano"]))
        if request.query_params.get("estado"):
            qs = qs.filter(estado=request.query_params["estado"])
        if request.query_params.get("vigentes"):
            agora = timezone.now()
            qs = qs.filter(estado="emitido", vigencia_inicio__lte=agora, vigencia_fim__gte=agora)
        return Response({"avisos": [_aviso_dict(a) for a in qs[:300]]})

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        usuario = _usuario(request)
        agora = timezone.now()
        inicio = agora.replace(minute=0, second=0, microsecond=0)
        ano = timezone.localdate().year
        for _ in range(5):
            try:
                with transaction.atomic():
                    ultimo = AvisoMeteorologico.objects.filter(ano=ano).aggregate(m=Max("numero"))["m"] or 0
                    a = AvisoMeteorologico(numero=ultimo + 1, ano=ano, vigencia_inicio=inicio, vigencia_fim=inicio + dt.timedelta(hours=24), criado_por=usuario)
                    _aplicar_aviso(a, dados)
                    _historico(a, usuario, "criou")
                    a.save()
                return Response(_aviso_dict(a), status=201)
            except IntegrityError:
                continue  # outro usuário pegou o mesmo número agora: tenta o próximo
            except ValueError as e:
                return Response({"detail": str(e)}, status=400)
        return Response({"detail": "Não foi possível reservar o número; tente de novo."}, status=409)


class AvisoMeteorologicoDetalheView(APIView):
    """`GET`/`PATCH /api/avisos-meteorologicos/<id>/`. Rascunho edita tudo; emitido só o resumo da arte e os dados do Idap; cancelado não muda."""

    def get(self, request, pk):
        a = AvisoMeteorologico.objects.filter(pk=pk).first()
        return Response(_aviso_dict(a)) if a else Response({"detail": "Aviso não encontrado."}, status=404)

    def patch(self, request, pk):
        a = AvisoMeteorologico.objects.filter(pk=pk).first()
        if not a:
            return Response({"detail": "Aviso não encontrado."}, status=404)
        if a.estado == "cancelado":
            return Response({"detail": "Aviso cancelado não pode ser editado."}, status=409)
        try:
            _aplicar_aviso(a, request.data if isinstance(request.data, dict) else {}, so_idap=a.estado == "emitido")
        except ValueError as e:
            return Response({"detail": str(e)}, status=400)
        _historico(a, _usuario(request), "editou")
        a.save()
        return Response(_aviso_dict(a))


class AvisoMeteorologicoAcaoView(APIView):
    """`POST /api/avisos-meteorologicos/<id>/<emitir|cancelar|reabrir>/`."""

    def post(self, request, pk, acao):
        a = AvisoMeteorologico.objects.filter(pk=pk).first()
        if not a:
            return Response({"detail": "Aviso não encontrado."}, status=404)
        usuario = _usuario(request)
        if acao == "emitir":
            if a.estado != "rascunho":
                return Response({"detail": "Só rascunho pode ser emitido."}, status=409)
            if not a.texto.strip():
                return Response({"detail": "Escreva o texto do aviso antes de emitir."}, status=400)
            a.estado, a.emitido_por, a.emitido_em = "emitido", usuario, timezone.now()
        elif acao == "cancelar":
            motivo = str((request.data or {}).get("motivo") or "").strip()[:300]
            if a.estado == "cancelado":
                return Response({"detail": "Aviso já cancelado."}, status=409)
            if not motivo:
                return Response({"detail": "Informe o motivo do cancelamento."}, status=400)
            a.estado, a.motivo_cancelamento = "cancelado", motivo
        elif acao == "reabrir":
            if a.estado != "emitido":
                return Response({"detail": "Só aviso emitido volta para rascunho."}, status=409)
            a.estado = "rascunho"
        else:
            return Response({"detail": "Ação desconhecida."}, status=404)
        _historico(a, usuario, acao)
        a.save()
        return Response(_aviso_dict(a))


# ------------------------------------------------------------------ checklist do plantão

def _turno_param(request) -> dt.date:
    txt = request.query_params.get("data") or (request.data.get("data") if isinstance(request.data, dict) else None)
    return dt.date.fromisoformat(txt) if txt else plantao.turno_de()


class PlantaoChecklistView(APIView):
    """`GET /api/plantao/checklist/?data=AAAA-MM-DD` (data em que o turno começou; padrão: o turno em andamento) e
    `POST` {data, codigo, feito, observacao} para marcar/desmarcar. A marca é de todos os técnicos.
    `POST` {data, codigo, numero e/ou instagram_hora} só grava o número e a hora do Instagram do briefing/tendência (vazio apaga) num item já
    marcado, sem mudar quem marcou nem a hora da marca."""

    def get(self, request):
        try:
            data = _turno_param(request)
        except ValueError:
            return Response({"detail": "data deve ser AAAA-MM-DD"}, status=400)
        agora = timezone.now()
        inicio, fim = plantao.janela_do_turno(data)
        marcas = {m.codigo: m for m in ItemPlantao.objects.filter(data=data)}
        itens = []
        for i in plantao.itens_do_turno(data):
            m = marcas.get(i["codigo"])
            itens.append(
                {
                    **{k: i[k] for k in ("codigo", "hora", "titulo", "detalhe", "condicional")}, "prazo": _local(i["prazo"]),
                    "atrasado": bool(i["prazo"] and i["prazo"] < agora and not m and not i["condicional"]),
                    "numerado": i["codigo"] in plantao.NUMERADOS,
                    "feito": {"por": m.feito_por, "em": _local(m.feito_em), "observacao": m.observacao, "numero": m.numero, "instagram_hora": m.instagram_hora} if m else None,
                }
            )
        anterior = data - dt.timedelta(days=1)
        marcas_ant = set(ItemPlantao.objects.filter(data=anterior).values_list("codigo", flat=True))
        pendencias = [
            {"data": anterior.isoformat(), "codigo": i["codigo"], "hora": i["hora"], "titulo": i["titulo"]}
            for i in plantao.itens_do_turno(anterior)
            if not i["condicional"] and i["codigo"] not in marcas_ant and i["prazo"] and i["prazo"] < agora and i["codigo"] != "passagem"
        ] if data == plantao.turno_de() else []
        proximo = next((i["codigo"] for i in itens if not i["feito"] and not i["condicional"]), None)
        return Response({"data": data.isoformat(), "inicio": _local(inicio), "fim": _local(fim), "agora": _local(agora), "itens": itens, "pendencias_anteriores": pendencias, "proximo": proximo})

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            data = dt.date.fromisoformat(str(dados.get("data") or ""))
        except ValueError:
            return Response({"detail": "data deve ser AAAA-MM-DD"}, status=400)
        codigo = str(dados.get("codigo") or "")
        if codigo not in {i["codigo"] for i in plantao.itens_do_turno(data)}:
            return Response({"detail": "Item inexistente neste turno."}, status=400)
        if "numero" in dados or "instagram_hora" in dados:
            txt = "" if dados.get("numero") is None else str(dados["numero"]).strip()
            hora = str(dados.get("instagram_hora") or "").strip()
            if codigo not in plantao.NUMERADOS:
                return Response({"detail": "Este item não tem número nem hora do Instagram."}, status=400)
            if txt and not (txt.isascii() and txt.isdigit() and 0 < int(txt[:7]) <= 99999):
                return Response({"detail": "Número inválido."}, status=400)
            if hora and not livro.hora_valida(hora):
                return Response({"detail": "A hora do Instagram deve ser HH:MM."}, status=400)
            m = ItemPlantao.objects.filter(data=data, codigo=codigo).first()
            if not m:
                return Response({"detail": "Marque o item antes de informar o número ou a hora."}, status=409)
            if "numero" in dados:
                m.numero = int(txt) if txt else None
            if "instagram_hora" in dados:
                m.instagram_hora = hora
            m.save(update_fields=["numero", "instagram_hora"])
            briefing.do_checklist(data, codigo, m, numero_digitado="numero" in dados)
            return Response({"codigo": codigo, "feito": {"por": m.feito_por, "em": _local(m.feito_em), "observacao": m.observacao, "numero": m.numero, "instagram_hora": m.instagram_hora}})
        if dados.get("feito", True):
            m, _ = ItemPlantao.objects.update_or_create(
                data=data, codigo=codigo,
                defaults={"feito_por": _usuario(request), "feito_em": timezone.now(), "observacao": str(dados.get("observacao") or "")[:300]},
            )
            if codigo in plantao.NUMERADOS:
                briefing.numerar_item(m)
            briefing.do_checklist(data, codigo, m)
            return Response({"codigo": codigo, "feito": {"por": m.feito_por, "em": _local(m.feito_em), "observacao": m.observacao, "numero": m.numero, "instagram_hora": m.instagram_hora}})
        ItemPlantao.objects.filter(data=data, codigo=codigo).delete()
        briefing.do_checklist(data, codigo, None)
        return Response({"codigo": codigo, "feito": None})


# ------------------------------------------------------------------ livro de ocorrências

def _registro_dict(o: OcorrenciaPlantao | None) -> dict | None:
    if not o:
        return None
    return {
        "plantao": o.plantao, "operador": o.operador, "tecnico_encerra": o.tecnico_encerra, "hora_encerra": o.hora_encerra,
        "tecnico_inicia": o.tecnico_inicia, "hora_inicia": o.hora_inicia, "ocorrencias": o.ocorrencias, "texto": o.texto,
        "formato": o.formato, "operador_noite": o.operador_noite, "ajustes": o.ajustes, "observacao": o.observacao, "texto_enviado": o.texto_enviado,
        "atualizado_por": o.atualizado_por, "atualizado_em": _local(o.atualizado_em),
        "enviado_em": _local(o.enviado_em), "enviado_por": o.enviado_por, "enviado_para": [l for l in o.enviado_para.splitlines() if l.strip()],
    }


def _automatico(inicio: dt.datetime, fim: dt.datetime) -> dict:
    """O que o painel já sabe do turno: informativos e avisos enviados e os envios da Idap. A tela atual usa `linhas` (`core/livro.py`); este bloco
    continua na resposta para quem ainda estiver com a versão anterior da tela aberta."""
    informativos = [
        {
            "numero": i.numero, "ano": i.ano, "enviado_em": _local(i.enviado_em),
            "regioes": [r.regiao for r in i.regioes.all() if r.chuva_atual or r.chuva_prevista],
        }
        for i in InformativoMeteorologico.objects.filter(estado="enviado", enviado_em__gte=inicio, enviado_em__lt=fim).order_by("enviado_em").prefetch_related("regioes")
    ]
    avisos = [
        {"numero": a.numero, "ano": a.ano, "emitido_em": _local(a.emitido_em), "regioes": a.regioes, "idap_municipios": a.idap_municipios, "idap_enviado_em": _local(a.idap_enviado_em)}
        for a in AvisoMeteorologico.objects.filter(estado="emitido", emitido_em__gte=inicio, emitido_em__lt=fim).order_by("emitido_em")
    ]
    idap = [
        {"numero": e.informativo.numero, "ano": e.informativo.ano, "canal": e.canal, "regioes": e.regioes, "enviado_em": _local(e.enviado_em)}
        for e in InformativoEnvio.objects.filter(tipo="idap", enviado_em__gte=inicio, enviado_em__lt=fim).select_related("informativo").order_by("enviado_em")
    ]
    return {"informativos": informativos, "avisos": avisos, "idap": idap}


class PlantaoLivroView(APIView):
    """`GET /api/plantao/livro/?data=AAAA-MM-DD`: o L.O. salvo do turno (ou None), as linhas que o painel preenche sozinho (`linhas`, ver
    `core/livro.py`) e os destinatários e a assinatura do e-mail (configuração, não código). `POST` salva/atualiza o registro do turno."""

    def get(self, request):
        try:
            data = _turno_param(request)
        except ValueError:
            return Response({"detail": "data deve ser AAAA-MM-DD"}, status=400)
        inicio, fim = plantao.janela_do_turno(data)
        config = ConfiguracaoPlantao.obter()
        destinatarios = [l.strip() for l in config.destinatarios_lo.splitlines() if l.strip()]
        return Response(
            {
                "data": data.isoformat(), "inicio": _local(inicio), "fim": _local(fim), "registro": _registro_dict(OcorrenciaPlantao.objects.filter(data=data).first()),
                "automatico": _automatico(inicio, fim), "linhas": livro.linhas_do_turno(data), "pendencias": livro.pendencias_do_turno(data),
                "destinatarios": destinatarios,
                "assinatura": config.assinatura_lo.strip(),
                # Quem está preenchendo (nome de operador sugerido na tela); quem só consulta não é sugerido.
                "usuario_atual": _usuario(request) if pode(request, "meteorologia") else "", "tecnicos": livro.nomes_dos_tecnicos(),
                "autonomos": livro.municipios_autonomos(), "autonomos_sms": livro.municipios_autonomos("autonomo_sms"),
                "pendencias_tecnicas": livro.pendencias_tecnicas(data), "categorias_pendencia": [{"id": k, "rotulo": v} for k, v in PendenciaTecnica.Categoria.choices],
            }
        )

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            data = dt.date.fromisoformat(str(dados.get("data") or ""))
        except ValueError:
            return Response({"detail": "data deve ser AAAA-MM-DD"}, status=400)
        linhas = [
            {
                "tipo": str(l.get("tipo") or "")[:40], "texto": str(l.get("texto") or "")[:1000], "hora": livro.hora_valida(l.get("hora")),
                "bloco": l["bloco"] if l.get("bloco") in livro.BLOCOS else "", **({"envio": envio} if (envio := livro.limpar_envio(l.get("envio"))) else {}),
            }
            for l in (dados.get("ocorrencias") or []) if isinstance(l, dict) and str(l.get("texto") or "").strip()
        ][:100]
        usuario = _usuario(request)
        o, criado = OcorrenciaPlantao.objects.get_or_create(data=data, defaults={"criado_por": usuario})
        for campo, limite in (("plantao", 60), ("operador", 120), ("operador_noite", 120), ("tecnico_encerra", 120), ("hora_encerra", 5), ("tecnico_inicia", 120), ("hora_inicia", 5)):
            if campo in dados:
                setattr(o, campo, str(dados[campo] or "")[:limite])
        o.ocorrencias = linhas
        if dados.get("formato") in (1, 2):
            o.formato = dados["formato"]
        if "ajustes" in dados:
            o.ajustes = livro.limpar_ajustes(dados["ajustes"])
        if "observacao" in dados:
            o.observacao = str(dados["observacao"] or "").strip()[:2000]
        if "texto" in dados:
            o.texto = str(dados["texto"] or "")[:20000]
        o.atualizado_por = usuario
        o.save()
        return Response({"registro": _registro_dict(o), "criado": criado})


class PendenciasTecnicasView(APIView):
    """`GET /api/plantao/pendencias/`: as 100 mais recentes, abertas e resolvidas. `POST` {data, categoria, descricao, desde?} abre uma pendência no
    turno `data`; ela aparece no livro de todos os turnos seguintes até ser resolvida."""

    def get(self, request):
        return Response({"pendencias": [livro.pendencia_dict(p) for p in PendenciaTecnica.objects.all()[:100]]})

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        try:
            data = dt.date.fromisoformat(str(dados.get("data") or ""))
            desde = dt.date.fromisoformat(str(dados.get("desde") or data.isoformat()))
        except ValueError:
            return Response({"detail": "data e desde devem ser AAAA-MM-DD"}, status=400)
        descricao = " ".join(str(dados.get("descricao") or "").split())[:300]
        if data > plantao.turno_de() or desde > data:
            return Response({"detail": "A data não pode ser depois do turno."}, status=400)
        if dados.get("categoria") not in PendenciaTecnica.Categoria.values or not descricao:
            return Response({"detail": "Informe o tipo e a descrição da pendência."}, status=400)
        p = PendenciaTecnica(turno=data, desde=desde, categoria=dados["categoria"], descricao=descricao, criada_por=_usuario(request))
        _historico(p, _usuario(request), "abriu")
        p.save()
        return Response(livro.pendencia_dict(p), status=201)


class PendenciaTecnicaAcaoView(APIView):
    """`POST /api/plantao/pendencias/<id>/<resolver|reabrir>/` (`resolver` aceita `solucao`). O histórico guarda cada passo."""

    def post(self, request, pk, acao):
        usuario = _usuario(request)
        with transaction.atomic():
            p = PendenciaTecnica.objects.select_for_update().filter(pk=pk).first()
            if not p:
                return Response({"detail": "Pendência não encontrada."}, status=404)
            if acao == "resolver":
                if p.resolvida_em:
                    return Response({"detail": f"Já foi resolvida por {p.resolvida_por}."}, status=409)
                solucao = " ".join(str((request.data or {}).get("solucao") or "").split())[:300]
                p.resolvida_em, p.resolvida_por, p.solucao = timezone.now(), usuario, solucao
                _historico(p, usuario, f"resolveu: {solucao}" if solucao else "resolveu")
            elif acao == "reabrir":
                if not p.resolvida_em:
                    return Response({"detail": "A pendência já está em aberto."}, status=409)
                p.resolvida_em, p.resolvida_por, p.solucao = None, "", ""
                _historico(p, usuario, "reabriu")
            else:
                return Response({"detail": "Ação desconhecida."}, status=404)
            p.save()
        return Response(livro.pendencia_dict(p))


class PlantaoLivroEnviarView(APIView):
    """`POST /api/plantao/livro/enviar/` `{data, assunto, texto, teste?, reenviar?}`: envia o L.O. do turno por e-mail aos destinatários da configuração
    do plantão (Admin), com a conta de e-mail da hospedagem. `teste` manda só para o e-mail de teste da configuração do plantão (ou a própria conta remetente, se não houver; um administrador pode informar `para`), com "[TESTE]" no assunto, e não marca o
    turno como enviado. Sem `reenviar`, recusa (409) um turno que já foi enviado, para não mandar em duplicidade."""

    def post(self, request):
        from django.conf import settings
        from core.livro_email import assinar, mensagem_livro

        dados = request.data if isinstance(request.data, dict) else {}
        try:
            data = dt.date.fromisoformat(str(dados.get("data") or ""))
        except ValueError:
            return Response({"detail": "data deve ser AAAA-MM-DD"}, status=400)
        assunto = " ".join(str(dados.get("assunto") or "").split())[:200]
        texto = str(dados.get("texto") or "").strip()
        teste = bool(dados.get("teste"))
        if not assunto or not texto:
            return Response({"detail": "Assunto e texto são obrigatórios."}, status=400)
        if settings.EMAIL_BACKEND.endswith("smtp.EmailBackend") and not settings.EMAIL_HOST_PASSWORD:
            return Response({"detail": "O envio de e-mail ainda não foi configurado no servidor."}, status=503)
        o = OcorrenciaPlantao.objects.filter(data=data).first()
        if not teste and o and o.enviado_em and not dados.get("reenviar"):
            return Response({"detail": "Este turno já foi enviado.", "enviado_em": _local(o.enviado_em), "enviado_por": o.enviado_por}, status=409)
        if teste:
            destinatarios = [ConfiguracaoPlantao.obter().destinatario_teste.strip() or settings.EMAIL_HOST_USER]
            para = str(dados.get("para") or "").strip()
            if para:  # administrador pode escolher o endereço do teste (ex.: o próprio e-mail); operador comum só testa para a conta remetente
                from django.core.exceptions import ValidationError
                from django.core.validators import validate_email

                if not request.user.is_superuser:
                    return Response({"detail": "Só o administrador pode escolher o endereço do teste."}, status=403)
                try:
                    validate_email(para)
                except ValidationError:
                    return Response({"detail": "E-mail de teste inválido."}, status=400)
                destinatarios = [para]
            assunto = f"[TESTE] {assunto}"
        else:
            destinatarios = [l.strip() for l in ConfiguracaoPlantao.obter().destinatarios_lo.splitlines() if l.strip()]
            if not destinatarios:
                return Response({"detail": "Nenhum destinatário configurado (Admin → Configuração do plantão)."}, status=400)
        modelo = ConfiguracaoPlantao.obter().assinatura_lo
        texto = assinar(texto, modelo, _usuario(request))
        try:
            mensagem_livro(assunto, texto, destinatarios, modelo).send(fail_silently=False)
        except Exception as e:  # noqa: BLE001 - qualquer falha de SMTP vira aviso ao técnico, sem derrubar a página
            return Response({"detail": f"Não foi possível enviar o e-mail ({type(e).__name__}). Tente de novo; se persistir, avise o administrador."}, status=502)
        if not teste:
            o, _ = OcorrenciaPlantao.objects.get_or_create(data=data, defaults={"criado_por": _usuario(request)})
            o.enviado_em, o.enviado_por, o.enviado_para = timezone.now(), _usuario(request), "\n".join(destinatarios)
            o.texto_enviado = texto[:20000]
            o.save(update_fields=["enviado_em", "enviado_por", "enviado_para", "texto_enviado"])
        return Response({"enviado_para": destinatarios, "teste": teste, "enviado_em": _local(o.enviado_em) if (o and not teste) else None})


class PublicoAvisosView(APIView):
    """`GET /api/publico/avisos/` — sem login, só leitura: avisos meteorológicos emitidos e dentro da vigência agora (página pública e Modo TV).
    Não expõe rascunho, cancelado, dados do Idap nem histórico."""

    from rest_framework.permissions import AllowAny as _AllowAny

    permission_classes = [_AllowAny]
    authentication_classes: list = []

    def get(self, request):
        from core.sistemas_atuantes import CATALOGO

        rotulo = {c["id"]: c["rotulo"] for c in CATALOGO}
        agora = timezone.now()
        qs = AvisoMeteorologico.objects.filter(estado="emitido", vigencia_inicio__lte=agora, vigencia_fim__gte=agora).order_by("-vigencia_inicio", "-numero")
        return Response({"avisos": [
            {
                "numero": a.numero, "ano": a.ano, "vigencia_inicio": _local(a.vigencia_inicio), "vigencia_fim": _local(a.vigencia_fim), "regioes": a.regioes,
                "sistemas": [rotulo.get(x, x) for x in a.sistemas], "icones": a.icones, "texto": a.texto, "emitido_em": _local(a.emitido_em),
            }
            for a in qs[:10]
        ]})
