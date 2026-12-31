"""Briefings e tendências antigos, tirados da exportação do grupo do Telegram (Telegram Desktop, formato JSON).

Duas etapas, porque a exportação tem conversas da equipe e não pode sair do computador de quem exportou:
1. `ler(mensagens)` separa só os briefings e as tendências, sem remetente nem número do grupo, e lista as dúvidas;
2. `importar(produtos)` grava no banco. Turno que já tem briefing ou tendência no painel não é tocado (importação repetível).

O texto fica como saiu, em `texto_original`; nada é reescrito nem deduzido para os campos do painel. Data e período do briefing vêm do próprio texto e
são conferidos com a hora da postagem: se não baterem, vale a postagem, e o caso entra nas dúvidas. Uso: `manage.py importar_telegram`."""

from __future__ import annotations

import datetime as dt
import difflib
import json
import re
from pathlib import Path

from django.utils import timezone

from core import briefing, plantao
from core.models import Briefing, ItemPlantao, Tendencia

ARQUIVO = Path(__file__).resolve().parent / "data" / "telegram_produtos.json"  # só existe durante a importação; não vai para o repositório
ORIGEM = "Grupo do Telegram"
SEPARADOR = "―" * 12
MODELO = {"briefing": Briefing, "tendencia": Tendencia}

_INVISIVEIS = re.compile("[\u200b\u200e\u200f\u2060\ufeff]")
_BRIEFING = re.compile(r"BRIEFING\s+DAS\s+CONDI[ÇC][ÕO]ES\s+METEOROL[ÓO]GICAS(.{0,60})", re.I | re.S)
_TENDENCIA = re.compile(r"TEND[ÊE]NCIA\s+METEOROL[ÓO]GICA(.{0,90})", re.I | re.S)
_NUMERO = re.compile(r"N\s*[°ºo]\.?\s*(\d{1,4})(?:\s*/\s*(\d{4}))?", re.I)
_DATA = re.compile(r"^\s*Data\s*:\s*(\d{1,2})/(\d{1,2})/(\d{4})", re.I | re.M)
_RODADA = re.compile(r"^\s*(?:Rodada|Horário)\s*:\s*(\d{1,2})\s*h", re.I | re.M)
_DIA = re.compile(r"\b\d\d/\d\d(?!\d)")

# anotação interna para quem faz a arte, no fim de algumas tendências: "terça - min Serrana e máxima Metropolitana"
_ANOTACAO = re.compile(r"(?:\n\s*(?:segunda|terça|quarta|quinta|sexta|s[áa]bado|domingo)(?:-feira)?\s*[-–]\s*m[ií]n[^\n]*m[áa]x[^\n]*)+\s*$", re.I)


def _texto(m: dict) -> str:
    partes = m.get("text")
    partes = partes if isinstance(partes, list) else [partes]
    txt = "".join(p if isinstance(p, str) else str((p or {}).get("text") or "") for p in partes)
    txt = _INVISIVEIS.sub("", txt).replace("\u00a0", " ")
    return _ANOTACAO.sub("", re.sub(r"\n{3,}", "\n\n", "\n".join(linha.rstrip() for linha in txt.splitlines())).strip()).strip()


def _postada(m: dict) -> dt.datetime:
    if m.get("date_unixtime"):
        return timezone.localtime(dt.datetime.fromtimestamp(int(m["date_unixtime"]), dt.timezone.utc))
    return timezone.make_aware(dt.datetime.fromisoformat(m["date"]))


def _numero(trecho: str) -> tuple[int | None, int | None]:
    m = _NUMERO.search(trecho)
    return (int(m[1]) or None, int(m[2]) if m[2] else None) if m else (None, None)


def _turno(dia: dt.date, periodo: str) -> dt.date:
    """O briefing da manhã pertence ao turno que começou na véspera."""
    return dia - dt.timedelta(days=1) if periodo == "dia" else dia


