"""Robô da previsão do tempo: percebe quando a previsão de AMANHÃ não foi concluída no prazo, explica por quê e avisa por e-mail.

Regra: a previsão está concluída com as 11 REDECs e o texto geral do estado (a mesma da faixa do painel). O prazo é 16 h, hora em que a faixa
aparece. Roda de carona no cron (`verificar`, idempotente):
  · 16h30: primeiro aviso, com o motivo; · 18h: segundo aviso, se ainda faltar; · na conclusão: mensagem de encerramento, se houve aviso.
O motivo sai do que o painel registra: adiamentos ("Lembrar em 30 min"), presença no dia e o que já foi lançado. O robô não altera a previsão."""

from __future__ import annotations

import datetime as dt
import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMessage
from django.utils import timezone

from core.models import (
    ConfiguracaoPontualidade, ItemPlantao, PresencaPainel, Previsao, PrevisaoAdiamento, PrevisaoDia, PrevisaoPontualidade,
)

logger = logging.getLogger(__name__)

PRAZO = dt.time(16, 0)  # manter igual a HORA_AVISO em frontend/src/components/PrevisaoAmanhaBanner.tsx
AVISO = dt.time(16, 30)
REFORCO = dt.time(18, 0)
ADIAR_MIN = 30  # manter igual a ADIAR_MS no mesmo arquivo
INTERVALO_PRESENCA = dt.timedelta(minutes=4)  # não grava a cada consulta do painel

Situacao, Motivo = PrevisaoPontualidade.Situacao, PrevisaoPontualidade.Motivo


def _nome(usuario) -> str:
    return (usuario.get_full_name() or usuario.get_username()).strip()


def _hora(valor: dt.datetime) -> str:
    return timezone.localtime(valor).strftime("%Hh%M")


def _no_dia(dia: dt.date, hora: dt.time) -> dt.datetime:
    return timezone.make_aware(dt.datetime.combine(dia, hora))


# ------------------------------------------------------------------ o que o painel registra

def registrar_presenca(usuario, agora: dt.datetime | None = None) -> None:
    """Anota que o usuário está no painel. Nunca atrapalha quem chamou (login e consultas do painel)."""
    agora = agora or timezone.now()
    try:
        p, criada = PresencaPainel.objects.get_or_create(
            usuario_id=usuario.pk, data=timezone.localtime(agora).date(), defaults={"primeiro_em": agora, "ultimo_em": agora}
        )
        if not criada and agora - p.ultimo_em >= INTERVALO_PRESENCA:
            PresencaPainel.objects.filter(pk=p.pk).update(ultimo_em=agora)
    except Exception:  # noqa: BLE001 - registro auxiliar
        logger.exception("Falha ao registrar a presença no painel")


def registrar_adiamento(usuario, data_previsao: dt.date, agora: dt.datetime | None = None) -> PrevisaoAdiamento:
    agora = agora or timezone.now()
    return PrevisaoAdiamento.objects.create(
        data_previsao=data_previsao, usuario=usuario, nome=_nome(usuario)[:150], criado_em=agora, ate=agora + dt.timedelta(minutes=ADIAR_MIN)
    )


# ------------------------------------------------------------------ análise

def situacao_do_dia(data: dt.date) -> dict:
    """O que falta na previsão de `data` e, se está completa, quando o último item foi criado."""
    linhas = dict(Previsao.objects.filter(data=data).values_list("regiao", "criado_em"))
    texto = PrevisaoDia.objects.filter(data=data).first()
    tem_texto = bool(texto and texto.texto_geral.strip())
    faltam = [r for r in Previsao.REGIOES if r not in linhas]
    completa = tem_texto and not faltam
    return {
        "faltam": faltam, "texto": tem_texto, "completa": completa, "comecou": bool(linhas) or tem_texto,
        "concluida_em": max([*linhas.values(), texto.criado_em]) if completa else None,
    }


def _equipe(config: ConfiguracaoPontualidade) -> list:
    escolhidos = list(config.equipe.filter(is_active=True).order_by("username"))
    return escolhidos or list(get_user_model().objects.filter(is_active=True, is_superuser=False).order_by("username"))


