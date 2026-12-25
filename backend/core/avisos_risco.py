"""Avisos e alertas de risco: regras da área própria de inserção (23/12/2026, EM TESTE).

Copia o funcionamento do painel antigo (GridLab), levantado em 23/12/2026 só por leitura. Ver docs/avisos-alertas-modelagem.md.

Hidrológico e geológico ("aviso" por REDEC):
  - abre com risco Baixo ou maior; cada mudança é uma atualização numerada (00, 01, 02…);
  - a atualização vale para a REDEC inteira ou só para os municípios marcados; os não marcados ficam como estavam;
  - "Muito baixo" vale sempre para a REDEC inteira e ENCERRA o aviso; depois disso só com aviso novo;
  - o horário do município só muda quando o risco dele muda.
  Regra conferida reproduzindo 8 avisos reais (263 atualizações, 82 municípios): risco e horário idênticos aos do painel antigo.
Severidade meteorológica e incêndio: um boletim com as 11 REDECs; o novo substitui o anterior.

Este módulo NÃO escreve em `RiskAlert`: enquanto estiver em teste, os mapas, o Nível de Monitoramento e as páginas públicas seguem com o painel antigo.
"""
from __future__ import annotations

from collections import defaultdict

from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Max
from django.utils import timezone

from core.models import AvisoRisco, AvisoRiscoAtualizacao, BoletimRisco, RiskAlert
from core.municipios import normalizar_para_canonico
from core.niveis_monitoramento import municipios_redec

MODO = "teste"
MARCA_TESTE = "*** TESTE - SEM VALIDADE OPERACIONAL ***"
FONTE = "CEMADEN-RJ - SEDEC"
RISCOS = [r.value for r in RiskAlert.Risco]
ORDEM = {r: i for i, r in enumerate(RISCOS)}
MUITO_BAIXO = RiskAlert.Risco.MUITO_BAIXO.value


# Quem lança o quê, por perfil. Administrador, técnico e operador ainda sem perfil lançam tudo durante o teste (regra final: a definir pelo usuário).
TIPOS = [*AvisoRisco.Tipo.values, *BoletimRisco.Tipo.values]


class RegraAviso(Exception):
    """Lançamento recusado; `erros` traz as mensagens para a tela e `status` o HTTP (409 = outra pessoa mudou antes)."""

    def __init__(self, *erros: str, status: int = 400):
        self.erros = list(erros)
        self.status = status
        super().__init__(" ".join(erros))


def _banco_ocupado() -> RegraAviso:
    """Trava ou deadlock do banco: a transação foi desfeita inteira, então basta repetir."""
    return RegraAviso("O banco de dados estava ocupado e nada foi gravado. Tente de novo.", status=503)


def municipios_por_redec() -> dict[str, list[str]]:
    """{REDEC: [municípios]} na ordem da numeração oficial (1 Capital … 11 Noroeste)."""
    grupos: dict[str, list[str]] = defaultdict(list)
    ordem = {}
    for nome, d in municipios_redec().items():
        grupos[d["regiao"]].append(nome)
        ordem[d["regiao"]] = d["redec"]
    return {r: sorted(grupos[r]) for r in sorted(grupos, key=ordem.get)}


# ---------------------------------------------------------------- validação

def _risco(valor) -> str:
    if valor not in ORDEM:
        raise RegraAviso("Escolha o nível de risco.")
    return valor


def _municipios(redec: str, nomes) -> list[str]:
    """Nomes canônicos dos municípios marcados; lista vazia = REDEC inteira (também quando todos foram marcados)."""
    if nomes in (None, ""):
        return []
    if not isinstance(nomes, list):
        raise RegraAviso("A lista de municípios é inválida.")
    da_redec = municipios_por_redec()[redec]
    escolhidos, invalidos = set(), []
    for nome in nomes:
        canon = normalizar_para_canonico(str(nome))
        if canon in da_redec:
            escolhidos.add(canon)
        else:
            invalidos.append(str(nome))
    if invalidos:
        raise RegraAviso(f"Fora da REDEC {redec}: {', '.join(invalidos)}.")
    return [] if len(escolhidos) == len(da_redec) else sorted(escolhidos)


# ---------------------------------------------------------------- hidrológico e geológico

