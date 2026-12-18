"""Importação do histórico OFICIAL dos pluviômetros das sirenes do CEMADEN-RJ (18/12/2026).

O portal das sirenes (sirene.cbmerj.rj.gov.br, operado pela GridLab) tem, na área autenticada, a "Consulta do Histórico dos
Pluviômetros (Calculado)" (`ConsultaPluviometros?cmd=dadosPluviometrosCalculadoPeriodo`, POST). Para cada estação ela lista
TODOS os registros desde a instalação, com Tempo3m, Tempo6m, Tempo15m, Tempo1h … Tempo96h, Tempo30d e a data e hora:
  - um registro a cada 15 min, na grade :00/:15/:30/:45 — o Tempo15m dele é a chuva exata daquele quarto de hora;
  - durante a chuva, registros EXTRAS a cada 3 min, fora da grade, cada um com o Tempo15m deslizante — somar esses contaria a
    mesma chuva várias vezes (Rosário 2, 26/11: 295 mm somando tudo × 81,6 mm oficiais em 24 h);
  - o registro de 00h00 traz o 24 h e o 48 h oficiais (fechamento do dia, como nas outras redes).
A data inicial do formulário é ignorada pelo portal: vem o histórico inteiro (≈18 s por estação); filtramos aqui.
Login: o mesmo login de serviço do conector das sirenes (criado pelo diretor do CEMADEN-RJ para esta automação).
"""
from __future__ import annotations

import datetime as dt
import logging
import re

from django.utils import timezone

logger = logging.getLogger("ingestion")

COL_15M, COL_24H, COL_48H = 5, 9, 10
# Nome do município como o FORMULÁRIO do portal espera, quando difere do gravado na estação (18/12/2026).
MUNICIPIO_NO_PORTAL = {"Cachoeira de Macacu": "Cachoeiras de Macacu"}


def _num(s):
    try:
        v = float(str(s).replace(",", "."))
    except (TypeError, ValueError):
        return None
    return v if v >= 0 else None


def restaurar(station, desde: dt.date, ate: dt.date) -> dict:
    """Desfaz a importação no período: volta cada leitura ao `_valor_fonte` guardado e zera as criadas pela importação."""
    from core.models import ChuvaDiaria, Reading
    from core.reconciliacao_chuva import meia_noite

    ini, fim = meia_noite(desde), meia_noite(ate + dt.timedelta(days=1))
    mudar, apagar = [], []
    for r in Reading.objects.filter(station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim):
        p = r.raw_payload or {}
        if p.get("_historico_portal") and "_valor_fonte" not in p:
            apagar.append(r.id)
        elif "_valor_fonte" in p:
            r.value = float(p["_valor_fonte"])
            r.raw_payload = {k: v for k, v in p.items() if k not in ("_valor_fonte", "_historico_portal", "_fora_da_grade")}
            mudar.append(r)
    if mudar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
    if apagar:
        Reading.objects.filter(id__in=apagar).delete()
    n_dias, _ = ChuvaDiaria.objects.filter(station=station, data__gte=desde, data__lte=ate).delete()
    return {"estacao": station.id, "restauradas": len(mudar), "removidas_criadas": len(apagar), "dias_desfeitos": n_dias}


def restaurar_dias_sem_fechamento(station, desde: dt.date, ate: dt.date) -> dict:
    """Desfaz a importação SÓ nos dias do período que ficaram sem `ChuvaDiaria` (sem total oficial para fechar)."""
    from core.models import ChuvaDiaria, Reading

    fechados = set(ChuvaDiaria.objects.filter(station=station, data__gte=desde, data__lte=ate).values_list("data", flat=True))
    dias = []
    d = desde
    while d <= ate:
        if d not in fechados:
            dias.append(d)
        d += dt.timedelta(days=1)
    tot = {"estacao": station.id, "dias": len(dias), "restauradas": 0, "removidas_criadas": 0}
    for d in dias:
        r = restaurar(station, d, d)
        tot["restauradas"] += r["restauradas"]
        tot["removidas_criadas"] += r["removidas_criadas"]
    return tot


def baixar(station) -> list[tuple[dt.datetime, list[str]]]:
    """[(instante com fuso, colunas)] do histórico oficial da estação, em ordem cronológica."""
    from django.conf import settings

    from core.reconciliacao_chuva import TZ
    from ingestion.connectors.cemaden_rj_sirenes import BASE_URL, _login

    meta = station.raw_metadata or {}
    id_origem = meta.get("id_estacao_origem")
    if id_origem is None:
        raise ValueError("estação sem id_estacao_origem no raw_metadata")
    s = _login(getattr(settings, "CEMADEN_RJ_SIRENES_USERNAME", ""), getattr(settings, "CEMADEN_RJ_SIRENES_PASSWORD", ""))
    agora = timezone.localtime(timezone.now(), TZ)
    dados = {
        "dataHoraInicial": "01/01/2026 00:00:00",
        "dataHoraFinal": (agora + dt.timedelta(minutes=1)).strftime("%d/%m/%Y %H:%M:%S"),
        "nomeMunicipio": MUNICIPIO_NO_PORTAL.get(station.municipality, station.municipality),
        "listaMunicipio": MUNICIPIO_NO_PORTAL.get(station.municipality, station.municipality),
        "idEstacao": str(id_origem),
        "btConsultar": "Consultar",
    }
    r = s.post(
        f"{BASE_URL}/ConsultaPluviometros?cmd=dadosPluviometrosCalculadoPeriodo",
        data={k: v.encode("latin-1", errors="replace") for k, v in dados.items()},
        timeout=120,
    )
    r.raise_for_status()
    html = r.content.decode("latin-1", errors="replace")
    saida = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", html, flags=re.S):
        c = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", x)).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S)]
        if len(c) < 15 or c[0] != str(id_origem):
            continue
        try:
            t = dt.datetime.strptime(c[-1], "%d/%m/%Y %H:%M:%S").replace(tzinfo=TZ)
        except ValueError:
            continue
        saida.append((t, c))
    saida.sort(key=lambda x: x[0])
    return saida