def reconhecer(m: dict) -> dict | None:
    """Mensagem exportada → produto, ou None se for outra coisa. `duvida` explica o que não bateu."""
    if m.get("type") != "message":
        return None
    texto = _texto(m)
    limpo = re.sub(r"[*_]", "", texto)
    postada = _postada(m)
    if limpo.lstrip().startswith("🎬"):  # roteiro de vídeo sobre a tendência
        return None
    duvida = ""
    if (b := _BRIEFING.search(limpo[:400])) and "SIMULADO" not in b[1].upper() and "CENÁRIO" in limpo.upper():
        tipo, (numero, ano) = "briefing", _numero(b[1])
        pela_hora = ("dia" if postada.hour < 12 else "noite", postada.date())
        rodada, data = _RODADA.search(limpo), _DATA.search(limpo)
        pelo_texto = list(pela_hora)
        if rodada:
            pelo_texto[0] = "dia" if 4 <= int(rodada[1]) < 12 else "noite"
        try:
            if data:
                pelo_texto[1] = dt.date(int(data[3]), int(data[2]), int(data[1]))
        except ValueError:
            duvida = f"data ilegível ({data[0].strip()})"
        periodo, dia = pela_hora
        if tuple(pelo_texto) != pela_hora:
            nomes = {"dia": "manhã", "noite": "noite"}
            duvida = f"o texto diz {pelo_texto[1]:%d/%m/%Y}, {nomes[pelo_texto[0]]}; foi postado em {postada:%d/%m/%Y %H:%M}"
        chave = {"data": _turno(dia, periodo), "periodo": periodo}
        do_texto = {"data": _turno(pelo_texto[1], pelo_texto[0]), "periodo": pelo_texto[0]}
        ano_certo = dia.year
    elif (t := _TENDENCIA.search(limpo[:450])) and "PARA A CIDADE" not in t[1].upper() and _DIA.search(limpo[t.start():]):
        tipo, (numero, ano) = "tendencia", _numero(t[1])
        chave = do_texto = {"data": plantao.turno_de(postada), "periodo": ""}
        ano_certo = chave["data"].year
    else:
        return None
    if not numero:
        duvida = duvida or "sem número"
    elif ano and ano != ano_certo:
        duvida = duvida or f"o número diz {ano}, mas saiu em {ano_certo}"
    return {"tipo": tipo, **chave, "numero": numero, "ano": ano_certo, "enviado_em": postada, "texto": texto, "duvida": duvida, "_do_texto": (do_texto["data"], do_texto["periodo"])}


def _parecidos(a: str, b: str) -> bool:
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() > 0.9


def _mesmos_dias(a: str, b: str) -> bool:
    """Sem número, é o conjunto de dias previstos que diz se a segunda tendência corrige a primeira ou é outra."""
    return set(_DIA.findall(a)) == set(_DIA.findall(b))


def _nome(p: dict) -> str:
    rotulo = {"dia": "Briefing (manhã)", "noite": "Briefing (noite)", "": "Tendência"}[p["periodo"]]
    return f"{rotulo} nº {p['numero'] or 's/n'}/{p['ano']}"


def ler(mensagens: list[dict]) -> tuple[list[dict], list[dict]]:
    """Produtos em ordem de postagem, um por turno, e as dúvidas [{data, produto, problema}]. No mesmo turno vale a última versão; um produto
    diferente no mesmo turno vai no fim do texto."""
    por_turno: dict[tuple, dict] = {}
    por_numero: dict[tuple, dict] = {}
    duvidas: list[dict] = []

    def anotar(p: dict, problema: str) -> None:
        duvidas.append({"data": timezone.localtime(p["enviado_em"]).strftime("%d/%m/%Y %H:%M"), "produto": _nome(p), "problema": problema})

    for p in sorted(filter(None, map(reconhecer, mensagens)), key=lambda x: x["enviado_em"]):
        do_texto = p.pop("_do_texto")
        turno = (p["tipo"], p["data"], p["periodo"])
        numero = (p["tipo"], p["ano"], p["numero"])
        anterior = por_numero.get(numero) if p["numero"] else None
        if anterior and (anterior["data"], anterior["periodo"]) != turno[1:]:
            mesmo_do_texto = p["tipo"] == "briefing" and (anterior["data"], anterior["periodo"]) == do_texto
            if (mesmo_do_texto or p["tipo"] == "tendencia") and _parecidos(anterior["texto"], p["texto"]):
                igual = anterior["texto"] == p["texto"]
                anotar(p, f"reenvio do que saiu em {timezone.localtime(anterior['enviado_em']):%d/%m/%Y}: {'texto igual' if igual else 'ficou o texto corrigido'}, na data do primeiro")
                anterior["texto"] = p["texto"]
                continue
            anotar(p, f"número repetido: já tinha saído em {timezone.localtime(anterior['enviado_em']):%d/%m/%Y}; os dois ficaram, como saíram")
        ocupado = por_turno.get(turno)
        if ocupado and ocupado["texto"] == p["texto"]:
            continue  # repetido na hora: vale a primeira postagem
        if ocupado:
            quando = timezone.localtime(ocupado["enviado_em"])
            if ocupado["numero"] == p["numero"] and (p["numero"] or _mesmos_dias(ocupado["texto"], p["texto"])):
                anotar(p, f"corrige o que saiu em {quando:%d/%m/%Y %H:%M}; ficou a última versão")
            else:  # outro produto (briefing extra da tarde): o painel guarda um registro por turno, então os textos vão juntos
                anotar(ocupado, f"guardado junto com o {_nome(p)}, que saiu depois no mesmo turno")
                p["texto"] += f"\n\n{SEPARADOR}\nTambém neste turno, postado em {quando:%d/%m/%Y}, às {quando:%H:%M}:\n\n{ocupado['texto']}"
        if p["duvida"]:
            anotar(p, p["duvida"])
        por_turno[turno] = p
        if p["numero"] and (not anterior or (anterior["data"], anterior["periodo"]) == turno[1:]):
            por_numero[numero] = p
    return sorted(por_turno.values(), key=lambda x: x["enviado_em"]), duvidas


