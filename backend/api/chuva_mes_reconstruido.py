"""Reconstrução do acumulado do MÊS (calendário) a partir dos acumulados OFICIAIS de 24 h (17/12/2026).

Problema: fontes "balde" (CEMADEN Nacional/MCTIC, parte do INEA) perdem leituras; a soma do que gravamos em `Reading`
fica abaixo do oficial (ex.: Barra do Piraí, mês 75 mm com 117 mm oficiais só nas últimas 96 h).

Método: a 1ª leitura de cada hora grava em `AcumuladoOficial` o acumulado oficial de 24 h. O retrato logo após a
meia-noite local (00:00–02:00) é o total do dia que acabou. Mês = soma dos dias completos (o maior entre o oficial e a
nossa soma do dia) + o dia de hoje (maior entre a nossa soma e a maior janela oficial que cabe desde a meia-noite).
Nunca fica abaixo do que já calculávamos. Dia sem retrato usa a nossa soma do dia."""
from __future__ import annotations

import datetime as dt
from collections import defaultdict

from django.db.models import Case, F, FloatField, Q, Sum, Value, When
from django.utils import timezone

from core.models import AcumuladoOficial, Reading

JANELAS_HOJE_H = (1, 3, 6, 12, 24)
FOLGA_APOS_MEIA_NOITE_H = 2


def reconstruir_mes(stations, agora=None) -> dict:
    """{station_id: mm} do mês até agora, só para estações com retratos oficiais de 24 h neste mês e quando o valor
    reconstruído supera o que as leituras gravadas dão. Nunca levanta: falha aqui não pode derrubar a tabela."""
    try:
        return _reconstruir(stations, agora or timezone.now())
    except Exception:  # noqa: BLE001
        import logging

        logging.getLogger(__name__).exception("Falha ao reconstruir o acumulado do mês")
        return {}


def _reconstruir(stations, agora) -> dict:
    local = timezone.localtime(agora)
    inicio_hoje = local.replace(hour=0, minute=0, second=0, microsecond=0)
    if inicio_hoje.day == 1:
        return {}  # primeiro dia do mês: só o dia de hoje, nada a reconstruir
    inicio_mes = inicio_hoje.replace(day=1)
    fronteiras = [inicio_mes.replace(day=d) for d in range(1, inicio_hoje.day + 1)]  # meia-noite de cada dia até hoje
    folga = dt.timedelta(hours=FOLGA_APOS_MEIA_NOITE_H)

    por_id = {s.id: s for s in stations}
    # Retratos de 24 h logo após cada meia-noite (a partir do dia 2): o mais antigo de cada faixa.
    filtro = Q()
    for fim_dia in fronteiras[1:]:
        filtro |= Q(referencia__gte=fim_dia, referencia__lt=fim_dia + folga)
    snaps: dict = defaultdict(dict)  # station_id -> {indice do dia (0 = dia 1): mm}
    for sid, ref, valor in (
        AcumuladoOficial.objects.filter(station_id__in=list(por_id), janela_h=24, valor_mm__gte=0)
        .filter(filtro)
        .order_by("referencia")
        .values_list("station_id", "referencia", "valor_mm")
    ):
        ref_local = timezone.localtime(ref)
        idx = ref_local.day - 2  # a leitura de 00:xx do dia N fecha o dia N-1 (índice N-2)
        snaps[sid].setdefault(idx, valor)
    if not snaps:
        return {}

    # Nossa soma por dia completo + hoje, numa só consulta (uma coluna Sum por dia).
    anotacoes = {}
    for i, ini in enumerate(fronteiras):
        fim = fronteiras[i + 1] if i + 1 < len(fronteiras) else agora
        anotacoes[f"d{i}"] = Sum(
            Case(When(timestamp__gte=ini, timestamp__lt=fim, then=F("value")), default=Value(0.0), output_field=FloatField())
        )
    nossas = {
        row["station_id"]: row
        for row in Reading.objects.filter(
            station_id__in=list(snaps),
            reading_type=Reading.ReadingType.CHUVA_MM,
            value__gte=0,
            timestamp__gte=inicio_mes,
        )
        .values("station_id")
        .annotate(**anotacoes)
    }

    # 18/12/2026: dia já fechado no total oficial (ChuvaDiaria) — a soma gravada JÁ é a oficial; não mistura com o retrato.
    from core.models import ChuvaDiaria

    fechados = set(
        ChuvaDiaria.objects.filter(station_id__in=list(snaps), data__gte=inicio_mes.date(), data__lt=inicio_hoje.date())
        .values_list("station_id", "data")
    )
    horas_desde_meia_noite = (agora - inicio_hoje).total_seconds() / 3600
    saida = {}
    for sid, dias in snaps.items():
        linha = nossas.get(sid)
        if not linha:
            continue
        n_hoje = len(fronteiras) - 1
        total = 0.0
        for i in range(n_hoje):
            nosso = linha.get(f"d{i}") or 0.0
            if (sid, fronteiras[i].date()) in fechados:
                total += nosso
                continue
            total += max(dias.get(i, 0.0), nosso)
        hoje = linha.get(f"d{n_hoje}") or 0.0
        hoje = max(hoje, _oficial_hoje(por_id[sid], agora, horas_desde_meia_noite))
        total += hoje
        calculado = sum((linha.get(f"d{i}") or 0.0) for i in range(n_hoje + 1))
        if total > calculado + 0.05:
            saida[sid] = round(total, 2)
    return saida


def _oficial_hoje(station, agora, horas) -> float:
    """Maior janela oficial (1/3/6/12/24 h) que cabe desde a meia-noite, do retrato recente da estação (lower bound de hoje)."""
    snap = (station.raw_metadata or {}).get("acumulados_oficiais") or {}
    ref = snap.get("referencia")
    if not ref:
        return 0.0
    try:
        ref_dt = dt.datetime.fromisoformat(ref)
    except ValueError:
        return 0.0
    if ref_dt.tzinfo is None:
        ref_dt = ref_dt.replace(tzinfo=dt.timezone.utc)
    if agora - ref_dt > dt.timedelta(hours=2):
        return 0.0
    # janelas contadas a partir da leitura (`ref_dt`), não de agora: usa as horas desde a meia-noite NA leitura
    meia_noite = timezone.localtime(ref_dt).replace(hour=0, minute=0, second=0, microsecond=0)
    h = (ref_dt - meia_noite).total_seconds() / 3600
    melhor = 0.0
    for w in JANELAS_HOJE_H:
        v = (snap.get("acc") or {}).get(str(w))
        if v is not None and v >= 0 and w <= h:
            melhor = max(melhor, v)
    return melhor
