"""Alertas por município e previsão de riscos geo-hidrológicos do Cemaden Nacional (30/12/2026). Só leitura: nada é gravado no banco.

- Alertas: o arquivo que abastece o Painel de Alertas oficial (painelalertas.cemaden.gov.br), do Brasil inteiro, só com os que estão abertos.
  O robots.txt desse site pede que robôs não o leiam: por isso a leitura só acontece com CEMADEN_NACIONAL_ALERTAS_LIGADO=1 no .env.
- Previsão: página pública em gov.br, um boletim por dia (à tarde, para o dia seguinte) e uma atualização de madrugada, em texto e dois mapas.

Documentação: docs/avisos-outros-orgaos.md."""
from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

URL_PAINEL = "https://painelalertas.cemaden.gov.br/"
URL_ALERTAS = URL_PAINEL + "wsAlertas2"
URL_PREVISAO = "https://www.gov.br/cemaden/pt-br/assuntos/riscos-geo-hidrologicos"
# O final do endereço varia na fonte ("-1", "geo-hidrologicas", "geo-hidrologicosatualiza").
ITEM_RE = re.compile(r"\d{2}-\d{2}-\d{4}-previsao-de-riscos-geo-hidrologic[a-z0-9-]{0,40}")
TIMEOUT_S = 15
MAX_BOLETINS = 10

NIVEIS = {"moderado": "moderado", "alto": "alto", "muito alto": "muito_alto"}
# Regiões Geográficas Intermediárias do IBGE no RJ, que é como a previsão localiza o risco; municípios em frontend/src/lib/regioesIntermediariasRJ.ts.
REGIOES_RJ = {
    "Rio de Janeiro": r"(?<!estado do )Rio de Janeiro",
    "Volta Redonda - Barra Mansa": r"Volta Redonda",
    "Petrópolis": r"Petr[óo]polis",
    "Campos dos Goytacazes": r"Campos dos Goyta[ck]azes",
    "Macaé - Rio das Ostras - Cabo Frio": r"Maca[ée]",
}
_NIVEL_PREVISAO = re.compile(r"\b(MUITO ALTA|ALTA|MODERADA)\b")
_ORDEM_PREVISAO = {"MODERADA": "moderado", "ALTA": "alto", "MUITO ALTA": "muito_alto"}
_CITA_RJ = re.compile(r"Rio de Janeiro|fluminense|\bRJ\b")


def _tipo(evento: str) -> str:
    e = evento.lower()
    if "hidro" in e:
        return "hidrologico"
    if "massa" in e or "geol" in e:
        return "geologico"
    return "outro"  # tipo novo na fonte: aparece mesmo assim, com o texto original


def _numero(v) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def converter_alertas(bruto: dict) -> dict:
    """Formato da fonte → o da tela. Formato inesperado dá erro: "sem alertas" só vale quando a fonte de fato mandou uma lista vazia."""
    if not isinstance(bruto, dict) or not isinstance(bruto.get("alertas"), list):
        raise ValueError("formato inesperado nos alertas do Cemaden Nacional")
    alertas = []
    for a in bruto["alertas"]:
        evento = str(a.get("evento") or "").strip()
        nivel = str(a.get("nivel") or "").strip()
        alertas.append({
            "codigo": a["cod_alerta"],
            "tipo": _tipo(evento),
            "evento": evento[: -len(nivel) - 3] if nivel and evento.endswith(f" - {nivel}") else evento,
            "nivel": NIVEIS.get(nivel.lower(), ""),
            "nivel_texto": nivel,
            "municipio": str(a.get("municipio") or "").strip(),
            "uf": str(a.get("uf") or "").strip().upper(),
            "codibge": str(a.get("codibge") or ""),
            "latitude": _numero(a.get("latitude")),
            "longitude": _numero(a.get("longitude")),
            # Sem fuso na fonte: a tela mostra a hora como o painel oficial mostra.
            "aberto_em": str(a.get("datahoracriacao") or "")[:16],
            "atualizado_em": str(a.get("ult_atualizacao") or "")[:16],
        })
    ordem = {"muito_alto": 0, "alto": 1, "moderado": 2}
    alertas.sort(key=lambda x: x["aberto_em"], reverse=True)
    alertas.sort(key=lambda x: ordem.get(x["nivel"], 3))
    return {"atualizado": str(bruto.get("atualizado") or ""), "alertas": alertas}


def buscar_alertas() -> dict:
    r = requests.get(URL_ALERTAS, timeout=TIMEOUT_S)
    r.raise_for_status()
    return converter_alertas(r.json())


def _texto(el) -> str:
    return re.sub(r"\s+([,.;:])", r"\1", re.sub(r"\s+", " ", el.get_text(" ", strip=True)))


def _endereco_seguro(url: str) -> str:
    return url if url.startswith("https://www.gov.br/cemaden/") else ""


def ler_lista(html: str) -> list[dict]:
    """Boletins da página de listagem, do mais novo para o mais antigo (ordem da própria página)."""
    saida, vistos = [], set()
    for a in BeautifulSoup(html, "html.parser").select("h2.titulo a[href]"):
        item = a["href"].rstrip("/").rsplit("/", 1)[-1]
        if ITEM_RE.fullmatch(item) and item not in vistos:
            vistos.add(item)
            bloco = a.find_parent("li")
            chapeu = bloco.select_one(".subtitulo-noticia") if bloco else None  # "ATUALIZAÇÃO MADRUGADA"
            saida.append({"item": item, "titulo": _texto(a), "atualizacao": bool(chapeu and "atualiza" in _texto(chapeu).lower())})
    return saida[:MAX_BOLETINS]


