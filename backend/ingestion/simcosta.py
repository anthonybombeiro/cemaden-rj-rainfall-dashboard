"""Boias oceanográficas do SiMCosta (FURG) no RJ — medição real de onda, vento e temperatura da água (21/12/2026).

Rota pública, sem chave: https://simcosta.furg.br/api/intrans_data?boiaID={id}&type=json&time1={unix}&time2={unix}&params={lista}
(o parâmetro `params` é obrigatório; nomes de variáveis tirados do portal dados.simcosta.furg.br). Lista de boias:
https://simcosta.furg.br/api/equipamentos/mapa. Em 21/12/2026 só a RJ-4 (id 12, entrada da Baía de Guanabara) transmite;
RJ-1/RJ-2 estão desativadas e a RJ-3 está sem dado. O servidor do SiMCosta às vezes responde 502: tenta de novo.

Os valores são gravados como a fonte publica (sem conversão), um registro por medição (de 30 em 30 min)."""

from __future__ import annotations

import datetime as dt
import logging
import time

import requests
from django.utils import timezone

from core.models import BoiaLeitura

logger = logging.getLogger(__name__)

URL = "https://simcosta.furg.br/api/intrans_data"
BOIAS = {
    "RJ-4": {"id": 12, "nome": "RJ-4 — entrada da Baía de Guanabara", "lat": -22.97155, "lon": -43.1502167},
}
PARAMS = [
    "Hsig", "Hmax", "Tp", "Avg_Wv_Dir_N", "Avg_Wnd_Sp", "Gust_Sp", "Avg_Wnd_Dir_N",
    "Avg_W_Tmp1", "Avg_Air_Tmp", "Avg_Air_Press", "Avg_Hmt",
]


def _baixar(boia_id: int, inicio: dt.datetime, fim: dt.datetime, tentativas: int = 4) -> list[dict]:
    q = {
        "boiaID": boia_id, "type": "json", "time1": int(inicio.timestamp()), "time2": int(fim.timestamp()),
        "params": ",".join(PARAMS),
    }
    ultimo_erro: Exception | None = None
    for n in range(tentativas):
        try:
            r = requests.get(URL, params=q, timeout=40, headers={"User-Agent": "CEMADEN-RJ painel (monitoramento)"})
            if r.status_code == 200:
                j = r.json()
                return j if isinstance(j, list) else []
            ultimo_erro = RuntimeError(f"SiMCosta respondeu {r.status_code}")
        except (requests.RequestException, ValueError) as exc:
            ultimo_erro = exc
        time.sleep(3 * (n + 1))
    raise ultimo_erro or RuntimeError("SiMCosta sem resposta")


def _instante(reg: dict) -> dt.datetime | None:
    s = reg.get("timestamp")
    if not s:
        return None
    try:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None


def sync(horas: int = 26, tentativas: int = 4) -> dict:
    """Baixa as últimas `horas` de cada boia e grava as medições novas (as já gravadas são atualizadas se a fonte mudou)."""
    fim = timezone.now()
    inicio = fim - dt.timedelta(hours=horas)
    resumo: dict = {}
    for codigo, b in BOIAS.items():
        try:
            regs = _baixar(b["id"], inicio, fim, tentativas)
        except Exception as exc:  # noqa: BLE001
            resumo[codigo] = f"falhou ({exc.__class__.__name__}: {exc})"
            continue
        novos = atualizados = 0
        for reg in regs:
            quando = _instante(reg)
            if quando is None:
                continue
            dados = {k: reg.get(k) for k in PARAMS if k in reg}
            obj, criado = BoiaLeitura.objects.get_or_create(boia=codigo, instante=quando, defaults={"dados": dados})
            if criado:
                novos += 1
            elif obj.dados != dados:
                obj.dados = dados
                obj.save(update_fields=["dados"])
                atualizados += 1
        resumo[codigo] = {"recebidos": len(regs), "novos": novos, "atualizados": atualizados}
    return resumo


def sync_se_vencido(minutos: int = 35) -> dict | None:
    """Carona no cron de 15 min: roda `sync()` se a medição mais nova tem mais de `minutos` min (a boia mede de 30 em
    30 min); nunca levanta erro."""
    try:
        ultimo = BoiaLeitura.objects.order_by("-instante").values_list("instante", flat=True).first()
        if ultimo is not None and timezone.now() - ultimo < dt.timedelta(minutes=minutos):
            return None
        return sync(tentativas=2)
    except Exception:  # noqa: BLE001
        logger.exception("Falha ao sincronizar as boias do SiMCosta (carona)")
        return None


def montar(horas: int = 48) -> dict:
    """Resposta pública: boias com a última leitura e a série das últimas `horas`."""
    desde = timezone.now() - dt.timedelta(hours=horas)
    saida = []
    for codigo, b in BOIAS.items():
        serie = list(
            BoiaLeitura.objects.filter(boia=codigo, instante__gte=desde).order_by("instante").values("instante", "dados")
        )
        saida.append({
            "codigo": codigo, "nome": b["nome"], "lat": b["lat"], "lon": b["lon"], "fonte": "SiMCosta (FURG)",
            "ultima": serie[-1] if serie else None,
            "serie": serie,
        })
    return {"boias": saida, "unidades": {"Hsig": "m", "Hmax": "m", "Tp": "s", "Avg_Wnd_Sp": "m/s", "Gust_Sp": "m/s", "Avg_W_Tmp1": "°C", "Avg_Air_Tmp": "°C", "Avg_Air_Press": "hPa", "Avg_Hmt": "%"}}