def situacao_municipios(redec: str, atualizacoes) -> dict[str, dict]:
    """Aplica as atualizações em ordem → {município: {risco, desde}}. `atualizacoes` = objetos com risco, municipios e registrado_em."""
    todos = municipios_por_redec()[redec]
    estado = {m: {"risco": MUITO_BAIXO, "desde": None} for m in todos}
    for a in atualizacoes:
        for m in a.municipios or todos:
            if m in estado and (estado[m]["desde"] is None or estado[m]["risco"] != a.risco):
                estado[m] = {"risco": a.risco, "desde": a.registrado_em}
    return estado


def abrir_aviso(tipo: str, redec: str, risco, municipios, autor: str) -> AvisoRisco:
    if tipo not in AvisoRisco.Tipo.values:
        raise RegraAviso("Tipo de aviso inválido.")
    if redec not in municipios_por_redec():
        raise RegraAviso("Escolha a REDEC.")
    risco = _risco(risco)
    if risco == MUITO_BAIXO:
        raise RegraAviso("Aviso novo começa em Baixo ou acima. Sem aviso aberto a REDEC já está em Muito baixo.")
    alvo = _municipios(redec, municipios)
    chave = f"{tipo}|{redec}"
    ja_aberto = AvisoRisco.objects.filter(aberto_chave=chave).first()
    if ja_aberto:
        raise RegraAviso(f"A REDEC {redec} já tem o aviso nº {ja_aberto.numero} aberto: lance uma atualização nele.", status=409)
    agora = timezone.now()
    try:
        with transaction.atomic():
            numero = (AvisoRisco.objects.filter(tipo=tipo).aggregate(m=Max("numero"))["m"] or 0) + 1
            aviso = AvisoRisco.objects.create(tipo=tipo, numero=numero, redec=redec, aberto_chave=chave, criado_em=agora)
            AvisoRiscoAtualizacao.objects.create(aviso=aviso, sequencia=0, risco=risco, municipios=alvo, registrado_por=autor, registrado_em=agora)
    except IntegrityError as exc:
        raise RegraAviso("Outra pessoa abriu um aviso agora mesmo. Atualize a tela e confira.", status=409) from exc
    except OperationalError as exc:
        raise _banco_ocupado() from exc
    return aviso


def atualizar_aviso(aviso_id: int, risco, municipios, esperada, autor: str) -> AvisoRisco:
    """Nova atualização. `esperada` = última sequência que a pessoa viu na tela: se já houver outra, recusa em vez de passar por cima."""
    risco = _risco(risco)
    try:
        esperada = int(esperada)
    except (TypeError, ValueError):
        raise RegraAviso("Falta a última atualização vista na tela.") from None
    try:
        with transaction.atomic():
            aviso = AvisoRisco.objects.select_for_update().filter(pk=aviso_id).first()
            if aviso is None:
                raise RegraAviso("Aviso não encontrado.", status=404)
            if aviso.encerrado_em:
                raise RegraAviso(f"O aviso nº {aviso.numero} já foi encerrado: abra um aviso novo.", status=409)
            ultima = aviso.atualizacoes.aggregate(m=Max("sequencia"))["m"]
            if ultima != esperada:
                raise RegraAviso(f"O aviso nº {aviso.numero} já recebeu a atualização {ultima:02d}. Confira antes de lançar de novo.", status=409)
            alvo = _municipios(aviso.redec, municipios)
            if risco == MUITO_BAIXO and alvo:
                raise RegraAviso("Muito baixo vale para a REDEC inteira e encerra o aviso. Para baixar só alguns municípios, use Baixo.")
            agora = timezone.now()
            AvisoRiscoAtualizacao.objects.create(aviso=aviso, sequencia=ultima + 1, risco=risco, municipios=alvo, registrado_por=autor, registrado_em=agora)
            if risco == MUITO_BAIXO:
                aviso.encerrado_em, aviso.aberto_chave = agora, None
                aviso.save(update_fields=["encerrado_em", "aberto_chave"])
    except IntegrityError as exc:
        raise RegraAviso("Outra pessoa lançou uma atualização agora mesmo. Atualize a tela e confira.", status=409) from exc
    except OperationalError as exc:
        raise _banco_ocupado() from exc
    return aviso


