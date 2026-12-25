"""Cópia do Boletim Semanal de Balneabilidade do INEA no próprio site do painel (24/12/2026).

O robô do GitHub (scripts/balneabilidade/ler_boletim.py) não consegue conectar a www.inea.rj.gov.br: tempo esgotado em
todas as execuções desde 22/12/2026. O servidor do painel baixa o PDF (carona no cron de Niterói) e deixa dois arquivos
públicos em `settings.BALNEABILIDADE_DIR`, de onde o robô lê: `boletim.pdf` e `estado.json`.
Aqui só se copia o arquivo; a leitura das cores continua no robô (numpy/pymupdf não rodam na hospedagem).

estado.json: url, sha256, tamanho, modificado (Last-Modified do INEA), baixado_em, verificado_em (última vez que o INEA
respondeu), tentado_em e erro (da última tentativa; vazio = deu certo). Datas em UTC.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import os
import re
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests
from django.conf import settings

logger = logging.getLogger("ingestion")

HOST = "www.inea.rj.gov.br"
PAGINA = f"https://{HOST}/ar-agua-e-solo/balneabilidade-das-praias/"
LINK = re.compile(r"""href=["']([^"']*Boletim-de-Balneabilidade[^"']*\.pdf)["']""", re.I)
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    "Accept-Encoding": "identity",  # sem compressão, o Content-Length é o tamanho real do PDF
}
# Mesmo pacote de certificados do radar do INEA: o servidor deles não envia o certificado intermediário.
CA_BUNDLE = str(Path(settings.BASE_DIR) / "api" / "certs" / "inea-ca-bundle.pem")
TIMEOUT = (10, 20)  # conectar, esperar dados (s)
PRAZO_PDF_S = 120  # o cron que dá a carona tem limite de 280 s
TAMANHO_MAX = 120 * 1024 * 1024  # o boletim tem cerca de 35 MB
INTERVALO_OK = dt.timedelta(hours=6)
INTERVALO_ERRO = dt.timedelta(hours=1)


def _agora() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _ler_estado(pasta: Path) -> dict:
    try:
        estado = json.loads((pasta / "estado.json").read_text(encoding="utf-8"))
        return estado if isinstance(estado, dict) else {}
    except (OSError, ValueError):
        return {}


def _gravar_estado(pasta: Path, estado: dict) -> None:
    tmp = pasta / "estado.json.tmp"
    tmp.write_text(json.dumps(estado, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, pasta / "estado.json")


def _vencido(estado: dict) -> bool:
    try:
        tentado = dt.datetime.fromisoformat(estado["tentado_em"])
        return _agora() - tentado >= (INTERVALO_ERRO if estado.get("erro") else INTERVALO_OK)
    except (KeyError, TypeError, ValueError):
        return True


def _achar_link() -> str:
    r = requests.get(PAGINA, headers=HEADERS, timeout=TIMEOUT, verify=CA_BUNDLE)
    r.raise_for_status()
    m = LINK.search(r.text)
    if not m:
        raise RuntimeError("link do boletim não encontrado na página do INEA")
    url = urljoin(PAGINA, m.group(1))
    if urlsplit(url).scheme != "https" or urlsplit(url).hostname != HOST:
        raise RuntimeError("link do boletim aponta para fora do site do INEA")
    return url


def _baixar_se_mudou(url: str, pasta: Path, estado: dict) -> dict | None:
    """Baixa o PDF para boletim.pdf e devolve os dados dele; None se for o mesmo que já está na pasta."""
    destino, tmp = pasta / "boletim.pdf", pasta / "boletim.pdf.tmp"
    inicio = time.monotonic()
    with requests.get(url, headers=HEADERS, timeout=TIMEOUT, verify=CA_BUNDLE, stream=True) as r:
        r.raise_for_status()
        modificado = r.headers.get("Last-Modified", "")
        esperado = int(r.headers.get("Content-Length") or 0)
        if (
            modificado and esperado and destino.is_file()
            and (url, modificado, esperado) == (estado.get("url"), estado.get("modificado"), estado.get("tamanho"))
        ):
            return None
        sha, tamanho, comeco = hashlib.sha256(), 0, b""
        try:
            with open(tmp, "wb") as f:
                for bloco in r.iter_content(256 * 1024):
                    comeco = comeco or bloco[:5]
                    tamanho += len(bloco)
                    if tamanho > TAMANHO_MAX:
                        raise RuntimeError("arquivo do boletim grande demais")
                    if time.monotonic() - inicio > PRAZO_PDF_S:
                        raise RuntimeError(f"download do boletim passou de {PRAZO_PDF_S} s")
                    sha.update(bloco)
                    f.write(bloco)
            if comeco != b"%PDF-":
                raise RuntimeError("o arquivo recebido do INEA não é um PDF")
            if esperado and tamanho != esperado:
                raise RuntimeError(f"download incompleto ({tamanho} de {esperado} bytes)")
            os.replace(tmp, destino)
        finally:
            if tmp.exists():
                tmp.unlink()
    return {"url": url, "sha256": sha.hexdigest(), "tamanho": tamanho, "modificado": modificado, "baixado_em": _agora().isoformat()}


def sincronizar_se_vencido() -> str | None:
    """Confere o INEA a cada 6 h (1 h depois de uma falha). None = ainda não é hora ou não é o servidor do painel."""
    pasta = Path(settings.BALNEABILIDADE_DIR)
    if not pasta.parent.is_dir():
        return None
    pasta.mkdir(exist_ok=True)
    estado = _ler_estado(pasta)
    if not _vencido(estado):
        return None
    # Marca a tentativa antes de começar: a próxima rodada do cron (5 min) não inicia outro download em paralelo.
    estado.update(tentado_em=_agora().isoformat(), erro="em andamento")
    _gravar_estado(pasta, estado)
    try:
        novo = _baixar_se_mudou(_achar_link(), pasta, estado)
    except (requests.RequestException, RuntimeError, OSError, ValueError) as exc:
        logger.warning("Balneabilidade do INEA: %s: %s", exc.__class__.__name__, exc)
        # O arquivo é público: do erro de rede vai só o tipo (o texto completo fica no log).
        estado["erro"] = str(exc) if type(exc) is RuntimeError else exc.__class__.__name__
        _gravar_estado(pasta, estado)
        return f"falhou ({estado['erro']})"
    estado.update(novo or {}, verificado_em=_agora().isoformat(), erro="")
    _gravar_estado(pasta, estado)
    return "boletim novo baixado" if novo else "sem boletim novo"