def importar(station, desde: dt.date, ate: dt.date, aplicar: bool = False, linhas=None) -> dict:
    """Troca as leituras gravadas de `desde` 00h a `ate` 24h pela grade oficial de 15 min e fecha cada dia no 24 h/48 h
    oficial do registro de 00h00. Sem `aplicar`, só simula (devolve totais por dia antes/depois)."""
    from core.models import Reading
    from core.reconciliacao_chuva import fechar_dia, meia_noite

    linhas = linhas if linhas is not None else baixar(station)
    ini, fim = meia_noite(desde), meia_noite(ate + dt.timedelta(days=1))
    if not linhas:
        # 18/12/2026: o portal não devolveu histórico (nome/código não casou) — NUNCA mexe nas leituras nesse caso.
        return {"estacao": station.id, "nome": station.name, "erro": "portal sem histórico para esta estação; nada alterado"}
    from core.reconciliacao_chuva import total_oficial_do_dia

    grade = {}  # minuto (sem segundos) -> (instante exato, Tempo15m)
    retratos = []
    for t, c in linhas:
        if t.minute % 15 != 0:
            continue  # registro extra de 3 em 3 min durante a chuva: Tempo15m deslizante, não soma
        v = _num(c[COL_15M])
        if ini < t <= fim and v is not None:
            grade[t.replace(second=0, microsecond=0)] = (t, v)
        if t.hour == 0 and t.minute == 0:
            acc = {h: x for h, x in ((24.0, _num(c[COL_24H])), (48.0, _num(c[COL_48H]))) if x is not None}
            if acc:
                retratos.append((t, acc))
    # Só troca o dia que tem o total OFICIAL para fechar (registro de 00h00); dia sem ele fica como está — a grade pode ter
    # buraco (estação fora do ar no portal) e trocar perderia chuva gravada (Morro do Sossego: 4.100 de ~7.200 registros).
    dias_ok = set()
    d = desde
    while d <= ate:
        if total_oficial_do_dia(retratos, d) is not None:
            dias_ok.add(d)
        d += dt.timedelta(days=1)
    grade = {m: x for m, x in grade.items() if timezone.localtime(x[0] - dt.timedelta(seconds=1)).date() in dias_ok}
    gravadas = list(
        Reading.objects.filter(station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim)
    )
    antes = round(sum(r.value for r in gravadas if r.value >= 0), 2)
    depois = round(sum(v for _, v in grade.values()), 2)
    resumo = {"estacao": station.id, "nome": station.name, "registros_grade": len(grade), "antes_mm": antes, "grade_mm": depois}
    if not aplicar:
        dias = {}
        for t, v in grade.values():
            k = str((timezone.localtime(t - dt.timedelta(seconds=1))).date())
            dias[k] = round(dias.get(k, 0.0) + v, 2)
        resumo["dias_grade"] = dias
        resumo["oficial_24h_meia_noite"] = {
            str((t - dt.timedelta(days=1)).date()): acc.get(24.0) for t, acc in retratos if ini < t <= fim + dt.timedelta(days=1)
        }
        return resumo
    gravadas = [r for r in gravadas if timezone.localtime(r.timestamp - dt.timedelta(seconds=1)).date() in dias_ok]
    por_minuto = {timezone.localtime(r.timestamp).replace(second=0, microsecond=0): r for r in gravadas}
    mudar, novas = [], []
    for minuto, (t, v) in grade.items():
        r = por_minuto.pop(minuto, None)
        if r is None:
            novas.append(Reading(station=station, reading_type=Reading.ReadingType.CHUVA_MM, timestamp=t, value=v,
                                 raw_payload={"_historico_portal": True, "Tempo15m": v}))
        elif abs(r.value - v) > 1e-6:
            r.raw_payload = {**(r.raw_payload or {}), "_valor_fonte": (r.raw_payload or {}).get("_valor_fonte", r.value), "_historico_portal": True}
            r.value = v
            mudar.append(r)
    for r in por_minuto.values():  # amostras antigas fora da grade (janela deslizante): a chuva delas já está na grade
        if r.value != 0:
            r.raw_payload = {**(r.raw_payload or {}), "_valor_fonte": (r.raw_payload or {}).get("_valor_fonte", r.value), "_fora_da_grade": True}
            r.value = 0.0
            mudar.append(r)
    if mudar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
    if novas:
        Reading.objects.bulk_create(novas, ignore_conflicts=True, batch_size=500)
    resumo.update({"alteradas": len(mudar), "criadas": len(novas)})
    fechados = 0
    d = desde
    while d <= ate:
        if fechar_dia(station, d, retratos=retratos, forcar=True):
            fechados += 1
        d += dt.timedelta(days=1)
    resumo["dias_fechados"] = fechados
    return resumo
