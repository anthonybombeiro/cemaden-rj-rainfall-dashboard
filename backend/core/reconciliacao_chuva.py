"""Chuva gravada igual à OFICIAL da fonte (18/12/2026).

Problemas medidos em 18/12/2026 (soma gravada × acumulado oficial da própria fonte):
  - CEMADEN Nacional: 37,5% em dezembro. A estação manda as leituras de 10 min em LOTE (de hora em hora no tempo seco) e o
    `ultimovalor` é só o último pedaço do lote (São João da Barra: 11,6 × 72,6 mm em 24 h).
  - INEA: ~75% em 24 h. A tabela muda de hora em hora e `chuva_mm` é só o último intervalo de 15 min da hora.
  - Alerta Rio, Niterói e sirenes do CEMADEN-RJ: 93–98% (perdas e sobreposições pequenas).

Achados que definem o método (dados reais de dezembro, várias estações do CEMADEN Nacional):
  - As janelas CURTAS do CEMADEN não são confiáveis para somar: em blocos encaixados, o "1 h" soma de 0,8 a 1,9 vez o oficial
    de 96 h, conforme a estação (cobre um pedaço a mais ou a menos); as de 12 h a 96 h batem (≈1,00).
  - O acumulado oficial de um instante pode estar incompleto (lote ainda chegando); o retrato seguinte o completa.
  - Total do dia = (48 h − 24 h) do retrato da meia-noite SEGUINTE bate com os blocos oficiais de 96 h (6 estações: 0 a 3%).

Método:
  1. Ao vivo (CEMADEN Nacional e INEA): a chuva do intervalo desde a leitura anterior = variação do oficial de 24 h
     + o que saiu da janela (o mesmo intervalo, 24 h antes, já gravado). Nunca negativa. Desde 02/01/2027, a parte que vem
     do que saiu da janela só entra enquanto a nossa soma de 24 h couber no oficial de 24 h (ver `chuva_do_intervalo`).
  2. Fechamento do dia (todas as fontes com acumulado oficial de 24 h): total do dia = 24 h na meia-noite do fim do dia
     (provisório) e depois 48 h − 24 h na meia-noite seguinte (definitivo). As leituras do dia são ajustadas para somar
     exatamente esse total; o valor fica em `ChuvaDiaria` (com a soma de antes, para auditoria).
Rastro: leitura cujo valor mudou guarda o valor que a fonte deu em `raw_payload["_valor_fonte"]` (quando o payload é lido);
leitura criada no fechamento tem `raw_payload["_fechamento_diario"] = True`.
"""
from __future__ import annotations

import datetime as dt
import logging
from bisect import bisect_right
from typing import Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger("ingestion")

TZ = ZoneInfo("America/Sao_Paulo")
TOL_MEIA_NOITE = dt.timedelta(minutes=70)  # retrato aceito para fechar o dia (no seco o CEMADEN só transmite de hora em hora)
MAX_GAP_AO_VIVO = dt.timedelta(hours=6)


# ---------------------------------------------------------------------------------------------------------------------------
# Acumulados oficiais no raw_payload de cada leitura -> {janela em horas: mm}
# ---------------------------------------------------------------------------------------------------------------------------

def _num(v, traco_e_zero: bool = False) -> Optional[float]:
    if v is None or v == "":
        return None
    if v == "-":
        return 0.0 if traco_e_zero else None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x >= 0 else None  # sentinela (-99,99 etc.) = sem dado


def _acc_mctic(p: dict) -> dict:
    # getJson2.php: "-" = sem chuva na janela (estação seca: acc1hr "-" com acc24hr 0,2)
    out = {}
    for h in (1, 3, 6, 12, 24, 48, 72, 96):
        v = _num(p.get(f"acc{h}hr"), True)
        if v is not None:
            out[float(h)] = v
    return out


def _acc_inea(p: dict) -> dict:
    acc = p.get("acc") or {}
    out = {}
    for h in (1, 4, 24, 96):
        v = _num(acc.get(str(h)))
        if v is not None:
            out[float(h)] = v
    return out


_CHAVES = {"m05": 5 / 60, "m10": 10 / 60, "m15": 0.25, "m30": 0.5, "h01": 1, "h02": 2, "h03": 3, "h04": 4, "h06": 6,
           "h12": 12, "h24": 24, "h36": 36, "h48": 48, "h72": 72, "h96": 96}


