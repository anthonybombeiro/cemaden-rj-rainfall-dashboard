"""
Conectores para duas fontes distintas de pluviômetros:

1. `CemadenRJConnector` — página pública do Sistema de Alerta e Alarme
   Sonoro (rede de sirenes do estado), hospedado no domínio do CBMERJ mas
   operado pelo CEMADEN-RJ (confirmado pelo usuário — diretor do
   CEMADEN-RJ — em setembro/2026: o CBMERJ só empresta domínio/servidor,
   ambos são órgãos da mesma Secretaria de Estado de Defesa Civil).
   `ConsultaPluviometros?cmd=dadosPluviometros` → só CEMADEN-RJ (~85
   estações, rede PRÓPRIA do estado — o pedido original deste projeto).
   Colunas: Redec, Cidade, Estação, 3 Min, 15 Min, 1 Hora, 4 Horas,
   12 Horas, 24 Horas, 48 Horas, 72 Horas, 96 Horas, 1 Mês, Data e Hora.
   Sem código de estação nem lat/lon — aproximamos pelo centroide do
   município (ver `_centroide_municipio`). Página HTML pública, SEM
   login.

2. `CemadenMcticConnector` — API JSON pública e oficial do próprio
   CEMADEN nacional (`resources.cemaden.gov.br`), achada investigando de
   onde o portal de sirenes do CEMADEN-RJ tira o dado do CEMADEN
   nacional (pedido do usuário, setembro/2026). O portal de sirenes tem
   uma página dedicada (`ConsultaPluviometros?cmd=dadosPluviometrosCemaden`)
   que faz scraping de HTML do mesmo dado — mas achamos a fonte
   verdadeira ao ler o JS da página pública
   `resources.cemaden.gov.br/graficos/interativo/grafico_CEMADEN.php?uf=RJ`
   (usada pelo próprio CEMADEN nacional pra exibir o gráfico interativo
   por UF): ela chama `getJson2.php?uf=RJ`, que é JSON puro, público, sem
   login, MELHOR que a página do CBMERJ nos 3 aspectos que importam:
     - 395 estações (vs. 247 na página raspada) — mais completo;
     - `codibge` = código IBGE exato do município (não precisa casar por
       nome, elimina risco de erro de acentuação/grafia);
     - `idestacao` = ID numérico único e estável do CEMADEN nacional —
       usado direto como `external_id`, sem precisar inventar chave.
   `tipoestacao` classifica o tipo de PCD (Plataforma de Coleta de
   Dados): 1 = pluviométrica (a maioria, ~356 das 395 estações de RJ),
   10 = geotécnica (nomes com sufixo "GEO"), 3 = hidrológica/nível de rio
   (nomes tipo "Rio X"), 4 = poucas, sem valor — só usamos `tipoestacao
   == 1` aqui, que é o que interessa pra chuva.

   O cabeçalho da tabela da própria página do CEMADEN nacional diz
   "Data (Horário UTC)" — `datahoraUltimovalor` já vem em UTC, ao
   contrário das páginas do portal de sirenes (que são hora local de
   Brasília). Formato: "DD/MM/AA HH:MM" (ano com 2 dígitos, sem
   segundos).

29/12/2026: as estações do CEMADEN nacional passaram a usar a posição EXATA
publicada no mapa interativo (ver `_fetch_posicoes`). O texto abaixo vale para a
tabela do CBMERJ e, no CEMADEN nacional, só para estação sem posição no mapa.

SEM latitude/longitude exata — aproximamos com o centroide do
município (`ingestion/data/rj_municipios_centroides.json`, calculado a
partir da malha do IBGE, com chave dupla: nome normalizado E código IBGE
— ver frontend/src/lib/geo.ts pro equivalente do lado do frontend).
`raw_metadata["coordenadas_aproximadas"]` fica True pra deixar isso
rastreável — não é a posição exata do pluviômetro, é o centro do
município. Dá pra estação aparecer no mapa, mas não usar isso pra nada
que precise de precisão de local.

O valor que guardamos como `chuva_mm` é sempre o da MENOR janela
disponível em cada fonte ("15 Min" pro CEMADEN-RJ via CBMERJ,
`ultimovalor` pro CEMADEN nacional via `getJson2.php` — telemetria de
PCD costuma reportar a cada ~10-15min, então tratamos como chuva NA
JANELA daquela leitura, tipo "balde", igual Alerta Rio/INMET — ver
`PRECIPITACAO_BUCKET_SOURCES` em `api/views.py`). As janelas maiores que
as APIs já entregam prontas (1h/6h/12h/24h/48h/72h/96h, ...) NÃO são
usadas diretamente — preferimos deixar nosso próprio endpoint de
acumulado (que soma os valores da menor janela ao longo do tempo)
calcular do jeito consistente com as outras fontes, mesmo que isso
signifique um "aquecimento" de até 4 dias pra 96h ficar completo.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import re
import time
import unicodedata
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from core.models import Reading, Station

from .base import BaseConnector

logger = logging.getLogger("ingestion")

BASE_URL = "http://sirene.cbmerj.rj.gov.br:8080/sirenesestadorj/ConsultaPluviometros"
URL_CEMADEN_RJ = f"{BASE_URL}?cmd=dadosPluviometros"

# API JSON pública e oficial do CEMADEN nacional (não é mais a página
# raspada do portal do CBMERJ — ver docstring do módulo).
URL_CEMADEN_NACIONAL_JSON = "https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=RJ"
TIPOESTACAO_PLUVIOMETRICA = 1

# `tipoestacao` do getJson2.php do CEMADEN Nacional -> (sufixo que a Rede Salvar
# usa no nome, tipo de estacao nosso). Confirmado em 03/10/2026 nas 395
# estacoes do RJ: 1 = pluviometrica (356, "[A/B]"), 3 = hidrologica (10, "[H]"),
# 10 = geotecnica (26, "[G]"), 4 = 3 estacoes sem nenhum dado (ignoradas).
# Estacoes H e G tambem medem chuva (tem `ultimovalor`/`acc*`), mas NAO trazem
# nivel de rio nesse JSON - por isso entram como `outro` (nao poluem a aba
# Hidrologicos, que depende de nivel), identificadas por `raw_metadata`.
TIPOS_CEMADEN = {
    1: ("A/B", Station.StationType.PLUVIOMETRICA),
    3: ("H", Station.StationType.OUTRO),
    10: ("G", Station.StationType.OUTRO),
}
# Janelas de acumulado oficial que o JSON entrega (nao ha 120 h aqui, so na
# Rede Salvar autenticada).
JANELAS_OFICIAIS_H = (1, 3, 6, 12, 24, 48, 72, 96)
# Janelas guardadas em `AcumuladoOficial` (historico, 1x por hora por estacao).
JANELAS_HISTORICO_H = (1, 24, 96)

# O codigo oficial da estacao (ex.: "330580209A") NAO vem no getJson2 - so na
# API publica do mapa interativo, 1 chamada por estacao. E estavel, entao e
# buscado aos poucos (orcamento de tempo por rodada) e guardado no metadata.
URL_MAPSERVICES_ESTACAO = "https://mapservices.cemaden.gov.br/MapaInterativoWS/resources/horario/{id}/1"
ORCAMENTO_COD_S = 10.0

# Posição exata de cada estação: arquivos públicos que alimentam o mapa interativo do CEMADEN
# (mapainterativo.cemaden.gov.br), um por tipo, do Brasil inteiro (o 1º tem ~2 MB). Mesmo `idestacao` do getJson2.
# Formato JSONP: `estacoes([{"estacao": [{idestacao, latitude, longitude, codestacao, uf, ...}]}])`.
# Posição quase não muda: baixados 1x por dia, ou quando aparece estação nova.
URLS_POSICOES = (
    "https://resources.cemaden.gov.br/dados/311_24.json",  # pluviométricas (em 29/12/2026 trazia também H e G)
    "https://resources.cemaden.gov.br/dados/327mi_24.json",  # hidrológicas
    "https://resources.cemaden.gov.br/dados/333_24.json",  # geotécnicas
)
VALIDADE_POSICAO = dt.timedelta(hours=24)
NOVA_TENTATIVA_POSICAO = dt.timedelta(hours=1)  # depois de falha no download, para não insistir a cada 5 min
# Retângulo do estado do RJ com folga: posição fora dele é erro da fonte e não é usada.
RJ_LAT, RJ_LON = (-23.6, -20.6), (-45.1, -40.7)

TZ_RJ = ZoneInfo("America/Sao_Paulo")

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    ),
}

_CENTROIDES_PATH = Path(__file__).resolve().parent.parent / "data" / "rj_municipios_centroides.json"
_centroides_cache: dict[str, list[float]] | None = None

# Cache só pra evitar buscar a mesma página HTML duas vezes dentro do
# MESMO processo — fetch_stations() e fetch_readings() são chamados em
# sequência por BaseConnector.run() e parseiam a mesma tabela. Não
# sobrevive entre requisições diferentes (cada ingest roda num processo
# CGI novo em produção), então não precisa de expiração por tempo.
_tabela_cache: dict[str, list[dict]] = {}


def _normaliza(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode("ascii")
    return " ".join(sem_acento.upper().split())


def _centroide_municipio(cidade: str) -> tuple[float, float] | None:
    global _centroides_cache
    if _centroides_cache is None:
        _centroides_cache = json.loads(_CENTROIDES_PATH.read_text(encoding="utf-8"))
    par = _centroides_cache.get(_normaliza(cidade))
    if par is None:
        return None
    return par[0], par[1]


def _centroide_por_codibge(codibge: int | str) -> tuple[float, float] | None:
    """Mesmo arquivo de centroides do `_centroide_municipio`, mas
    buscando pela chave de código IBGE (`codarea`) em vez do nome — o
    JSON do CEMADEN nacional já vem com o código exato, então evitamos
    o risco de nome/acentuação não bater."""
    global _centroides_cache
    if _centroides_cache is None:
        _centroides_cache = json.loads(_CENTROIDES_PATH.read_text(encoding="utf-8"))
    par = _centroides_cache.get(str(codibge))
    if par is None:
        return None
    return par[0], par[1]


def _to_float(valor: str) -> float | None:
    texto = (valor or "").strip().replace(",", ".")
    if not texto or texto in ("-", "--"):
        return None
    try:
        return float(texto)
    except ValueError:
        return None


def _parse_data_hora(valor: str) -> dt.datetime | None:
    valor = (valor or "").strip()
    try:
        naive = dt.datetime.strptime(valor, "%d/%m/%Y %H:%M:%S")
    except ValueError:
        return None
    return naive.replace(tzinfo=TZ_RJ).astimezone(dt.timezone.utc)


def _parse_data_hora_utc(valor: str) -> dt.datetime | None:
    """Formato "DD/MM/AA HH:MM" (ano 2 dígitos, sem segundos) — a própria
    tabela do CEMADEN nacional rotula essa coluna como "Data (Horário
    UTC)", ao contrário das páginas do portal de sirenes (hora local),
    então aqui NÃO localizamos pra America/Sao_Paulo antes de converter."""
    valor = (valor or "").strip()
    try:
        naive = dt.datetime.strptime(valor, "%d/%m/%y %H:%M")
    except ValueError:
        return None
    return naive.replace(tzinfo=dt.timezone.utc)


def _baixar_tabela(url: str) -> str:
    resp = requests.get(url, headers=BROWSER_HEADERS, timeout=30)
    resp.raise_for_status()
    html = resp.content.decode("ISO-8859-1")
    m = re.search(r'id="chuva-limits".*?<tbody>(.*?)</tbody>', html, re.S)
    if m is None:
        raise ValueError(f"Tabela 'chuva-limits' não encontrada em {url} — layout pode ter mudado.")
    return m.group(1)


def _linhas_cruas(url: str) -> list[list[str]]:
    corpo = _baixar_tabela(url)
    linhas = []
    for tr in re.findall(r"<tr>\s*(.*?)</tr>", corpo, re.S):
        celulas = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        celulas = [re.sub(r"<[^>]+>", "", c).strip() for c in celulas]
        if celulas and celulas[0]:
            linhas.append(celulas)
    return linhas


def _fetch_tabela_cemaden_rj() -> list[dict]:
    """Colunas: Redec(0) Cidade(1) Estação(2) 3Min(3) 15Min(4) 1Hora(5) ..."""
    if URL_CEMADEN_RJ in _tabela_cache:
        return _tabela_cache[URL_CEMADEN_RJ]
    linhas = []
    for c in _linhas_cruas(URL_CEMADEN_RJ):
        if len(c) < 14:
            continue
        linhas.append(
            {
                "redec": c[0],
                "cidade": c[1],
                "estacao": c[2],
                "codigo": None,
                "chuva_15min": _to_float(c[4]),
                "atualizado_em": _parse_data_hora(c[13]),
            }
        )
    _tabela_cache[URL_CEMADEN_RJ] = linhas
    return linhas


def _fetch_cemaden_nacional_json() -> list[dict]:
    """Busca `getJson2.php?uf=RJ` e filtra só as PCDs pluviométricas
    (`tipoestacao == 1`) — as outras (geotécnica/hidrológica) não têm
    semântica de chuva."""
    if URL_CEMADEN_NACIONAL_JSON in _tabela_cache:
        return _tabela_cache[URL_CEMADEN_NACIONAL_JSON]
    resp = requests.get(URL_CEMADEN_NACIONAL_JSON, headers=BROWSER_HEADERS, timeout=30)
    resp.raise_for_status()
    registros = resp.json()
    linhas = [r for r in registros if r.get("tipoestacao") in TIPOS_CEMADEN]
    _tabela_cache[URL_CEMADEN_NACIONAL_JSON] = linhas
    return linhas


def _posicao_valida(lat, lon) -> tuple[float, float] | None:
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return None
    if RJ_LAT[0] <= lat <= RJ_LAT[1] and RJ_LON[0] <= lon <= RJ_LON[1]:
        return lat, lon
    return None


def _fetch_posicoes(ids: set[str]) -> tuple[dict[str, dict], bool]:
    """({idestacao: {"lat", "lon", "cod"}}, houve_falha) das estações `ids`, dos arquivos do mapa interativo. Para no primeiro
    arquivo que completar a lista, e também se o servidor não responde (o limite do cron é de 120 s)."""
    posicoes: dict[str, dict] = {}
    falhou = False
    for url in URLS_POSICOES:
        if ids <= posicoes.keys():
            break
        try:
            resp = requests.get(url, headers=BROWSER_HEADERS, timeout=(5, 20))
            resp.raise_for_status()
            texto = resp.content.decode("utf-8", "replace")
            blocos = json.loads(texto[texto.index("(") + 1 : texto.rindex(")")])
        except Exception as exc:  # noqa: BLE001 - segue com os outros arquivos
            logger.warning("cemaden_mctic: posições em %s indisponíveis: %s", url, exc)
            falhou = True
            if isinstance(exc, (requests.ConnectionError, requests.Timeout)):
                break
            continue
        for bloco in blocos:
            for e in bloco.get("estacao") or []:
                chave = str(e.get("idestacao"))
                posicao = _posicao_valida(e.get("latitude"), e.get("longitude"))
                if chave in ids and posicao:
                    posicoes.setdefault(chave, {"lat": posicao[0], "lon": posicao[1], "cod": e.get("codestacao")})
    return posicoes, falhou


class CemadenRJConnector(BaseConnector):
    """Rede PRÓPRIA de pluviômetros da CEMADEN-RJ, via página HTML pública
    do portal de sirenes (hospedado no domínio do CBMERJ)."""

    slug = "cemaden_rj"
    name = "CEMADEN-RJ — Rede Própria (via portal de sirenes)"
    website = URL_CEMADEN_RJ
    description = "Pluviômetros da rede própria da CEMADEN-RJ, via portal de sirenes (domínio do CBMERJ)."

    def _external_id(self, linha: dict) -> str:
        # Sem código oficial nessa página — chave sintética estável.
        return f"{_normaliza(linha['cidade'])}|{_normaliza(linha['estacao'])}"

    def fetch_stations(self) -> list[dict]:
        stations: dict[str, dict] = {}
        for linha in _fetch_tabela_cemaden_rj():
            centro = _centroide_municipio(linha["cidade"])
            if centro is None:
                logger.warning(
                    "%s: município '%s' sem centroide conhecido, estação '%s' ignorada.",
                    self.slug, linha["cidade"], linha["estacao"],
                )
                continue
            external_id = self._external_id(linha)
            lat, lon = centro
            stations[external_id] = {
                "external_id": external_id,
                "name": linha["estacao"],
                "municipality": linha["cidade"],
                "station_type": Station.StationType.PLUVIOMETRICA,
                "status": Station.Status.ATIVA,
                "latitude": lat,
                "longitude": lon,
                "altitude_m": None,
                "raw_metadata": {
                    "redec": linha["redec"],
                    "codigo_estacao": linha["codigo"],
                    "coordenadas_aproximadas": True,
                },
            }
        return list(stations.values())

    def fetch_readings(self, stations: list[dict]) -> list[dict]:
        readings = []
        for linha in _fetch_tabela_cemaden_rj():
            if linha["chuva_15min"] is None or linha["atualizado_em"] is None:
                continue
            readings.append(
                {
                    "external_id": self._external_id(linha),
                    "reading_type": Reading.ReadingType.CHUVA_MM,
                    "value": linha["chuva_15min"],
                    "timestamp": linha["atualizado_em"],
                    # raw_payload vai pra um JSONField — datetime não serializa.
                    "raw_payload": {**linha, "atualizado_em": linha["atualizado_em"].isoformat()},
                }
            )
        return readings


def _valor_oficial(x) -> float | None:
    """O JSON usa "-" (ou null) quando a estacao nao tem o acumulado."""
    if x is None or x == "" or x == "-":
        return None
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _buscar_cod_estacao(idestacao: int) -> str | None:
    resp = requests.get(URL_MAPSERVICES_ESTACAO.format(id=idestacao), headers=BROWSER_HEADERS, timeout=6)
    resp.raise_for_status()
    return (resp.json().get("estacao") or {}).get("codEstacao")


class CemadenMcticConnector(BaseConnector):
    """CEMADEN Nacional/MCTIC - via API JSON publica e oficial
    (`resources.cemaden.gov.br/graficos/interativo/getJson2.php`), nao
    mais a pagina raspada do portal de sirenes. Ver docstring do modulo
    pra como essa fonte foi encontrada e por que e melhor.

    03/10/2026: passou a trazer tambem as estacoes hidrologicas (H) e
    geotecnicas (G), guardar os acumulados OFICIAIS da fonte (retrato completo
    em `raw_metadata["acumulados_oficiais"]` + historico de 1/24/96 h em
    `AcumuladoOficial`), o codigo oficial da estacao e a qualificacao das
    leituras (`LeituraQualidade`)."""

    slug = "cemaden_mctic"
    name = "CEMADEN Nacional/MCTIC"
    website = "https://resources.cemaden.gov.br/graficos/interativo/grafico_CEMADEN.php?uf=RJ"
    description = "Pluviometros do CEMADEN nacional em RJ, via API JSON publica oficial (getJson2.php)."

    def _external_id(self, registro: dict) -> str:
        # idestacao e o ID numerico unico e estavel do CEMADEN nacional.
        return str(registro["idestacao"])

    def fetch_stations(self) -> list[dict]:
        # Codigos oficiais ja descobertos em rodadas anteriores (o metadata e
        # regravado a cada rodada, entao precisa ser carregado de volta).
        anteriores = {s.external_id: s for s in Station.objects.filter(source__slug=self.slug)}
        codigos = {k: (s.raw_metadata or {}).get("cod_estacao") for k, s in anteriores.items()}
        posicoes, proxima_consulta = self._posicoes(anteriores)
        inicio = time.monotonic()
        busca_ativa = True

        stations: dict[str, dict] = {}
        for registro in _fetch_cemaden_nacional_json():
            codibge = registro.get("codibge")
            centro = _centroide_por_codibge(codibge) if codibge is not None else None
            if centro is None:
                logger.warning(
                    "%s: codibge %r sem centroide conhecido, estacao '%s' (id %s) ignorada.",
                    self.slug, codibge, registro.get("nomeestacao"), registro.get("idestacao"),
                )
                continue
            external_id = self._external_id(registro)
            posicao = posicoes.get(external_id)
            lat, lon = (posicao["lat"], posicao["lon"]) if posicao else centro
            sufixo, tipo_nosso = TIPOS_CEMADEN[registro["tipoestacao"]]

            cod = codigos.get(external_id) or (posicao or {}).get("cod")
            if not cod and busca_ativa and time.monotonic() - inicio < ORCAMENTO_COD_S:
                try:
                    cod = _buscar_cod_estacao(registro["idestacao"])
                except Exception as exc:  # noqa: BLE001 - sem codigo a tabela usa o id numerico
                    logger.warning("%s: nao consegui buscar o codigo da estacao %s: %s", self.slug, external_id, exc)
                    busca_ativa = False  # nao gasta o orcamento repetindo uma falha de rede/TLS

            referencia = _parse_data_hora_utc(registro.get("datahoraUltimovalor", ""))
            stations[external_id] = {
                "external_id": external_id,
                "name": registro.get("nomeestacao") or f"PCD {registro['idestacao']}",
                "municipality": registro.get("cidade", ""),
                "station_type": tipo_nosso,
                "status": Station.Status.ATIVA,
                "latitude": lat,
                "longitude": lon,
                "altitude_m": None,
                "raw_metadata": {
                    "idestacao": registro["idestacao"],
                    "codibge": codibge,
                    "uf": registro.get("uf"),
                    "coordenadas_aproximadas": posicao is None,
                    "posicao_proxima_consulta": proxima_consulta.get(external_id),
                    "tipoestacao": registro["tipoestacao"],
                    "tipo_cemaden": sufixo,
                    "cod_estacao": cod,
                    "acumulados_oficiais": {
                        "referencia": referencia.isoformat() if referencia else None,
                        "ultimo": _valor_oficial(registro.get("ultimovalor")),
                        "acc": {str(j): _valor_oficial(registro.get(f"acc{j}hr")) for j in JANELAS_OFICIAIS_H},
                    },
                },
            }
        return list(stations.values())

    def _posicoes(self, anteriores: dict[str, Station]) -> tuple[dict[str, dict], dict[str, str]]:
        """Posição exata de cada estação e quando consultar de novo. Reaproveita a já gravada; só baixa os arquivos do mapa se
        há estação nunca consultada ou com a consulta vencida. Falha no download não apaga posição boa: vale a gravada."""
        from django.utils import timezone

        ids = {self._external_id(r) for r in _fetch_cemaden_nacional_json()}
        posicoes: dict[str, dict] = {}
        proxima: dict[str, str] = {}
        for chave in ids & anteriores.keys():
            st = anteriores[chave]
            meta = st.raw_metadata or {}
            proxima[chave] = meta.get("posicao_proxima_consulta") or ""
            if meta.get("coordenadas_aproximadas") is False:
                posicoes[chave] = {"lat": st.latitude, "lon": st.longitude, "cod": meta.get("cod_estacao")}

        agora = timezone.now()
        if all(proxima.get(chave, "") > agora.isoformat() for chave in ids):
            return posicoes, proxima
        novas, falhou = _fetch_posicoes(ids)
        posicoes.update(novas)
        espera = NOVA_TENTATIVA_POSICAO if falhou and not ids <= novas.keys() else VALIDADE_POSICAO
        return posicoes, dict.fromkeys(ids, (agora + espera).isoformat())

    def fetch_readings(self, stations: list[dict]) -> list[dict]:
        readings = []
        for registro in _fetch_cemaden_nacional_json():
            valor = registro.get("ultimovalor")
            timestamp = _parse_data_hora_utc(registro.get("datahoraUltimovalor", ""))
            if valor is None or timestamp is None:
                continue
            readings.append(
                {
                    "external_id": self._external_id(registro),
                    "reading_type": Reading.ReadingType.CHUVA_MM,
                    "value": float(valor),
                    "timestamp": timestamp,
                    # raw_payload vai pra um JSONField - ja e tudo str/int/float aqui.
                    "raw_payload": registro,
                }
            )
        return readings

    def pos_ingestao(self, station_objs: dict, station_dicts: list[dict], leituras_criadas: list) -> None:
        from django.utils import timezone

        from core.models import AcumuladoOficial, LeituraQualidade
        from core.qualidade import qualificar_chuva_intervalo

        # 1) Acumulados oficiais 1/24/96 h, uma vez por hora por estacao (a
        # 1a leitura de cada hora, minuto < 10) - nao infla o banco.
        for sd in station_dicts:
            snap = (sd.get("raw_metadata") or {}).get("acumulados_oficiais") or {}
            referencia = snap.get("referencia")
            estacao = station_objs.get(sd["external_id"])
            if not referencia or estacao is None:
                continue
            ref_dt = dt.datetime.fromisoformat(referencia)
            if ref_dt.minute >= 10:
                continue
            for janela in JANELAS_HISTORICO_H:
                valor = (snap.get("acc") or {}).get(str(janela))
                if valor is None:
                    continue
                AcumuladoOficial.objects.get_or_create(
                    station=estacao, janela_h=janela, referencia=ref_dt, defaults={"valor_mm": valor}
                )

        # 2) Qualificacao das leituras novas (so a excecao e gravada).
        agora = timezone.now()
        for rd, leitura in leituras_criadas:
            if rd["reading_type"] != Reading.ReadingType.CHUVA_MM:
                continue
            q = qualificar_chuva_intervalo(rd["value"], rd["timestamp"], agora)
            if q:
                LeituraQualidade.objects.get_or_create(
                    reading=leitura, defaults={"qualidade": q[0], "motivo": q[1]}
                )

        # 3) 18/12/2026: o `ultimovalor` é só o último pedaço do lote que a estação manda (gravávamos 37,5% da chuva oficial
        # em dezembro). O valor passa a ser a variação do oficial de 24 h, e de madrugada o dia anterior é fechado no total
        # oficial (ver core/reconciliacao_chuva.py).
        from core.reconciliacao_chuva import ajustar_leituras_novas, fechar_pendentes

        ajustar_leituras_novas(self.slug, leituras_criadas)
        fechar_pendentes(self.slug)
