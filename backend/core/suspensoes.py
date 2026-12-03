"""Suspensão manual de estações por dado espúrio (02/12/2026). Ver `core.models.SuspensaoEstacao`.

Duas formas de uso:
* **Agora** (`ids_suspensos`): estações com suspensão valendo neste instante para a variável — usado nos cálculos "do momento"
  (gatilhos de sirene, chuva atual do informativo, resumo de 24 h).
* **Por período** (`excluir_leituras`): tira das consultas as leituras que caem dentro de alguma janela de suspensão
  [início, fim efetivo) — usado nos rankings e somas por período (maiores acumulados, calendário, limiares, mapa de calor). Assim uma
  suspensão criada hoje com início no passado também limpa os dias anteriores, e uma suspensão já encerrada continua valendo para o
  período em que esteve ativa (a não ser que a reativação diga que os dados eram reais).

O NM automático não usa nada daqui (decisão do usuário)."""
from __future__ import annotations

import datetime as dt
from typing import Iterable, Optional

from django.db.models import Q
from django.utils import timezone

from core.models import SuspensaoEstacao

# Tipo de leitura -> variável da suspensão.
VARIAVEL_DO_TIPO = {
    "chuva_mm": "chuva",
    "vento_ms": "vento", "vento_rajada_ms": "vento", "vento_dir_graus": "vento",
    "temperatura_c": "temperatura", "temperatura_max_c": "temperatura", "temperatura_min_c": "temperatura", "sensacao_termica_c": "temperatura",
    "umidade_pct": "umidade", "umidade_max_pct": "umidade", "umidade_min_pct": "umidade",
    "pressao_hpa": "pressao", "pressao_nm_hpa": "pressao",
    "nivel_m": "nivel", "vazao_m3s": "nivel", "mare_m": "nivel",
    "ponto_orvalho_c": "outras", "radiacao_wm2": "outras", "uv_indice": "outras",
}
TIPOS_DA_VARIAVEL: dict[str, list[str]] = {}
for _tipo, _var in VARIAVEL_DO_TIPO.items():
    TIPOS_DA_VARIAVEL.setdefault(_var, []).append(_tipo)

DURACOES_H = (1, 3, 6, 12, 24, 48, 72, 168)


def _cobre(variavel: str) -> list[str]:
    return [SuspensaoEstacao.Variavel.TODAS, variavel]


def ativas(agora: Optional[dt.datetime] = None):
    agora = agora or timezone.now()
    return (
        SuspensaoEstacao.objects.filter(inicio__lte=agora, encerrado_em__isnull=True)
        .filter(Q(fim__isnull=True) | Q(fim__gt=agora))
        .select_related("station", "station__source")
    )


def ids_suspensos(variavel: str, agora: Optional[dt.datetime] = None) -> set[int]:
    """Estações com suspensão valendo agora para `variavel` (ou para a estação inteira)."""
    return set(ativas(agora).filter(variavel__in=_cobre(variavel)).values_list("station_id", flat=True))


def janelas(variavel: str, desde: Optional[dt.datetime] = None) -> list[tuple[int, dt.datetime, Optional[dt.datetime]]]:
    """(estação, início, fim efetivo) das suspensões de `variavel` (ou da estação inteira) que podem tocar o período a partir de `desde`."""
    return [(sid, ini, fim) for sid, _var, ini, fim in _todas_janelas(desde, [variavel])]


def _todas_janelas(desde: Optional[dt.datetime], variaveis: Optional[Iterable[str]] = None):
    """(estação, variável, início, fim efetivo) das suspensões que podem tocar o período a partir de `desde`. Ignora as reativadas com
    "dados reais" e as anuladas (fim <= início)."""
    qs = SuspensaoEstacao.objects.filter(dados_reais=False)
    if variaveis is not None:
        qs = qs.filter(variavel__in=[SuspensaoEstacao.Variavel.TODAS, *variaveis])
    out = []
    for s in qs.only("station_id", "variavel", "inicio", "fim", "encerrado_em"):
        fim = s.fim_efetivo
        if fim is not None and (fim <= s.inicio or (desde is not None and fim <= desde)):
            continue
        out.append((s.station_id, s.variavel, s.inicio, fim))
    return out


def excluir_leituras(qs, variaveis, desde: Optional[dt.datetime] = None, campo_estacao: str = "station_id", campo_ts: str = "timestamp", campo_tipo: str = "reading_type"):
    """Tira de `qs` (leituras) as que caem numa janela de suspensão. `variaveis`: as variáveis que `qs` pode conter (ex.: "chuva" ou
    ["temperatura", "vento"]); a suspensão da estação inteira vale para todas. Consulta pequena: só existem as suspensões feitas à mão."""
    if isinstance(variaveis, str):
        variaveis = [variaveis]
    variaveis = list(variaveis)
    q = None
    for sid, var, ini, fim in _todas_janelas(desde, variaveis):
        cond = Q(**{campo_estacao: sid, f"{campo_ts}__gte": ini})
        if fim is not None:
            cond &= Q(**{f"{campo_ts}__lt": fim})
        if var != SuspensaoEstacao.Variavel.TODAS and len(variaveis) > 1:
            cond &= Q(**{f"{campo_tipo}__in": TIPOS_DA_VARIAVEL.get(var, [])})
        q = cond if q is None else (q | cond)
    return qs if q is None else qs.exclude(q)


def em_janela(station_id: int, ts: dt.datetime, lista: Iterable[tuple[int, dt.datetime, Optional[dt.datetime]]]) -> bool:
    return any(sid == station_id and ts >= ini and (fim is None or ts < fim) for sid, ini, fim in lista)


def para_dict(s: SuspensaoEstacao, agora: Optional[dt.datetime] = None) -> dict:
    agora = agora or timezone.now()
    st = s.station
    return {
        "id": s.id,
        "station_id": s.station_id,
        "estacao": st.name,
        "municipio": st.municipality,
        "fonte": st.source.slug if st.source_id else "",
        "external_id": st.external_id,
        "variavel": s.variavel,
        "variavel_rotulo": s.get_variavel_display(),
        "inicio": s.inicio,
        "fim": s.fim,
        "fim_efetivo": s.fim_efetivo,
        "motivo": s.motivo,
        "criado_por": s.criado_por,
        "criado_em": s.criado_em,
        "encerrado_em": s.encerrado_em,
        "encerrado_por": s.encerrado_por,
        "dados_reais": s.dados_reais,
        "ativa": s.ativa(agora),
        "indefinida": s.fim is None,
    }


def estacoes_em_janela(variaveis, desde: Optional[dt.datetime] = None, ate: Optional[dt.datetime] = None) -> set:
    """Estações com alguma janela de suspensão (das `variaveis`, ou da estação inteira) que toca [desde, ate). Para corrigir só essas
    estações depois de uma consulta geral, sem pôr a exclusão na consulta inteira (03/12/2026: travava o MySQL no resumo)."""
    if isinstance(variaveis, str):
        variaveis = [variaveis]
    return {sid for sid, _var, ini, _fim in _todas_janelas(desde, list(variaveis)) if ate is None or ini < ate}
