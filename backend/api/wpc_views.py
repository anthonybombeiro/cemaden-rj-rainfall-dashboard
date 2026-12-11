"""
Produtos do WPC/NOAA (Weather Prediction Center — mesas internacionais) para a sub-aba Meteorologia → Previsão
numérica: Índice Gálvez-Davison (GDI), GDID (GDI + dinâmica), FRAM (frentes e massas de ar) e GR02T (tempo severo e
granizo). Pedido do usuário (11/12/2026).

Fonte: `https://www.wpc.ncep.noaa.gov/international/` — imagens GIF/PNG fixas geradas do GFS, sem API. O nome do arquivo não
traz a data da rodada (a pasta é sobrescrita a cada rodada), então o servidor descobre a rodada pelo `Last-Modified` da
primeira imagem (+000 h) e confere se as demais horas já são dessa rodada (uma rodada leva até ~1 h para ser gravada).
O navegador baixa as imagens direto da NOAA; aqui só montamos o catálogo (rodadas e horas disponíveis).

Os produtos do WNG ficam na pasta `/test/` da NOAA: o caminho pode mudar sem aviso. Se uma lista falhar, o produto sai
do catálogo com um aviso, sem derrubar os demais.
"""

from __future__ import annotations

import datetime as dt
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin

import requests
from django.core.cache import cache
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger("ingestion")

HOST = "https://www.wpc.ncep.noaa.gov"
HEADERS = {"User-Agent": "Mozilla/5.0 (CEMADEN-RJ painel)"}
TTL_S = 900
# O catálogo da NOAA marca o GDID da América do Sul tropical com os arquivos "EGDI_..NES" (área NES).
PRODUTOS = {
    "gdi": {
        "rotulo": "GDI — Índice Gálvez-Davison (América do Sul tropical)",
        "turnos": (0, 6, 12, 18),
        "lista": "/international/gdi/loop_gfs{hh}_gdi_tsam_files.txt",
        "legenda": "/international/gdi/GDI_Table.png",
    },
    "gdid": {
        "rotulo": "GDID — GDI e dinâmica (convecção, fluxo e divergência)",
        "turnos": (0, 12),
        "lista": "/international/wng/{hh}/egdi_nes_files.txt",
        "legenda": "/international/wng/figs/legend_gdid.png",
    },
    "fram": {
        "rotulo": "FRAM — Frentes e massas de ar",
        "turnos": (0, 12),
        "lista": "/international/wng/{hh}/front_tsa_files.txt",
        "legenda": "/international/wng/figs/legend_fram.png",
    },
    "gr02t": {
        "rotulo": "GR02T — Potencial de tempo severo e granizo",
        "turnos": (0, 12),
        "lista": "/international/wng/{hh}/gr02t_tsa_files.txt",
        "legenda": "/international/wng/figs/legend_gr02t.png",
    },
}
RE_HORA = re.compile(r"(\d{3})\.(?:gif|png)$", re.IGNORECASE)


def _head_lm(url: str) -> dt.datetime | None:
    try:
        r = requests.head(url, headers=HEADERS, timeout=10, allow_redirects=True)
        if r.status_code != 200 or not r.headers.get("Last-Modified"):
            return None
        return parsedate_to_datetime(r.headers["Last-Modified"]).astimezone(dt.timezone.utc)
    except (requests.RequestException, TypeError, ValueError):
        return None


def _lista(caminho: str) -> list[tuple[int, str]]:
    """[(hora de previsão, URL absoluta)] na ordem do arquivo de lista da NOAA."""
    url = HOST + caminho
    r = requests.get(url, headers=HEADERS, timeout=15)
    r.raise_for_status()
    out = []
    for linha in r.text.split():
        m = RE_HORA.search(linha)
        if m:
            out.append((int(m.group(1)), urljoin(url, linha)))
    return out


def _data_da_rodada(turno: int, gravado: dt.datetime) -> dt.datetime:
    """Rodada mais recente com a hora `turno` (UTC) que não seja posterior à gravação da imagem +000 h."""
    run = gravado.replace(hour=turno, minute=0, second=0, microsecond=0)
    if run > gravado:
        run -= dt.timedelta(days=1)
    return run


def _rodada(turno: int, quadros: list[tuple[int, str]]) -> dict | None:
    if not quadros:
        return None
    primeiro, ultimo = quadros[0], quadros[-1]
    lm0 = _head_lm(primeiro[1])
    if lm0 is None:
        return None
    lm1 = _head_lm(ultimo[1])
    validos = quadros
    parcial = False
    if lm1 is None or abs((lm1 - lm0).total_seconds()) > 3 * 3600:
        # a rodada ainda está sendo gravada (ou as últimas horas são da anterior): confere hora a hora
        with ThreadPoolExecutor(max_workers=12) as pool:
            marcas = list(pool.map(lambda q: _head_lm(q[1]), quadros))
        validos = [q for q, lm in zip(quadros, marcas) if lm is not None and abs((lm - lm0).total_seconds()) <= 3 * 3600]
        parcial = len(validos) < len(quadros)
    run = _data_da_rodada(turno, lm0)
    return {
        "id": f"{run:%Y-%m-%d}-{turno:02d}",
        "run": f"{run:%Y-%m-%d %H}:00:00",  # UTC
        "gravada_em": f"{lm0:%Y-%m-%d %H:%M}:00",  # UTC
        "parcial": parcial,
        "quadros": [{"h": h, "url": u, "v": int(lm0.timestamp())} for h, u in validos],
    }


def _produto(chave: str) -> dict:
    cfg = PRODUTOS[chave]
    rodadas = []
    for turno in cfg["turnos"]:
        try:
            r = _rodada(turno, _lista(cfg["lista"].format(hh=f"{turno:02d}")))
        except requests.RequestException as exc:
            logger.warning("WPC %s %02dZ: %s", chave, turno, exc)
            continue
        if r:
            rodadas.append(r)
    rodadas.sort(key=lambda r: r["run"], reverse=True)
    return {"rotulo": cfg["rotulo"], "legenda": HOST + cfg["legenda"] if cfg["legenda"] else None, "rodadas": rodadas}


class WpcCatalogoView(APIView):
    """GET /api/imagery/wpc/ → {produtos: {gdi|gdid|fram|gr02t: {rotulo, legenda, rodadas: [{id, run, gravada_em, parcial,
    quadros: [{h, url, v}]}]}}} (UTC; rodadas da mais recente para a mais antiga)."""

    def get(self, request):
        pronto = cache.get("wpc:catalogo")
        if pronto is not None:
            return Response(pronto)
        try:
            with ThreadPoolExecutor(max_workers=4) as pool:
                partes = list(pool.map(_produto, PRODUTOS))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Falha ao consultar o WPC/NOAA: %s", exc)
            return Response({"detail": "Falha ao consultar o WPC/NOAA."}, status=502)
        produtos = dict(zip(PRODUTOS, partes))
        if not any(p["rodadas"] for p in produtos.values()):
            return Response({"detail": "O WPC/NOAA não respondeu (sem rodadas disponíveis)."}, status=502)
        payload = {"produtos": produtos}
        cache.set("wpc:catalogo", payload, TTL_S)
        return Response(payload)
