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
_TITULO = re.compile(r"RESUMO\s*DAS\s*CONDI[ÇC][ÕO]ES\s*METEOROL[ÓO]GICAS\s*OBSERVADAS", re.I)
_DATA = re.compile(r"Data\s*:?\s*(\d{1,2})/(\d{1,2})/(\d{4})", re.I)
_CABECALHO = re.compile(r"^\W*(?:data\b.*|hora\b.*|\d{1,2}\s*[h:]\s*\d{0,2}\s*(?:min)?)$", re.I)
# Texto na mesma linha da data ou da hora: tira só o começo.
_INICIO = re.compile(r"^\W*(?:data\s*:?\s*\d{1,2}/\d{1,2}/\d{4}\W*)?(?:hora\s*:?\s*\d{1,2}\s*(?:[h:]\s*\d{0,2})?\s*(?:min|hs?)?\b\W*)?", re.I)
_SEM_TITULO = re.compile(r"\W*(?:CEMADEN\W*RJ\W*)?Data\s*:?\s*\d{1,2}/\d{1,2}/\d{4}\W*Hora\b", re.I)
_EDITADA = re.compile(r"\s*\bedited(?:\s+\d{1,2}:\d{2})?\s*$", re.I)  # sobra de texto copiado do próprio Telegram
LINHA_DE_TEXTO = 60  # letras: cabeçalho é mais curto que isso
MEIO_DIA = 12


def _e_resumo(texto: str) -> bool:
    """Com o título no começo ou, sem ele, com data, hora e a frase de sempre."""
    limpo = re.sub(r"[*_]", "", texto)
    if _TITULO.search(limpo[:200]):
        return bool(_TITULO.search(texto))
    return bool(_SEM_TITULO.match(limpo) and re.search(r"\b(?:noite|madrugada)\b", limpo, re.I) and re.search(r"\bregistros?\b", limpo, re.I))


def corpo(texto: str) -> str:
    """O resumo sem o título, a data e a hora."""
    titulo = _TITULO.search(texto)
    linhas = texto[titulo.end() if titulo else 0:].strip(" *_:\n").splitlines()
    while linhas:
        linha = re.sub(r"[*_]", "", linhas[0]).strip()
        if linha and not _CABECALHO.match(linha) and not re.fullmatch(r"CEMADEN\W*RJ\W*", linha, re.I):
            break
        if len(linha) > LINHA_DE_TEXTO and (resto := linha[_INICIO.match(linha).end():]) != linha:
            linhas[0] = resto
            break
        linhas.pop(0)
    return "\n".join(linhas).strip()


def ler(mensagens: list[dict]) -> tuple[list[dict], list[dict]]:
    """Um resumo por dia, em ordem, e as dúvidas [{data, problema}]. No mesmo dia vale a última versão, que corrige a anterior."""
    por_dia: dict[dt.date, dict] = {}
    duvidas: list[dict] = []
    for m in sorted((m for m in mensagens if m.get("type") == "message"), key=_postada):
        texto = _EDITADA.sub("", _texto(m))
        if not _e_resumo(texto):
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
        if not _TITULO.search(texto):
            anotar("veio sem o título; entrou pela data, hora e texto")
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
