"""
Raios no mapa, fonte REDEMET: produto STSC (Sistema de Tempo Severo Convectivo) da API-REDEMET (DECEA), pedido do usuário (30/12/2026).

O STSC traz os NÚCLEOS de tempestade detectados por radar, por descargas atmosféricas ou pelos dois; não é a posição de cada raio.
As outras fontes de raios (INPE, NOAA e RINDAT) são lidas direto pelo navegador, ver frontend/src/lib/raios.ts; só esta passa por aqui, porque exige a chave.

Formato na documentação do DECEA: `data.anima` = lista de horários e `data.stsc` = listas de pontos {"la", "lo"}, uma por horário. O horário vem
só com hora e minuto ("14:58"), sem a data e sem dizer o fuso: ver `_resolver_horas`. A resposta real ainda não foi vista (a chave só existe no servidor de
produção): se o formato não bater, a rota responde 502 e diz o que veio de diferente, em vez de mostrar dado errado.
"""

from __future__ import annotations

import datetime as dt
import logging
import re

import requests
from django.conf import settings
from rest_framework.response import Response
from rest_framework.views import APIView

from core.calculo_compartilhado import compartilhado

from .redemet_imagery_views import _get_com_retentativa

logger = logging.getLogger("ingestion")

# só o entorno do RJ: a resposta nacional tem milhares de pontos
SUL, NORTE, OESTE, LESTE = -26.0, -18.0, -49.0, -38.0
QUADROS_PADRAO = 12
VALIDADE_S = 180
TOLERANCIA_S = 600
RECENTE_MIN = 90


class FormatoInesperado(ValueError):
    pass


def _horario(texto) -> dt.datetime:
    """Aceita "AAAA-MM-DD HH:MM[:SS]", com T ou Z, e "AAAAMMDDHHMM" (UTC, como o resto da API)."""
    n = re.findall(r"\d+", str(texto))
    if len(n) == 1 and len(n[0]) >= 12:
        n = [n[0][:4], n[0][4:6], n[0][6:8], n[0][8:10], n[0][10:12]]
    if len(n) < 5 or len(n[0]) != 4:
        raise FormatoInesperado(f"horário não reconhecido: {str(texto)[:40]!r}")
    try:
        return dt.datetime(*(int(x) for x in n[:5]))
    except ValueError as exc:
        raise FormatoInesperado(f"horário inválido: {str(texto)[:40]!r}") from exc


def _resolver_horas(horarios: list, agora: dt.datetime) -> list[dt.datetime]:
    """"HH:MM" sem data -> data e hora em UTC. Vale a leitura (UTC ou Brasília) em que o quadro mais novo é recente; as duas nunca servem juntas,
    porque diferem em 3 h. Se nenhuma servir, recusa: melhor não mostrar do que mostrar com a hora errada."""
    minutos = []
    for h in horarios:
        m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)(?::\d\d)?", str(h).strip())
        if not m:
            raise FormatoInesperado(f"horário não reconhecido: {str(h)[:40]!r}")
        minutos.append(int(m[1]) * 60 + int(m[2]))
    agora = agora.replace(second=0, microsecond=0)
    for fuso_h in (0, 3):
        local = agora - dt.timedelta(hours=fuso_h)
        # idade em minutos; até 10 min "no futuro" é diferença de relógio, não o dia anterior
        idades = [(local.hour * 60 + local.minute - m + 10) % 1440 - 10 for m in minutos]
        if min(idades) <= RECENTE_MIN:
            return [agora - dt.timedelta(minutes=i) for i in idades]
    raise FormatoInesperado(f"nenhum horário recente: {', '.join(str(h) for h in horarios)[:80]}")


def montar_quadros(data: dict, agora: dt.datetime | None = None) -> list[dict]:
    """`data` da API -> [{"data": "AAAA-MM-DD HH:MM:SS", "pontos": [[lat, lon], ...]}], do mais antigo ao mais novo, só no entorno do RJ."""
    horarios = data.get("anima")
    listas = data.get("stsc")
    if not isinstance(listas, list):
        raise FormatoInesperado(f"sem a lista stsc; campos: {sorted(map(str, data))[:10]}")
    horarios = [horarios] if isinstance(horarios, str) else (horarios or [])
    if listas and all(isinstance(p, dict) for p in listas):
        listas = [listas]  # um só horário, sem o aninhamento
    if len(horarios) != len(listas):
        raise FormatoInesperado(f"{len(horarios)} horários para {len(listas)} listas")
    if horarios and all(re.match(r"\s*\d{1,2}:", str(h)) for h in horarios):
        horas = _resolver_horas(horarios, agora or dt.datetime.now(dt.timezone.utc).replace(tzinfo=None))
    else:
        horas = [_horario(h) for h in horarios]
    quadros: dict[str, list] = {}
    for h, pontos in zip(horas, listas):
        dentro = []
        for p in pontos or []:
            try:
                la, lo = float(p["la"]), float(p["lo"])
            except (KeyError, TypeError, ValueError) as exc:
                raise FormatoInesperado("ponto sem la/lo") from exc
            if SUL <= la <= NORTE and OESTE <= lo <= LESTE:
                dentro.append([la, lo])
        quadros[f"{h:%Y-%m-%d %H:%M}:00"] = dentro
    return [{"data": h, "pontos": quadros[h]} for h in sorted(quadros)]


class RedemetRaiosView(APIView):
    """GET /api/imagery/raios-redemet/ — núcleos de tempestade (STSC) no entorno do RJ, últimos quadros."""

    def get(self, request):
        if not settings.REDEMET_API_KEY:
            return Response({"detail": "REDEMET_API_KEY não configurado no servidor."}, status=503)

        def buscar():
            resp = _get_com_retentativa("/produtos/stsc", params={"anima": QUADROS_PADRAO}, tries=2, timeout=20)
            return montar_quadros(resp.json().get("data") or {})

        try:
            quadros = compartilhado("redemet:stsc:v1", buscar, VALIDADE_S, TOLERANCIA_S)
        except FormatoInesperado as exc:
            logger.warning("Formato inesperado no STSC da REDEMET: %s", exc)
            return Response({"detail": f"A REDEMET respondeu em um formato diferente do esperado ({exc})."}, status=502)
        except (requests.RequestException, ValueError, AttributeError) as exc:
            # a mensagem de erro do requests leva a URL, nunca a chave (que vai no cabeçalho)
            logger.warning("Falha ao buscar o STSC da REDEMET: %s", exc)
            return Response({"detail": "Falha ao consultar os núcleos de tempestade da REDEMET."}, status=502)
        if not quadros:
            return Response({"detail": "A REDEMET não publicou núcleos de tempestade agora."}, status=502)
        return Response({"tipo": "raios-redemet", "frames": quadros, "bounds": [[SUL, OESTE], [NORTE, LESTE]], "total_frames": len(quadros)})
