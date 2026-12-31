"""Alerta de ressaca por município (30/12/2026): de hora em hora, a previsão de onda e de vento das próximas 24 h nos pontos de praia de cada
município do litoral; quando um município passa a Atenção (mar agitado) ou a Ressaca, monta uma mensagem e manda ao grupo de revisão do tipo
"ressaca" (Produção → Telegram). Ninguém de fora recebe sem que alguém aprove e aperte Divulgar, como nas outras mensagens com revisão.

Desligado por padrão (`ALERTAS_RESSACA_LIGADO` no .env). Regras e limiares: core/ressaca_regras.py. Documentação: docs/alertas-ressaca.md."""

from __future__ import annotations

import datetime as dt
import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Dict, List, Optional

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - Python 3.8
    from backports.zoneinfo import ZoneInfo  # type: ignore

from core import difusao, ressaca_regras as regras, telegram
from core.calculo_compartilhado import compartilhado
from core.models import AlertaRessaca, AvisoMauTempo, BoiaLeitura, VerificacaoRessaca

logger = logging.getLogger(__name__)

FUSO = ZoneInfo("America/Sao_Paulo")
TIPO = "ressaca"
USUARIO = "robô do alerta de ressaca"
INTERVALO = dt.timedelta(minutes=55)  # carona no cron de 15 min do INEA: uma passada por hora
ARQUIVO_PONTOS = Path(__file__).resolve().parent / "data" / "litoral_pontos.json"
MARINE = "https://marine-api.open-meteo.com/v1/marine"
FORECAST = "https://api.open-meteo.com/v1/forecast"


def ligado() -> bool:
    return bool(getattr(settings, "ALERTAS_RESSACA_LIGADO", False))


@lru_cache(maxsize=1)
def pontos() -> Dict[str, dict]:
    """Município → {"praias": n, "pontos": [[lat, lon], ...]}. Gerado de frontend/public/praias-rj.json por backend/scripts/gerar_litoral_pontos.py."""
    return json.loads(ARQUIVO_PONTOS.read_text(encoding="utf-8"))


def _consultar(url: str, lista: List[List[float]], variaveis: str) -> List[dict]:
    r = requests.get(
        url,
        params={
            "latitude": ",".join(f"{p[0]:.3f}" for p in lista),
            "longitude": ",".join(f"{p[1]:.3f}" for p in lista),
            "hourly": variaveis,
            "timezone": "America/Sao_Paulo",
            "forecast_days": 2,
        },
        timeout=(8, 30),
    )
    r.raise_for_status()
    dados = r.json()
    return [x.get("hourly") or {} for x in (dados if isinstance(dados, list) else [dados])]


def _serie(mar: dict, tempo: dict, inicio: dt.datetime, ponto: Optional[List[float]] = None) -> regras.Serie:
    """Corta a série horária (hora local, sem fuso) nas 24 h a partir de `inicio`."""
    horas = [dt.datetime.fromisoformat(h) for h in mar.get("time") or tempo.get("time") or []]
    idx = [i for i, h in enumerate(horas) if inicio <= h < inicio + dt.timedelta(hours=24)]

    def pega(fonte: dict, chave: str) -> List[Optional[float]]:
        v = fonte.get(chave) or []
        return [v[i] if i < len(v) else None for i in idx]

    return regras.Serie([horas[i] for i in idx], pega(mar, "wave_height"), pega(mar, "wave_period"), pega(tempo, "wind_speed_10m"), (ponto[0], ponto[1]) if ponto else None)


