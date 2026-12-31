"""Resumo das condições observadas, das 06h30: conta o que aconteceu enquanto só o técnico monitorava (pedido do usuário, 30/12/2026).

O formulário é do técnico e abre em branco. O painel só sugere, à parte, e nada entra no texto sem a pessoa passar. Sai pelo Telegram só como texto, no
modelo que a equipe usa desde 2021 (2.011 mensagens do grupo 00 lidas para tirar as frases): intensidade e REDEC, sem mm, sem município e sem assinatura.
Períodos com o mesmo resultado vão na mesma frase, como a equipe faz. O vento forte é novo: a equipe não citava e o usuário mandou incluir. Documentação: docs/resumo-das-06h30.md."""

from __future__ import annotations

import datetime as dt
from collections import defaultdict

from django.db.models import Max
from django.utils import timezone

from core import informativos as inf
from core.livro import hora_valida
from core.models import Reading

CODIGO = "resumo_plantao"  # item do checklist; a linha do livro de ocorrências sai dele (core/livro.py)
TIPO = "resumo"  # tipo de mensagem em core/difusao.py
HORA_PADRAO = "06:30"
MAX_TEXTO = 3000
ABRE_ENVIO = dt.time(4, 0)

# Definidos pelo usuário em 30/12/2026
CHUVA_SIGNIFICATIVA_MM = 2.0  # soma da estação no período; abaixo disso, "não houve registro de chuva significativa"
PERIODOS = (  # chave, nome, começo e fim em horas a partir da meia-noite do dia em que o resumo sai
    ("noite", "Noite", -6, 0),
    ("madrugada", "Madrugada", 0, 4),
    ("manha", "Manhã cedo", 4, 6.5),
)
# Maior chuva em 1 h na REDEC (escala única do painel) -> como a equipe escreve. Da mais forte para a mais fraca.
INTENSIDADE = {"muito_forte": "forte a muito forte", "forte": "moderada a forte", "moderada": "fraca a moderada", "fraca": "fraca"}
RAJADA_FORTE_KMH, RAJADA_MUITO_FORTE_KMH = 52.0, 76.0  # classes da tabela Ventos; abaixo da primeira, o vento não entra
RAJADA_MAX_MS = 60.0  # acima disso é defeito


def ler_dia(txt) -> dt.date:
    try:
        return dt.date.fromisoformat(str(txt)) if txt else timezone.localdate()
    except ValueError:
        raise ValueError("dia deve ser AAAA-MM-DD")


def turno(dia: dt.date) -> dt.date:
    """O resumo sai na manhã seguinte ao começo do turno."""
    return dia - dt.timedelta(days=1)


def pode_enviar(dia: dt.date, agora: dt.datetime | None = None) -> bool:
    local = timezone.localtime(agora or timezone.now())
    return dia == local.date() and local.time() >= ABRE_ENVIO


def limpar_texto(txt) -> str:
    texto = str(txt or "").replace("\r\n", "\n").strip()
    if not texto:
        raise ValueError("Escreva o resumo antes de salvar ou enviar.")
    if len(texto) > MAX_TEXTO:
        raise ValueError(f"O texto passa de {MAX_TEXTO} letras.")
    return texto


def ler_hora(txt) -> str:
    if hora := hora_valida(txt or HORA_PADRAO):
        return hora
    raise ValueError("A hora deve ser HH:MM.")


def mensagem(dia: dt.date, hora: str, texto: str) -> str:
    """A mensagem inteira, igual à que a equipe manda. `cabecalhoResumo`, em lib/resumoObservado.ts, mostra o mesmo na tela."""
    return f"CEMADEN-RJ\n\nRESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS\n\nData: {dia:%d/%m/%Y}\nHora: {hora.replace(':', 'h')}\n\n{texto}"


# ---------------------------------------------------------------- frases
def onde(regioes) -> str:
    """"na Capital e nas REDECs Sul I e Norte": a Capital vem sem "REDEC", como a equipe escreve."""
    rs = inf._ordenar(regioes)
    if len(rs) == len(inf.ORDEM_TEXTO):
        return "em todo o estado"
    if len(rs) >= 8:
        return "em todo o estado, exceto " + _lista_regioes([r for r in inf.ORDEM_TEXTO if r not in rs])
    return _lista_regioes(rs)


