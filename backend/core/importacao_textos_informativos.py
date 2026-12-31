"""Texto original dos informativos antigos, tirado da exportação do grupo do Telegram (31/12/2026). Só usa o arquivo limpo.

A exportação tem conversas da equipe e não sai do computador de quem exportou. Lá, `scripts/separar_textos_informativos.py` separa só os
informativos e gera a lista [{ano, numero, situacao, planilha, quando, postado, texto}]. Aqui `importar(itens)` grava:
- `texto`: informativo da planilha sem texto; só recebe o texto original;
- `numero_trocado`: idem, mas o texto saiu com outro número (achado pela hora); o texto fica como saiu;
- `data_corrigida`: idem, e a data digitada errada na planilha passa a ser a da postagem;
- `sem_data`: estava na fila de revisão da planilha; entra com as regiões dela e a data do Telegram; se a equipe
  já completou a data, só recebe o texto;
- `incluido`: não está na planilha; entra só com o texto, sem regiões.
Nunca muda informativo que já tem texto, que não veio da planilha ou cuja data já foi alterada no painel. Repetível. Cada mudança fica no `historico`."""

from __future__ import annotations

import datetime as dt
import json
from collections import Counter
from pathlib import Path

from django.db import transaction
from django.utils import timezone

from core import importacao_informativos as planilha
from core.models import InformativoMeteorologico

ARQUIVO = Path(__file__).resolve().parent / "data" / "informativos_textos.json"  # só existe durante a importação; não vai para o repositório
ORIGEM = "Importado do Telegram"
DA_PLANILHA = ("texto", "numero_trocado", "data_corrigida")
SITUACOES = (*DA_PLANILHA, "sem_data", "incluido")
OBSERVACAO = {
    "texto": "Previsão e SMS por REDEC vieram da planilha de controle; o texto é o original, do grupo do Telegram.",
    "numero_trocado": "Texto original, do grupo do Telegram, publicado com o número errado ou sem número; identificado pela hora.",
    "data_corrigida": "Texto original, do grupo do Telegram. A data da planilha estava errada e foi corrigida pela postagem.",
    "sem_data": "Regiões da planilha de controle, que estava sem a data. Data e texto vieram do grupo do Telegram.",
    "incluido": "Não consta na planilha de controle: texto e data vieram do grupo do Telegram, sem os campos por REDEC.",
}


def situacao(i: InformativoMeteorologico) -> str:
    """O que esta importação fez no informativo ("" se nada), para a tela marcar o que precisa ser conferido."""
    return next((h["acao"] for h in reversed(i.historico or []) if h.get("por") == ORIGEM and h.get("acao") in SITUACOES), "")


def _hora(quando: dt.datetime) -> str:
    return f"{timezone.localtime(quando):%d/%m/%Y %H:%M}"


def _aplicar(i: InformativoMeteorologico, item: dict, agora: dt.datetime) -> None:
    s, quando = item["situacao"], dt.datetime.fromisoformat(item["quando"])
    detalhe = f"postado no grupo em {_hora(dt.datetime.fromisoformat(item['postado']))}"
    if s == "data_corrigida":
        detalhe = f"data era {_hora(i.emitido_em)}; {detalhe}"
        i.emitido_em = i.enviado_em = quando
    i.texto = item["texto"]
    if not i.observacao or i.observacao.startswith("Importado da planilha"):  # anotação da equipe não é trocada
        i.observacao = OBSERVACAO[s]
    i.historico = [*(i.historico or []), {"em": agora.isoformat(), "por": ORIGEM, "acao": s, "detalhe": detalhe}]
    i.save()


def importar(itens: list[dict], dry_run: bool = False) -> dict:
    """Grava e devolve {"gravados": {situação: n}, "ignorados": [...]}. Com `dry_run`, faz tudo e desfaz no fim."""
    agora, gravados, ignorados = timezone.now(), Counter(), []
    chaves = Counter((x["ano"], x["numero"]) for x in itens)
    with transaction.atomic():
        existentes = {(i.ano, i.numero): i for i in InformativoMeteorologico.objects.select_for_update()}
        fila = {(p["ano"], p["numero"]) for p in planilha.pendentes_do_arquivo()}
        for x in itens:
            chave, s = (x["ano"], x["numero"]), x["situacao"]
            i, motivo = existentes.get(chave), ""
            if s not in SITUACOES or not (x.get("texto") or "").strip():
                motivo = "situação desconhecida ou texto vazio"
            elif chaves[chave] > 1:
                motivo = "aparece mais de uma vez no arquivo"
            elif s in DA_PLANILHA:
                if i is None:
                    motivo = "não existe no painel"
                elif i.texto:
                    motivo = "já tem texto"
                elif not i.importado or i.estado != "enviado":
                    motivo = "foi feito ou alterado no painel"
                elif i.emitido_em != dt.datetime.fromisoformat(x["planilha"]):
                    motivo = "a data no painel não é mais a da planilha"
            elif s == "sem_data" and i is not None:  # a equipe já completou a data na fila de revisão: vale a dela, falta só o texto
                if i.texto:
                    motivo = "já tem texto"
                elif not i.importado or i.estado != "enviado":
                    motivo = "foi feito ou alterado no painel"
                elif abs(i.emitido_em - dt.datetime.fromisoformat(x["quando"])) > dt.timedelta(minutes=30):
                    motivo = "a data completada no painel é outra"
            elif i is not None:
                motivo = "já existe no painel"
            elif s == "sem_data" and chave not in fila:
                motivo = "não está na fila de revisão"
            if motivo:
                ignorados.append(f"{x['numero']}/{x['ano']}: {motivo}")
                continue
            if s == "sem_data" and i is None:
                i = planilha.completar_pendente(*chave, dt.datetime.fromisoformat(x["quando"]))
            elif s == "incluido":
                quando = dt.datetime.fromisoformat(x["quando"])
                i = InformativoMeteorologico(
                    ano=x["ano"], numero=x["numero"], estado="enviado", emitido_em=quando, enviado_em=quando, enviado_por=ORIGEM, criado_por=ORIGEM,
                    importado=True, texto_livre=True,
                )
            _aplicar(i, x, agora)
            gravados[s] += 1
        if dry_run:
            transaction.set_rollback(True)
    return {"dry_run": dry_run, "no_arquivo": len(itens), "gravados": dict(gravados), "ignorados": ignorados}


def importar_do_arquivo(dry_run: bool = False) -> dict:
    """Usado no servidor: lê `core/data/informativos_textos.json`, enviado só para a importação e apagado depois."""
    if not ARQUIVO.exists():
        raise FileNotFoundError("Falta o arquivo core/data/informativos_textos.json.")
    return importar(json.loads(ARQUIVO.read_text(encoding="utf-8")), dry_run)
