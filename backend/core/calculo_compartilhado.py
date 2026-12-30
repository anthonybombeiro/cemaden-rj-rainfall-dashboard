"""Resultado de um cálculo pesado reaproveitado entre requisições (cada uma é um processo novo na hospedagem), pelo cache "arquivo".

Criado depois da pane de 29/12/2026: o cálculo da chuva do acompanhamento era refeito a cada consulta e ocupava os processos da conta."""

from __future__ import annotations

import logging
import time
from typing import Any, Callable

from django.core.cache import caches

log = logging.getLogger(__name__)
TRAVA_S = 60  # se quem calcula morrer no meio, outro assume depois disso


def _tenta(operacao: Callable[[], Any], padrao: Any = None) -> Any:
    """Falha do cache (disco cheio, arquivo corrompido) nunca derruba a tela: segue como se não houvesse cache."""
    try:
        return operacao()
    except Exception:
        log.exception("cache em arquivo indisponível")
        return padrao


def compartilhado(chave: str, calcular: Callable[[], Any], validade_s: int, tolerancia_s: int) -> Any:
    """Devolve o resultado guardado há menos de `validade_s`. Vencido, um só processo recalcula; enquanto isso, os demais recebem o anterior, desde que ele
    tenha menos de `tolerancia_s`."""
    cache = caches["arquivo"]
    guardado = _tenta(lambda: cache.get(chave))
    idade = time.time() - guardado["em"] if guardado else None
    if guardado and idade < validade_s:
        return guardado["dado"]
    minha_vez = _tenta(lambda: cache.add(f"{chave}:calculando", 1, TRAVA_S), True)
    if not minha_vez and guardado and idade < tolerancia_s:
        return guardado["dado"]
    try:
        dado = calcular()
        _tenta(lambda: cache.set(chave, {"em": time.time(), "dado": dado}, tolerancia_s))
        return dado
    finally:
        if minha_vez:
            _tenta(lambda: cache.delete(f"{chave}:calculando"))


def esquecer(chave: str) -> None:
    _tenta(lambda: caches["arquivo"].delete(chave))
