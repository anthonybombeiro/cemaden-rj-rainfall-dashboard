"""Robô do fechamento do plantão: às 07h30, confere o turno da meteorologia que terminou às 07 h (07 h → 07 h) e manda UM aviso se o livro de
ocorrências (L.O.) não foi enviado pelo painel ou se o checklist ficou incompleto ou atrasado. Se o L.O. sair depois, avisa que saiu. Se estiver
tudo certo, manda uma confirmação curta: assim, um dia sem nenhuma mensagem quer dizer que o robô parou.

Um aviso só por turno, de propósito: o checklist tem mais de 20 itens e um e-mail por item viraria ruído. Itens condicionais (só se a situação
ocorrer) não contam. Roda de carona no cron (`verificar`, idempotente)."""

from __future__ import annotations

import datetime as dt

from django.utils import timezone

from core import plantao
from core.avisos_robo import enviar_uma_vez
from core.models import ConfiguracaoPontualidade, FechamentoPlantao, ItemPlantao, OcorrenciaPlantao

CONFERENCIA = dt.time(7, 30)  # 30 min depois da troca de plantão
TOLERANCIA = dt.timedelta(minutes=30)  # marcar um pouco depois de fazer é normal
DIAS_ENCERRAMENTO = 3  # até quando espera um L.O. atrasado


def _hora(valor: dt.datetime) -> str:
    return timezone.localtime(valor).strftime("%Hh%M")


def _checklist(data: dt.date) -> tuple[list[str], list[str]]:
    """(itens não marcados, itens marcados com mais de 30 min de atraso) do turno, em texto."""
    marcas = {m.codigo: m for m in ItemPlantao.objects.filter(data=data)}
    faltam, tarde = [], []
    for i in plantao.itens_do_turno(data):
        if i["condicional"]:
            continue
        m = marcas.get(i["codigo"])
        rotulo = f"{i['titulo']} ({i['hora'].replace(':', 'h')})" if i["hora"] else i["titulo"]
        if not m:
            faltam.append(rotulo)
        elif i["prazo"] and m.feito_em - i["prazo"] > TOLERANCIA:
            tarde.append(f"{rotulo}: {m.feito_por}, em {timezone.localtime(m.feito_em).strftime('%d/%m às %Hh%M')}")
    return faltam, tarde


def _texto(data: dt.date, livro: OcorrenciaPlantao | None, faltam: list[str], tarde: list[str]) -> str:
    fim = data + dt.timedelta(days=1)
    linhas = [f"Plantão de {data:%d/%m} às 07h até {fim:%d/%m} às 07h.", ""]
    if livro and livro.enviado_em:
        linhas.append(f"Livro de ocorrências: enviado por {livro.enviado_por} às {_hora(livro.enviado_em)}.")
    elif livro:
        quem = livro.atualizado_por or livro.criado_por
        linhas.append(f"Livro de ocorrências: NÃO enviado pelo painel. Foi salvo por {quem} em {timezone.localtime(livro.atualizado_em):%d/%m às %Hh%M}, mas não enviado.")
    else:
        linhas.append("Livro de ocorrências: NÃO enviado pelo painel. Ninguém começou a preencher.")
    if faltam:
        linhas += ["", f"Checklist, itens não marcados ({len(faltam)}):", *(f"- {x}" for x in faltam)]
    if tarde:
        linhas += ["", f"Checklist, itens marcados com mais de 30 minutos de atraso ({len(tarde)}):", *(f"- {x}" for x in tarde)]
    if not faltam and not tarde:
        linhas += ["", "Checklist: completo e no horário."]
    linhas += ["", "O robô só vê o que foi registrado no painel: um livro enviado por fora ou um item feito e não marcado aparecem aqui como pendentes."]
    return "\n".join(linhas)


