"""Robô da previsão do tempo: percebe quando a previsão de AMANHÃ não foi concluída no prazo, explica por quê e avisa por e-mail.

Regra: a previsão está concluída com as 11 REDECs e o texto geral do estado (a mesma da faixa do painel). O prazo é 16 h, hora em que a faixa
aparece. Roda de carona no cron (`verificar`, idempotente):
  · 16h30: primeiro aviso, com o motivo; · 18h: segundo aviso, se ainda faltar; · na conclusão: mensagem de encerramento, com o atraso.
Se ela saiu no prazo, manda uma confirmação logo depois das 16h: assim, um dia sem nenhuma mensagem quer dizer que o robô parou.
O motivo sai do que o painel registra: adiamentos ("Lembrar em 30 min"), presença no dia e o que já foi lançado. O robô não altera a previsão."""

from __future__ import annotations

import datetime as dt
import logging

from django.contrib.auth import get_user_model
from django.utils import timezone

from core.avisos_robo import enviar_uma_vez
from core.models import (
    ConfiguracaoPontualidade, ItemPlantao, PerfilUsuario, PresencaPainel, Previsao, PrevisaoAdiamento, PrevisaoDia, PrevisaoPontualidade,
)

logger = logging.getLogger(__name__)

PRAZO = dt.time(16, 0)  # manter igual a HORA_AVISO em frontend/src/components/PrevisaoAmanhaBanner.tsx
AVISO = dt.time(16, 30)
REFORCO = dt.time(18, 0)
ADIAR_MIN = 30  # manter igual a ADIAR_MS no mesmo arquivo
TIPOS_RESPONSAVEIS = (PerfilUsuario.Tipo.METEOROLOGISTA, PerfilUsuario.Tipo.TECNICO)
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


def _equipe() -> list:
    """Quem responde pela previsão, pelo tipo de acesso (Produção → Usuários): meteorologistas e técnicos em meteorologia ativos."""
    return list(
        get_user_model().objects.filter(is_active=True, is_superuser=False, perfil__tipo__in=TIPOS_RESPONSAVEIS).select_related("perfil").order_by("username")
    )


def analisar(data_previsao: dt.date, sit: dict) -> tuple[str, str]:
    """(motivo, explicação em texto) do atraso da previsão de `data_previsao`, que devia ter saído na véspera."""
    dia = data_previsao - dt.timedelta(days=1)
    prazo = _no_dia(dia, PRAZO)
    equipe = _equipe()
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
        linhas.append(f"- {_nome(u)} ({u.perfil.get_tipo_display()}): " + (f"primeiro às {_hora(p.primeiro_em)}, último às {_hora(p.ultimo_em)}" if p else "não entrou"))
    if not equipe:
        linhas.append("- nenhuma conta ativa está classificada como meteorologista ou técnico em meteorologia (Produção → Usuários)")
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


# ------------------------------------------------------------------ rotina do cron

def _concluir(p: PrevisaoPontualidade, sit: dict, agora: dt.datetime) -> str:
    concluida = sit["concluida_em"]
    if p.aviso_em and concluida < p.aviso_em:  # ex.: o texto foi salvo vazio antes e preenchido só agora
        concluida = agora
    p.concluida_em = concluida
    p.situacao = Situacao.ATRASADA if concluida > p.prazo else Situacao.NO_PRAZO
    if p.situacao == Situacao.ATRASADA and not p.motivo:
        p.motivo, p.detalhe = analisar(p.data_previsao, sit)
    p.save(update_fields=["concluida_em", "situacao", "motivo", "detalhe"])
    return p.situacao