def _parte_do_titulo(texto: str) -> str | None:
    """"Risco Hidrológico" / "Risco Geológico", mesmo com erro de digitação da fonte (em 27/12/2026 saiu "Risco Hidológico")."""
    m = re.match(r"Riscos? ([\w-]+)", texto, re.IGNORECASE)
    if not m or len(texto) >= 60:
        return None
    palavra = unicodedata.normalize("NFD", m.group(1).lower()).encode("ascii", "ignore").decode()
    for parte in ("hidrologico", "geologico"):
        # A primeira letra igual separa as duas partes e deixa de fora "Riscos Geo-Hidrológicos", o nome do boletim.
        if palavra[0] == parte[0] and SequenceMatcher(None, palavra, parte).ratio() >= 0.8:
            return parte
    return None


def resumo_rj(blocos: list[dict]) -> dict:
    """O que o boletim diz do RJ: {hidrologico|geologico: {encontrado, cita, regioes: {região: nível}, textos}}.

    A região vale quando aparece na lista de "Regiões Geográficas Intermediárias" de uma frase com nível, antes do motivo ("devido a…"). Citação do
    estado fora disso fica em `cita` e `textos`, sem pintar o mapa: quem lê decide."""
    saida = {t: {"encontrado": False, "cita": False, "regioes": {}, "textos": []} for t in ("hidrologico", "geologico")}
    niveis = list(_ORDEM_PREVISAO.values())
    atual = None
    for b in blocos:
        if parte := _parte_do_titulo(b["texto"]):
            atual = saida[parte]
            atual["encontrado"] = True
            continue
        if atual is None or b["tipo"] not in ("texto", "topico"):
            continue
        achou = False
        for frase in re.split(r"(?=Considera-se)", b["texto"]):
            nivel = _NIVEL_PREVISAO.search(frase)
            lista = re.search(r"Intermedi[áa]rias?\b(.*?)(?:\bdevido\b|\bem (?:decorrência|função|virtude|razão)\b|$)", frase, re.IGNORECASE)
            if not nivel or not lista:
                continue
            novo = _ORDEM_PREVISAO[nivel.group(1)]
            for regiao, padrao in REGIOES_RJ.items():
                if re.search(padrao, lista.group(1)):
                    achou = True
                    antes = atual["regioes"].get(regiao)
                    if antes is None or niveis.index(novo) > niveis.index(antes):
                        atual["regioes"][regiao] = novo
        if achou or _CITA_RJ.search(b["texto"]):
            atual["cita"] = True
            if b["tipo"] == "texto":
                atual["textos"].append(b["texto"])
    return saida


def ler_boletim(html: str, item: str) -> dict:
    """Página do boletim → blocos de texto simples e figuras (nenhum HTML da fonte vai para a tela)."""
    pagina = BeautifulSoup(html, "html.parser")
    corpo = pagina.find(attrs={"property": "rnews:articleBody"})
    if corpo is None:
        raise ValueError("texto do boletim não encontrado na página do Cemaden")
    base = f"{URL_PREVISAO}/{item}"
    blocos: list[dict] = []
    for el in corpo.find_all(["p", "li", "dl"]):
        if el.name == "dl":
            img, link, legenda = el.find("img"), el.find("a", href=True), el.find("dd")
            url = _endereco_seguro(urljoin(base, link["href"] if link else (img or {}).get("src", "")))
            if url:
                blocos.append({"tipo": "figura", "url": url, "texto": _texto(legenda) if legenda else ""})
            continue
        if el.find("dl") or el.find_parent("dl") or (el.name == "p" and el.find_parent("li")):
            continue
        if "callout" in (el.get("class") or []):  # convite para registrar ocorrências, igual em todos os boletins
            continue
        texto = _texto(el)
        if not texto:
            continue
        negrito = " ".join(_texto(s) for s in el.find_all(["strong", "b"]))
        tipo = "topico" if el.name == "li" else "titulo" if negrito == texto and len(texto) < 60 else "texto"
        blocos.append({"tipo": tipo, "texto": texto})
    if not blocos:
        raise ValueError("boletim do Cemaden sem texto")

    def rotulo(classe: str) -> str:
        el = pagina.select_one(f".{classe} .value")
        return _texto(el) if el else ""

    titulo = pagina.find("h1", class_="documentFirstHeading")
    return {
        "item": item, "titulo": _texto(titulo) if titulo else item, "url": base,
        "publicado": rotulo("documentPublished"), "atualizado": rotulo("documentModified"),
        "rj": resumo_rj(blocos), "blocos": blocos,
    }


def _pagina(url: str) -> str:
    r = requests.get(url, timeout=TIMEOUT_S)
    r.raise_for_status()
    r.encoding = "utf-8"
    return r.text


def buscar_lista() -> list[dict]:
    lista = ler_lista(_pagina(URL_PREVISAO))
    if not lista:
        raise ValueError("nenhum boletim na página do Cemaden")
    return lista


def buscar_boletim(item: str) -> dict:
    if not ITEM_RE.fullmatch(item):
        raise ValueError("boletim inválido")
    return ler_boletim(_pagina(f"{URL_PREVISAO}/{item}"), item)
