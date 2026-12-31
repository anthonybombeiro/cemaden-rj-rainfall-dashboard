"""Regras do alerta de ressaca por município (30/12/2026). Só Python puro, sem Django: os limiares, a avaliação da previsão, a decisão de
quando avisar (sem repetir) e o texto da mensagem. O resto (buscar a previsão, gravar, mandar ao Telegram) fica em `core/alertas_ressaca.py`.

Desde 31/12/2026 o nível depende só da onda (os mesmos 1,5 m e 2,5 m do mapa das praias) e "ressaca" é só o nível alto. O vento é informação: no
mapa das praias (`riscoPraia`, em condicoesPraia.ts) ele ainda leva a Atenção, porque lá o assunto é o risco ao banhista.
Documentação: docs/alertas-ressaca.md."""

from __future__ import annotations

import datetime as dt
from typing import Dict, Iterable, List, NamedTuple, Optional, Tuple

ONDA_ATENCAO = 1.5  # m: mar agitado, atenção a correntes de retorno
ONDA_ALTO = 2.5  # m: ressaca (valor do aviso de ressaca da Marinha, NORMAM-701, para onda que chega à costa)
VENTO_CITA = 37.0  # km/h (20 nós): a partir daqui o vento aparece na mensagem; não muda o nível

BAIXO, ATENCAO, ALTO, SEM_DADO = "baixo", "atencao", "alto", "sem_dado"
ORDEM = {SEM_DADO: -1, BAIXO: 0, ATENCAO: 1, ALTO: 2}
ROTULO = {ALTO: "Ressaca", ATENCAO: "Atenção (mar agitado)", BAIXO: "Mar calmo a moderado", SEM_DADO: "Sem previsão"}
MARCA = {ALTO: "🔴", ATENCAO: "🟡"}

# Um alerta aberto vale por este tempo: se o nível se mantém, não sai outro antes; depois disso, se continua, sai de novo (lembrete diário).
VALIDADE = dt.timedelta(hours=24)

# Praias só de lagoa ou do fundo da baía: o modelo de ondas devolve o mar aberto vizinho e o alerta seria falso.
ABRIGADOS = frozenset({"Araruama", "Iguaba Grande", "São Pedro da Aldeia", "São Gonçalo"})


def nivel(onda_max: Optional[float]) -> str:
    if onda_max is None:
        return SEM_DADO
    if onda_max >= ONDA_ALTO:
        return ALTO
    return ATENCAO if onda_max >= ONDA_ATENCAO else BAIXO


def motivo(a: "Avaliacao") -> str:
    """Por que o município está nesse nível, em uma frase (tela Alertas → Ressaca)."""
    if a.municipio in ABRIGADOS:
        return "Praias de lagoa ou do fundo da baía: a previsão devolve a onda do mar aberto vizinho, por isso não gera alerta."
    if a.nivel == SEM_DADO:
        return "Sem previsão de onda agora."
    onda = f"Onda de até {_num(a.onda_max, 2)} m"  # duas casas: 1,46 m não pode aparecer como "1,5 m, abaixo de 1,5 m"
    if a.nivel == ALTO:
        return f"{onda}: igual ou acima de {_num(ONDA_ALTO)} m, o limite de ressaca."
    if a.nivel == ATENCAO:
        return f"{onda}: igual ou acima de {_num(ONDA_ATENCAO)} m (mar agitado), mas abaixo de {_num(ONDA_ALTO)} m. Não é ressaca."
    return f"{onda}: abaixo de {_num(ONDA_ATENCAO)} m."


class Serie(NamedTuple):
    """Previsão horária de um ponto, já cortada nas próximas 24 h. `horas` são os instantes (hora local) de cada posição."""

    horas: List[dt.datetime]
    onda: List[Optional[float]]
    periodo: List[Optional[float]]
    vento: List[Optional[float]]
    ponto: Optional[Tuple[float, float]] = None  # latitude e longitude da praia consultada


class Avaliacao(NamedTuple):
    municipio: str
    nivel: str
    onda_max: Optional[float]
    periodo: Optional[float]  # período da onda na hora do pico
    vento_max: Optional[float]
    pico: Optional[dt.datetime]  # hora da maior onda
    praias: int
    ponto: Optional[Tuple[float, float]] = None  # onde a previsão dá a maior onda


def _maximo(valores: Iterable[Optional[float]]) -> Optional[float]:
    nums = [v for v in valores if isinstance(v, (int, float))]
    return max(nums) if nums else None