def analisar(data_previsao: dt.date, sit: dict, config: ConfiguracaoPontualidade) -> tuple[str, str]:
    """(motivo, explicação em texto) do atraso da previsão de `data_previsao`, que devia ter saído na véspera."""
    dia = data_previsao - dt.timedelta(days=1)
    prazo = _no_dia(dia, PRAZO)
    equipe = _equipe(config)
    presencas = {p.usuario_id: p for p in PresencaPainel.objects.filter(data=dia, usuario__in=equipe)}
    adiamentos = list(PrevisaoAdiamento.objects.filter(data_previsao=data_previsao).order_by("criado_em"))
    depois_do_prazo = [u for u in equipe if u.pk in presencas and presencas[u.pk].ultimo_em >= prazo]

    if adiamentos:
        motivo = Motivo.ADIOU
        frase = "O lembrete foi adiado no painel: " + "; ".join(f"{a.nome}, às {_hora(a.criado_em)}" for a in adiamentos) + "."
    elif sit["comecou"] and not sit["completa"]:
        motivo, frase = Motivo.INCOMPLETA, "A previsão foi começada, mas não terminada, e ninguém adiou o lembrete."
    elif depois_do_prazo:
        motivo = Motivo.PAINEL_ABERTO
        frase = "Ninguém adiou o lembrete, mas havia gente da equipe com o painel aberto depois das 16h: " + ", ".join(_nome(u) for u in depois_do_prazo) + "."
    elif presencas:
        motivo, frase = Motivo.SAIU_ANTES, "Ninguém adiou o lembrete. A equipe entrou no painel no dia, mas não depois das 16h, quando o lembrete aparece."
    else:
        motivo, frase = Motivo.NAO_ENTROU, "Ninguém da equipe entrou no painel no dia e ninguém adiou o lembrete."

    linhas = [frase, "", "Acessos da equipe no dia:"]
    for u in equipe:
        p = presencas.get(u.pk)
        linhas.append(f"- {_nome(u)}: " + (f"primeiro às {_hora(p.primeiro_em)}, último às {_hora(p.ultimo_em)}" if p else "não entrou"))
    marca = ItemPlantao.objects.filter(data=dia, codigo="previsao_enviar").first()
    linhas += ["", "Checklist, item \"Revisar e enviar a previsão\": " + (f"marcado por {marca.feito_por} às {_hora(marca.feito_em)}." if marca else "não marcado.")]
    return motivo, "\n".join(linhas)


def _o_que_falta(sit: dict) -> str:
    partes = []
    if len(sit["faltam"]) == len(Previsao.REGIOES):
        partes.append("as 11 REDECs")
    elif sit["faltam"]:
        partes.append("REDECs " + ", ".join(sit["faltam"]))
    if not sit["texto"]:
        partes.append("o texto geral do estado")
    return " e ".join(partes)


# ------------------------------------------------------------------ envio

def _enviar(config: ConfiguracaoPontualidade, assunto: str, texto: str) -> bool:
    para = [l.strip() for l in config.destinatarios.splitlines() if l.strip()]
    if not para:
        return False
    if settings.EMAIL_BACKEND.endswith("smtp.EmailBackend") and not settings.EMAIL_HOST_PASSWORD:
        logger.warning("Aviso da previsão não enviado: e-mail não configurado no servidor.")
        return False
    try:
        EmailMessage(subject=assunto, body=texto, from_email=settings.DEFAULT_FROM_EMAIL, to=para).send(fail_silently=False)
        return True
    except Exception:  # noqa: BLE001 - tenta de novo na próxima passada do cron
        logger.exception("Falha ao enviar o aviso da previsão")
        return False


def _enviar_uma_vez(p: PrevisaoPontualidade, campo: str, agora: dt.datetime, config: ConfiguracaoPontualidade, assunto: str, texto: str) -> bool:
    """Reserva o envio no banco antes de mandar: duas passadas do cron ao mesmo tempo não mandam em dobro. Se falhar, libera para a próxima."""
    qs = PrevisaoPontualidade.objects.filter(pk=p.pk)
    if not qs.filter(**{f"{campo}__isnull": True}).update(**{campo: agora}):
        return False
    enviado = _enviar(config, assunto, texto)
    if enviado:
        setattr(p, campo, agora)
    else:
        qs.update(**{campo: None})
    return enviado


# ------------------------------------------------------------------ rotina do cron

