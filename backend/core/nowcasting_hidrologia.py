"""Nowcasting da hidrologia (22/11/2026): textos sugeridos a partir do Monitoramento dos rios (`core/rios_monitoramento.py`).

Três produtos (nenhum é enviado sozinho; o plantão edita e copia):

1. Informe por município (modelo pedido pelo usuário em 22/12/2026):
       SEDEC-RJ
       CEMADEN-RJ

       NOWCASTING HIDROLÓGICO – REDEC 5
       Município: Barra Mansa
       Data: 22/12/2026 – 02:41
       Evento: Alerta para inundação
       UHE Funil Jusante 2 (Rio Paraíba do Sul), permanece em cota de Alerta.
          nível 3,63 m (alerta 3,50 m) · estável · leitura 02:30
   Município de outro estado (ex.: Belmiro Braga/MG) continua agrupado na REDEC que recebe a água, mas o texto mostra "MG".
2. Resumo do monitoramento (um texto com vários municípios): estações em atenção ou acima e as que variaram ≥ 10 cm em 3 h.
3. Situação detalhada de um município: nível atual, pico e mínimo dos últimos 7 dias, subida/queda e cotas de referência.

Regras do informe:
- Entra a estação cuja leitura atual (com no máx. 3 h) está em cota de ALERTA ou acima. Atenção só entra se `incluir_atencao`.
- "entrou em" quando, nas leituras de 1 h a 3 h atrás, o nível estava numa cota MENOR; senão "permanece em".
- Um informe por município; várias estações do mesmo município viram várias linhas e o evento é o de maior gravidade."""

from __future__ import annotations

import datetime as dt

from django.utils import timezone

from core import rios_monitoramento as rm

RANK = {"sem_cota": -1, "normal": 0, "atencao": 1, "alerta": 2, "transbordo": 3, "extrema": 4}
EVENTO = {
    "atencao": "Atenção para elevação do nível",
    "alerta": "Alerta para inundação",
    "transbordo": "Transbordamento (cota de transbordo atingida)",
    "extrema": "Cota extrema atingida",
}
# classe → (quando entra, quando já estava)
VERBO = {
    "atencao": ("entrou em cota de Atenção!", "permanece em cota de Atenção."),
    "alerta": ("entrou em cota de Alerta!", "permanece em cota de Alerta."),
    "transbordo": ("ultrapassou a cota de Transbordo!", "permanece acima da cota de Transbordo."),
    "extrema": ("atingiu a cota Extrema!", "permanece em cota Extrema."),
}
# classe → (campo da cota de referência, rótulo)
COTA_REF = {"atencao": ("atencao_m", "atenção"), "alerta": ("alerta_m", "alerta"), "transbordo": ("transbordo_m", "transbordo"), "extrema": ("extrema_m", "extrema")}
TENDENCIA_TXT = {"subindo": "subindo", "descendo": "descendo", "estavel": "estável"}
IDADE_MAX_H = 3  # leitura atual mais velha que isso não gera informe
CABECALHO = ("SEDEC-RJ", "CEMADEN-RJ")
VARIACAO_RESUMO_CM = 10  # no resumo também entra quem variou pelo menos isso em 3 h (mesmo em cota normal)


def _fm(v: float | None) -> str:
    return "—" if v is None else f"{v:.2f}".replace(".", ",")


def _negrito(txt: str, ligado: bool) -> str:
    return f"*{txt}*" if ligado else txt


def _nome_com_rio(e: dict) -> str:
    rio = e["rio"]
    if rio and rio != rm.SEM_RIO and rio.lower() not in e["name"].lower():
        return f"{e['name']} ({rio})"
    return e["name"]


def _entrou(e: dict, classe_atual: str) -> bool:
    anteriores = [RANK.get(s["c"], -1) for s in e["serie"][:3] if s["v"] is not None and s["c"]]
    return bool(anteriores) and max(anteriores) < RANK[classe_atual]


def _hora_local(iso: str | None) -> str:
    return timezone.localtime(dt.datetime.fromisoformat(iso)).strftime("%H:%M") if iso else ""


def _cotas_ref(e: dict, classe: str) -> str:
    """"alerta 3,50 m · transbordo 4,00 m": a cota da classe atual e, se ainda não passou dela, a de transbordo."""
    partes = []
    campo, rotulo = COTA_REF.get(classe, (None, None))
    if campo and e.get(campo) is not None:
        partes.append(f"{rotulo} {_fm(e[campo])} m")
    if RANK.get(classe, -1) < RANK["transbordo"] and e.get("transbordo_m") is not None:
        partes.append(f"transbordo {_fm(e['transbordo_m'])} m")
    return " · ".join(partes)


