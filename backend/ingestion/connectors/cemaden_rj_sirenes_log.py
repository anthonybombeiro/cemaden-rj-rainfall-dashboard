"""Log das Ações do portal das sirenes (menu Consultas): cada comando dado, com a hora exata. Alimenta `core.models.AcaoSirene`.

SEGURANÇA: o mesmo portal ACIONA sirenes de verdade. Este arquivo só abre a página da consulta e faz a pesquisa por período; nenhum outro endereço do portal
pode ser chamado daqui. O log traz também o operador e o IP: são descartados na leitura e não podem ir para o banco nem para o registro de erros.

Limites da fonte: não há coluna de resultado, então a hora é a do comando, e não prova de que a sirene tocou; o fim do toque aparece só como "Em Espera.";
Angra dos Reis aparece no log só até maio de 2026. As cancelas não são estações do painel: o comando fica guardado com o nome delas."""

from __future__ import annotations

import datetime as dt
import html
import logging
import re

from .cemaden_rj_pluviometros import _normaliza
from .cemaden_rj_sirenes import BASE_URL, SOURCE_SLUG, TZ_RJ

logger = logging.getLogger("ingestion")

PAGINA_URL = f"{BASE_URL}/CheckAcaoControle?cmd=chamaPaginaLogAcaoEstacao"
CONSULTA_URL = f"{BASE_URL}/CheckAcaoControle?cmd=consultaDadosLogAcaoEstacao"
ACOES = {
    "MOBILIZAR": "mobilizacao", "AVISO DE CHUVA": "aviso", "RETORNO A NORMALIDADE": "retorno", "TESTE DE MANUTENCAO": "teste",
    "AVISO DE SIMULADO": "simulado", "EM ESPERA": "espera", "DESLIGAR": "espera", "ACIONAR AUDIO PERSONALIZADO": "audio",
}


def ler(pagina: str) -> list[tuple[str, str, str, dt.datetime]]:
    """[(cidade, estação, tipo, hora)]. Sem a tabela na página, levanta erro: vazio por engano pareceria "nenhuma sirene tocou"."""
    if "LogAcoes" not in pagina:
        raise RuntimeError("o portal não devolveu a tabela do Log das Ações")
    saida = []
    for linha in re.findall(r"<tr[^>]*>(.*?)</tr>", pagina, flags=re.S | re.I):
        celulas = re.findall(r"<td[^>]*>(.*?)</td>", linha, flags=re.S | re.I)
        if len(celulas) != 6:
            continue
        data, cidade, estacao, acao = (html.unescape(re.sub(r"<[^>]+>", " ", celulas[i])).strip() for i in (0, 1, 2, 5))
        tipo = ACOES.get(_normaliza(acao).rstrip(". "))
        try:
            em = dt.datetime.strptime(data, "%d/%m/%Y %H:%M:%S").replace(tzinfo=TZ_RJ)
        except ValueError:
            continue
        if tipo is None:
            logger.warning("Log das Ações: ação desconhecida: %s", acao[:60])
            continue
        saida.append((cidade, estacao, tipo, em))
    return saida


def chaves_de_cancela(registros: list[dict]) -> set[str]:
    """Chaves (cidade|nome) das cancelas no JSON das estações do portal."""
    return {
        f"{_normaliza(r.get('cidade', ''))}|{_normaliza(r.get('nomeEstacao', ''))}"
        for r in registros
        if "Cancela" in (r.get("equipamento") or {}).get("tipoEquipamento", "")
    }


def sincronizar(session, de: dt.date, ate: dt.date, cancelas: set[str] = frozenset()) -> int:
    """Lê o período com a sessão já aberta e guarda o que é novo. Devolve quantos comandos novos entraram."""
    from core.models import AcaoSirene, Station

    session.get(PAGINA_URL, timeout=10).raise_for_status()
    r = session.post(CONSULTA_URL, data={"dataInicial": de.isoformat(), "dataFinal": ate.isoformat()}, timeout=20)  # o dia mais cheio levou 0,8 s; espera longa prende processo na hospedagem
    r.raise_for_status()
    linhas = ler(r.text)
    ids = dict(Station.objects.filter(source__slug=SOURCE_SLUG).values_list("external_id", "id"))
    novos_lidos, sem_cadastro = set(), set()  # (station_id, cancela, tipo, hora)
    for cidade, estacao, tipo, em in linhas:
        chave = f"{_normaliza(cidade)}|{_normaliza(estacao)}"
        if chave in ids:
            novos_lidos.add((ids[chave], None, tipo, em))
        elif chave in cancelas:
            novos_lidos.add((None, f"{cidade}|{estacao}"[:160], tipo, em))
        else:
            sem_cadastro.add(chave)
    if sem_cadastro:
        logger.warning("Log das Ações: estações sem cadastro no painel: %s", sorted(sem_cadastro)[:10])
    if not novos_lidos:
        return 0
    horas = [x[3] for x in novos_lidos]
    ja = set(AcaoSirene.objects.filter(instante__gte=min(horas), instante__lte=max(horas)).values_list("station_id", "cancela", "tipo", "instante"))
    novas = novos_lidos - ja
    AcaoSirene.objects.bulk_create([AcaoSirene(station_id=s, cancela=c, tipo=t, instante=em) for s, c, t, em in novas], ignore_conflicts=True, batch_size=500)
    return len(novas)


def sincronizar_recente(session, cancelas: set[str] = frozenset()) -> int | None:
    """Carona no sync das sirenes: desde a última leitura certa (até 7 dias atrás). Nunca levanta erro: a falha fica anotada para a tela avisar."""
    from django.utils import timezone

    from core.sirenes import anotar_leitura, situacao_do_log

    try:
        agora = timezone.localtime(timezone.now(), TZ_RJ)
        ultima = situacao_do_log()["em"]
        de = dt.datetime.fromisoformat(ultima) if ultima else agora
        de = max(min(de, agora) - dt.timedelta(hours=1), agora - dt.timedelta(days=7))
        novas = sincronizar(session, de.astimezone(TZ_RJ).date(), agora.date(), cancelas)
        anotar_leitura()
        return novas
    except Exception as exc:  # noqa: BLE001 - a leitura do estado das sirenes não pode cair por causa do log
        logger.warning("Falha ao ler o Log das Ações das sirenes: %s", type(exc).__name__)
        try:
            anotar_leitura(erro=type(exc).__name__)
        except Exception:  # noqa: BLE001
            logger.exception("Falha ao anotar a leitura do Log das Ações")
        return None


def importar_historico(de: dt.date, ate: dt.date) -> dict:
    """Histórico, um dia por consulta. Repetível: o que já entrou não repete."""
    from django.conf import settings

    from .cemaden_rj_sirenes import ESTACOES_URL, _login

    session = _login(getattr(settings, "CEMADEN_RJ_SIRENES_USERNAME", ""), getattr(settings, "CEMADEN_RJ_SIRENES_PASSWORD", ""))
    resposta = session.get(ESTACOES_URL, timeout=30)  # a mesma leitura do sync, para saber quais nomes são cancelas
    resposta.raise_for_status()
    cancelas = chaves_de_cancela(resposta.json())
    novas = {}
    for n in range((ate - de).days + 1):
        dia = de + dt.timedelta(days=n)
        novas[dia.isoformat()] = sincronizar(session, dia, dia, cancelas)
    return {"novos": sum(novas.values()), "por_dia": novas}