def _series(agora: dt.datetime) -> Dict[str, List[regras.Serie]]:
    """Previsão de todos os pontos de praia, por município (duas chamadas em lote ao Open-Meteo)."""
    por_mun = pontos()
    lista = [(m, p) for m, d in por_mun.items() for p in d["pontos"]]
    coords = [p for _, p in lista]
    mares = _consultar(MARINE, coords, "wave_height,wave_period")
    try:
        tempos = _consultar(FORECAST, coords, "wind_speed_10m")
    except requests.RequestException:  # sem o vento, a onda ainda decide
        tempos = [{} for _ in coords]
    inicio = timezone.localtime(agora, FUSO).replace(minute=0, second=0, microsecond=0, tzinfo=None)
    series: Dict[str, List[regras.Serie]] = {}
    for (m, p), mar, tempo in zip(lista, mares, tempos):
        series.setdefault(m, []).append(_serie(mar, tempo, inicio, p))
    return series


def avaliar_agora(agora: dt.datetime, series: Optional[Dict[str, List[regras.Serie]]] = None) -> List[regras.Avaliacao]:
    """Avalia cada município pelo pior caso entre os seus pontos de praia."""
    series = _series(agora) if series is None else series
    return [regras.avaliar(m, d["praias"], series.get(m, [])) for m, d in pontos().items()]


def _calcular_tela() -> dict:
    agora = timezone.now()
    series = _series(agora)
    municipios = [
        {
            "municipio": a.municipio, "nivel": a.nivel, "onda_max": a.onda_max, "periodo": a.periodo, "vento_max": a.vento_max,
            "pico": _aware(a.pico).isoformat() if a.pico else None, "praias": a.praias, "ponto": a.ponto, "motivo": regras.motivo(a),
            "gera_alerta": a.municipio not in regras.ABRIGADOS,
        }
        for a in avaliar_agora(agora, series)
    ]
    por_ponto = [regras.avaliar(m, 0, [s]) for m, lista in series.items() for s in lista]
    return {
        "gerado_em": agora.isoformat(),
        "municipios": municipios,
        "pontos": [{"municipio": a.municipio, "ponto": s.ponto, "onda_max": a.onda_max, "nivel": a.nivel}
                   for a, s in zip(por_ponto, (s for lista in series.values() for s in lista))],
    }


def tela() -> dict:
    """Dados de Alertas → Ressaca: a mesma avaliação do robô, guardada por 1 h, com a Marinha e a boia do momento. Não grava nem envia nada e funciona
    com o robô desligado."""
    dados = compartilhado("ressaca-tela-v1", _calcular_tela, 3600, 7200)
    agora = timezone.now()
    lido = AvisoMauTempo.objects.order_by("-ingested_at").values_list("ingested_at", flat=True).first()
    return {
        **dados,
        "limites": {"atencao": regras.ONDA_ATENCAO, "alto": regras.ONDA_ALTO},
        "marinha": contexto_marinha(agora),
        "marinha_lida_em": lido.isoformat() if lido else None,
        "boia": contexto_boia(agora),
        "robo_ligado": ligado(),
    }


def contexto_marinha(agora: dt.datetime) -> List[str]:
    """Avisos de ressaca da Marinha em vigor que tocam o litoral do RJ."""
    saida = []
    for a in AvisoMauTempo.objects.filter(categoria="ressaca", afeta_rj=True, valido_ate__gt=agora).order_by("valido_ate")[:3]:
        ate = timezone.localtime(a.valido_ate, FUSO)
        saida.append(f"aviso de {a.tipo.lower()} nº {a.numero_externo} em vigor até {ate:%d/%m} às {ate:%H}h")
    return saida


def contexto_boia(agora: dt.datetime) -> Optional[str]:
    """Última medição da boia RJ-4 (entrada da Baía de Guanabara), se tiver menos de 3 h."""
    b = BoiaLeitura.objects.filter(boia="RJ-4", instante__gte=agora - dt.timedelta(hours=3)).order_by("-instante").first()
    if not b or b.dados.get("Hsig") is None:
        return None
    hora = timezone.localtime(b.instante, FUSO)
    per = b.dados.get("Tp")
    extra = f", período {per:.0f} s" if isinstance(per, (int, float)) else ""
    return f"Boia RJ-4 (entrada da Baía de Guanabara), medição das {hora:%H:%M}: ondas de {regras._num(b.dados['Hsig'])} m{extra}."