def _acc_chaves(d: dict) -> dict:
    out = {}
    for k, h in _CHAVES.items():
        v = _num(d.get(k))
        if v is not None:
            out[float(h)] = v
    return out


def acumulados_sirenes(acc: dict) -> dict:
    """Retrato da página pública do portal das sirenes ({"m15","1","4","12","24","48","72","96","mes"})."""
    out = {}
    for k, h in {"m15": 0.25, "1": 1, "4": 4, "12": 12, "24": 24, "48": 48, "72": 72, "96": 96}.items():
        v = _num((acc or {}).get(k))
        if v is not None:
            out[float(h)] = v
    return out


EXTRATORES_PAYLOAD = {
    "cemaden_mctic": _acc_mctic,
    "inea": _acc_inea,
    "alerta_rio": lambda p: _acc_chaves(p.get("data") or {}),
    "niteroi": _acc_chaves,
}
# Fontes em que o valor AO VIVO passa a ser a variação do oficial de 24 h (o valor da fonte não é a chuva do intervalo).
FONTES_AO_VIVO = {"cemaden_mctic", "inea"}


def acumulados_do_payload(slug: str, payload) -> dict:
    f = EXTRATORES_PAYLOAD.get(slug)
    if not f or not isinstance(payload, dict):
        return {}
    try:
        return f(payload)
    except Exception:  # noqa: BLE001 - payload inesperado nunca derruba a ingestão
        return {}


# ---------------------------------------------------------------------------------------------------------------------------
# 1. Ao vivo: chuva do intervalo pela variação do oficial de 24 h
# ---------------------------------------------------------------------------------------------------------------------------

def chuva_do_intervalo(a24_atual: float, a24_anterior: float, saiu_da_janela: float, soma_24h: float) -> float:
    """Chuva desde a leitura anterior. `soma_24h` = o que já temos gravado nas 24 h até esta leitura (sem ela).

    Sem o teto, a chuva de ontem voltava todo dia no mesmo horário (02/01/2027): se o oficial já tinha tirado a chuva da
    janela em outra leitura, a variação aqui era zero e `saiu_da_janela` virava "chuva nova", que sairia da janela no dia
    seguinte, e assim por diante. A subida do oficial é chuva certa e nunca é cortada pelo teto."""
    subida = max(0.0, a24_atual - a24_anterior)
    return max(subida, min(a24_atual - a24_anterior + saiu_da_janela, a24_atual - soma_24h))


def ajustar_leituras_novas(slug: str, leituras_criadas) -> dict:
    """Gancho dos conectores (CEMADEN Nacional e INEA): troca o valor de cada leitura NOVA de chuva pela chuva do intervalo
    calculada pela variação do oficial de 24 h. Nunca levanta."""
    from core.models import Reading

    tot = {"ajustadas": 0, "sem_anterior": 0, "erros": 0}
    if slug not in FONTES_AO_VIVO:
        return tot
    novas = [
        (lt, acumulados_do_payload(slug, rd.get("raw_payload")).get(24.0))
        for rd, lt in leituras_criadas
        if rd.get("reading_type") == Reading.ReadingType.CHUVA_MM
    ]
    novas = [(lt, a) for lt, a in novas if a is not None]
    if not novas:
        return tot
    try:
        ids_novas = {lt.id for lt, _ in novas}
        ini = min(lt.timestamp for lt, _ in novas) - dt.timedelta(hours=24) - MAX_GAP_AO_VIVO
        fim = max(lt.timestamp for lt, _ in novas)
        por_est: dict = {}
        for sid, rid, ts, val, p in Reading.objects.filter(
            station_id__in={lt.station_id for lt, _ in novas}, reading_type=Reading.ReadingType.CHUVA_MM,
            timestamp__gt=ini, timestamp__lte=fim, value__gte=0,
        ).values_list("station_id", "id", "timestamp", "value", "raw_payload"):
            por_est.setdefault(sid, []).append([rid, ts, val, p])
    except Exception:  # noqa: BLE001
        logger.exception("Falha ao carregar leituras para a variação de 24 h (%s)", slug)
        tot["erros"] += 1
        return tot
    mudar = []
    for lt, a24 in sorted(novas, key=lambda x: x[0].timestamp):
        try:
            linhas = sorted(por_est.get(lt.station_id, []), key=lambda r: r[1])
            ant = None
            for r in linhas:
                if r[1] >= lt.timestamp:
                    break
                a = acumulados_do_payload(slug, r[3]).get(24.0)
                if a is not None and lt.timestamp - r[1] <= MAX_GAP_AO_VIVO:
                    ant = (r[1], a)
            if ant is None:
                tot["sem_anterior"] += 1
                continue
            saiu = sum(
                r[2] for r in linhas
                if ant[0] - dt.timedelta(hours=24) < r[1] <= lt.timestamp - dt.timedelta(hours=24) and r[0] not in ids_novas
            )
            soma_24h = sum(r[2] for r in linhas if lt.timestamp - dt.timedelta(hours=24) < r[1] < lt.timestamp)
            v = round(chuva_do_intervalo(a24, ant[1], saiu, soma_24h), 3)
            for r in linhas:
                if r[0] == lt.id:
                    r[2] = v  # vale para as próximas novas da mesma estação nesta rodada
            if abs(v - lt.value) > 1e-6:
                p = dict(lt.raw_payload or {})
                p.setdefault("_valor_fonte", lt.value)
                lt.value, lt.raw_payload = v, p
                mudar.append(lt)
        except Exception:  # noqa: BLE001
            tot["erros"] += 1
            logger.exception("Falha na variação de 24 h da leitura %s", getattr(lt, "id", "?"))
    if mudar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
        tot["ajustadas"] = len(mudar)
    return tot


