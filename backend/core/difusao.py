"""Difusão das imagens do painel pelo Telegram: que tipo de mensagem vai para quais grupos, com ou sem revisão da direção.

Regras definidas pelo usuário em 29/12/2026: avisos, tendência, briefing e acumulados passam antes por um grupo de revisão e só saem para os demais depois de
marcados como aprovados; o resto vai direto. Os grupos de cada tipo são escolhidos na tela (Produção → Telegram). Documentação: docs/envio-telegram.md."""

from __future__ import annotations

import datetime as dt
import hashlib
from typing import NamedTuple

from django.conf import settings
from django.utils import timezone

from core import telegram
from core.models import DestinoTelegram, DifusaoTelegram, RotaTelegram

REVISAO, DIVULGACAO = "revisao", "divulgacao"
ETAPAS = (REVISAO, DIVULGACAO)
INTERVALO = dt.timedelta(minutes=1)  # segura o clique repetido com a mesma imagem


class Tipo(NamedTuple):
    rotulo: str
    area: str  # quem envia: área de api/permissoes.py
    revisao: bool = False
    maximo: int = telegram.MAX_FOTOS  # imagens por envio; acima de 10, saem em mais de um álbum


TIPOS: dict[str, Tipo] = {
    "informativo": Tipo("Informativo", "meteorologia"),
    "previsao": Tipo("Previsão do tempo", "meteorologia"),
    "radar": Tipo("Radar e satélite", "nivel"),
    "chuva": Tipo("Chuva", "nivel"),
    "vento": Tipo("Vento", "nivel"),
    "sirenes": Tipo("Sirenes", "nivel"),
    "rios": Tipo("Rios e nowcasting hidrológico", "nivel"),
    "nivel": Tipo("Nível de Monitoramento", "nivel"),
    "recomendacao": Tipo("Recomendação de mobilização", "nivel"),
    "risco": Tipo("Mapas de risco", "nivel"),
    "graficos": Tipo("Gráficos das estações", "nivel"),
    "aviso": Tipo("Aviso meteorológico", "meteorologia", True),
    "tendencia": Tipo("Tendência", "meteorologia", True),
    "briefing": Tipo("Briefing", "meteorologia", True, 20),
    "acumulados": Tipo("Maiores acumulados", "meteorologia", True),
    # 30/12/2026: só texto, montado pelo robô (core/alertas_ressaca.py); sempre passa pela revisão antes de ir aos demais grupos.
    "ressaca": Tipo("Alerta de ressaca", "nivel", True, 0),
}


def ligado() -> bool:
    return bool(settings.AVISOS_TELEGRAM_BOT_TOKEN)


def primeira_etapa(tipo: str) -> str:
    return REVISAO if TIPOS[tipo].revisao else DIVULGACAO


def destinos(tipo: str, etapa: str, ids: list[int] | None = None) -> list[DestinoTelegram]:
    """Destinos ativos do tipo na etapa; `ids` restringe aos que a pessoa deixou marcados (nunca acrescenta)."""
    q = DestinoTelegram.objects.filter(ativo=True, rotas__tipo=tipo, rotas__etapa=etapa).order_by("id")
    return list(q if ids is None else q.filter(id__in=ids))


def criar(tipo: str, titulo: str, legenda: str, fotos: list[bytes], usuario: str, alvos: list[DestinoTelegram], como_arquivo: bool = False) -> DifusaoTelegram:
    """Envia pela primeira vez (revisão ou direto). Se nenhum destino receber tudo, nada fica registrado e sai `FalhaTelegram`."""
    d = DifusaoTelegram(
        tipo=tipo, titulo=titulo[:200], legenda=legenda, criado_por=usuario, resumo=resumo(fotos),
        estado=DifusaoTelegram.Estado.REVISAO if TIPOS[tipo].revisao else DifusaoTelegram.Estado.DIVULGADO,
    )
    entregar(d, primeira_etapa(tipo), alvos, usuario, fotos, como_arquivo)
    if not any(e["ok"] for e in d.entregas):
        raise telegram.FalhaTelegram(" ".join(f"{e['nome']}: {e['erro']}" for e in d.entregas))
    d.save()
    return d


def resumo(fotos: list[bytes]) -> str:
    h = hashlib.sha256()
    for f in fotos:
        h.update(hashlib.sha256(f).digest())
    return h.hexdigest()


def repetida(tipo: str, fotos: list[bytes]) -> bool:
    return DifusaoTelegram.objects.filter(tipo=tipo, resumo=resumo(fotos), criado_em__gt=timezone.now() - INTERVALO).exists()


def entregar(d: DifusaoTelegram, etapa: str, alvos: list[DestinoTelegram], usuario: str, fotos: list[bytes] | None = None, como_arquivo: bool = False) -> None:
    """Manda a cada destino e anota o resultado em `entregas` (uma linha por destino e etapa). A falha de um não impede os outros. Não grava no banco.
    Com mais de 10 imagens saem dois álbuns; se o segundo falha, `enviadas` guarda onde parou e a repetição segue dali."""
    legenda = f"🔎 PARA REVISÃO\n\n{d.legenda or d.titulo}" if etapa == REVISAO else d.legenda
    imagens = list(d.imagens or fotos or [])
    if not imagens:  # mensagem só de texto (alerta de ressaca)
        _entregar_texto(d, etapa, alvos, usuario, legenda or d.titulo)
        return
    partes = lotes(len(imagens))
    texto_no_fim = telegram.tamanho(legenda) > telegram.LIMITE_LEGENDA
    for alvo in alvos:
        antes = next((e for e in d.entregas if (e["destino"], e["etapa"]) == (alvo.id, etapa) and not e["ok"]), {})
        enviadas, erro, ok = antes.get("enviadas", 0), "", True
        try:
            for ini, fim in partes:
                if ini < enviadas:
                    continue
                com_texto = fim == len(imagens) if texto_no_fim else ini == 0
                ids, aviso = _enviar(alvo, imagens[ini:fim], legenda if com_texto else "", como_arquivo)
                imagens[ini:fim] = ids if len(ids) == fim - ini else imagens[ini:fim]
                enviadas, erro = fim, erro or aviso
        except telegram.FalhaTelegram as exc:
            erro, ok = str(exc), False
            if enviadas:
                erro = f"Chegaram as imagens 1 a {enviadas} de {len(imagens)}. " + erro.replace(" Nada foi enviado.", "")
        d.entregas = [e for e in d.entregas if (e["destino"], e["etapa"]) != (alvo.id, etapa)] + [
            {"destino": alvo.id, "nome": alvo.nome, "etapa": etapa, "ok": ok, "erro": erro, "em": timezone.now().isoformat(), "por": usuario, "enviadas": enviadas}
        ]
    if all(isinstance(i, str) for i in imagens):
        d.imagens = imagens