def _linha_estacao(e: dict, classe: str) -> str:
    entrou, ja_estava = VERBO[classe]
    verbo = entrou if _entrou(e, classe) else ja_estava
    linha = f"{_nome_com_rio(e)}, {verbo}"
    nivel = f"nível {_fm(e['atual_m'])} m"
    ref = _cotas_ref(e, classe)
    if ref:
        nivel += f" ({ref})"
    detalhe = [nivel]
    if e["tendencia"]:
        t = TENDENCIA_TXT[e["tendencia"]]
        if e["tendencia"] != "estavel" and e["variacao_cm"] is not None:
            t += f" ({e['variacao_cm']:+d} cm em {e['tendencia_h']} h)"
        detalhe.append(t)
    hora = _hora_local(e.get("atual_em"))
    if hora:
        detalhe.append(f"leitura {hora}")
    return f"{linha}\n   {' · '.join(detalhe)}"


def rotulo_local(redec: int | None, uf: str) -> str:
    """"REDEC 5" (RJ) ou "MG" (município de outro estado, mesmo agrupado numa REDEC)."""
    if uf and uf != "RJ":
        return uf
    return f"REDEC {redec}" if redec else "REDEC"


def montar_texto(redec: int | None, municipio: str, quando: dt.datetime, evento: str, linhas: list[str], uf: str = "RJ", negrito: bool = False) -> str:
    rotulo = rotulo_local(redec, uf)
    nome_mun = f"{municipio}/{uf}" if uf and uf != "RJ" else municipio
    return "\n".join(
        [
            *(_negrito(c, negrito) for c in CABECALHO),
            "",
            _negrito(f"NOWCASTING HIDROLÓGICO – {rotulo}", negrito),
            f"Município: {nome_mun}",
            f"Data: {quando:%d/%m/%Y} – {quando:%H:%M}",
            f"Evento: {evento}",
            *linhas,
        ]
    )


def _recente(e: dict, agora: dt.datetime) -> bool:
    return bool(e["atual_em"]) and agora - dt.datetime.fromisoformat(e["atual_em"]) <= dt.timedelta(hours=IDADE_MAX_H)


def gerar(dados: dict | None = None, agora: dt.datetime | None = None, incluir_atencao: bool = False, negrito: bool = False) -> dict:
    """Devolve {gerado_em, informes:[{redec, regiao, uf, municipio, classe, evento, estacoes:[...], texto}], resumo:{...}}, do mais grave para o menos."""
    agora = agora or timezone.now()
    dados = dados or rm.montar(12, agora)
    minimo = RANK["atencao" if incluir_atencao else "alerta"]
    por_mun: dict[tuple, list[tuple[dict, str]]] = {}
    for e in dados["estacoes"]:
        classe = e["atual_classe"]
        if classe not in RANK or RANK[classe] < minimo or not _recente(e, agora):
            continue
        por_mun.setdefault((e["redec"], e["regiao"], e["municipality"], e.get("uf") or "RJ"), []).append((e, classe))
    local = timezone.localtime(agora)
    informes = []
    for (redec, regiao, mun, uf), itens in por_mun.items():
        itens.sort(key=lambda p: (-RANK[p[1]], p[0]["name"]))
        pior = itens[0][1]
        linhas = [_linha_estacao(e, c) for e, c in itens]
        informes.append(
            {
                "redec": redec,
                "regiao": regiao,
                "uf": uf,
                "municipio": mun,
                "classe": pior,
                "evento": EVENTO[pior],
                "estacoes": [
                    {
                        "id": e["id"],
                        "name": e["name"],
                        "rio": e["rio"],
                        "classe": c,
                        "entrou": _entrou(e, c),
                        "latitude": e.get("latitude"),
                        "longitude": e.get("longitude"),
                        "atual_m": e["atual_m"],
                        "atual_em": e["atual_em"],
                        "tendencia": e["tendencia"],
                        "variacao_cm": e["variacao_cm"],
                        "tendencia_h": e["tendencia_h"],
                        "atencao_m": e.get("atencao_m"),
                        "alerta_m": e.get("alerta_m"),
                        "transbordo_m": e.get("transbordo_m"),
                    }
                    for e, c in itens
                ],
                "texto": montar_texto(redec, mun, local, EVENTO[pior], linhas, uf=uf, negrito=negrito),
            }
        )
    informes.sort(key=lambda i: (-RANK[i["classe"]], i["redec"] or 99, i["municipio"]))
    return {"gerado_em": agora.isoformat(), "informes": informes, "resumo": resumo(dados, agora, negrito=negrito)}