# ---------------------------------------------------------------------------------------------------------------------------
# 2. Fechamento do dia
# ---------------------------------------------------------------------------------------------------------------------------

def meia_noite(data: dt.date) -> dt.datetime:
    """00h de `data` em Brasília, como datetime com fuso."""
    return dt.datetime(data.year, data.month, data.day, tzinfo=TZ)


def total_oficial_do_dia(retratos, data: dt.date):
    """`retratos` = [(ref, {horas: mm})] da estação perto das meias-noites. Devolve (mm, origem, ref) ou None.
    Preferência: 48 h − 24 h na meia-noite seguinte (definitivo); senão 24 h na meia-noite do fim do dia."""
    def mais_perto(alvo, precisa):
        melhor = None
        for ref, acc in retratos:
            if all(h in acc for h in precisa) and abs(ref - alvo) <= TOL_MEIA_NOITE:
                if melhor is None or abs(ref - alvo) < abs(melhor[0] - alvo):
                    melhor = (ref, acc)
        return melhor

    fim = meia_noite(data + dt.timedelta(days=1))
    r = mais_perto(fim + dt.timedelta(days=1), (24.0, 48.0))
    if r:
        return round(max(r[1][48.0] - r[1][24.0], 0.0), 2), "oficial_48_24", r[0]
    r = mais_perto(fim, (24.0,))
    if r:
        return round(r[1][24.0], 2), "oficial_24", r[0]
    return None


def _ajustar_dia(station, data: dt.date, total: float, forma=None) -> dict:
    """Ajusta as leituras de chuva de `data` (00h–24h local) para somarem `total`. `forma` = {reading_id: peso} opcional
    (ex.: variação de 24 h); senão usa os valores gravados. Devolve {"antes", "alteradas", "criadas"}."""
    from core.models import Reading

    ini, fim = meia_noite(data), meia_noite(data + dt.timedelta(days=1))
    linhas = list(
        Reading.objects.filter(station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim)
        .order_by("timestamp")
    )
    linhas = [r for r in linhas if r.value >= 0]
    antes = round(sum(r.value for r in linhas), 3)
    out = {"antes": antes, "alteradas": 0, "criadas": 0}
    if abs(antes - total) <= 0.05:
        return out
    pesos = {r.id: max(0.0, (forma or {}).get(r.id, 0.0)) for r in linhas}
    if sum(pesos.values()) <= 1e-9:
        pesos = {r.id: r.value for r in linhas}
    soma_p = sum(pesos.values())
    if soma_p <= 1e-9:
        if total <= 0:
            return out
        if not linhas:
            Reading.objects.get_or_create(
                station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp=fim - dt.timedelta(seconds=1),
                defaults={"value": round(total, 3), "raw_payload": {"_fechamento_diario": True}},
            )
            out["criadas"] = 1
            return out
        pesos = {linhas[-1].id: 1.0}  # sem forma nenhuma: a chuva do dia entra na última leitura do dia
        soma_p = 1.0
    mudar, acumulado = [], 0.0
    ult = max((r for r in linhas if pesos.get(r.id, 0) > 0), key=lambda r: r.timestamp)
    for r in linhas:
        if r is ult:
            continue
        novo = round(total * pesos.get(r.id, 0.0) / soma_p, 3)
        acumulado += novo
        if abs(novo - r.value) > 1e-6:
            r.raw_payload = {**(r.raw_payload or {}), "_valor_fonte": (r.raw_payload or {}).get("_valor_fonte", r.value)}
            r.value = novo
            mudar.append(r)
    novo = round(max(total - acumulado, 0.0), 3)
    if abs(novo - ult.value) > 1e-6:
        ult.raw_payload = {**(ult.raw_payload or {}), "_valor_fonte": (ult.raw_payload or {}).get("_valor_fonte", ult.value)}
        ult.value = novo
        mudar.append(ult)
    if mudar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
    out["alteradas"] = len(mudar)
    return out