def texto_atualizacao(aviso: AvisoRisco, a: AvisoRiscoAtualizacao) -> str:
    """Texto no modelo do painel antigo, com a marca de teste para ninguém tomar por aviso de verdade."""
    quando = timezone.localtime(a.registrado_em)
    nome = f"Alerta {aviso.get_tipo_display()}"
    return "\n".join(
        [
            MARCA_TESTE,
            f"{nome} Nº {aviso.numero}/{timezone.localtime(aviso.criado_em):%Y}",
            "",
            f"Área: REDEC {aviso.redec}",
            f"Atualização {a.sequencia:02d} - {quando:%d/%m/%Y} - {quando:%H:%M:%S}",
            f"{nome}: {a.get_risco_display().upper()}",
            f"Município(s): {'; '.join(a.municipios) if a.municipios else 'Todos'}",
            f"Fonte: {FONTE}",
        ]
    )


def situacao_avisos(tipo: str) -> list[dict]:
    """As 11 REDECs com o aviso aberto (se houver) e o risco de cada município."""
    abertos = {a.redec: a for a in AvisoRisco.objects.filter(tipo=tipo, encerrado_em=None).prefetch_related("atualizacoes")}
    out = []
    for redec, nomes in municipios_por_redec().items():
        aviso = abertos.get(redec)
        ups = list(aviso.atualizacoes.all()) if aviso else []
        estado = situacao_municipios(redec, ups)
        out.append(
            {
                "redec": redec,
                "aviso": {"id": aviso.id, "numero": aviso.numero, "criado_em": aviso.criado_em, "ultima_sequencia": ups[-1].sequencia, "ultimo_risco": ups[-1].risco, "atualizado_em": ups[-1].registrado_em, "atualizado_por": ups[-1].registrado_por} if aviso else None,
                "risco_maximo": max((e["risco"] for e in estado.values()), key=ORDEM.get),
                "municipios": [{"municipio": m, **estado[m]} for m in nomes],
            }
        )
    return out


# ---------------------------------------------------------------- severidade meteorológica e incêndio

def emitir_boletim(tipo: str, riscos, esperado, autor: str) -> BoletimRisco:
    """Novo boletim das 11 REDECs. `esperado` = número do vigente visto na tela (0 = nenhum)."""
    if tipo not in BoletimRisco.Tipo.values:
        raise RegraAviso("Tipo de boletim inválido.")
    redecs = list(municipios_por_redec())
    riscos = riscos if isinstance(riscos, dict) else {}
    faltam = [r for r in redecs if riscos.get(r) not in ORDEM]
    if faltam:
        raise RegraAviso(f"Falta o risco de: {', '.join(faltam)}.")
    try:
        esperado = int(esperado)
    except (TypeError, ValueError):
        raise RegraAviso("Falta o número do boletim vigente visto na tela.") from None
    try:
        with transaction.atomic():
            vigente = BoletimRisco.objects.select_for_update().filter(ativo_chave=tipo).first()
            if (vigente.numero if vigente else 0) != esperado:
                raise RegraAviso("Já saiu um boletim mais novo. Confira antes de lançar de novo.", status=409)
            if vigente:
                vigente.ativo_chave = None
                vigente.save(update_fields=["ativo_chave"])
            numero = (BoletimRisco.objects.filter(tipo=tipo).aggregate(m=Max("numero"))["m"] or 0) + 1
            return BoletimRisco.objects.create(
                tipo=tipo, numero=numero, ativo_chave=tipo, riscos={r: riscos[r] for r in redecs}, registrado_por=autor, registrado_em=timezone.now()
            )
    except IntegrityError as exc:
        raise RegraAviso("Outra pessoa emitiu um boletim agora mesmo. Atualize a tela e confira.", status=409) from exc
    except OperationalError as exc:
        raise _banco_ocupado() from exc


# ---------------------------------------------------------------- comparação com o que está valendo (painel antigo)

def oficial(tipo: str) -> dict:
    """O que o painel antigo informa hoje (`RiskAlert`, só leitura): {redecs: {REDEC: risco}, municipios: {município: risco}, atualizado_em}."""
    linhas = list(RiskAlert.objects.filter(tipo=tipo))
    horas = [h for h in (a.atualizado_em or a.criado_em for a in linhas) if h]
    return {
        "redecs": {a.redec: a.risco for a in linhas if not a.municipio},
        "municipios": {a.municipio: a.risco for a in linhas if a.municipio},
        "atualizado_em": max(horas) if horas else None,
    }
