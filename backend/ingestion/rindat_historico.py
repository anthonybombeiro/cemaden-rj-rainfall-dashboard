"""
Últimas leituras do mapa de raios da RINDAT, guardadas por pouco tempo para a barra do tempo do painel (pedido do usuário, 02/01/2027). A fonte só publica a
leitura atual e apaga a anterior; aqui ficam as 7 mais recentes (uma a cada ~15 min), e a mais antiga é apagada quando chega uma nova. O usuário informa que o
CEMADEN-RJ tem termo de cooperação que permite o uso interno e a divulgação com o crédito da fonte.

Vai de carona no cron de Niterói (5 min). Grava na pasta do site (`settings.SEIRHI_DIR`), em `rindat-historico/`: os blocos de cada leitura e o índice
`historico.json`. O navegador lê os arquivos direto, sem passar pelo servidor, e por serem do próprio site eles também podem entrar na imagem para enviar.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import os
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from django.conf import settings

logger = logging.getLogger("ingestion")

BASE = "https://rindat.com.br"
PASTA = "rindat-historico"
INDICE = "historico.json"
LEITURAS = 7
PRODUTOS = ["raios0015", "raios0030", "raios0045", "raios0060", "raio_interpolado"]
# blocos do zoom 7 (numeração TMS) que cobrem o estado e arredores: 5 colunas por 4 linhas
ZOOM, COLUNAS, LINHAS = 7, range(46, 51), range(54, 58)
VAZIO_ATE = 120  # bytes: o bloco sem nenhum raio é um PNG de 116
TIMEOUT = (5, 10)
HEADERS = {"User-Agent": "Mozilla/5.0 (painel CEMADEN-RJ)"}


def _hora_da_leitura() -> dt.datetime:
    """"02/01/2027 07h30min", hora de Brasília -> UTC."""
    r = requests.get(f"{BASE}/riak/rindat/dataatualizacao/", headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})\s+(\d{2})h(\d{2})", r.text)
    if not m:
        raise ValueError("a RINDAT não informou o horário do mapa")
    d, mes, a, h, mi = (int(x) for x in m.groups())
    return dt.datetime(a, mes, d, h, mi) + dt.timedelta(hours=3)


def _bloco(item) -> tuple[str, str, bytes]:
    produto, x, y = item
    r = requests.get(f"{BASE}/tms/1.0.0/{produto}/{ZOOM}/{x}/{y}.png", headers={**HEADERS, "Cache-Control": "no-cache"}, timeout=TIMEOUT)
    r.raise_for_status()
    if not r.content.startswith(b"\x89PNG"):
        raise ValueError("bloco da RINDAT não é uma imagem")
    return produto, f"{x}_{y}", r.content


def _ler_indice(pasta: Path) -> list[dict]:
    try:
        return json.loads((pasta / INDICE).read_text(encoding="utf-8"))["leituras"]
    except (OSError, KeyError, TypeError, ValueError):
        return []


def sincronizar() -> str | None:
    """Guarda a leitura atual, se ainda não estiver guardada. None = nada novo ou não é o servidor do painel."""
    site = Path(settings.SEIRHI_DIR)
    if not site.is_dir():
        return None
    pasta = site / PASTA
    hora = _hora_da_leitura()
    nome = f"{hora:%Y%m%d%H%M}"
    leituras = _ler_indice(pasta)
    if any(x["pasta"] == nome for x in leituras):
        return None
    pedidos = [(p, x, y) for p in PRODUTOS for x in COLUNAS for y in LINHAS]
    with ThreadPoolExecutor(8) as ex:
        blocos = list(ex.map(_bloco, pedidos))
    if _hora_da_leitura() != hora:
        return "a leitura mudou durante a cópia; fica para a próxima passada"

    destino = pasta / nome
    destino.mkdir(parents=True, exist_ok=True)
    com_raios: dict[str, list[str]] = {p: [] for p in PRODUTOS}
    for produto, posicao, conteudo in blocos:
        if len(conteudo) > VAZIO_ATE:
            (destino / f"{produto}_{posicao}.png").write_bytes(conteudo)
            com_raios[produto].append(posicao)

    leituras = sorted(leituras + [{"pasta": nome, "hora": f"{hora:%Y-%m-%d %H:%M}:00", "blocos": com_raios}], key=lambda x: x["pasta"])[-LEITURAS:]
    tmp = pasta / (INDICE + ".tmp")
    tmp.write_text(json.dumps({"zoom": ZOOM, "leituras": leituras}, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, pasta / INDICE)
    guardadas = {x["pasta"] for x in leituras}
    for antiga in pasta.iterdir():
        if antiga.is_dir() and re.fullmatch(r"\d{12}", antiga.name) and antiga.name not in guardadas:
            shutil.rmtree(antiga, ignore_errors=True)
    return f"leitura {nome} guardada ({len(leituras)} no histórico)"