def completar(base: list[dict], outros: list[dict]) -> tuple[list[dict], list[dict]]:
    """Junta produtos de outro grupo (o da meteorologia tem rascunhos): só entra o que falta na base, por turno e por número, e só com número.
    Número que aparece em dois turnos do outro grupo é rascunho e versão final: vale o último. O que ficou de fora volta como dúvida."""
    turnos = {(p["tipo"], p["data"], p["periodo"]): p for p in base}
    numeros = {(p["tipo"], p["ano"], p["numero"]) for p in base if p["numero"]}
    novos, duvidas = [], []

    def anotar(p: dict, problema: str) -> None:
        duvidas.append({"data": timezone.localtime(p["enviado_em"]).strftime("%d/%m/%Y %H:%M"), "produto": _nome(p), "problema": problema})

    ultimos = {(p["tipo"], p["ano"], p["numero"]): p for p in sorted(outros, key=lambda x: x["enviado_em"])}
    for p in outros:
        chave = (p["tipo"], p["ano"], p["numero"])
        if chave in numeros:
            continue
        if not p["numero"]:
            anotar(p, "ficou de fora: veio do outro grupo sem número")
            continue
        if ultimos[chave] is not p:
            anotar(p, f"rascunho: ficou a versão de {timezone.localtime(ultimos[chave]['enviado_em']):%d/%m/%Y %H:%M}")
            continue
        ocupado = turnos.get((p["tipo"], p["data"], p["periodo"]))
        if not ocupado:
            novos.append(p)
        else:
            anotar(p, f"ficou de fora: o turno já é do {_nome(ocupado)}")
    return sorted([*base, *novos], key=lambda x: x["enviado_em"]), duvidas


def lacunas(produtos: list[dict]) -> dict[str, list[int]]:
    """Números que faltam na sequência de cada ano, do menor ao maior encontrado."""
    vistos: dict[str, set[int]] = {}
    for p in produtos:
        if p["numero"]:
            vistos.setdefault(f"{p['tipo']} {p['ano']}", set()).add(p["numero"])
    return {k: sorted(set(range(min(v), max(v))) - v) for k, v in sorted(vistos.items())}


def para_json(produtos: list[dict]) -> str:
    return json.dumps([{**{k: v for k, v in p.items() if k != "duvida"}, "data": p["data"].isoformat(), "enviado_em": p["enviado_em"].isoformat()} for p in produtos], ensure_ascii=False)


def de_json(txt: str) -> list[dict]:
    return [{**p, "data": dt.date.fromisoformat(p["data"]), "enviado_em": dt.datetime.fromisoformat(p["enviado_em"])} for p in json.loads(txt)]


def importar(produtos: list[dict], dry_run: bool = False) -> dict:
    """Cria o que falta. O checklist e o livro não mudam; se o checklist tem outro número para o turno, o caso é listado."""
    r: dict = {"novos": {}, "ja_no_painel": [], "numero_diferente_no_checklist": []}
    marcas = {(c, d): n for c, d, n in ItemPlantao.objects.filter(codigo__in=plantao.NUMERADOS, numero__isnull=False).values_list("codigo", "data", "numero")}
    for tipo, modelo in MODELO.items():
        campos = ("data", "periodo") if tipo == "briefing" else ("data",)
        existentes = set(modelo.objects.values_list(*campos))
        novos = []
        for p in (x for x in produtos if x["tipo"] == tipo):
            if tuple(p[c] for c in campos) in existentes:
                r["ja_no_painel"].append(f"{_nome(p)}, turno de {p['data']:%d/%m/%Y}")
                continue
            marcado = marcas.get((briefing.CODIGO[p["periodo"]] if tipo == "briefing" else "tendencia", p["data"]))
            if marcado and marcado != p["numero"]:
                r["numero_diferente_no_checklist"].append(f"{_nome(p)}, turno de {p['data']:%d/%m/%Y}: checklist diz {marcado}")
            novos.append(modelo(
                **{c: p[c] for c in campos}, numero=p["numero"], ano=p["ano"], enviado_em=p["enviado_em"], texto_original=p["texto"],
                enviado_por=ORIGEM, criado_por=ORIGEM, atualizado_por=ORIGEM,
            ))
        if not dry_run:
            modelo.objects.bulk_create(novos, batch_size=100)
        r["novos"][tipo] = len(novos)
    return r


def importar_do_arquivo(dry_run: bool = False) -> dict:
    """Usado no servidor: lê `core/data/telegram_produtos.json`, enviado só para a importação e apagado depois."""
    if not ARQUIVO.exists():
        raise FileNotFoundError("Falta o arquivo core/data/telegram_produtos.json.")
    return importar(de_json(ARQUIVO.read_text(encoding="utf-8")), dry_run)
