"""Auditoria da chuva gravada × dado oficial das fontes (18/12/2026).

Só leitura. Existe para conferir, estação por estação, se o que gravamos em `Reading(chuva_mm)` espelha o que a fonte publica,
usando o retrato bruto que veio junto de cada leitura (`raw_payload`) e os acumulados oficiais guardados (`AcumuladoOficial` e
`Station.raw_metadata`). O servidor não tem shell; a análise é feita chamando esta rota de um navegador logado."""
from __future__ import annotations

import datetime as dt

from django.utils import timezone

from .models import AcumuladoOficial, Reading, Station

MAX_HORAS = 24 * 8


def amostra(station_id: int, horas: int = 24, campos_payload: list[str] | None = None, ate=None) -> dict:
    """Leituras de chuva de UMA estação nas últimas `horas` (até `ate`), com o `raw_payload` (só `campos_payload`, se dado),
    os acumulados oficiais guardados no período e o retrato oficial atual."""
    horas = max(1, min(int(horas), MAX_HORAS))
    fim = ate or timezone.now()
    ini = fim - dt.timedelta(hours=horas)
    st = Station.objects.select_related("source").get(pk=station_id)
    leituras = []
    for r in Reading.objects.filter(
        station=st, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gt=ini, timestamp__lte=fim
    ).order_by("timestamp").values("id", "timestamp", "value", "raw_payload"):
        p = r["raw_payload"] or {}
        if campos_payload:
            p = {k: p.get(k) for k in campos_payload if k in p}
        leituras.append({"id": r["id"], "t": r["timestamp"].isoformat(), "v": r["value"], "p": p})
    oficiais = [
        {"janela_h": a.janela_h, "ref": a.referencia.isoformat(), "mm": a.valor_mm}
        for a in AcumuladoOficial.objects.filter(station=st, referencia__gt=ini, referencia__lte=fim).order_by("referencia")
    ]
    meta = st.raw_metadata or {}
    return {
        "estacao": {"id": st.id, "fonte": st.source.slug, "external_id": st.external_id, "nome": st.name, "municipio": st.municipality},
        "inicio": ini.isoformat(),
        "fim": fim.isoformat(),
        "leituras": leituras,
        "acumulados_oficiais": oficiais,
        "retrato_atual": meta.get("acumulados_oficiais") or meta.get("observacao_oficial"),
    }


def wunderground_viradas(desde: dt.datetime, aplicar: bool = False) -> dict:
    """Corrige o histórico do Wunderground em que a estação NÃO zerou o total à meia-noite (18/12/2026): a 1a leitura do dia
    gravava o total da véspera inteiro. Para cada leitura cujo dia local é diferente do da leitura anterior e cujo
    `precipTotal` é >= o anterior (> 0), o balde certo é a diferença. Guarda o valor antigo em `_valor_fonte`."""
    from ingestion.connectors.wunderground import _total_do_payload

    mudar, por_estacao = [], {}
    ini = desde - dt.timedelta(hours=26)
    linhas = Reading.objects.filter(
        station__source__slug="wunderground", reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gte=ini
    ).order_by("station_id", "timestamp")
    ant = None
    for r in linhas.iterator(chunk_size=2000):
        total = _total_do_payload(r.raw_payload)
        if ant is not None and ant[0] == r.station_id and r.timestamp >= desde and total is not None and ant[2] is not None:
            outro_dia = timezone.localtime(ant[1]).date() != timezone.localtime(r.timestamp).date()
            if outro_dia and ant[2] > 0 and total >= ant[2] - 0.01:
                certo = round(max(total - ant[2], 0.0), 4)
                if r.value - certo > 0.01:
                    por_estacao[r.station_id] = round(por_estacao.get(r.station_id, 0.0) + r.value - certo, 2)
                    r.raw_payload = {**(r.raw_payload or {}), "_valor_fonte": (r.raw_payload or {}).get("_valor_fonte", r.value)}
                    r.value = certo
                    mudar.append(r)
        if total is not None or ant is None or ant[0] != r.station_id:
            ant = (r.station_id, r.timestamp, total)
    if aplicar and mudar:
        Reading.objects.bulk_update(mudar, ["value", "raw_payload"], batch_size=500)
    return {"aplicado": aplicar, "leituras": len(mudar), "mm_removidos_por_estacao": por_estacao,
            "mm_removidos": round(sum(por_estacao.values()), 2)}


def sirenes_periodo(params: dict) -> dict:
    """Diagnóstico (só leitura): abre, com o login de serviço das sirenes, a página "dadosPluviometrosCalculadoPeriodo" do
    portal para UMA estação e devolve o texto, os campos de formulário e os comandos encontrados (para conhecer o formato)."""
    import re

    from django.conf import settings

    from ingestion.connectors.cemaden_rj_sirenes import BASE_URL, _login

    s = _login(getattr(settings, "CEMADEN_RJ_SIRENES_USERNAME", ""), getattr(settings, "CEMADEN_RJ_SIRENES_PASSWORD", ""))
    cmd = params.get("cmd") or "dadosPluviometrosCalculadoPeriodo"
    dados = {k: v for k, v in params.items() if k not in ("cmd", "_post")}
    if params.get("_post"):
        r = s.post(f"{BASE_URL}/ConsultaPluviometros?cmd={cmd}", data={k: str(v).encode("latin-1", errors="replace") for k, v in dados.items()}, timeout=90)
    else:
        r = s.get(f"{BASE_URL}/ConsultaPluviometros", params={"cmd": cmd, **dados}, timeout=60)
    html = r.content.decode("latin-1", errors="replace")
    sem_script = re.sub(r"<script.*?</script>", " ", html, flags=re.S)
    return {
        "status": r.status_code,
        "texto": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", sem_script))[:6000],
        "campos": re.findall(r'<(?:input|select)[^>]*name="([^"]+)"', html)[:60],
        "comandos": sorted(set(re.findall(r"cmd=([A-Za-z]+)", html))),
        "scripts": [x[:1500] for x in re.findall(r"<script[^>]*>(.*?)</script>", html, flags=re.S) if "cmd" in x or "ajax" in x.lower()][:4],
        "forms": re.findall(r"<form[^>]*>", html),
        "links": [x for x in re.findall(r'href="([^"]+)"', html) if "cmd" in x or "Excel" in x or "xls" in x.lower()][:40],
        "opcoes_estacao": re.findall(r'<option[^>]*value="([^"]*)"[^>]*>([^<]*)</option>', html)[:80],
        "linhas": [
            [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S)]
            for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", sem_script, flags=re.S)
            if len(re.findall(r"<td", tr)) >= 10
        ][: int(params.get("_max_linhas", 400))],
    }


def estacoes(fonte: str) -> list[dict]:
    """Estações de chuva de uma fonte (id, external_id, nome, município) — para escolher amostras."""
    return list(
        Station.objects.filter(source__slug=fonte).values("id", "external_id", "name", "municipality").order_by("id")
    )
