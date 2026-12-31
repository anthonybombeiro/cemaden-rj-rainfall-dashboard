"""Compara os informativos já salvos no painel com os textos do Telegram, antes de qualquer carga. Só lê: não abre banco nem rede.

    python comparar_informativos.py salvos.json informativos_textos.json --saida PASTA      (na pasta backend)

`salvos.json`: [{ano, numero, importado, estado, emitido_em, texto, regioes: [{regiao, chuva_prevista}]}], com o `texto` como está no banco (vazio
quando não há). Grava `comparacao.csv`, um informativo por linha: o que a carga faria com o texto e a data, e se as regiões e a chuva prevista salvas
são as do texto original. As regiões salvas nunca são alteradas pela carga: a diferença serve para a equipe decidir qual está certa."""

import argparse
import csv
import datetime as dt
import json
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core import informativos as inf  # noqa: E402  (módulo puro, sem Django)

RJ = dt.timezone(dt.timedelta(hours=-3))
TODAS = set(inf.REGIOES)
_NOMES = {
    "COSTA VERDE": ["COSTA VERDE"], "BAIXADA FLUMINENSE": ["BAIXADA FLUMINENSE"], "BAIXADA LITORANEA": ["BAIXADA LITORÂNEA"], "BAIXADAS LITORANEAS": ["BAIXADA LITORÂNEA"],
    "METROPOLITANA": ["METROPOLITANA"], "CAPITAL": ["CAPITAL"], "SERRANAS? I E II": ["SERRANA I", "SERRANA II"], "SUL I E II": ["SUL I", "SUL II"],
    "SERRANA (?:II|2)": ["SERRANA II"], "SERRANA (?:I|1)": ["SERRANA I"], "SUL (?:II|2)": ["SUL II"], "SUL (?:I|1)": ["SUL I"], "SERRANA": ["SERRANA I", "SERRANA II"], "SUL": ["SUL I", "SUL II"],
    "NOROESTES?": ["NOROESTE"], "NORTE": ["NORTE"],
}
_REGIAO = re.compile(r"\b(?:" + "|".join(f"({n})" for n in _NOMES) + r")\b")
_LISTA = list(_NOMES.values())
_GRAU = r"(?:FRACA|MODERADA|FORTE)S?"
_INTENSIDADE = re.compile(rf"(?:CHUVAS?|PANCADAS?|NUCLEOS?)\b[^.\n]*?((?:(?:PONTUALMENTE|MUITO)\s+)*{_GRAU}(?:(?:[\s/,]+(?:A|E|OCASIONALMENTE|PONTUALMENTE|MUITO))*[\s/,]+{_GRAU})*)")


def regioes_do_trecho(t: str) -> set[str]:
    return {r for m in _REGIAO.finditer(t) for r in _LISTA[m.lastindex - 1]}


def _onde(f: str, ja_citadas: set[str]) -> set[str]:
    """REDECs de uma frase: "nas regiões A e B", "em todo o estado", "nas demais regiões", com ou sem "exceto"."""
    base, *fora = re.split(r"\b(?:EXCETO|MENOS)\b", f)
    if "DEMAIS" in base:
        onde = TODAS - ja_citadas
    elif re.search(r"\bTOD[OA]S?\b(?: [OA]S?)? (?:ESTADO|REGIOES)|REGIOES\s*:?\s*TODAS", base) or (fora and not regioes_do_trecho(base)):
        onde = set(TODAS)
    else:
        onde = regioes_do_trecho(base)
    return onde - regioes_do_trecho(" ".join(fora))