def _abertos() -> Dict[str, regras.Aberto]:
    abertos: Dict[str, regras.Aberto] = {}
    for a in AlertaRessaca.objects.filter(encerrado_em__isnull=True).order_by("aberto_em"):
        abertos[a.municipio] = regras.Aberto(a.nivel, timezone.localtime(a.aberto_em, FUSO).replace(tzinfo=None))
    return abertos


def _aware(t: Optional[dt.datetime]) -> Optional[dt.datetime]:
    return t.replace(tzinfo=FUSO) if t is not None else None


def verificar(agora: Optional[dt.datetime] = None, simular: bool = False) -> dict:
    """Uma passada. `simular`: avalia e monta a mensagem, mas não grava nem envia nada (para conferir pelo /api/admin/run/)."""
    agora = agora or timezone.now()
    local = timezone.localtime(agora, FUSO).replace(tzinfo=None)
    avaliacoes = avaliar_agora(agora)
    novos, encerrar = regras.decidir(avaliacoes, _abertos(), local)
    texto = regras.texto(novos, local, contexto_marinha(agora), contexto_boia(agora)) if novos else ""
    resumo = {
        "municipios": {a.municipio: {"nivel": a.nivel, "onda_max": a.onda_max, "periodo": a.periodo, "vento_max": a.vento_max} for a in avaliacoes},
        "novos": [a.municipio for a in novos],
        "encerrar": encerrar,
        "texto": texto,
    }
    if simular:
        resumo["resultado"] = "simulação: nada gravado nem enviado"
        return resumo
    resultado = "nenhum alerta novo"
    d = None
    if novos:
        alvos = difusao.destinos(TIPO, difusao.REVISAO)
        if not difusao.ligado():
            resultado = "alerta novo, mas o robô do Telegram não está configurado"
        elif not alvos:
            resultado = "alerta novo, mas não há grupo de revisão marcado para o alerta de ressaca"
        else:
            titulo = regras.titulo(novos) + ": " + ", ".join(a.municipio for a in novos)
            try:
                d = difusao.criar(TIPO, titulo, texto, [], USUARIO, alvos)
                resultado = f"enviado para revisão ({len(novos)} município(s))"
            except telegram.FalhaTelegram as exc:
                resultado = f"falhou no Telegram: {exc}"[:300]
    with transaction.atomic():
        if encerrar:
            AlertaRessaca.objects.filter(municipio__in=encerrar, encerrado_em__isnull=True).update(encerrado_em=agora)
        if d is not None:  # só conta como avisado o que chegou ao grupo de revisão; senão, tenta de novo na próxima passada
            for a in novos:
                AlertaRessaca.objects.filter(municipio=a.municipio, encerrado_em__isnull=True).update(encerrado_em=agora)
                AlertaRessaca.objects.create(
                    municipio=a.municipio, nivel=a.nivel, onda_max=a.onda_max, periodo=a.periodo, vento_max=a.vento_max,
                    pico_em=_aware(a.pico), aberto_em=agora, difusao=d,
                )
        VerificacaoRessaca.objects.create(em=agora, avaliacao=[{"municipio": m, **v} for m, v in resumo["municipios"].items()], resultado=resultado)
    resumo["resultado"] = resultado
    return resumo


def verificar_se_vencido(intervalo: dt.timedelta = INTERVALO) -> Optional[str]:
    """Carona no cron de 15 min: uma passada por hora, só com o alerta ligado; nunca levanta erro."""
    if not ligado():
        return None
    try:
        ultima = VerificacaoRessaca.objects.order_by("-em").values_list("em", flat=True).first()
        if ultima is not None and timezone.now() - ultima < intervalo:
            return None
        return verificar()["resultado"]
    except Exception:  # noqa: BLE001 - o alerta nunca derruba a ingestão do INEA
        logger.exception("Falha no alerta de ressaca")
        return None