def _lista_regioes(rs: list[str]) -> str:
    outras = [inf.nome_bonito(r) for r in rs if r != "CAPITAL"]
    partes = (["na Capital"] if "CAPITAL" in rs else []) + ([f"na{'s' if len(outras) > 1 else ''} REDEC{'s' if len(outras) > 1 else ''} {inf.lista_pt(outras)}"] if outras else [])
    return " e ".join(partes)


def _quando(chaves: tuple[str, ...], dia: dt.date) -> str:
    ontem, hoje = f"{turno(dia):%d/%m}", f"{dia:%d/%m}"
    return {
        ("noite",): f"Durante a noite de ontem ({ontem})",
        ("madrugada",): f"Durante a madrugada de hoje ({hoje})",
        ("manha",): "Agora pela manhã",
        ("noite", "madrugada"): f"Durante a noite de ontem ({ontem}) e a madrugada de hoje ({hoje})",
        ("madrugada", "manha"): f"Durante a madrugada e manhã de hoje ({hoje})",
        ("noite", "madrugada", "manha"): f"Durante a noite de ontem ({ontem}), a madrugada e manhã de hoje ({hoje})",
    }[chaves]


def _juntar(partes: list[str]) -> str:
    return partes[0] if len(partes) == 1 else f"{', '.join(partes[:-1])}, e {partes[-1]}"


def frase(chaves: tuple[str, ...], chuva: dict[str, str], vento: dict[str, str], dia: dt.date) -> str:
    """`chuva`: REDEC -> classe da maior chuva em 1 h, só das que tiveram chuva significativa. `vento`: REDEC -> "forte" ou "muito forte"."""
    chuvas = [f"chuva {nome} {onde([r for r, c in chuva.items() if c == classe])}" for classe, nome in INTENSIDADE.items() if classe in chuva.values()]
    ventos = [f"vento {classe} {onde([r for r, v in vento.items() if v == classe])}" for classe in ("muito forte", "forte") if classe in vento.values()]
    if chuvas:
        return f"{_quando(chaves, dia)}, houve registro de {_juntar(chuvas + ventos)}."
    seco = f"{_quando(chaves, dia)}, não houve registro de chuva significativa no estado"
    return f"{seco}, mas houve registro de {_juntar(ventos)}." if ventos else f"{seco}."


def texto_sugerido(resultados: list[tuple[str, dict[str, str], dict[str, str]]], dia: dt.date) -> str:
    """Junta os períodos seguidos que deram o mesmo resultado."""
    ordem = [p[0] for p in PERIODOS]
    grupos: list[tuple[list[str], tuple]] = []
    for chave, *medido in resultados:
        if grupos and grupos[-1][1] == medido and ordem.index(chave) == ordem.index(grupos[-1][0][-1]) + 1:
            grupos[-1][0].append(chave)
        else:
            grupos.append(([chave], medido))
    return " ".join(frase(tuple(chaves), *medido, dia) for chaves, medido in grupos)