def avaliar(municipio: str, praias: int, series: List[Serie]) -> Avaliacao:
    """Pior caso entre os pontos de praia do município nas próximas 24 h."""
    onda_max = vento_max = periodo = None
    pico = ponto = None
    for s in series:
        for i, v in enumerate(s.onda):
            if isinstance(v, (int, float)) and (onda_max is None or v > onda_max):
                onda_max, pico = v, s.horas[i] if i < len(s.horas) else None
                periodo = s.periodo[i] if i < len(s.periodo) else None
                ponto = s.ponto
        vm = _maximo(s.vento)
        if vm is not None and (vento_max is None or vm > vento_max):
            vento_max = vm
    return Avaliacao(municipio, nivel(onda_max), onda_max, periodo, vento_max, pico, praias, ponto)


class Aberto(NamedTuple):
    nivel: str
    aberto_em: dt.datetime


def decidir(avaliacoes: List[Avaliacao], abertos: Dict[str, Aberto], agora: dt.datetime) -> Tuple[List[Avaliacao], List[str]]:
    """Devolve (municípios que entram na mensagem, municípios cujo alerta se encerra).

    Entra: nível Atenção ou Alto e (nenhum alerta aberto, ou nível acima do aberto, ou o aberto passou da validade).
    Não entra: o mesmo nível ou um nível menor que o já avisado (evita repetir a cada passada).
    Encerra: tinha alerta aberto e a previsão voltou a Mar calmo a moderado. "Sem previsão" não encerra nem abre."""
    novos, encerrar = [], []
    for a in avaliacoes:
        if a.municipio in ABRIGADOS:
            continue
        ab = abertos.get(a.municipio)
        if a.nivel in (ATENCAO, ALTO):
            if ab is None or ORDEM[a.nivel] > ORDEM[ab.nivel] or agora - ab.aberto_em >= VALIDADE:
                novos.append(a)
        elif a.nivel == BAIXO and ab is not None:
            encerrar.append(a.municipio)
    novos.sort(key=lambda a: (-ORDEM[a.nivel], -(a.onda_max or 0), a.municipio))
    return novos, sorted(encerrar)


def _num(v: Optional[float], casas: int = 1) -> str:
    return "—" if v is None else f"{v:.{casas}f}".replace(".", ",")


DIAS = ("seg", "ter", "qua", "qui", "sex", "sáb", "dom")


def _quando(t: Optional[dt.datetime], agora: dt.datetime) -> str:
    if t is None:
        return ""
    dia = "hoje" if t.date() == agora.date() else ("amanhã" if t.date() == agora.date() + dt.timedelta(days=1) else f"{DIAS[t.weekday()]} {t:%d/%m}")
    return f"{dia} às {t:%H}h"


def titulo(novos: List[Avaliacao]) -> str:
    """"Ressaca" só quando algum município está no nível alto; só com Atenção, é mar agitado."""
    return "Alerta de ressaca" if any(a.nivel == ALTO for a in novos) else "Aviso de mar agitado"


def texto(novos: List[Avaliacao], agora: dt.datetime, marinha: Optional[List[str]] = None, boia: Optional[str] = None) -> str:
    """Mensagem em texto simples (o Telegram não precisa de imagem para isto). `agora` em hora local."""
    linhas = [f"⚠️ {titulo(novos).upper()} — previsão para as próximas 24 h", f"CEMADEN-RJ, {agora:%d/%m/%Y %H:%M}", ""]
    for nv in (ALTO, ATENCAO):
        grupo = [a for a in novos if a.nivel == nv]
        if not grupo:
            continue
        linhas.append(f"{MARCA[nv]} {ROTULO[nv]}:")
        for a in grupo:
            partes = [f"ondas até {_num(a.onda_max)} m"]
            if a.periodo is not None:
                partes.append(f"período {_num(a.periodo, 0)} s")
            if a.vento_max is not None and a.vento_max >= VENTO_CITA:
                partes.append(f"vento até {_num(a.vento_max, 0)} km/h")
            pico = _quando(a.pico, agora)
            if pico:
                partes.append(f"pico {pico}")
            linhas.append(f"• {a.municipio}: " + ", ".join(partes))
        linhas.append("")
    for m in marinha or []:
        linhas.append(f"Marinha: {m}")
    if boia:
        linhas.append(boia)
    linhas.append("Previsão de modelo (Open-Meteo) para os pontos de praia; não substitui a observação dos guarda-vidas no local.")
    return "\n".join(linhas).strip()