def _encerrar(p: PrevisaoPontualidade, agora: dt.datetime, config: ConfiguracaoPontualidade) -> bool:
    minutos = int((p.concluida_em - p.prazo).total_seconds() // 60)
    atraso = f"{minutos // 60} h {minutos % 60:02d} min" if minutos >= 60 else f"{minutos} min"
    dia = p.data_previsao.strftime("%d/%m")
    texto = f"A previsão de {dia} foi concluída no painel às {_hora(p.concluida_em)}.\n\nMotivo registrado: {p.get_motivo_display()}."
    return enviar_uma_vez(p, "encerramento_em", agora, config, f"Previsão de {dia} concluída, com {atraso} de atraso", texto, texto)


def _confirmar(p: PrevisaoPontualidade, agora: dt.datetime, config: ConfiguracaoPontualidade) -> bool:
    """Mensagem curta de que a previsão saiu no prazo. Usa o mesmo campo do encerramento: é a última mensagem do dia."""
    dia, quando = p.data_previsao.strftime("%d/%m"), timezone.localtime(p.concluida_em)
    na_vespera = quando.date() == p.data_previsao - dt.timedelta(days=1)
    texto = f"A previsão de {dia} foi concluída no painel {'às ' + _hora(quando) if na_vespera else quando.strftime('em %d/%m às %Hh%M')}. O prazo era 16h."
    return enviar_uma_vez(p, "encerramento_em", agora, config, f"Previsão de {dia} concluída no prazo", texto, texto)


def verificar(agora: dt.datetime | None = None) -> str | None:
    """Uma passada do robô. Devolve um resumo do que fez, ou None se não havia nada a fazer."""
    agora = agora or timezone.now()
    config = ConfiguracaoPontualidade.obter()
    if not (config.ativo and config.avisar_previsao):
        return None
    local = timezone.localtime(agora)
    hoje, amanha = local.date(), local.date() + dt.timedelta(days=1)
    feitos: list[str] = []

    # Atrasos que viraram a noite: concluídos depois, ou o dia previsto já passou.
    for p in PrevisaoPontualidade.objects.filter(situacao=Situacao.PENDENTE, data_previsao__lte=hoje):
        sit = situacao_do_dia(p.data_previsao)
        if sit["completa"]:
            feitos.append(f"{p.data_previsao}: {_concluir(p, sit, agora)}")
        elif p.data_previsao < hoje:
            p.situacao = Situacao.NAO_FEITA
            p.save(update_fields=["situacao"])
            feitos.append(f"{p.data_previsao}: {p.situacao}")

    if local.time() >= PRAZO:
        p, _ = PrevisaoPontualidade.objects.get_or_create(data_previsao=amanha, defaults={"prazo": _no_dia(hoje, PRAZO)})
        if p.situacao == Situacao.PENDENTE:
            sit = situacao_do_dia(amanha)
            if sit["completa"]:
                feitos.append(f"{amanha}: {_concluir(p, sit, agora)}")
            elif local.time() >= AVISO:
                campo = None
                if local.time() >= REFORCO and not p.reforco_em:
                    campo = "reforco_em"
                elif local.time() < REFORCO and not p.aviso_em:
                    campo = "aviso_em"
                motivo, detalhe = analisar(amanha, sit)
                # Entre um aviso e outro vale o motivo já avisado: quem começa a preencher depois do aviso não muda por que ela atrasou.
                if campo or motivo == Motivo.ADIOU:
                    p.motivo, p.detalhe = motivo, detalhe
                    p.save(update_fields=["motivo", "detalhe"])
                if campo:
                    dia = amanha.strftime("%d/%m")
                    titulo = f"Previsão de {dia} atrasada" + (" (segundo aviso)" if p.aviso_em else "")
                    inicio = f"Até as {_hora(agora)}, a previsão de {dia} não foi concluída no painel. O prazo era 16h.\n\nFalta: {_o_que_falta(sit)}.\n\nMotivo: "
                    if enviar_uma_vez(p, campo, agora, config, titulo, inicio + p.detalhe, f"{inicio}{p.get_motivo_display()}."):
                        feitos.append(f"{amanha}: {campo}")

    # Última mensagem do dia (refeita na próxima passada se o envio falhar). Sem aviso antes, só vale na véspera: depois já não é novidade.
    recentes = PrevisaoPontualidade.objects.filter(
        situacao__in=(Situacao.ATRASADA, Situacao.NO_PRAZO), encerramento_em__isnull=True, data_previsao__gte=hoje
    )
    for p in recentes:
        if not (p.aviso_em or p.reforco_em) and p.data_previsao != amanha:
            continue
        if (_encerrar if p.situacao == Situacao.ATRASADA else _confirmar)(p, agora, config):
            feitos.append(f"{p.data_previsao}: encerramento")
    return "; ".join(feitos) or None