def recalcular_intervalos(slug: str, linhas, ini: dt.datetime) -> dict:
    """{reading_id: mm} das leituras depois de `ini`, pela variação do oficial de 24 h, em ordem de tempo (cada valor novo já
    vale para os seguintes). `linhas` = [(id, timestamp, valor, raw_payload)] em ordem, com as 30 h antes de `ini`. Leitura sem
    oficial de 24 h, ou sem anterior a até 6 h, fica fora do resultado e conta com o valor gravado."""
    tempos = [ln[1] for ln in linhas]
    valores = [ln[2] for ln in linhas]
    dia = dt.timedelta(hours=24)
    novos, ant = {}, None
    for i, (rid, ts, _val, p) in enumerate(linhas):
        a = acumulados_do_payload(slug, p).get(24.0)
        if a is None:
            continue
        if ts > ini and ant is not None and ts - ant[0] <= MAX_GAP_AO_VIVO:
            corte = bisect_right(tempos, ts - dia)
            saiu = sum(valores[bisect_right(tempos, ant[0] - dia):corte])
            valores[i] = novos[rid] = round(chuva_do_intervalo(a, ant[1], saiu, sum(valores[corte:i])), 3)
        ant = (ts, a)
    return novos


def _forma_variacao_24h(station, data: dt.date) -> dict:
    """Peso de cada leitura do dia = chuva do intervalo pela variação do oficial de 24 h (usa o dia anterior já gravado)."""
    from core.models import Reading

    ini, fim = meia_noite(data), meia_noite(data + dt.timedelta(days=1))
    linhas = list(
        Reading.objects.filter(
            station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini - dt.timedelta(hours=30),
            timestamp__lte=fim, value__gte=0,
        ).order_by("timestamp").values_list("id", "timestamp", "value", "raw_payload")
    )
    return recalcular_intervalos(station.source.slug, linhas, ini)


def fechar_dia(station, data: dt.date, aplicar: bool = True, retratos=None, forcar: bool = False) -> Optional[dict]:
    """Calcula o total oficial de `data` e (se `aplicar`) ajusta as leituras e grava `ChuvaDiaria`. Devolve o resumo ou None
    se não há retrato oficial perto das meias-noites. `retratos` opcional (sirenes: vem do portal, não do payload)."""
    from core.models import ChuvaDiaria, Reading

    slug = station.source.slug
    if retratos is None:
        retratos = []
        for m in (meia_noite(data + dt.timedelta(days=1)), meia_noite(data + dt.timedelta(days=2))):
            for ts, p in Reading.objects.filter(
                station=station, reading_type=Reading.ReadingType.CHUVA_MM,
                timestamp__gte=m - TOL_MEIA_NOITE, timestamp__lte=m + TOL_MEIA_NOITE,
            ).values_list("timestamp", "raw_payload"):
                acc = acumulados_do_payload(slug, p)
                if acc:
                    retratos.append((ts, acc))
    tot = total_oficial_do_dia(retratos, data)
    if tot is None:
        return None
    mm, origem, ref = tot
    atual = ChuvaDiaria.objects.filter(station=station, data=data).first()
    if not forcar and atual and atual.origem == "oficial_48_24" and origem != "oficial_48_24":
        return {"data": str(data), "mm": atual.mm, "origem": atual.origem, "ja_fechado": True}
    alvo = meia_noite(data + dt.timedelta(days=2 if origem == "oficial_48_24" else 1))
    if not forcar and atual and atual.origem == origem and atual.ref and abs(atual.ref - alvo) < abs(ref - alvo):
        return {"data": str(data), "mm": atual.mm, "origem": atual.origem, "ja_fechado": True}
    resumo = {"data": str(data), "mm": mm, "origem": origem, "ref": ref.isoformat()}
    if not aplicar:
        ini, fim = meia_noite(data), meia_noite(data + dt.timedelta(days=1))
        resumo["antes"] = round(sum(Reading.objects.filter(
            station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim, value__gte=0,
        ).values_list("value", flat=True)), 3)
        return resumo
    forma = _forma_variacao_24h(station, data) if slug in FONTES_AO_VIVO else None
    r = _ajustar_dia(station, data, mm, forma)
    ChuvaDiaria.objects.update_or_create(
        station=station, data=data,
        defaults={"mm": mm, "origem": origem, "ref": ref, "mm_antes": atual.mm_antes if atual and atual.mm_antes is not None else r["antes"]},
    )
    resumo.update(r)
    return resumo