# --------------------------------------------------------------------------- resumo do monitoramento (vários municípios)
def _variacao_txt(e: dict) -> str:
    v, h = e["variacao_cm"], e["tendencia_h"]
    if v is None or not e["tendencia"]:
        return ""
    if e["tendencia"] == "estavel":
        return f"estável ({v:+d} cm/{h}h)" if v else f"estável (0 cm/{h}h)"
    return f"com {'elevação' if v > 0 else 'redução'} de {v:+d} cm/{h}h"


def _trecho_resumo(e: dict) -> str:
    """"no Rio Paraibuna, PCH Monte Serrat Jusante, leitura de 7,48 m, com elevação de +9 cm/3h"."""
    rio = e["rio"] if e["rio"] and e["rio"] != rm.SEM_RIO else ""
    nome = e["name"]
    if rio and rio.lower() in nome.lower():
        rio = ""
    partes = [f"no {rio}, {nome}" if rio else nome, f"leitura de {_fm(e['atual_m'])} m"]
    var = _variacao_txt(e)
    if var:
        partes.append(var)
    if RANK.get(e["atual_classe"] or "", -1) >= RANK["atencao"]:
        partes.append(f"cota de {COTA_REF[e['atual_classe']][1]}")
    return ", ".join(partes)


def resumo(dados: dict, agora: dt.datetime, negrito: bool = False) -> dict:
    """Um item por município (estações em atenção ou acima, ou que variaram ≥ VARIACAO_RESUMO_CM em 3 h, com leitura recente).
    O front junta só os municípios marcados; `texto` já vem com todos."""
    por_mun: dict[tuple, list[dict]] = {}
    for e in dados["estacoes"]:
        if e["atual_m"] is None or not _recente(e, agora):
            continue
        grave = RANK.get(e["atual_classe"] or "", -1) >= RANK["atencao"]
        variou = e["variacao_cm"] is not None and abs(e["variacao_cm"]) >= VARIACAO_RESUMO_CM
        if grave or variou:
            por_mun.setdefault((e["redec"], e["municipality"], e.get("uf") or "RJ"), []).append(e)
    itens = []
    for (redec, mun, uf), ests in por_mun.items():
        ests.sort(key=lambda x: (-RANK.get(x["atual_classe"] or "", -1), x["name"]))
        nome = f"{mun}/{uf}" if uf != "RJ" else mun
        itens.append(
            {
                "municipio": mun,
                "uf": uf,
                "redec": redec,
                "classe": max((x["atual_classe"] or "normal" for x in ests), key=lambda c: RANK.get(c, -1)),
                "linha": f"- {nome}: " + "; ".join(_trecho_resumo(x) for x in ests) + ".",
            }
        )
    itens.sort(key=lambda i: (i["redec"] or 99, i["municipio"]))
    local = timezone.localtime(agora)
    titulo = f"Resumo do monitoramento hidrológico – {local:%d/%m/%Y}, às {local:%H}h{local:%M}"
    cabecalho = "\n".join([*(_negrito(c, negrito) for c in CABECALHO), "", _negrito(titulo, negrito)])
    return {"cabecalho": cabecalho, "itens": itens, "texto": "\n".join([cabecalho, *(i["linha"] for i in itens)]) if itens else ""}


# --------------------------------------------------------------------------- situação detalhada de um município (7 dias)
DIAS_SITUACAO = 7


def _quando_txt(ts: dt.datetime, hoje: dt.date) -> str:
    loc = timezone.localtime(ts)
    dia = "hoje" if loc.date() == hoje else "ontem" if loc.date() == hoje - dt.timedelta(days=1) else f"em {loc:%d/%m}"
    return f"{dia}, ~{loc:%H}h"


