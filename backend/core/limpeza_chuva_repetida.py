"""Limpeza da chuva que se repetia a cada 24 h (02/01/2027).

Até a correção de `reconciliacao_chuva.chuva_do_intervalo`, estações do CEMADEN Nacional gravavam todo dia, no mesmo horário, a
chuva de um dia antigo (Rio Bonito: 18,869 mm às 16h20 desde 18/12/2026), com a fonte informando 24 h sem chuva. Aqui as leituras
do período são recalculadas em ordem, com a regra corrigida, e cada dia com total oficial é ajustado para somar esse total.

Nada é apagado: a leitura que muda guarda o valor anterior em `raw_payload["_antes_limpeza"]`, e `desfazer` o devolve."""
from __future__ import annotations

import datetime as dt

from django.utils import timezone

from .reconciliacao_chuva import (
    FONTES_AO_VIVO, TOL_MEIA_NOITE, TZ, acumulados_do_payload, meia_noite, recalcular_intervalos, total_oficial_do_dia,
)

MARCA = "_antes_limpeza"


def _leituras(station, ini: dt.datetime, fim: dt.datetime):
    from .models import Reading

    return Reading.objects.filter(
        station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim, value__gte=0
    ).order_by("timestamp")


def limpar(station, desde: dt.date, aplicar: bool = False, agora=None) -> dict:
    """Recalcula a chuva de `desde` até agora. Sem `aplicar`, só conta o que mudaria."""
    from .models import ChuvaDiaria, Reading

    slug = station.source.slug
    if slug not in FONTES_AO_VIVO:
        raise ValueError(f"fonte sem cálculo pela variação de 24 h: use {sorted(FONTES_AO_VIVO)}")
    hoje = timezone.localtime(agora or timezone.now(), TZ).date()
    objetos = list(_leituras(station, meia_noite(desde) - dt.timedelta(hours=30), meia_noite(hoje + dt.timedelta(days=1)) + TOL_MEIA_NOITE))
    valores = {r.id: r.value for r in objetos}
    retratos = [(r.timestamp, acc) for r in objetos if (acc := acumulados_do_payload(slug, r.raw_payload))]
    fechados = {c.data: c for c in ChuvaDiaria.objects.filter(station=station, data__gte=desde)}
    dias, a_fechar, data = [], [], desde
    while data <= hoje:
        ini, fim = meia_noite(data), meia_noite(data + dt.timedelta(days=1))
        linhas = [(r.id, r.timestamp, valores[r.id], r.raw_payload) for r in objetos if ini - dt.timedelta(hours=30) < r.timestamp <= fim]
        do_dia = [ln[0] for ln in linhas if ln[1] > ini]
        antes = sum(valores[i] for i in do_dia)
        gravados = {i: valores[i] for i in do_dia}
        valores.update(recalcular_intervalos(slug, linhas, ini))
        total, oficial = None, None
        if data < hoje:
            atual = fechados.get(data)
            oficial = total_oficial_do_dia(retratos, data)
            if atual is not None and atual.origem == "oficial_48_24":
                total = atual.mm
            elif oficial is not None:
                total = oficial[0]
                a_fechar.append((data, oficial, antes))
        if total is not None and do_dia:
            soma = sum(valores[i] for i in do_dia)
            if soma <= 1e-9 and total > 0:  # sem forma recalculada: usa a gravada; sem nenhuma, a última leitura do dia
                valores.update(gravados if antes > 1e-9 else {do_dia[-1]: total})
                soma = sum(valores[i] for i in do_dia)
            if soma > 1e-9:
                for i in do_dia:
                    valores[i] = round(valores[i] * total / soma, 3)
        depois = sum(valores[i] for i in do_dia)
        if abs(antes - depois) > 0.05:
            dias.append({"data": str(data), "antes_mm": round(antes, 1), "depois_mm": round(depois, 1), "oficial_mm": total})
        data += dt.timedelta(days=1)
    mudar = []
    for r in objetos:
        if abs(valores[r.id] - r.value) > 1e-3:
            r.raw_payload = {**(r.raw_payload or {}), MARCA: (r.raw_payload or {}).get(MARCA, r.value)}
            r.value = valores[r.id]
            mudar.append(r)
    if aplicar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
        for d, (mm, origem, ref), antes in a_fechar:
            atual = fechados.get(d)
            if atual is None or atual.origem != origem:
                ChuvaDiaria.objects.update_or_create(
                    station=station, data=d,
                    defaults={"mm": mm, "origem": origem, "ref": ref, "mm_antes": atual.mm_antes if atual and atual.mm_antes is not None else round(antes, 3)},
                )
    return {
        "estacao": station.id, "nome": station.name, "municipio": station.municipality, "leituras": len(mudar),
        "mm_retirados": round(sum(d["antes_mm"] - d["depois_mm"] for d in dias), 1), "dias": dias,
    }


def desfazer(station, desde: dt.date, aplicar: bool = False) -> dict:
    """Devolve às leituras o valor de antes da limpeza. Os totais diários (`ChuvaDiaria`) ficam: são os oficiais da fonte."""
    from .models import Reading

    mudar = []
    for r in _leituras(station, meia_noite(desde) - dt.timedelta(hours=30), timezone.now() + dt.timedelta(days=1)):
        if MARCA in (r.raw_payload or {}):
            r.raw_payload = dict(r.raw_payload)
            r.value = r.raw_payload.pop(MARCA)
            mudar.append(r)
    if aplicar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
    return {"estacao": station.id, "nome": station.name, "leituras": len(mudar)}


def em_lote(fonte: str, desde: dt.date, offset: int = 0, limite: int = 20, aplicar: bool = False, voltar: bool = False) -> dict:
    """Roda um lote de estações (ordem por id); `proximo_offset` diz de onde continuar (None = acabou)."""
    import time

    from .models import Station

    if fonte not in FONTES_AO_VIVO:
        raise ValueError(f"fonte sem cálculo pela variação de 24 h: use {sorted(FONTES_AO_VIVO)}")
    todas = list(Station.objects.select_related("source").filter(source__slug=fonte).order_by("id"))
    inicio, saida, feitas = time.monotonic(), [], 0
    for st in todas[offset : offset + limite]:
        if time.monotonic() - inicio > 60:
            break
        r = desfazer(st, desde, aplicar) if voltar else limpar(st, desde, aplicar)
        feitas += 1
        if r["leituras"]:
            saida.append(r)
    prox = offset + feitas
    return {
        "aplicado": aplicar, "desfazer": voltar, "total_estacoes": len(todas), "proximo_offset": prox if prox < len(todas) else None,
        "leituras": sum(r["leituras"] for r in saida), "mm_retirados": round(sum(r.get("mm_retirados", 0) for r in saida), 1),
        "estacoes": saida,
    }