def fechar_pendentes(slug: str, agora=None, limite: int = 60) -> dict:
    """Carona dos conectores logo depois da meia-noite: fecha ontem (provisório) e anteontem (definitivo) das estações da
    fonte, no máximo `limite` estações por rodada (as que ainda não têm o fechamento). Nunca levanta."""
    from django.utils import timezone

    from core.models import ChuvaDiaria, Reading, Station

    tot = {"fechados": 0, "sem_retrato": 0, "erros": 0}
    if slug not in EXTRATORES_PAYLOAD:
        return tot
    agora = timezone.localtime(agora or timezone.now(), TZ)
    if agora.hour >= 3:
        return tot
    hoje = agora.date()
    pedidos = [(hoje - dt.timedelta(days=1), ("oficial_24", "oficial_48_24")), (hoje - dt.timedelta(days=2), ("oficial_48_24",))]
    try:
        feitos = set(
            ChuvaDiaria.objects.filter(station__source__slug=slug, data__in=[d for d, _ in pedidos])
            .values_list("station_id", "data", "origem")
        )
        estacoes = list(Station.objects.select_related("source").filter(source__slug=slug).order_by("id"))

        # Só quem transmitiu perto da meia-noite tem retrato. Sem este filtro, as ~170 estações paradas do CEMADEN Nacional
        # gastavam o limite de toda rodada e as do fim da lista nunca eram fechadas (02/01/2027).
        def com_retrato(*meias_noites):
            ids, achadas = [e.id for e in estacoes], set()
            for m in meias_noites:
                for i in range(0, len(ids), 300):
                    achadas.update(
                        Reading.objects.filter(
                            station_id__in=ids[i : i + 300], reading_type=Reading.ReadingType.CHUVA_MM,
                            timestamp__gte=m - TOL_MEIA_NOITE, timestamp__lte=m + TOL_MEIA_NOITE,
                        ).values_list("station_id", flat=True)
                    )
            return achadas

        ontem, anteontem = pedidos[0][0], pedidos[1][0]
        m_hoje = com_retrato(meia_noite(hoje))
        transmitiram = {ontem: m_hoje, anteontem: m_hoje | com_retrato(meia_noite(ontem))}
    except Exception:  # noqa: BLE001
        logger.exception("Falha ao listar fechamentos pendentes de %s", slug)
        tot["erros"] += 1
        return tot
    from django.core.cache import caches

    cache = caches["arquivo"]  # cada rodada do cron é um processo novo: o cache de memória perdia a lista a cada rodada
    feitos_por = {(s, d): o for s, d, o in feitos}
    n = 0
    for data, aceitas in pedidos:
        chave = f"fechamento_chuva:{slug}:{data}:{'-'.join(aceitas)}"
        tentados = set(cache.get(chave) or [])  # rodízio: quem já foi tentado nesta madrugada não volta para o começo da fila
        for st in estacoes:
            if feitos_por.get((st.id, data)) in aceitas or st.id in tentados or st.id not in transmitiram[data]:
                continue
            if n >= limite:
                cache.set(chave, list(tentados), 6 * 3600)
                return tot
            n += 1
            tentados.add(st.id)
            try:
                if fechar_dia(st, data) is None:
                    tot["sem_retrato"] += 1
                    if agora < meia_noite(hoje) + TOL_MEIA_NOITE + dt.timedelta(minutes=10):
                        tentados.discard(st.id)  # o retrato da meia-noite pode ainda não ter chegado: tenta de novo
                else:
                    tot["fechados"] += 1
            except Exception:  # noqa: BLE001
                tot["erros"] += 1
                logger.exception("Falha ao fechar o dia %s da estação %s", data, st.id)
        cache.set(chave, list(tentados), 6 * 3600)
    return tot
