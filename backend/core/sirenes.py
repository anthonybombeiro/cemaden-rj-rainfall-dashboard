"""Acionamentos das sirenes por período: base das mensagens prontas, da consulta e do boletim extraordinário. Documentação: docs/mensagens-de-sirene.md.

Junta duas fontes: os comandos do "Log das Ações" do portal (`AcaoSirene`, hora exata) e, onde o log não tem o comando (Angra dos Reis, por exemplo),
as mudanças de estado que o painel viu (`AlertEvent`, hora da leitura)."""

from __future__ import annotations

import datetime as dt
from typing import NamedTuple

from django.db.models import Q

from core.models import AcaoSirene, AlertEvent, SireneAcaoTipo
from core.municipios import canonico_ou_original

REGRA = "Sirene de alarme tocando"
OUTRO = "outro"
DESLIGAR = "desligar"  # o portal só registra "Em Espera."; depois de uma mobilização, é a sirene que parou de tocar
ROTULOS = {"aviso": "Aviso de chuva", "mobilizacao": "Mobilização", DESLIGAR: "Desligada", "retorno": "Retorno à normalidade", "teste": "Teste de manutenção", "simulado": "Aviso de simulado", "audio": "Áudio personalizado", OUTRO: "Outro"}
CODIGO_SIMULADO = 3  # no cadastro dos códigos fica na categoria de teste
JUNTA_TESTE = dt.timedelta(hours=4)  # a equipe vai de sirene em sirene: o teste de um município leva horas
JUNTA = dt.timedelta(minutes=30)  # comandos do mesmo tipo no mesmo município com até este intervalo são uma ocorrência só
ATRASO = dt.timedelta(minutes=30)  # quanto a leitura do painel pode demorar para ver um comando
FOLGA = dt.timedelta(minutes=2)  # diferença entre os relógios do portal e do painel

_T = AcaoSirene.Tipo
_C = SireneAcaoTipo.Categoria
_DA_CATEGORIA = {_C.AVISO: _T.AVISO, _C.MOBILIZACAO: _T.MOBILIZACAO, _C.RETORNO: _T.RETORNO, _C.TESTE: _T.TESTE}


class Acionamento(NamedTuple):
    station_id: int | None  # None = cancela
    sirene: str
    municipio: str
    tipo: str
    em: dt.datetime
    exata: bool = True  # hora do portal; False = hora em que o painel leu
    parou: dt.datetime | None = None  # quando voltou para "Em Espera." (só no log)
    cancela: str = ""  # nome, quando o comando foi dado a uma cancela: fica fora das contagens de sirene


def tipo_do_codigo() -> dict[int, str]:
    return {t.codigo: _T.SIMULADO.value if t.codigo == CODIGO_SIMULADO else str(_DA_CATEGORIA.get(t.categoria, OUTRO)) for t in SireneAcaoTipo.objects.all()}


def acionamentos(ini: dt.datetime, fim: dt.datetime) -> list[Acionamento]:
    """Comandos dados de `ini` a `fim`, do mais antigo para o mais novo, sem repetir o que as duas fontes viram."""
    campos = ("station_id", "station__name", "station__municipality")
    lista, vistos = [], {}
    anterior: dict[int, str] = {}  # último comando de cada sirene
    linha_do_tempo: dict[int, list] = {}
    aberta: dict[int, int] = {}  # posição na lista do último comando de cada sirene
    # o log começa um dia antes de `ini`: para saber o que veio antes de cada "Em Espera." e reconhecer o evento que o painel leu com atraso
    log = AcaoSirene.objects.filter(instante__gt=ini - dt.timedelta(days=1), instante__lte=fim + FOLGA).order_by("instante", "id")
    for sid, nome, municipio, cancela, tipo, em in log.values_list(*campos, "cancela", "tipo", "instante"):
        if sid is None:
            municipio, nome = cancela.split("|", 1)
            sid_ou_cancela = cancela
        else:
            sid_ou_cancela = sid
        extra = {"cancela": nome} if sid is None else {}
        if tipo == _T.AUDIO:  # não muda o estado da sirene: não interfere no "Em Espera." nem no que o painel viu
            if ini <= em <= fim:
                lista.append(Acionamento(sid, nome, canonico_ou_original(municipio), tipo, em, **extra))
            continue
        antes, anterior[sid_ou_cancela] = anterior.get(sid_ou_cancela), tipo
        linha_do_tempo.setdefault(sid_ou_cancela, []).append((em, tipo))
        if tipo == _T.ESPERA:
            if sid_ou_cancela in aberta and em <= fim:
                lista[aberta[sid_ou_cancela]] = lista[aberta[sid_ou_cancela]]._replace(parou=em)
            aberta.pop(sid_ou_cancela, None)
            if antes != _T.MOBILIZACAO:
                continue
            tipo = DESLIGAR
        vistos.setdefault((sid_ou_cancela, tipo), []).append(em)
        if ini <= em <= fim:
            if tipo != DESLIGAR:
                aberta[sid_ou_cancela] = len(lista)
            lista.append(Acionamento(sid, nome, canonico_ou_original(municipio), tipo, em, **extra))
    tipos = tipo_do_codigo()
    eventos = AlertEvent.objects.filter(rule__name=REGRA, triggered_at__gte=ini, triggered_at__lte=fim)
    for sid, nome, municipio, valor, em in eventos.values_list(*campos, "value", "triggered_at"):
        tipo = tipos.get(int(valor), OUTRO)
        ultimo = next((t for x, t in reversed(linha_do_tempo.get(sid, [])) if x <= em + FOLGA), None)
        # o painel leu com atraso, ou a sirene saiu do ar e voltou ainda mobilizada (estado que dura horas): não é comando novo
        repetido = tipo == ultimo == _T.MOBILIZACAO or any(em - ATRASO <= x <= em + FOLGA for x in vistos.get((sid, tipo), []))
        if not repetido:
            lista.append(Acionamento(sid, nome, canonico_ou_original(municipio), tipo, em, False))
    return sorted(lista, key=lambda a: (a.em, a.municipio, a.sirene))