def previsao_do_texto(texto: str) -> dict[str, str] | None:
    """{REDEC: chuva prevista} lido da parte de previsão. None quando o texto foge do modelo e não dá para ler com segurança."""
    t = re.sub(r"[ \t]+", " ", re.sub(r"\b(SUL|SERRANA) [IL]{2}\b", r"\1 II", inf._sem_acento(texto.replace("l", "L")).upper()))
    m = re.search(r"PREVIS[AO]+[^\n]*\n", t)
    if not m:
        return None
    if re.search(r"(?:SEM|NAO HA) PREVISAO DE CHUVA", t):
        return {}
    frases = [f for f in re.split(r"\n+|\.(?=\s|$)", t[m.end():]) if f.strip()]
    for n in range(len(frases) - 1, 0, -1):  # "Chuva moderada a forte. Todas as regiões."
        if not _INTENSIDADE.search(frases[n]) and _INTENSIDADE.search(frases[n - 1]) and not _onde(frases[n - 1], set()) and _onde(frases[n], set()):
            frases[n - 1] += " " + frases.pop(n)
    out: dict[str, str] = {}
    leu = False
    for f in frases:
        c = _INTENSIDADE.search(f)
        if not c:
            if "CHUVA" in f and regioes_do_trecho(f) and not re.search(r"SEM |NAO HA", f):
                return None
            continue
        chuva = inf.normalizar_intensidade(c[1].lower())
        onde = _onde(f, set(out))
        if not chuva or not onde:
            return None
        leu = True
        for r in onde:
            if inf.gravidade(chuva) > inf.gravidade(out.get(r, "")):
                out[r] = chuva
    return out if leu else None


def simples(t: str) -> str:
    return re.sub(r"\W+", " ", inf._sem_acento(t)).upper().strip()


def comparar(salvos: list[dict], itens: list[dict]) -> list[dict]:
    painel = {(x["ano"], x["numero"]): x for x in salvos}
    chegam = {(x["ano"], x["numero"]): x for x in itens}
    linhas = []
    for k in sorted(set(painel) | set(chegam)):
        p, x = painel.get(k), chegam.get(k)
        original = x and x["texto"]
        if not p:
            texto = "não está no painel: entraria"
        elif p["texto"].strip():
            texto = "já tem texto: não muda" + ("" if not x else " (igual ao do Telegram)" if simples(p["texto"]) == simples(original) else " (DIFERENTE do Telegram)")
        else:
            texto = "sem texto: receberia o original" if x else "sem texto: continua sem"
        data = ""
        if p and x:
            salva, nova = (dt.datetime.fromisoformat(v).astimezone(RJ) for v in (p["emitido_em"], x["quando"]))
            data = "igual" if abs(salva - nova) < dt.timedelta(minutes=1) else f"{salva:%d/%m/%Y %H:%M} → {nova:%d/%m/%Y %H:%M}"
        regioes, detalhe = "", ""
        if p and x:
            salvas = {r["regiao"]: r["chuva_prevista"] for r in p["regioes"] if r["chuva_prevista"]}
            lidas = previsao_do_texto(original)
            if lidas is None:
                regioes = "texto fora do modelo: conferir à mão"
            elif lidas == salvas:
                regioes = "iguais"
            else:
                regioes = "regiões diferentes" if set(lidas) != set(salvas) else "chuva prevista diferente"
                rot = lambda d, r: inf.rotulo_intensidade(d[r]) if r in d else "não consta"  # noqa: E731
                detalhe = "; ".join(f"{inf.nome_bonito(r)}: painel {rot(salvas, r)}, texto {rot(lidas, r)}" for r in inf.ORDEM_TEXTO if salvas.get(r) != lidas.get(r))
        linhas.append({"ano": k[0], "numero": k[1], "origem": ("planilha" if p["importado"] else "feito no painel") if p else "só no Telegram", "situacao": x["situacao"] if x else "", "texto": texto, "data": data, "regioes": regioes, "detalhe": detalhe})
    return linhas


def main():
    a = argparse.ArgumentParser()
    a.add_argument("salvos")
    a.add_argument("textos")
    a.add_argument("--saida", required=True)
    o = a.parse_args()
    linhas = comparar(*(json.loads(Path(p).read_text(encoding="utf-8")) for p in (o.salvos, o.textos)))
    saida = Path(o.saida)
    saida.mkdir(parents=True, exist_ok=True)
    with open(saida / "comparacao.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, list(linhas[0]), delimiter=";")
        w.writeheader()
        w.writerows(linhas)
    for campo in ("origem", "texto", "regioes"):
        print(f"{campo}: {dict(Counter(x[campo] or '-' for x in linhas))}")
    print("datas que mudariam:", sum("→" in x["data"] for x in linhas))
    for ano in sorted({x["ano"] for x in linhas}):
        print(ano, dict(Counter(x["regioes"] or "-" for x in linhas if x["ano"] == ano)))


if __name__ == "__main__":
    main()