def _entregar_texto(d: DifusaoTelegram, etapa: str, alvos: list[DestinoTelegram], usuario: str, texto: str) -> None:
    for alvo in alvos:
        erro, ok = "", True
        try:
            _enviar_texto(alvo, texto)
        except telegram.FalhaTelegram as exc:
            erro, ok = str(exc), False
        d.entregas = [e for e in d.entregas if (e["destino"], e["etapa"]) != (alvo.id, etapa)] + [
            {"destino": alvo.id, "nome": alvo.nome, "etapa": etapa, "ok": ok, "erro": erro, "em": timezone.now().isoformat(), "por": usuario, "enviadas": 0}
        ]


def _enviar_texto(alvo: DestinoTelegram, texto: str) -> None:
    try:
        telegram.enviar_texto(alvo.chat_id, texto[: telegram.LIMITE_CARACTERES])
    except telegram.FalhaTelegram as exc:
        if not exc.novo_chat or DestinoTelegram.objects.filter(chat_id=exc.novo_chat).exists():
            raise
        alvo.chat_id = exc.novo_chat
        alvo.save(update_fields=["chat_id"])
        telegram.enviar_texto(alvo.chat_id, texto[: telegram.LIMITE_CARACTERES])


def lotes(n: int) -> list[tuple[int, int]]:
    """Divide n imagens em álbuns de tamanho parecido, de até 10: 16 → 8 + 8 (nunca sobra uma sozinha)."""
    k = -(-n // telegram.MAX_FOTOS)
    tam = -(-n // k)
    return [(i, min(i + tam, n)) for i in range(0, n, tam)]


def _enviar(alvo: DestinoTelegram, fotos: list, legenda: str, como_arquivo: bool = False) -> tuple[list[str], str]:
    try:
        return telegram.enviar_fotos(alvo.chat_id, fotos, legenda, como_arquivo)
    except telegram.FalhaTelegram as exc:
        # o grupo virou supergrupo: o Telegram informa o número novo e nada foi publicado no antigo
        if not exc.novo_chat or DestinoTelegram.objects.filter(chat_id=exc.novo_chat).exists():
            raise
        alvo.chat_id = exc.novo_chat
        alvo.save(update_fields=["chat_id"])
        return telegram.enviar_fotos(alvo.chat_id, fotos, legenda, como_arquivo)


def conferir(alvo: DestinoTelegram) -> tuple[bool, str]:
    """Diz se o robô consegue publicar no destino, sem mandar mensagem nenhuma."""
    chat = telegram.consultar("getChat", chat_id=alvo.chat_id) or {}
    eu = telegram.consultar("getChatMember", chat_id=alvo.chat_id, user_id=int(settings.AVISOS_TELEGRAM_BOT_TOKEN.split(":")[0])) or {}
    situacao = eu.get("status")
    if situacao in ("left", "kicked"):
        return False, "O robô não está neste grupo."
    if chat.get("type") == "channel":
        if situacao == "administrator" and eu.get("can_post_messages"):
            return True, "O robô pode publicar no canal."
        return False, "No canal, o robô precisa ser administrador com a permissão de publicar mensagens."
    regras = eu if situacao == "restricted" else (chat.get("permissions") or {})
    if situacao == "administrator" or (regras.get("can_send_messages") and regras.get("can_send_photos", True)):
        return True, "O robô pode escrever e mandar fotos no grupo."
    return False, "O grupo não deixa os membros mandarem mensagens ou fotos. Torne o robô administrador."


def encontrar() -> list[dict]:
    """Grupos e canais que falaram com o robô (ou o receberam) nas últimas 24 h e ainda não estão cadastrados. O Telegram não tem lista de grupos do robô."""
    achados: dict[str, dict] = {}
    for u in telegram.consultar("getUpdates", limit=100) or []:
        for campo in ("message", "edited_message", "channel_post", "edited_channel_post", "my_chat_member"):
            chat = (u.get(campo) or {}).get("chat") or {}
            if chat.get("type") in ("group", "supergroup", "channel"):
                cid = str(chat["id"])
                achados[cid] = {"chat_id": cid, "nome": chat.get("title", ""), "canal": chat["type"] == "channel"}
        novo = (u.get("message") or {}).get("migrate_to_chat_id")
        if novo:
            achados.pop(str(u["message"]["chat"]["id"]), None)
    ja = set(DestinoTelegram.objects.values_list("chat_id", flat=True))
    return [a for a in achados.values() if a["chat_id"] not in ja]


def rotas() -> list[dict]:
    return list(RotaTelegram.objects.values("tipo", "etapa", "destino"))