def situacao(municipio: str, agora: dt.datetime | None = None, negrito: bool = False) -> dict:
    """Texto "MUNICÍPIO – Situação (dd/mm, HHh)" com uma seção por estação hidrológica do município."""
    from core.models import Reading

    agora = agora or timezone.now()
    hoje = timezone.localdate(agora)
    dados = rm.montar(12, agora)
    alvo = rm._sem_acento(municipio)
    ests = [e for e in dados["estacoes"] if rm._sem_acento(e["municipality"]) == alvo]
    if not ests:
        return {"municipio": municipio, "texto": "", "estacoes": 0}
    # estações paradas há mais de 24 h só entram se nenhuma do município tiver leitura recente
    recentes = [e for e in ests if e["atual_em"] and agora - dt.datetime.fromisoformat(e["atual_em"]) <= dt.timedelta(hours=24)]
    ests = recentes or ests
    uf = ests[0].get("uf") or "RJ"
    ids = [e["id"] for e in ests]
    series: dict[int, list[tuple[dt.datetime, float]]] = {i: [] for i in ids}
    desde = agora - dt.timedelta(days=DIAS_SITUACAO)
    for r in (
        Reading.objects.filter(station_id__in=ids, reading_type=Reading.ReadingType.NIVEL_M, timestamp__gte=desde, timestamp__lte=agora)
        .order_by("timestamp")
        .values_list("station_id", "timestamp", "value")
    ):
        series[r[0]].append((r[1], r[2]))
    local = timezone.localtime(agora)
    nome = ests[0]["municipality"].upper() + (f"/{uf}" if uf != "RJ" else "")
    linhas = [_negrito(f"{nome} – Situação ({local:%d/%m}, {local:%H}h)", negrito)]
    for e in ests:
        s = series[e["id"]]
        rio = e["rio"] if e["rio"] and e["rio"] != rm.SEM_RIO else ""
        titulo_est = f"{rio} ({e['name']}):" if rio else f"{e['name']}:"
        linhas += ["", f"🌊 {_negrito(titulo_est, negrito)}"]
        if not s or e["atual_m"] is None:
            linhas.append("• Sem leitura de nível nos últimos 7 dias")
            continue
        atual = e["atual_m"]
        tend = e["tendencia"]
        if tend == "estavel":
            tend_txt = f"estável nas últimas {e['tendencia_h']}h"
        elif tend:
            tend_txt = f"{'subindo' if tend == 'subindo' else 'descendo'} {abs(e['variacao_cm'])} cm nas últimas {e['tendencia_h']}h"
        else:
            tend_txt = None
        quando_lei = timezone.localtime(dt.datetime.fromisoformat(e["atual_em"]))
        lei = f"leitura {quando_lei:%H:%M}" if quando_lei.date() == hoje else f"leitura de {quando_lei:%d/%m %H:%M}"
        linhas.append(f"• Nível atual: {_fm(atual)} m, {tend_txt} ({lei})" if tend_txt else f"• Nível atual: {_fm(atual)} m (sem tendência: {lei})")
        if len(s) < 4 or max(v for _, v in s) - min(v for _, v in s) < 0.01:
            linhas.append("• Sem variação registrada nos últimos 7 dias" if len(s) >= 4 else "• Poucas leituras nos últimos 7 dias para pico e mínimo")
        else:
            linhas.extend(_pico_e_minimo(s, atual, agora, hoje))
        cotas = [f"{r} {_fm(e[c])} m" for c, r in (("atencao_m", "atenção"), ("alerta_m", "alerta"), ("transbordo_m", "transbordo")) if e.get(c) is not None]
        linhas.append("• Cotas de referência: " + (" · ".join(cotas) if cotas else "sem cota no painel"))
        if e["atual_classe"] and RANK.get(e["atual_classe"], -1) >= RANK["atencao"]:
            linhas.append(f"• Situação: em cota de {COTA_REF[e['atual_classe']][1]}")
    return {"municipio": ests[0]["municipality"], "uf": uf, "estacoes": len(ests), "texto": "\n".join(linhas)}


def _pico_e_minimo(s: list[tuple[dt.datetime, float]], atual: float, agora: dt.datetime, hoje: dt.date) -> list[str]:
    """Pico dos 7 dias e o mínimo que importa: antes do pico (se o rio ainda está no pico, nas últimas 3 h) ou depois dele (recessão / nova subida)."""
    i_pico = max(range(len(s)), key=lambda k: s[k][1])
    pico_ts, pico_v = s[i_pico]
    if agora - pico_ts <= dt.timedelta(hours=3):
        antes = s[: i_pico + 1]
        min_ts, min_v = min(antes, key=lambda p: p[1])
        pico = f"• Pico: é o nível atual ({_fm(pico_v)} m)" if i_pico == len(s) - 1 else f"• Pico: {_fm(pico_v)} m {_quando_txt(pico_ts, hoje)}"
        linhas = [pico, f"• Mínimo recente: {_fm(min_v)} m {_quando_txt(min_ts, hoje)}"]
        if pico_v - min_v >= 0.01:
            linhas.append(f"• Subida de {_fm(pico_v - min_v)} m desde o mínimo")
        return linhas
    min_ts, min_v = min(s[i_pico:], key=lambda p: p[1])
    linhas = [f"• Pico recente: {_fm(pico_v)} m {_quando_txt(pico_ts, hoje)}"]
    if agora - min_ts <= dt.timedelta(hours=1):
        linhas.append(f"• Em recessão: queda de {_fm(pico_v - atual)} m desde o pico")
    else:
        linhas.append(f"• Mínimo recente: {_fm(min_v)} m {_quando_txt(min_ts, hoje)}")
        if atual - min_v >= 0.05:
            linhas.append(f"• Subida secundária de {_fm(atual - min_v)} m desde o mínimo")
        else:
            linhas.append(f"• Queda de {_fm(pico_v - atual)} m desde o pico")
    return linhas