def _resumo(f: FechamentoPlantao) -> str:
    """Versão para o grupo do Telegram, sem nomes."""
    partes = []
    if not f.livro_enviado_em:
        partes.append("O livro de ocorrências não foi enviado pelo painel.")
    if f.nao_marcados:
        partes.append("\n".join(["Itens do checklist sem marcar:", *(f"- {x}" for x in f.nao_marcados)]))
    if f.marcados_tarde:
        partes.append(f"Itens marcados com mais de 30 minutos de atraso: {len(f.marcados_tarde)}.")
    return "\n\n".join(partes)


def verificar(agora: dt.datetime | None = None) -> str | None:
    """Uma passada do robô. Devolve um resumo do que fez, ou None se não havia nada a fazer."""
    agora = agora or timezone.now()
    config = ConfiguracaoPontualidade.obter()
    if not (config.ativo and config.avisar_plantao):
        return None
    local = timezone.localtime(agora)
    feitos: list[str] = []

    if local.time() >= CONFERENCIA:
        data = local.date() - dt.timedelta(days=1)
        f = FechamentoPlantao.objects.filter(data=data).first()
        if f is None:  # a conferência é uma fotografia das 07h30: não muda se alguém marcar itens depois
            livro = OcorrenciaPlantao.objects.filter(data=data).first()
            faltam, tarde = _checklist(data)
            f, _ = FechamentoPlantao.objects.get_or_create(
                data=data,
                defaults={
                    "conferido_em": agora, "livro_enviado_em": livro.enviado_em if livro else None, "nao_marcados": faltam, "marcados_tarde": tarde,
                    "detalhe": _texto(data, livro, faltam, tarde),
                },
            )
            feitos.append(f"{data}: conferido")
        problemas = (["livro de ocorrências não enviado"] if not f.livro_enviado_em else []) + (
            [f"{len(f.nao_marcados)} {'item' if len(f.nao_marcados) == 1 else 'itens'} do checklist sem marcar"] if f.nao_marcados else []
        ) + ([f"{len(f.marcados_tarde)} com atraso"] if f.marcados_tarde else [])
        if problemas and not f.aviso_em and enviar_uma_vez(f, "aviso_em", agora, config, f"Plantão de {data:%d/%m}: " + ", ".join(problemas), f.detalhe, _resumo(f)):
            feitos.append(f"{data}: aviso")
        # `<= conferido_em`: um L.O. enviado depois da conferência não vira "tudo certo".
        if not problemas and not f.aviso_em and f.livro_enviado_em <= f.conferido_em:
            texto = f"No plantão de {data:%d/%m}, o livro de ocorrências foi enviado pelo painel e o checklist foi marcado por completo, no horário."
            if enviar_uma_vez(f, "aviso_em", agora, config, f"Plantão de {data:%d/%m}: tudo certo", texto, texto):
                feitos.append(f"{data}: tudo certo")

    # L.O. que saiu depois da conferência.
    desde = local.date() - dt.timedelta(days=DIAS_ENCERRAMENTO)
    for f in FechamentoPlantao.objects.filter(encerramento_em__isnull=True, data__gte=desde):
        if not f.livro_enviado_em:
            livro = OcorrenciaPlantao.objects.filter(data=f.data, enviado_em__isnull=False).first()
            if not livro:
                continue
            f.livro_enviado_em = livro.enviado_em
            f.save(update_fields=["livro_enviado_em"])
        # Só encerra o que foi avisado como não enviado.
        if f.aviso_em and f.livro_enviado_em > f.conferido_em:
            quando = timezone.localtime(f.livro_enviado_em)
            texto = f"O livro de ocorrências do plantão de {f.data:%d/%m} foi enviado pelo painel em {quando:%d/%m às %Hh%M}."
            if enviar_uma_vez(f, "encerramento_em", agora, config, f"Livro de ocorrências de {f.data:%d/%m} enviado", texto, texto):
                feitos.append(f"{f.data}: encerramento")
    return "; ".join(feitos) or None
