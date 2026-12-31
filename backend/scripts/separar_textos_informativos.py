"""Separa os textos dos informativos antigos da exportação do Telegram Desktop (JSON). Roda no computador de quem exportou.

    python separar_textos_informativos.py informativos_planilha.json operacoes.json [meteorologia.json ...] --saida PASTA

Só biblioteca padrão: não abre banco nem rede e não altera o que lê. Na PASTA grava:
- `informativos_textos.json`: só os informativos sem dúvida, sem remetente nem conversa (vai para `importar_textos_informativos`);
- `duvidas.csv`: ano, número, datas e motivo do que ficou de fora, para a equipe conferir.
Na tela saem só contagens. Regras (simulação de 31/12/2026): vale a postagem mais próxima da hora da planilha, e o reenvio em até 20 minutos conta
como correção; as outras postagens com número repetido vão para as dúvidas; texto que saiu com outro número é achado pela hora; o que não está na planilha só entra se couber na sequência dos números."""

import argparse
import csv
import datetime as dt
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

RJ = dt.timezone(dt.timedelta(hours=-3))  # sem horário de verão desde 2019
MIN = dt.timedelta(minutes=1)
INVISIVEIS = re.compile("[\u200b\u200e\u200f\u2060\ufeff]")
TITULO = re.compile(r"\bI?NFORMATIVO\s+METEOROL[ÓO]GICO\b(.{0,60})", re.I | re.S)
NUMERO = re.compile(r"N\s*[°ºo.]*\s*:?\s*(\d{1,4})(?:\s*/\s*(\d{4}|\d{2})(?!\d))?", re.I)
OUTRA_SERIE = re.compile(r"^\W*(?:PARA\b|ESPECIAL\b)", re.I)  # "para Petrópolis", "para a Costa Verde", "Especial": numeração própria
CORPO = re.compile(r"CEN[ÁA]RIO|PREVIS[ÃA]O|N[ÚU]CLEO|PANCADA|CHUVA", re.I)
PESSOAL = re.compile(r"@\w{3,}|\(?\b\d{2}\)?\s?9\d{4}[-\s]?\d{4}\b")
DATA = re.compile(r"Data\s*:?\s*(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?", re.I)
HORA = re.compile(r"Hor[áa]rio\s*:?\s*(\d{1,2})\s*[:hH]\s*(\d{2})?", re.I)


def texto(m):
    p = m.get("text")
    p = p if isinstance(p, list) else [p]
    t = "".join(x if isinstance(x, str) else str((x or {}).get("text") or "") for x in p)
    return INVISIVEIS.sub("", t).replace("\u00a0", " ").strip()


def postada(m):
    if m.get("date_unixtime"):
        return dt.datetime.fromtimestamp(int(m["date_unixtime"]), RJ)
    return dt.datetime.fromisoformat(m["date"]).replace(tzinfo=RJ)


def escrito(t, quando):
    """Data e hora escritas no texto; sem ano, vale o da postagem. None se faltar uma delas ou for ilegível."""
    d, h = DATA.search(t), HORA.search(t)
    try:
        ano = int(d[3]) if d and d[3] else quando.year
        return dt.datetime(ano + 2000 if ano < 100 else ano, int(d[2]), int(d[1]), int(h[1]), int(h[2] or 0), tzinfo=RJ)
    except (TypeError, ValueError):
        return None


def reconhecer(m):
    """Mensagem exportada → informativo com texto, ou None."""
    if m.get("type") != "message":
        return None
    limpo = re.sub(r"[*_]", "", texto(m))
    t = TITULO.search(limpo[:300])
    if not t or OUTRA_SERIE.search(t[1]) or "SIMULADO" in limpo[:300].upper():
        return None
    n, quando = NUMERO.search(t[1]), postada(m)
    n = n if n and int(n[1]) else None
    resto = limpo[t.start(1) + (n.end() if n else 0):]
    if len(resto) <= 60 or not CORPO.search(resto):
        return None
    ano = int(n[2]) if n and n[2] else quando.year
    return {"numero": int(n[1]) if n else None, "ano": ano + 2000 if ano < 100 else ano, "quando": quando, "texto": limpo, "escrito": escrito(limpo, quando)}


