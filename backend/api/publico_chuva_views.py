"""Tabela de chuva para a página pública /chuva (sem login, só leitura). 03/12/2026, pedido do usuário: "um link público para quem quiser
ver os dados das estações, como fizemos com o da hidrologia"."""

from __future__ import annotations

import datetime as dt

from django.core.cache import cache
from django.utils import timezone
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core.models import Reading, RiskAlert, Station
from core.municipios import _chave, canonico_ou_original
from core.suspensoes import ids_suspensos

CHAVE_CACHE = "publico:chuva"
CACHE_S = 120

# Municípios de MG com estações incluídas a pedido (mesma regra de fetchMunicipioRedecMap no front)
REDEC_EXTRA = {
    "Patrocínio do Muriaé": "NOROESTE", "Carangola": "NOROESTE",
    # 12/12/2026: as três cidades do Rio Paraibuna são de MG (antes entravam na Sul I por engano)
    "Matias Barbosa": "OUTROS ESTADOS · MG", "Belmiro Braga": "OUTROS ESTADOS · MG", "Simão Pereira": "OUTROS ESTADOS · MG",
    # Estações de outros estados (06/12/2026): grupos além das REDECs (mesma tabela de MUNICIPIOS_OUTROS_ESTADOS no front)
    "Cunha": "OUTROS ESTADOS · SP", "São José do Barreiro": "OUTROS ESTADOS · SP",
    "Bocaina de Minas": "OUTROS ESTADOS · MG", "Pequeri": "OUTROS ESTADOS · MG", "Passa Vinte": "OUTROS ESTADOS · MG",
    "Mimoso do Sul": "OUTROS ESTADOS · ES", "Juiz de Fora": "OUTROS ESTADOS · MG",
}

# Campos devolvidos (os acumulados e o mínimo para a tabela); sem coordenadas, códigos internos nem qualificação.
CAMPOS = (
    "id", "source", "name", "municipality", "updated_at", "acumulados_oficiais", "campos_oficiais", "chuva_agora_mm",
    "acumulado_5min_mm", "acumulado_10min_mm", "acumulado_15min_mm", "acumulado_30min_mm", "acumulado_1h_mm", "acumulado_2h_mm",
    "acumulado_3h_mm", "acumulado_4h_mm", "acumulado_6h_mm", "acumulado_12h_mm", "acumulado_24h_mm", "acumulado_36h_mm",
    "acumulado_48h_mm", "acumulado_72h_mm", "acumulado_96h_mm", "acumulado_168h_mm", "acumulado_1mes_mm", "acumulado_hoje_mm",
    "acumulado_mes_mm", "pico_mm",
)


class PublicoChuvaView(APIView):
    """GET /api/publico/chuva/ — SEM login: chuva acumulada de todas as estações pluviométricas (mesmo cálculo da aba Dados > Precipitação,
    valores oficiais da fonte quando ela informa), com a REDEC de cada estação. Estações com chuva suspensa (dado espúrio) ficam de fora.
    Estações sem leitura de chuva nos últimos 7 dias também. Cache de 2 min (página aberta por muita gente não recalcula a cada acesso)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        dados = cache.get(CHAVE_CACHE)
        if dados is None:
            dados = montar()
            cache.set(CHAVE_CACHE, dados, CACHE_S)
        resposta = Response(dados)
        resposta["Cache-Control"] = "public, max-age=60"
        return resposta


def montar() -> dict:
    from .views import StationViewSet

    agora = timezone.now()
    suspensas = ids_suspensos("chuva", agora)
    estacoes = [
        s
        for s in Station.objects.select_related("source")
        .filter(readings__reading_type=Reading.ReadingType.CHUVA_MM, readings__timestamp__gte=agora - dt.timedelta(days=7))
        .distinct()
        if s.id not in suspensas
    ]
    redec_de = {_chave(m): r for m, r in REDEC_EXTRA.items()}
    for mun, redec in RiskAlert.objects.exclude(redec="").exclude(municipio="").values_list("municipio", "redec"):
        redec_de.setdefault(_chave(mun), redec.strip().upper())
    itens = []
    for e in StationViewSet()._calcular_precipitacao(estacoes):
        item = {k: e.get(k) for k in CAMPOS}
        item["redec"] = redec_de.get(_chave(canonico_ou_original(e.get("municipality") or "") or ""), "")
        itens.append(item)
    return {"gerado_em": agora.isoformat(), "estacoes": itens}
