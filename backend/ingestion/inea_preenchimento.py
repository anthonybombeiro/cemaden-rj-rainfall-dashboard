"""Preenchimento de lacunas do INEA pelas páginas das estações (23/12/2026).

Em 22/12/2026 o INEA tirou o `dados.xml` do ar (~10h15) e as leituras de 15 min ficaram sem gravar até o conector passar
a ler as tabelas por região (22h). A página de cada estação (`/dados/regiao/<código>.html`) traz os últimos 10 dias com as
MESMAS colunas da tabela ao vivo: data/hora, chuva último (15 min), 1h, 4h, 24h, 96h, 30d e nível último. Assim cada linha
vira uma leitura igual à que o conector teria gravado na hora, com os acumulados oficiais no `raw_payload`.

Regras:
  - só grava onde NÃO existe leitura do mesmo tipo a até 7 min (nunca duplica nem troca leitura já gravada);
  - "Dado Nulo" não vira leitura;
  - chuva nova passa pelo mesmo ajuste ao vivo (variação do oficial de 24 h) e pela qualidade;
  - os dias já encerrados que receberam leitura são fechados de novo no total oficial (`fechar_dia`), para a soma do dia
    continuar igual ao acumulado oficial do INEA;
  - linha com minuto 00 grava também o `AcumuladoOficial` daquela hora (get_or_create).
Rastro: `raw_payload["_preenchimento"]`.
"""
from __future__ import annotations

import datetime as dt
import logging
import re

import requests

logger = logging.getLogger("ingestion")

URL_PAGINA = "https://alertadecheias.inea.rj.gov.br/dados/regiao/{codigo}.html"
TOL_EXISTENTE = dt.timedelta(minutes=7)
MARCA = "pagina_estacao_23-12-2026"


def _linhas_pagina(html: str) -> list[dict]:
    """Linhas da tabela da página: [{data_hora (UTC), chuva_mm, acc{1,4,24,96,720}, nivel_m}]."""
    from ingestion.connectors.inea import _celulas, _parse_data_hora, _to_float

    out = []
    for tr in re.findall(r"<tr.*?</tr>", html, re.S):
        c = _celulas(tr)
        if len(c) < 8:
            continue
        ts = _parse_data_hora(c[0])
        if ts is None:
            continue
        out.append(
            {
                "data_hora": ts,
                "chuva_mm": _to_float(c[1]),
                "acc": {"1": _to_float(c[2]), "4": _to_float(c[3]), "24": _to_float(c[4]), "96": _to_float(c[5]), "720": _to_float(c[6])},
                "nivel_m": _to_float(c[7]),
            }
        )
    return out


def _baixar(codigo: str) -> str:
    from ingestion.connectors.inea import BROWSER_HEADERS

    resp = requests.get(URL_PAGINA.format(codigo=codigo), headers=BROWSER_HEADERS, timeout=(10, 90), verify=False)
    resp.raise_for_status()
    return resp.content.decode("latin-1")  # a página declara UTF-8 mas vem em Latin-1; as colunas lidas são só números e datas