def hora_confere(r, q):
    h = HORA.search(r["texto"])
    if not h:
        return False
    dif = abs(int(h[1]) * 60 + int(h[2] or 0) - q.hour * 60 - q.minute)
    return min(dif, 1440 - dif) <= 15


def _justa(r, q):
    return q - 10 * MIN <= r["quando"] <= q + 30 * MIN


def _versao(rs, base):
    """A mais próxima ou, se foi corrigida em até 20 minutos, a correção. Devolve (escolhida, todas as versões)."""
    v = [r for r in rs if base["quando"] <= r["quando"] <= base["quando"] + 20 * MIN]
    return v[-1], v


def classificar(planilha, grupos):
    """`planilha`: conteúdo de informativos_planilha.json. `grupos`: listas de mensagens, a principal primeiro. → (itens, dúvidas)."""
    alvo = {(i["ano"], i["numero"]): dt.datetime.fromisoformat(i["quando"]).astimezone(RJ) for i in planilha["informativos"]}
    fila = {(p["ano"], p["numero"]) for p in planilha.get("pendentes", [])}
    todas, por = [], defaultdict(list)
    for msgs in grupos:
        rs = sorted(filter(None, map(reconhecer, msgs)), key=lambda r: r["quando"])
        ja = set(por)  # do segundo grupo em diante entra só número que falta
        for r in rs:
            k = (r["ano"], r["numero"])
            if r["numero"] is None or k not in ja:
                r["id"] = len(todas)
                todas.append(r)
                if r["numero"]:
                    por[k].append(r)
    perto_de = lambda q: lambda r: abs(r["quando"] - q)  # noqa: E731
    achados, usadas = {}, set()  # chave → (escolhida, versões)
    for k, q in alvo.items():
        perto = [r for r in por.get(k, []) if q - 180 * MIN <= r["quando"] <= q + 1440 * MIN]
        if perto:
            achados[k] = _versao(perto, min(perto, key=perto_de(q)))
            if _justa(achados[k][0], q) or _justa(achados[k][1][0], q):
                usadas |= {r["id"] for r in achados[k][1]}
    trocado = {}
    for _ in range(3):  # um número que perde a mensagem pode achar a sua na volta seguinte
        for k in sorted(alvo, key=alvo.get):
            if k in achados or k in trocado:
                continue
            q = alvo[k]
            c = [r for r in todas if r["id"] not in usadas and (r["ano"], r["numero"]) != k and _justa(r, q) and hora_confere(r, q)]
            if not c:
                continue
            base = min(c, key=perto_de(q))
            trocado[k] = _versao([r for r in c if r["numero"] == base["numero"]], base)
            ids = {r["id"] for r in trocado[k][1]}
            usadas |= ids
            for x in [x for x, (_e, v) in achados.items() if ids & {r["id"] for r in v}]:
                del achados[x]  # a hora mostra que a mensagem é de outro número

    itens, duvidas, vistas = [], [], {r["id"] for _e, v in [*achados.values(), *trocado.values()] for r in v}

    def anotar(k, r, motivo):
        vistas.update({r["id"]} if r else ())
        duvidas.append({"ano": k[0], "numero": k[1], "planilha": f"{alvo[k]:%d/%m/%Y %H:%M}" if k in alvo else "", "postado": f"{r['quando']:%d/%m/%Y %H:%M}" if r else "",
                        "escrito_no_texto": f"{r['escrito']:%d/%m/%Y %H:%M}" if r and r["escrito"] else "", "motivo": motivo})

    def incluir(k, r, situacao, quando):
        vistas.add(r["id"])
        if PESSOAL.search(r["texto"]):
            return anotar(k, r, "tem telefone ou perfil no texto")
        itens.append({"ano": k[0], "numero": k[1], "situacao": situacao, "planilha": alvo[k].isoformat() if k in alvo else None, "quando": quando.isoformat(),
                      "postado": r["quando"].isoformat(), "texto": r["texto"]})

    certos = {}
    for k, (r, v) in achados.items():
        if _justa(r, alvo[k]) or _justa(v[0], alvo[k]) or hora_confere(r, alvo[k]):
            certos[k] = r["quando"]
            incluir(k, r, "texto", alvo[k])
        else:
            anotar(k, r, "mesmo número, mas a hora do texto e a da postagem diferem da planilha")
    for k, (r, _v) in trocado.items():
        incluir(k, r, "numero_trocado", alvo[k])

    def na_sequencia(k, r):
        antes = [n for a, n in certos if a == k[0] and n < k[1]]
        depois = [n for a, n in certos if a == k[0] and n > k[1]]
        return (not antes or certos[(k[0], max(antes))] <= r["quando"]) and (not depois or r["quando"] <= certos[(k[0], min(depois))])

    def coerente(r):
        return r["escrito"] is not None and -15 * MIN <= r["quando"] - r["escrito"] <= 60 * MIN

    primeira, ultima = min((r["quando"] for r in todas), default=None), max(alvo.values(), default=None)
    for k, q in alvo.items():
        if k in achados or k in trocado:
            continue
        rs = [r for r in por.get(k, []) if r["id"] not in usadas]
        if not rs:
            if primeira and q >= primeira:
                anotar(k, None, "sem mensagem correspondente no grupo")
            continue
        r, v = _versao(rs, min(rs, key=perto_de(q)))
        vistas |= {x["id"] for x in v}
        if not (coerente(r) and hora_confere(r, q) and na_sequencia(k, r)):
            anotar(k, r, "data ou hora diferente da planilha")
            continue
        dias = [dt.datetime.combine(r["quando"].date() + dt.timedelta(days=d), q.timetz()) for d in (-1, 0, 1)]
        incluir(k, r, "data_corrigida", min(dias, key=lambda x: abs(x - r["quando"])))
    soltos = [q for k, q in alvo.items() if k not in certos and k not in trocado]
    for k, todos in por.items():
        rs = [r for r in todos if r["id"] not in usadas]
        if k in alvo or not rs:
            continue
        bons = [r for r in rs if na_sequencia(k, r)]
        r, v = _versao(bons, bons[0]) if bons else (rs[-1], rs[-1:])
        vistas |= {x["id"] for x in v}
        if r["quando"] > ultima:
            anotar(k, r, "posterior à planilha: já deve estar no painel")
        elif not bons:
            anotar(k, r, "fora da sequência dos números")
        elif len(bons) > len(v):
            anotar(k, r, "número usado mais de uma vez na mesma faixa de datas")
        elif not coerente(r) or r["quando"].year != k[0]:
            anotar(k, r, "data ou hora do texto não confere com a postagem")
        elif any(_justa(r, q) for q in soltos):
            anotar(k, r, "pode ser um informativo da planilha com outro número")
        else:
            incluir(k, r, "sem_data" if k in fila else "incluido", r["escrito"])
    for r in todas:
        if r["id"] not in vistas:
            anotar((r["ano"], r["numero"] or 0), r, "outra postagem com o mesmo número" if r["numero"] else "sem número")
    for k in sorted(fila - set(por)):
        anotar(k, None, "sem mensagem correspondente no grupo")
    ordem = lambda x: (x["ano"], x["numero"])  # noqa: E731
    return sorted(itens, key=ordem), sorted(duvidas, key=ordem)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("planilha")
    a.add_argument("exportacoes", nargs="+")
    a.add_argument("--saida", required=True)
    o = a.parse_args()
    ler = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))  # noqa: E731
    itens, duvidas = classificar(ler(o.planilha), [ler(p)["messages"] for p in o.exportacoes])
    saida = Path(o.saida)
    saida.mkdir(parents=True, exist_ok=True)
    (saida / "informativos_textos.json").write_text(json.dumps(itens, ensure_ascii=False), encoding="utf-8")
    with open(saida / "duvidas.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, ["ano", "numero", "planilha", "postado", "escrito_no_texto", "motivo"], delimiter=";")
        w.writeheader()
        w.writerows(duvidas)
    for (ano, s), n in sorted(Counter((x["ano"], x["situacao"]) for x in itens).items()):
        print(f"{ano};{s};{n}")
    print("total:", dict(Counter(x["situacao"] for x in itens)), "| dúvidas:", dict(Counter(x["motivo"] for x in duvidas)))
    print(f"arquivos em {saida} (ficam neste computador)")


if __name__ == "__main__":
    main()