def ocorrencias(lista: list[Acionamento]) -> list[dict]:
    """Agrupa os comandos do mesmo tipo e município, próximos no tempo: é o que vira uma mensagem. Da mais nova para a mais antiga.
    `fim` é o último comando; no teste, é quando a última sirene parou."""
    abertas: dict[tuple[str, str], dict] = {}
    todas = []
    for a in lista:
        o = abertas.get((a.tipo, a.municipio))
        if o is None or a.em - o["fim"] > (JUNTA_TESTE if a.tipo == _T.TESTE else JUNTA):
            o = abertas[(a.tipo, a.municipio)] = {"tipo": a.tipo, "municipio": a.municipio, "inicio": a.em, "fim": a.em, "comandos": 0, "comandos_de_cancela": 0, "sirenes": {}, "cancelas": set(), "exata": True}
            todas.append(o)
        ate = a.parou if a.tipo == _T.TESTE and a.parou else a.em
        o["fim"], o["exata"] = max(o["fim"], ate), o["exata"] and a.exata
        if a.cancela:
            o["cancelas"].add(a.cancela)
            o["comandos_de_cancela"] += 1
        else:
            o["comandos"] += 1
            o["sirenes"].setdefault(a.station_id, a.sirene)
    saida = [{**o, "sirenes": sorted(o["sirenes"].values()), "cancelas": sorted(o["cancelas"]), "quantidade": len(o["sirenes"])} for o in todas]
    return sorted(saida, key=lambda o: (o["inicio"], o["municipio"]), reverse=True)


def no_periodo(ini: dt.datetime, fim: dt.datetime) -> dict[str, dict[str, set[int]]]:
    """{tipo: {município: sirenes}}: comandos do período e estados que começaram antes e ainda valiam nele (mobilização em curso)."""
    por: dict[str, dict[str, set[int]]] = {}
    for a in acionamentos(ini, fim):
        if a.cancela:
            continue
        por.setdefault(a.tipo, {}).setdefault(a.municipio, set()).add(a.station_id)
    tipos = tipo_do_codigo()
    em_curso = AlertEvent.objects.filter(rule__name=REGRA, triggered_at__lt=ini).filter(Q(resolved_at__isnull=True) | Q(resolved_at__gt=ini))
    for sid, municipio, valor in em_curso.values_list("station_id", "station__municipality", "value"):
        por.setdefault(tipos.get(int(valor), OUTRO), {}).setdefault(canonico_ou_original(municipio), set()).add(sid)
    return por


# ---------------------------------------------------------------- situação da leitura do log
CHAVE_LEITURA = "sirenes_log_leitura"


def situacao_do_log() -> dict:
    """{"em": última leitura certa, "erro": falha da última tentativa}. Guardada em arquivo: cada chamada roda em um processo novo."""
    from django.core.cache import caches

    return {"em": None, "erro": "", **(caches["arquivo"].get(CHAVE_LEITURA) or {})}


def anotar_leitura(erro: str = "") -> None:
    from django.core.cache import caches
    from django.utils import timezone

    antes = situacao_do_log()
    caches["arquivo"].set(CHAVE_LEITURA, {"em": antes["em"] if erro else timezone.now().isoformat(), "erro": erro}, 30 * 86400)
