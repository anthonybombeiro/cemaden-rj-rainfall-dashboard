"""Qualidade das águas do INEA pelo portal público SEIRHI: praias (balneabilidade) e águas interiores (IQA) — 24/12/2026.

https://seirhi.inea.rj.gov.br/publico e /publico/aguas-interiores não têm API pública (o portal anuncia "em breve"), mas a
própria página traz a lista completa dos pontos em JSON, dentro dos blocos `self.__next_f.push` do Next.js. Lê dali a
classificação oficial e as coordenadas do cadastro; nada é calculado nem adivinhado aqui.

Vai de carona no cron de Niterói e grava dois arquivos públicos na pasta do site (`settings.SEIRHI_DIR`), que o painel lê:
`balneabilidade-inea.json` e `aguas-interiores-inea.json`. `seirhi-estado.json` guarda a última tentativa e os erros.
Se a página mudar de formato, a rodada falha e o arquivo anterior fica como está. Detalhes: docs/balneabilidade-inea.md.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import os
import re
from pathlib import Path

import requests
from django.conf import settings

logger = logging.getLogger("ingestion")

BASE = "https://seirhi.inea.rj.gov.br"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
}
# Mesmo pacote de certificados do radar do INEA: o servidor deles não envia o certificado intermediário.
CA_BUNDLE = str(Path(settings.BASE_DIR) / "api" / "certs" / "inea-ca-bundle.pem")
TIMEOUT = (10, 30)
INTERVALO_OK = dt.timedelta(hours=3)
INTERVALO_ERRO = dt.timedelta(minutes=30)
ESTADO = "seirhi-estado.json"

# As praias vêm só com a posição no mapa do portal (x e y de 0 a 100). Esta é a moldura do mapa, tirada do código do portal e
# conferida com os 448 pontos de águas interiores, que trazem x, y, latitude e longitude (diferença zero em 24/12/2026).
LON_MIN, LON_MAX, LAT_MIN, LAT_MAX = -44.8893, -40.961, -23.3676, -20.7659
# Menos pontos que isto = a página mudou de formato ou veio pela metade (em 24/12/2026: 299 e 448).
MIN_PRAIAS, MIN_INTERIORES = 150, 200

BLOCO = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)')


def _agora() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def pontos_da_pagina(html: str) -> list[dict]:
    """Lista `pontos` embutida na página."""
    dados = "".join(json.loads(b) for b in BLOCO.findall(html))
    inicio = dados.find('"pontos":[')
    if inicio < 0:
        raise ValueError("lista de pontos não encontrada na página do SEIRHI")
    lista, _ = json.JSONDecoder().raw_decode(dados, inicio + len('"pontos":'))
    return [p for p in lista if isinstance(p, dict)]


def _data(valor) -> dt.date | None:
    try:
        return dt.date.fromisoformat(str(valor or "")[:10])
    except ValueError:
        return None


def _data_br(d: dt.date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else ""


def _posicao(lat, lon) -> dict:
    lat, lon = float(lat), float(lon)
    if not (LAT_MIN - 0.1 <= lat <= LAT_MAX + 0.1 and LON_MIN - 0.1 <= lon <= LON_MAX + 0.1):
        raise ValueError("ponto fora do RJ")
    return {"lat": round(lat, 6), "lon": round(lon, 6)}


def montar_praias(brutos: list[dict]) -> dict:
    pontos, sem, ignorados, ultima = [], [], 0, None
    for p in brutos:
        try:
            estado, coleta = p["estado"], _data(p.get("ultimaColeta"))
            item = {
                "codigo": p["id"],
                "praia": p["praiaNome"].split(" · ")[0],  # o portal repete o município em nomes comuns ("Forte · Cabo Frio")
                "municipio": p["municipio"],
                "regiao": p.get("rhId") or "",
                **_posicao(LAT_MAX - float(p["y"]) / 100 * (LAT_MAX - LAT_MIN), LON_MIN + float(p["x"]) / 100 * (LON_MAX - LON_MIN)),
                "data": _data_br(coleta),
            }
            if estado in ("propria", "impropria"):
                pbp = p.get("pctProprios12m")
                item.update(
                    propria=estado == "propria",
                    interditada=p.get("interditada") is True,
                    boletins12m=int(p.get("boletins12m") or 0),
                    proprias12m=None if pbp is None else round(float(pbp) * 100),
                )
                pontos.append(item)
            elif estado == "insuficiente":
                item["amostrado"] = p.get("houveAmostragem") is True
                sem.append(item)
            else:
                raise ValueError(f"situação desconhecida: {estado}")
        except (KeyError, TypeError, ValueError, AttributeError):
            ignorados += 1
            continue
        if coleta and (ultima is None or coleta > ultima):
            ultima = coleta
    if len(pontos) < MIN_PRAIAS:
        raise ValueError(f"só {len(pontos)} praias classificadas na página do SEIRHI")
    return {
        "boletim": f"INEA/SEIRHI, coletas recebidas até {_data_br(ultima)}",
        "url": f"{BASE}/publico",
        "pontos": pontos,
        "sem_classificacao": sem,
        "ignorados": ignorados,
    }


def _indice(p: dict, tipo: str) -> dict | None:
    for i in p.get("indices") or []:
        if i.get("tipo") == tipo and i.get("status") == "calculado" and i.get("valor") is not None and i.get("faixa"):
            return {"valor": i["valor"], "faixa": i["faixa"]}
    return None


def montar_interiores(brutos: list[dict]) -> dict:
    """Todos os pontos com alguma coleta, inclusive as antigas (o painel marca as de mais de 1 ano). Sem coleta nenhuma, só conta."""
    pontos, sem_coleta, ignorados, ultima = [], 0, 0, None
    for p in brutos:
        try:
            coleta = _data(p.get("ultimaColeta"))
            if coleta is None:
                sem_coleta += 1
                continue
            pontos.append({
                "codigo": p["codigo"],
                "id": p["id"],
                "corpo": p["corpoDagua"],
                "tipo": p["tipo"],
                "municipio": p["municipio"],
                "regiao": p.get("rhId") or "",
                **_posicao(p["lat"], p["lon"]),
                "data": _data_br(coleta),
                "nsf": _indice(p, "NSF"),
                "ccme": _indice(p, "CCME"),
                # arredonda só o resíduo de ponto flutuante do portal (220.00000000000003)
                "parametros": [
                    {"nome": q["nome"], "valor": round(float(q["valor"]), 4), "unidade": (q.get("unidade") or "").strip("-")}
                    for q in p.get("parametros") or [] if q.get("valor") is not None
                ],
            })
        except (KeyError, TypeError, ValueError):
            ignorados += 1
            continue
        if ultima is None or coleta > ultima:
            ultima = coleta
    if len(brutos) < MIN_INTERIORES or not pontos or ignorados > len(brutos) / 4:
        raise ValueError(f"página de águas interiores incompleta ({len(brutos)} pontos, {ignorados} não lidos)")
    return {
        "boletim": f"INEA/SEIRHI, coletas recebidas até {_data_br(ultima)}",
        "url": f"{BASE}/publico/aguas-interiores",
        "pontos": pontos,
        "sem_coleta": sem_coleta,
        "ignorados": ignorados,
    }


FONTES = {
    "praias": ("/publico", montar_praias, "balneabilidade-inea.json"),
    "águas interiores": ("/publico/aguas-interiores", montar_interiores, "aguas-interiores-inea.json"),
}


def _gravar(caminho: Path, dados: dict) -> None:
    """Grava ao lado e troca de uma vez: quem está lendo nunca pega o arquivo pela metade."""
    tmp = caminho.with_name(caminho.name + ".tmp")
    tmp.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, caminho)


def _vencido(caminho: Path) -> bool:
    try:
        estado = json.loads(caminho.read_text(encoding="utf-8"))
        tentado = dt.datetime.fromisoformat(estado["tentado_em"])
        return _agora() - tentado >= (INTERVALO_ERRO if estado["erros"] else INTERVALO_OK)
    except (OSError, KeyError, TypeError, ValueError):
        return True


def sincronizar_se_vencido() -> str | None:
    """Lê as duas páginas a cada 3 h (30 min depois de uma falha). None = ainda não é hora ou não é o servidor do painel."""
    pasta = Path(settings.SEIRHI_DIR)
    if not pasta.is_dir() or not _vencido(pasta / ESTADO):
        return None
    # Marca a tentativa antes de começar: a próxima rodada do cron (5 min) não repete a leitura em paralelo.
    estado = {"tentado_em": _agora().isoformat(), "erros": {"rodada": "em andamento"}}
    _gravar(pasta / ESTADO, estado)
    erros, resumo = {}, []
    for nome, (rota, montar, arquivo) in FONTES.items():
        try:
            r = requests.get(BASE + rota, headers=HEADERS, timeout=TIMEOUT, verify=CA_BUNDLE)
            r.raise_for_status()
            r.encoding = "utf-8"
            dados = montar(pontos_da_pagina(r.text))
            _gravar(pasta / arquivo, {**dados, "lido_em": _agora().strftime("%Y-%m-%dT%H:%MZ")})
            resumo.append(f"{nome}: {len(dados['pontos'])} pontos")
        except (requests.RequestException, OSError, ValueError) as exc:
            logger.warning("SEIRHI (%s): %s: %s", nome, exc.__class__.__name__, exc)
            # O arquivo é público: do erro de rede vai só o tipo (o texto completo fica no log).
            erros[nome] = str(exc) if type(exc) is ValueError else exc.__class__.__name__
            resumo.append(f"{nome}: falhou ({erros[nome]})")
    _gravar(pasta / ESTADO, {**estado, "erros": erros})
    return "; ".join(resumo)