# ---------------------------------------------------------------- medições
def _chuva(estacoes: dict[int, dict], inicio: dt.datetime, fim: dt.datetime) -> tuple[list[dict], int]:
    """A chuva significativa de cada REDEC no período, da mais forte para a mais fraca, e quantas estações tiveram leitura (zero: não dá para dizer que
    não choveu). As mesmas redes da arte dos acumulados: as amadoras ficam de fora."""
    from api.meteorologia_views import _chuva_validas, _totais_da_janela  # import tardio: evita ciclo no carregamento
    from core.informativo_apoio import ORDEM_CLASSE, classe_1h

    totais = _totais_da_janela(estacoes, inicio, fim)
    significativas = {sid: round(mm, 1) for sid, mm in totais.items() if round(mm, 1) >= CHUVA_SIGNIFICATIVA_MM}
    # A intensidade vem da hora mais chuvosa. A leitura das 01h00 fecha a hora que começou à meia-noite.
    horas: dict[tuple[int, int], float] = defaultdict(float)
    if significativas:
        for sid, quando, mm in _chuva_validas(significativas, timestamp__gt=inicio, timestamp__lte=fim).values_list("station_id", "timestamp", "value"):
            horas[sid, int((quando - inicio - dt.timedelta(microseconds=1)).total_seconds() // 3600)] += mm
    max_1h: dict[int, float] = defaultdict(float)
    for (sid, _), mm in horas.items():
        max_1h[sid] = max(max_1h[sid], mm)
    regioes: dict[str, dict] = {}
    for sid, mm in significativas.items():
        e = estacoes[sid]
        r = regioes.setdefault(e["regiao"], {"regiao": e["regiao"], "max_1h_mm": 0.0, "mm": 0.0, "estacoes": 0})
        r["estacoes"] += 1
        if max_1h[sid] > r["max_1h_mm"]:
            r.update(max_1h_mm=round(max_1h[sid], 1), estacao_1h=e["estacao"], municipio_1h=e["municipio"])
        if mm > r["mm"]:
            r.update(mm=mm, estacao=e["estacao"], municipio=e["municipio"])
    for r in regioes.values():
        r["classe"], r["rotulo"] = classe_1h(r["max_1h_mm"]) or ("fraca", "Fraca")
    return sorted(regioes.values(), key=lambda r: (-ORDEM_CLASSE[r["classe"]], -r["mm"])), len(totais)


def _rajadas(estacoes: dict[int, dict], inicio: dt.datetime, fim: dt.datetime) -> list[dict]:
    """A maior rajada forte (52 km/h ou mais) de cada REDEC, da maior para a menor."""
    from api.meteorologia_views import FONTES_FORA_DA_ARTE
    from core.suspensoes import excluir_leituras

    ids = [sid for sid, e in estacoes.items() if e["fonte"] not in FONTES_FORA_DA_ARTE]
    linhas = (
        excluir_leituras(
            Reading.objects.filter(
                station_id__in=ids, reading_type=Reading.ReadingType.VENTO_RAJADA_MS, value__gte=RAJADA_FORTE_KMH / 3.6, value__lte=RAJADA_MAX_MS,
                timestamp__gt=inicio, timestamp__lte=fim,
            ), "vento", inicio,
        ).exclude(qualidade__qualidade__in=["invalido", "suspeito"]).values("station_id").annotate(maior=Max("value")).order_by("-maior")
    )
    por: dict[str, dict] = {}
    for x in linhas:
        e = estacoes[x["station_id"]]
        por.setdefault(e["regiao"], {"regiao": e["regiao"], "kmh": round(x["maior"] * 3.6), "classe": "muito forte" if x["maior"] * 3.6 >= RAJADA_MUITO_FORTE_KMH else "forte", "estacao": e["estacao"], "municipio": e["municipio"]})
    return list(por.values())


def sugerir(dia: dt.date, agora: dt.datetime | None = None) -> dict:
    """{"periodos": o que foi medido em cada um, com a frase, "texto": as frases juntas, "avisos": o que a pessoa precisa saber}."""
    from api.meteorologia_views import _estacoes_rj

    agora = agora or timezone.now()
    base = timezone.make_aware(dt.datetime.combine(dia, dt.time()))
    estacoes = _estacoes_rj()
    periodos, resultados, avisos = [], [], []
    for chave, nome, de, ate in PERIODOS:
        inicio, fim = base + dt.timedelta(hours=de), base + dt.timedelta(hours=ate)
        p = {"chave": chave, "nome": nome, "inicio": timezone.localtime(inicio).isoformat(), "fim": timezone.localtime(fim).isoformat(), "chuva": [], "rajadas": [], "estacoes": 0, "frase": ""}
        periodos.append(p)
        if agora <= inicio:
            avisos.append(f"{nome}: ainda não começou.")
            continue
        p["chuva"], p["estacoes"] = _chuva(estacoes, inicio, fim)
        p["rajadas"] = _rajadas(estacoes, inicio, fim)
        if not p["estacoes"]:
            avisos.append(f"{nome}: nenhuma leitura de chuva. O painel não tem como dizer se choveu.")
            continue
        if agora < fim:
            avisos.append(f"{nome}: ainda em andamento. Atualize antes de enviar.")
        medido = {r["regiao"]: r["classe"] for r in p["chuva"]}, {r["regiao"]: r["classe"] for r in p["rajadas"]}
        p["frase"] = frase((chave,), *medido, dia)
        resultados.append((chave, *medido))
    return {"periodos": periodos, "texto": texto_sugerido(resultados, dia), "avisos": avisos}
