"""Radar meteorológico de Petrópolis (radar-morin, CEMADEN-RJ) no mapa do painel — 07/12/2026.

O radar envia por FTP, a cada 5 min, um PNG transparente 587 x 587 (produto MAX, máximo de refletividade em dBZ) para uma pasta do próprio
servidor (`settings.RADAR_PETROPOLIS_DIR`). O nome do arquivo traz o instante da varredura em UTC: `iris-focus` + AAMMDDhhmmss + `.MAX####_transparente.png`
(conferido: o horário do nome é UTC; o arquivo chega alguns minutos depois).

Parâmetros do radar (capturas do software IRIS enviadas pelo usuário, docs/radar-petropolis/): antena em -22,53968 / -43,14883, alcance máximo
de 100 km; a imagem é centrada no radar e cobre ±100 km (a confirmar sobrepondo a costa — ver docs/radar-petropolis/parametros.md).

Duas rotas (as duas exigem login, como o resto da API):
- GET /api/imagery/radar-petropolis/?anima=N (1 a 30): os últimos N quadros no mesmo formato do radar do INEA ({tipo, frames, bounds, total_frames}).
- GET /api/imagery/radar-petropolis/img/<arquivo>: o PNG (só nomes no padrão acima; nada fora da pasta do radar)."""

from __future__ import annotations

import datetime as dt
import math
import os
import re
from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from django.http import FileResponse, Http404
from rest_framework.response import Response
from rest_framework.views import APIView

LAT_RADAR, LON_RADAR, ALCANCE_KM = -22.53968, -43.14883, 100.0
NOME_ARQUIVO = re.compile(r"^iris-focus(\d{12})\.MAX\d{4}_transparente\.png$")
CACHE_S = 60
MAX_QUADROS = 30
ATRASO_AVISO_MIN = 30


def limites() -> list[list[float]]:
    """[[lat_sul, lon_oeste], [lat_norte, lon_leste]] da imagem (±alcance a partir do radar)."""
    d_lat = ALCANCE_KM / 111.195
    d_lon = ALCANCE_KM / (111.195 * math.cos(math.radians(LAT_RADAR)))
    return [[round(LAT_RADAR - d_lat, 5), round(LON_RADAR - d_lon, 5)], [round(LAT_RADAR + d_lat, 5), round(LON_RADAR + d_lon, 5)]]


def instante_do_nome(nome: str) -> dt.datetime | None:
    m = NOME_ARQUIVO.match(nome)
    if not m:
        return None
    try:
        return dt.datetime.strptime(m.group(1), "%y%m%d%H%M%S").replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


def quadros_disponiveis() -> list[tuple[dt.datetime, str]]:
    """(instante UTC, nome do arquivo) de todos os quadros da pasta, do mais antigo ao mais novo."""
    pasta = Path(settings.RADAR_PETROPOLIS_DIR)
    achados = []
    try:
        with os.scandir(pasta) as it:
            for e in it:
                t = instante_do_nome(e.name)
                if t:
                    achados.append((t, e.name))
    except OSError:
        return []
    return sorted(achados)


class RadarPetropolisView(APIView):
    def get(self, request):
        try:
            n = int(request.query_params.get("anima", 1))
        except ValueError:
            return Response({"detail": "anima deve ser um número inteiro"}, status=400)
        if not 1 <= n <= MAX_QUADROS:
            return Response({"detail": f"anima deve estar entre 1 e {MAX_QUADROS}"}, status=400)
        chave = f"radar:petropolis:{n}"
        cached = cache.get(chave)
        if cached is not None:
            return Response(cached)
        todos = quadros_disponiveis()
        if not todos:
            return Response({"detail": "Nenhuma imagem do radar de Petrópolis na pasta do servidor."}, status=502)
        ultimos = todos[-n:]
        frames = [{"data": t.strftime("%Y-%m-%d %H:%M:%S"), "path": f"/api/imagery/radar-petropolis/img/{nome}"} for t, nome in ultimos]
        atraso = round((dt.datetime.now(dt.timezone.utc) - ultimos[-1][0]).total_seconds() / 60)
        dados = {"tipo": "petropolis", "frames": frames, "bounds": limites(), "total_frames": len(frames), "atraso_min": atraso}
        if atraso > ATRASO_AVISO_MIN:
            horas = f"{atraso // 60} h {atraso % 60} min" if atraso >= 60 else f"{atraso} min"
            dados["aviso"] = f"Última imagem recebida do radar há {horas}: o envio do radar pode estar parado."
        cache.set(chave, dados, CACHE_S)
        return Response(dados)


class RadarPetropolisImagemView(APIView):
    def get(self, request, nome: str):
        if not NOME_ARQUIVO.match(nome):
            raise Http404
        caminho = Path(settings.RADAR_PETROPOLIS_DIR) / nome
        if not caminho.is_file():
            raise Http404
        resposta = FileResponse(open(caminho, "rb"), content_type="image/png")
        resposta["Cache-Control"] = "private, max-age=86400"  # o nome identifica o quadro: nunca muda
        return resposta
