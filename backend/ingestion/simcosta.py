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
    "Hsig", "Hmax", "Tp", "Tp5", "Avg_Wv_Dir_N", "Avg_Wnd_Sp", "Gust_Sp", "Avg_Wnd_Dir_N",
    "Avg_W_Tmp1", "Avg_W_Tmp2", "Avg_Sal", "Avg_Air_Tmp", "Avg_Air_Press", "Avg_Hmt", "Avg_Turb", "Avg_Chl", "Avg_DO",
]
# Unidades como o SiMCosta publica (os valores são gravados sem conversão).
UNIDADES = {
    "Hsig": "m", "Hmax": "m", "Tp": "s", "Tp5": "s", "Avg_Wv_Dir_N": "°", "Avg_Wnd_Sp": "m/s", "Gust_Sp": "m/s",
    "Avg_Wnd_Dir_N": "°", "Avg_W_Tmp1": "°C", "Avg_W_Tmp2": "°C", "Avg_Sal": "PSU", "Avg_Air_Tmp": "°C",
    "Avg_Air_Press": "hPa", "Avg_Hmt": "%", "Avg_Turb": "NTU", "Avg_Chl": "µg/L", "Avg_DO": "mg/L",
}
# Limite de cada consulta de histórico na rota pública (dias).
MAX_DIAS_CONSULTA = 35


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


def _gravar(codigo: str, regs: list[dict]) -> dict:
    """Grava os registros como a fonte publica: cria os que faltam (em lote) e atualiza os que a fonte mudou."""
    por_instante: dict[dt.datetime, dict] = {}
    for reg in regs:
        quando = _instante(reg)
        if quando is not None:
            por_instante[quando] = {k: reg.get(k) for k in PARAMS if k in reg}
    if not por_instante:
        return {"recebidos": len(regs), "novos": 0, "atualizados": 0}
    existentes = {
        o.instante: o
        for o in BoiaLeitura.objects.filter(boia=codigo, instante__gte=min(por_instante), instante__lte=max(por_instante))
    }
    novos = [BoiaLeitura(boia=codigo, instante=q, dados=d) for q, d in por_instante.items() if q not in existentes]
    BoiaLeitura.objects.bulk_create(novos, batch_size=500, ignore_conflicts=True)
    mudados = []
    for q, d in por_instante.items():
        o = existentes.get(q)
        if o is not None and o.dados != d:
            o.dados = d
            mudados.append(o)
    BoiaLeitura.objects.bulk_update(mudados, ["dados"], batch_size=500)
    return {"recebidos": len(regs), "novos": len(novos), "atualizados": len(mudados)}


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
        resumo[codigo] = _gravar(codigo, regs)
    return resumo


def carregar_historico(codigo: str, inicio: dt.datetime, fim: dt.datetime, tentativas: int = 4) -> dict:
    """Carga do histórico de uma boia entre `inicio` e `fim`, mês a mês (cada pedido ao SiMCosta traz ~1.200 medições).
    Repetível: o que já está gravado e igual à fonte não é tocado."""
    b = BOIAS[codigo]
    total = {"recebidos": 0, "novos": 0, "atualizados": 0, "meses": []}
    a = inicio
    while a < fim:
        z = min(fim, (a.replace(day=1) + dt.timedelta(days=32)).replace(day=1, hour=0, minute=0, second=0, microsecond=0))
        r = _gravar(codigo, _baixar(b["id"], a, z, tentativas))
        for k in ("recebidos", "novos", "atualizados"):
            total[k] += r[k]
        total["meses"].append({"de": a.isoformat(), "ate": z.isoformat(), **r})
        a = z
    return total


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
    return {"boias": saida, "unidades": UNIDADES}


def historico(codigo: str, inicio: dt.datetime, fim: dt.datetime) -> dict:
    """Uma boia com as medições gravadas entre `inicio` e `fim` (ficha e página da boia)."""
    b = BOIAS[codigo]
    qs = BoiaLeitura.objects.filter(boia=codigo)
    serie = list(qs.filter(instante__gte=inicio, instante__lte=fim).order_by("instante").values("instante", "dados"))
    primeira = qs.order_by("instante").values_list("instante", flat=True).first()
    ultima = qs.order_by("-instante").values("instante", "dados").first()
    return {
        "codigo": codigo, "nome": b["nome"], "lat": b["lat"], "lon": b["lon"], "fonte": "SiMCosta (FURG)",
        "inicio": inicio, "fim": fim, "primeira_medicao": primeira, "ultima": ultima, "serie": serie, "unidades": UNIDADES,
    }