def preencher_estacao(station, inicio: dt.datetime, fim: dt.datetime, aplicar: bool = True, html: str | None = None) -> dict:
    """Grava as leituras da página da estação no intervalo (inicio, fim] (UTC) que ainda não existem."""
    from django.utils import timezone

    from core.models import AcumuladoOficial, Reading
    from core.qualidade import registrar_qualidade_chuva
    from core.reconciliacao_chuva import TZ, ajustar_leituras_novas, fechar_dia

    meta = station.raw_metadata or {}
    codigo = meta.get("codigo_pagina_inea") or ""
    res = {"estacao": station.name, "id": station.id, "chuva": 0, "nivel": 0, "acumulados": 0, "dias_fechados": []}
    if not codigo:
        res["pulada"] = "sem código da página"
        return res
    try:
        linhas = _linhas_pagina(html if html is not None else _baixar(codigo))
    except Exception as exc:  # noqa: BLE001
        res["erro"] = f"{exc.__class__.__name__}: {exc}"
        return res
    linhas = [ln for ln in linhas if inicio < ln["data_hora"] <= fim]
    res["linhas_pagina"] = len(linhas)
    if not linhas:
        return res
    com_nivel = meta.get("tipo_inea") == "Plu/Flu"
    existentes: dict = {Reading.ReadingType.CHUVA_MM: [], Reading.ReadingType.NIVEL_M: []}
    for tipo, ts in Reading.objects.filter(
        station=station, reading_type__in=list(existentes), timestamp__gte=inicio - TOL_EXISTENTE, timestamp__lte=fim + TOL_EXISTENTE
    ).values_list("reading_type", "timestamp"):
        existentes[tipo].append(ts)

    def ja_tem(tipo, ts) -> bool:
        return any(abs(t - ts) <= TOL_EXISTENTE for t in existentes[tipo])

    novas_chuva, novas_nivel, acumulados = [], [], []
    for ln in sorted(linhas, key=lambda x: x["data_hora"]):
        ts = ln["data_hora"]
        payload = {
            "codigo": codigo,
            "tipo": meta.get("tipo_inea") or "",
            "nome": station.name,
            "data_hora": ts.isoformat(),
            "chuva_mm": ln["chuva_mm"],
            "nivel_m": ln["nivel_m"],
            "acc": ln["acc"],
            "fonte_inea": f"dados/regiao/{codigo}.html",
            "_preenchimento": MARCA,
        }
        if ln["chuva_mm"] is not None and ln["chuva_mm"] >= 0 and not ja_tem(Reading.ReadingType.CHUVA_MM, ts):
            novas_chuva.append((ts, ln["chuva_mm"], payload))
        if com_nivel and ln["nivel_m"] is not None and not ja_tem(Reading.ReadingType.NIVEL_M, ts):
            novas_nivel.append((ts, ln["nivel_m"], payload))
        if ts.minute == 0:
            for janela, chave in ((1, "1"), (24, "24"), (96, "96")):
                if ln["acc"].get(chave) is not None:
                    acumulados.append((janela, ts, ln["acc"][chave]))
    res.update(chuva=len(novas_chuva), nivel=len(novas_nivel))
    if novas_chuva:
        res["chuva_soma_fonte_mm"] = round(sum(v for _t, v, _p in novas_chuva), 2)
        res["periodo"] = [
            timezone.localtime(novas_chuva[0][0], TZ).strftime("%d/%m %H:%M"),
            timezone.localtime(novas_chuva[-1][0], TZ).strftime("%d/%m %H:%M"),
        ]
    if not aplicar:
        return res

    criadas_chuva = []
    for ts, v, p in novas_chuva:
        lt, criada = Reading.objects.get_or_create(
            station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp=ts, defaults={"value": v, "raw_payload": p}
        )
        if criada:
            criadas_chuva.append(({"reading_type": Reading.ReadingType.CHUVA_MM, "value": v, "timestamp": ts, "raw_payload": p}, lt))
    for ts, v, p in novas_nivel:
        Reading.objects.get_or_create(
            station=station, reading_type=Reading.ReadingType.NIVEL_M, timestamp=ts, defaults={"value": v, "raw_payload": p}
        )
    for janela, ts, v in acumulados:
        _, criado = AcumuladoOficial.objects.get_or_create(
            station=station, janela_h=janela, referencia=ts, defaults={"valor_mm": float(v)}
        )
        res["acumulados"] += int(criado)
    if criadas_chuva:
        res["ajuste_ao_vivo"] = ajustar_leituras_novas("inea", criadas_chuva)
        registrar_qualidade_chuva(criadas_chuva, timezone.now())
        hoje = timezone.localtime(timezone.now(), TZ).date()
        dias = sorted({timezone.localtime(ts - dt.timedelta(seconds=1), TZ).date() for ts, _v, _p in novas_chuva})
        for d in dias:
            if d >= hoje:
                continue
            try:
                f = fechar_dia(station, d)
            except Exception as exc:  # noqa: BLE001
                logger.exception("Falha ao refechar %s da estação %s", d, station.id)
                f = {"erro": exc.__class__.__name__}
            res["dias_fechados"].append(f or {"data": str(d), "sem_retrato": True})
    return res


def preencher(inicio: dt.datetime, fim: dt.datetime, aplicar: bool = True, offset: int = 0, limite: int = 10) -> dict:
    """Roda `preencher_estacao` num lote de estações do INEA (ordem por id)."""
    from core.models import Station

    estacoes = list(Station.objects.filter(source__slug="inea").order_by("id"))
    lote = estacoes[offset : offset + limite]
    resultados = [preencher_estacao(st, inicio, fim, aplicar) for st in lote]
    prox = offset + len(lote)
    return {
        "total_estacoes": len(estacoes),
        "offset": offset,
        "proximo_offset": prox if prox < len(estacoes) else None,
        "aplicado": aplicar,
        "chuva_criadas": sum(r.get("chuva", 0) for r in resultados),
        "nivel_criadas": sum(r.get("nivel", 0) for r in resultados),
        "estacoes": resultados,
    }