def _concluir(p: PrevisaoPontualidade, sit: dict, agora: dt.datetime, config: ConfiguracaoPontualidade) -> str:
    concluida = sit["concluida_em"]
    if p.aviso_em and concluida < p.aviso_em:  # ex.: o texto foi salvo vazio antes e preenchido só agora
        concluida = agora
    p.concluida_em = concluida
    p.situacao = Situacao.ATRASADA if concluida > p.prazo else Situacao.NO_PRAZO
    if p.situacao == Situacao.ATRASADA and not p.motivo:
        p.motivo, p.detalhe = analisar(p.data_previsao, sit, config)
    p.save(update_fields=["concluida_em", "situacao", "motivo", "detalhe"])
    return p.situacao


def _encerrar(p: PrevisaoPontualidade, agora: dt.datetime, config: ConfiguracaoPontualidade) -> bool:
    minutos = int((p.concluida_em - p.prazo).total_seconds() // 60)
    atraso = f"{minutos // 60} h {minutos % 60:02d} min" if minutos >= 60 else f"{minutos} min"
    dia = p.data_previsao.strftime("%d/%m")
    texto = f"A previsão de {dia} foi concluída no painel às {_hora(p.concluida_em)}, com {atraso} de atraso.\n\nMotivo registrado: {p.get_motivo_display()}."
    return _enviar_uma_vez(p, "encerramento_em", agora, config, f"Previsão de {dia} concluída, com {atraso} de atraso", texto)


def verificar(agora: dt.datetime | None = None) -> str | None:
    """Uma passada do robô. Devolve um resumo do que fez, ou None se não havia nada a fazer."""
    agora = agora or timezone.now()
    config = ConfiguracaoPontualidade.obter()
    if not config.ativo:
        return None
    local = timezone.localtime(agora)
    hoje, amanha = local.date(), local.date() + dt.timedelta(days=1)
    feitos: list[str] = []

    # Atrasos que viraram a noite: concluídos depois, ou o dia previsto já passou.
    for p in PrevisaoPontualidade.objects.filter(situacao=Situacao.PENDENTE, data_previsao__lte=hoje):
        sit = situacao_do_dia(p.data_previsao)
        if sit["completa"]:
            feitos.append(f"{p.data_previsao}: {_concluir(p, sit, agora, config)}")
        elif p.data_previsao < hoje:
            p.situacao = Situacao.NAO_FEITA
            p.save(update_fields=["situacao"])
            feitos.append(f"{p.data_previsao}: {p.situacao}")

    if local.time() >= PRAZO:
        p, _ = PrevisaoPontualidade.objects.get_or_create(data_previsao=amanha, defaults={"prazo": _no_dia(hoje, PRAZO)})
        if p.situacao == Situacao.PENDENTE:
            sit = situacao_do_dia(amanha)
            if sit["completa"]:
                feitos.append(f"{amanha}: {_concluir(p, sit, agora, config)}")
            elif local.time() >= AVISO:
                p.motivo, p.detalhe = analisar(amanha, sit, config)
                p.save(update_fields=["motivo", "detalhe"])
                campo = None
                if local.time() >= REFORCO and not p.reforco_em:
                    campo = "reforco_em"
                elif local.time() < REFORCO and not p.aviso_em:
                    campo = "aviso_em"
                if campo:
                    dia = amanha.strftime("%d/%m")
                    titulo = f"Previsão de {dia} atrasada" + (" (segundo aviso)" if p.aviso_em else "")
                    texto = f"Até as {_hora(agora)}, a previsão de {dia} não foi concluída no painel. O prazo era 16h.\n\nFalta: {_o_que_falta(sit)}.\n\nMotivo: {p.detalhe}"
                    if _enviar_uma_vez(p, campo, agora, config, titulo, texto):
                        feitos.append(f"{amanha}: {campo}")

    # Encerramento (refeito na próxima passada se o e-mail falhar), só para quem recebeu um aviso.
    recentes = PrevisaoPontualidade.objects.filter(situacao=Situacao.ATRASADA, encerramento_em__isnull=True, data_previsao__gte=hoje)
    for p in recentes:
        if (p.aviso_em or p.reforco_em) and _encerrar(p, agora, config):
            feitos.append(f"{p.data_previsao}: encerramento")
    return "; ".join(feitos) or None
