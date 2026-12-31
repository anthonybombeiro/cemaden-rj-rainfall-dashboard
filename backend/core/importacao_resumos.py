"""Resumos das condições observadas antigos, tirados da exportação do grupo do Telegram (Telegram Desktop, formato JSON).

Mesmo cuidado de `core/importacao_telegram.py`: a exportação tem conversas da equipe e não sai do computador de quem exportou. `ler` separa só os resumos,
sem remetente, e lista as dúvidas; `importar` grava. Dia que já tem resumo no painel não é tocado. O dia é o da postagem, porque a data digitada no
cabeçalho às vezes é a da véspera; o texto fica como saiu. Uso: `manage.py importar_resumos`."""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

from core.importacao_telegram import ORIGEM, _postada, _texto
from core.models import ResumoObservado
from core.resumo_observado import turno

ARQUIVO = Path(__file__).resolve().parent / "data" / "telegram_resumos.json"  # só existe durante a importação; não vai para o repositório
_TITULO = re.compile(r"RESUMO\s+DAS\s+CONDI[ÇC][ÕO]ES\s+METEOROL[ÓO]GICAS\s+OBSERVADAS", re.I)
_DATA = re.compile(r"Data\s*:?\s*(\d{1,2})/(\d{1,2})/(\d{4})", re.I)
_CABECALHO = re.compile(r"^\W*(?:data\b.*|hora\b.*|\d{1,2}\s*[h:]\s*\d{0,2}\s*(?:min)?)$", re.I)
MEIO_DIA = 12


def corpo(texto: str) -> str:
    """O resumo sem o título, a data e a hora."""
    linhas = texto[_TITULO.search(texto).end():].strip(" *_:\n").splitlines()
    while linhas and (not linhas[0].strip() or _CABECALHO.match(re.sub(r"[*_]", "", linhas[0]).strip())):
        linhas.pop(0)
    return "\n".join(linhas).strip()


def ler(mensagens: list[dict]) -> tuple[list[dict], list[dict]]:
    """Um resumo por dia, em ordem, e as dúvidas [{data, problema}]. No mesmo dia vale a última versão, que corrige a anterior."""
    por_dia: dict[dt.date, dict] = {}
    duvidas: list[dict] = []
    for m in sorted((m for m in mensagens if m.get("type") == "message"), key=_postada):
        texto = _texto(m)
        if not _TITULO.search(re.sub(r"[*_]", "", texto)[:200]) or not _TITULO.search(texto):
            continue
        quando = _postada(m)
        dia = quando.date()

        def anotar(problema: str) -> None:
            duvidas.append({"data": f"{quando:%d/%m/%Y %H:%M}", "problema": problema})

        if not corpo(texto):
            anotar("ficou de fora: só tem o título")
            continue
        if quando.hour >= MEIO_DIA:
            anotar("ficou de fora: postado depois do meio-dia")
            continue
        if (d := _DATA.search(texto)) and f"{int(d[1]):02d}/{int(d[2]):02d}/{d[3]}" != f"{dia:%d/%m/%Y}":
            anotar(f"o cabeçalho diz {d[1]}/{d[2]}/{d[3]}; ficou no dia da postagem")
        anterior = por_dia.get(dia)
        if anterior and anterior["texto"] == texto:
            continue
        if anterior:
            anotar(f"corrige o das {anterior['enviado_em']:%H:%M}; ficou a última versão")
        por_dia[dia] = {"dia": dia, "enviado_em": quando, "texto": texto}
    return list(por_dia.values()), duvidas


def para_json(resumos: list[dict]) -> str:
    return json.dumps([{"dia": r["dia"].isoformat(), "enviado_em": r["enviado_em"].isoformat(), "texto": r["texto"]} for r in resumos], ensure_ascii=False)


def de_json(txt: str) -> list[dict]:
    return [{**r, "dia": dt.date.fromisoformat(r["dia"]), "enviado_em": dt.datetime.fromisoformat(r["enviado_em"])} for r in json.loads(txt)]


def importar(resumos: list[dict], dry_run: bool = False) -> dict:
    """Cria o que falta. O checklist e o livro não mudam."""
    existentes = set(ResumoObservado.objects.values_list("data", flat=True))
    novos = [r for r in resumos if turno(r["dia"]) not in existentes]
    if not dry_run:
        ResumoObservado.objects.bulk_create([
            ResumoObservado(
                data=turno(r["dia"]), hora=f"{r['enviado_em']:%H:%M}", texto=corpo(r["texto"]), texto_enviado=r["texto"], enviado_em=r["enviado_em"],
                enviado_por=ORIGEM, atualizado_por=ORIGEM, importado=True,
            ) for r in novos
        ], batch_size=100)
    return {"novos": len(novos), "ja_no_painel": [f"{r['dia']:%d/%m/%Y}" for r in resumos if turno(r["dia"]) in existentes]}


def importar_do_arquivo(dry_run: bool = False) -> dict:
    """Usado no servidor: lê `core/data/telegram_resumos.json`, enviado só para a importação e apagado depois."""
    if not ARQUIVO.exists():
        raise FileNotFoundError("Falta o arquivo core/data/telegram_resumos.json.")
    return importar(de_json(ARQUIVO.read_text(encoding="utf-8")), dry_run)
