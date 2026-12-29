"""
Conector para a rede de estações "Alerta de Cheias" do INEA (Instituto
Estadual do Ambiente-RJ) — pluviômetros/linímetros (nível de rio),
combinando DUAS fontes públicas SEM login (dado pelo diretor da
CEMADEN-RJ em 2026-09-23, junto com um relato de tentativa anterior que
concluiu corretamente que "medições" e "cadastro das estações" são duas
fontes separadas — confirmado aqui):

  1. XML de leituras: `https://alertadecheias.inea.rj.gov.br/alertadecheias/dados.xml`
     (fallback por IP: `http://200.20.53.8/alertadecheias/dados.xml`, tentado
     só se o HTTPS falhar). 94 estações, mas SEM latitude/longitude — só
     `id` (código interno do INEA, formatos bem inconsistentes: pode ser
     numérico tipo "213042120" ou hex tipo "BE70A26C"), `nome`,
     `data_hora`, `dado_ultimo` (chuva no menor intervalo — bate com a
     coluna "15min" do mapa oficial), `chuva_1h`/`chuva_4h`/`chuva_24h`/
     `chuva_96h`/`chuva_30d` (acumulados prontos, não usados aqui — ver
     motivo em `_BaseCbmerjPluviometroConnector`/docs do projeto: a
     nossa própria agregação por Reading já cobre isso de forma
     consistente com as outras fontes), `nivel_rio` (nível do rio em
     metros — só numérico pra estações `tipo="Plu/Flu"`; pra `tipo="Plu"`
     vem o texto fixo "Estação pluviométrica" no lugar, sem nível).

  2. Página do mapa: `https://alertadecheias.inea.rj.gov.br/mapa.php` —
     SEM API/JSON por trás (diferente da Rede Salvar): as coordenadas de
     TODAS as estações (as 94, confirmado) vêm HARDCODED como chamadas
     `L.marker([lat, lon], ...)` dentro do HTML/JS inline da própria
     página. Cada marker tem nome da estação no popup e (pra 74 das 94)
     um link pra página individual (`alertadecheias/<código>.html`) —
     esse código individual é OUTRO esquema, diferente do `id` do XML
     (ex: XML `id="213042120"` vs link da mesma estação
     `alertadecheias/21304212020.html` — NÃO é o mesmo código, dá pra
     confirmar comparando dígito a dígito). Por isso a junção entre as
     duas fontes é feita pelo NOME normalizado da estação, não por
     código — testado e confirmado 100% de correspondência (94 de 94)
     entre as duas fontes por nome.

Sem município/bacia/rio na fonte (usuário já tinha percebido isso) — como
temos lat/lon EXATA da página do mapa, reconstruímos o município via
ponto-no-polígono contra a malha do IBGE que o projeto já usa
(`rj_municipios.geojson`, mesma fonte da coloração do mapa de risco),
em vez de tentar casar por nome (o nome da estação não é o nome do
município em ~30% dos casos). `raw_metadata["municipio_reconstruido"]`
fica True pra deixar isso rastreável.

`tipo="Plu"` (21 estações) → só chuva, sem nível de rio → tratamos como
`pluviometrica`. `tipo="Plu/Flu"` (73 estações) → chuva E nível de rio →
tratamos como `hidrologica` (é o propósito principal da rede "Alerta de
Cheias" do INEA), mas AINDA gera leitura de chuva também (não perde
dado, só a classificação do tipo de estação prioriza o nível).
"""

from __future__ import annotations

import datetime as dt
import logging
import re
import unicodedata
from zoneinfo import ZoneInfo

import requests
import urllib3

from core.models import Reading, Station
from core.municipios import municipio_por_coordenada
from core.outros_estados import INEA_MUNICIPIO_FIXO

from .base import BaseConnector, gravar_acumulados_oficiais

logger = logging.getLogger("ingestion")

# Ver comentário em _fetch_xml() sobre por que verify=False é necessário
# pra esse host específico — sem isso o urllib3 loga um warning a cada
# request, poluindo o log de ingestão à toa (já sabemos e documentamos).
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

URL_XML_HTTPS = "https://alertadecheias.inea.rj.gov.br/alertadecheias/dados.xml"
URL_XML_HTTP_IP = "http://200.20.53.8/alertadecheias/dados.xml"
URL_MAPA = "https://alertadecheias.inea.rj.gov.br/mapa.php"
# 22/12/2026: o INEA tirou o dados.xml do ar (404 desde ~10h15) e reorganizou o site. As leituras
# continuam públicas nas tabelas por Região Hidrográfica (mesmas colunas do XML: último, 1h, 4h,
# 24h, 96h, 30d e nível). Usadas como reserva automática quando o XML falha.
URL_REGIOES_BASE = "https://alertadecheias.inea.rj.gov.br/dados/"
MAX_DIAS_LINHA_REGIAO = 3
REGIOES_INEA = (
    "baia_da_ilha_grande",
    "baia_de_guanabara",
    "baixo_paraiba_do_sul_e_itabapoana",
    "guandu",
    "lagos_sao_joao",
    "macae_e_das_ostras",
    "medio_paraiba_do_sul",
    "piabanha",
    "rio_dois_rios",
)
TZ_RJ = ZoneInfo("America/Sao_Paulo")

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    ),
}

# Cache só pra evitar buscar a mesma fonte duas vezes dentro do MESMO
# processo (fetch_stations() e fetch_readings() usam as duas fontes) —
# mesma lógica de `_tabela_cache` em cemaden_rj_pluviometros.py.
_cache: dict[str, object] = {}


def _normaliza(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode("ascii")
    return " ".join(sem_acento.upper().split())


def _to_float(valor) -> float | None:
    try:
        return float(str(valor).strip().replace(",", "."))
    except (TypeError, ValueError):
        return None


def _parse_data_hora(valor: str) -> dt.datetime | None:
    valor = (valor or "").strip()
    try:
        naive = dt.datetime.strptime(valor, "%d/%m/%Y %H:%M")
    except ValueError:
        return None
    return naive.replace(tzinfo=TZ_RJ).astimezone(dt.timezone.utc)


def _fetch_xml() -> str:
    if "xml" in _cache:
        return _cache["xml"]
    # verify=False DE PROPÓSITO, só pra esse host: o servidor do INEA
    # manda uma cadeia de certificado que o `certifi` do Python não
    # reconhece — "unable to get local issuer certificate", reproduzido
    # tanto local (Windows) quanto em produção (Linux/HostGator).
    # Confirmado que é problema da cadeia deles (não da nossa rede):
    # `curl` sem flag nenhuma funciona liso, porque usa a confiança do
    # SO (Windows/Linux trazem mais raízes que o certifi, provavelmente
    # cobrindo a cadeia ICP-Brasil — comum em .gov.br faltar um
    # intermediário no que o servidor manda). Fonte pública/só-leitura
    # (dado aberto de chuva/nível de rio, sem autenticação nem dado
    # sensível), então o risco de desabilitar a verificação aqui é
    # limitado — mesmo assim, escopado só pra esse fetch, não é global.
    try:
        resp = requests.get(URL_XML_HTTPS, headers=BROWSER_HEADERS, timeout=(10, 40), verify=False)
        resp.raise_for_status()
        texto = resp.content.decode("utf-8")
    except Exception as exc_https:  # noqa: BLE001
        logger.warning("INEA: HTTPS falhou (%s), tentando fallback por IP.", exc_https)
        try:
            resp = requests.get(URL_XML_HTTP_IP, headers=BROWSER_HEADERS, timeout=(8, 30))
            resp.raise_for_status()
            texto = resp.content.decode("utf-8")
        except Exception as exc_ip:  # noqa: BLE001
            raise RuntimeError(f"HTTPS falhou ({exc_https!r}) E fallback por IP falhou ({exc_ip!r})") from exc_ip
    _cache["xml"] = texto
    return texto


def _celulas(tr: str) -> list[str]:
    import html as _html

    return [_html.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]


def _fetch_leituras_regioes() -> dict[str, dict]:
    """Mesmo formato de `_fetch_leituras()`, lido das tabelas de dados/<regiao>.php.

    Colunas (17): 0 município, 1 curso d'água, 2 estação, 3 status do rio, 4 última leitura,
    5 status de monitoramento, 6 chuva último (15 min), 7 1h, 8 4h, 9 24h, 10 96h, 11 30d,
    12 nível último, 13 nível 15 min, 14 30 min, 15 45 min, 16 link. Estação só pluviométrica
    traz "-" nas 4 colunas de nível.
    """
    linhas: dict[str, dict] = {}
    falhas = []
    # O site novo lista estações paradas há meses (ex.: Ponte Tanguá em 2024, várias de Petrópolis em 08/01/2026)
    # com a data da última leitura. Linha mais velha que isso não vira leitura nem cria estação nova.
    limite_antigo = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=MAX_DIAS_LINHA_REGIAO)
    for regiao in REGIOES_INEA:
        try:
            resp = requests.get(f"{URL_REGIOES_BASE}{regiao}.php", headers=BROWSER_HEADERS, timeout=(10, 60), verify=False)
            resp.raise_for_status()
            pagina = resp.content.decode("utf-8", "replace")
        except Exception as exc:  # noqa: BLE001
            falhas.append(f"{regiao}: {exc!r}")
            continue
        for tr in re.findall(r"<tr.*?</tr>", pagina, re.S):
            c = _celulas(tr)
            if len(c) < 16 or not c[2]:
                continue
            data_hora = _parse_data_hora(c[4])
            if data_hora is None:
                continue
            niveis = c[12:16]
            so_pluvio = all(v in ("", "-") for v in niveis)
            m_cod = re.search(r'href="/dados/regiao/([0-9A-Za-z]+)\.html"', tr)
            nome_norm = _normaliza(c[2])
            if data_hora < limite_antigo:
                linhas[nome_norm] = {
                    "codigo": m_cod.group(1) if m_cod else "",
                    "tipo": "Plu" if so_pluvio else "Plu/Flu",
                    "nome": c[2],
                    "data_hora": None,
                    "ultima_leitura_site": data_hora.isoformat(),
                    "desatualizada": True,
                    "chuva_mm": None,
                    "nivel_m": None,
                    "acc": {},
                    "fonte_inea": f"dados/{regiao}.php",
                }
                continue
            linhas[nome_norm] = {
                "codigo": m_cod.group(1) if m_cod else "",
                "tipo": "Plu" if so_pluvio else "Plu/Flu",
                "nome": c[2],
                "data_hora": data_hora,
                "chuva_mm": _to_float(c[6]),
                "nivel_m": _to_float(c[12]),
                "acc": {
                    "1": _to_float(c[7]),
                    "4": _to_float(c[8]),
                    "24": _to_float(c[9]),
                    "96": _to_float(c[10]),
                    "720": _to_float(c[11]),
                },
                "fonte_inea": f"dados/{regiao}.php",
            }
    if falhas:
        logger.warning("INEA: %d página(s) de região falharam: %s", len(falhas), "; ".join(falhas))
    if not linhas:
        raise RuntimeError("INEA: nenhuma estação lida nas páginas de região (" + "; ".join(falhas) + ")")
    return linhas


def _fetch_leituras() -> dict[str, dict]:
    """Retorna {nome_normalizado: {...}}: XML de leituras; se falhar, as tabelas por região."""
    if "leituras" in _cache:
        return _cache["leituras"]
    try:
        linhas = _fetch_leituras_xml()
        if not linhas:
            raise RuntimeError("XML sem estações")
    except Exception as exc:  # noqa: BLE001
        logger.warning("INEA: XML indisponível (%s); lendo as tabelas por região.", exc)
        linhas = _fetch_leituras_regioes()
    _cache["leituras"] = linhas
    return linhas


def _fetch_leituras_xml() -> dict[str, dict]:
    """Retorna {nome_normalizado: {...}} a partir do XML de leituras."""
    xml = _fetch_xml()
    linhas: dict[str, dict] = {}
    # 29/12/2026: o XML voltou ao ar listando também as estações paradas há meses, com a última leitura antiga (ex.: Santo
    # Antônio de Pádua, nível de 08/01/2026). Mesma regra das tabelas por região: linha velha não vira leitura.
    limite_antigo = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=MAX_DIAS_LINHA_REGIAO)
    for m in re.finditer(
        r'<estacao id="([^"]*)" tipo="([^"]*)">\s*'
        r"<nome>([^<]*)</nome>\s*"
        r"<data_hora>([^<]*)</data_hora>\s*"
        r"<dado_ultimo>([^<]*)</dado_ultimo>\s*"
        r"<chuva_1h>([^<]*)</chuva_1h>\s*"
        r"<chuva_4h>([^<]*)</chuva_4h>\s*"
        r"<chuva_24h>([^<]*)</chuva_24h>\s*"
        r"<chuva_96h>([^<]*)</chuva_96h>\s*"
        r"<chuva_30d>([^<]*)</chuva_30d>\s*"
        r"<nivel_rio>([^<]*)</nivel_rio>",
        xml,
    ):
        codigo, tipo, nome, data_hora, dado_ultimo, chuva_1h, chuva_4h, chuva_24h, chuva_96h, chuva_30d, nivel_rio = m.groups()
        nome_norm = _normaliza(nome)
        lida_em = _parse_data_hora(data_hora)
        if lida_em is not None and lida_em < limite_antigo:
            linhas[nome_norm] = {
                "codigo": codigo, "tipo": tipo, "nome": nome.strip(), "data_hora": None, "ultima_leitura_site": lida_em.isoformat(),
                "desatualizada": True, "chuva_mm": None, "nivel_m": None, "acc": {},
            }
            continue
        linhas[nome_norm] = {
            "codigo": codigo,
            "tipo": tipo,
            "nome": nome.strip(),
            "data_hora": lida_em,
            "chuva_mm": _to_float(dado_ultimo),
            "nivel_m": _to_float(nivel_rio),
            # acumulados OFICIAIS do XML (06/10/2026): guardados como referência
            "acc": {
                "1": _to_float(chuva_1h),
                "4": _to_float(chuva_4h),
                "24": _to_float(chuva_24h),
                "96": _to_float(chuva_96h),
                "720": _to_float(chuva_30d),
            },
        }
    return linhas


def _fetch_mapa() -> dict[str, dict]:
    """Retorna {nome_normalizado: {"lat":..., "lon":...}} a partir dos
    L.marker(...) embutidos no HTML/JS de mapa.php."""
    if "mapa" in _cache:
        return _cache["mapa"]
    resp = requests.get(URL_MAPA, headers=BROWSER_HEADERS, timeout=30, verify=False)  # ver _fetch_xml() sobre o verify=False
    resp.raise_for_status()
    # .content.decode("utf-8") explícito, NÃO resp.text: o servidor manda
    # Content-Type: text/html sem declarar charset, então o requests cai
    # no default do HTTP (ISO-8859-1) mesmo o corpo sendo UTF-8 de
    # verdade — resp.text vinha com "Estação" virando mojibake
    # ("EstaÃ§Ã£o"), quebrando o regex de nome silenciosamente (0
    # estações casadas, sem erro nenhum). Mesmo motivo no XML acima.
    html = resp.content.decode("utf-8")
    estacoes: dict[str, dict] = {}
    for bloco in re.split(r"(?=L\.marker\()", html):
        if not bloco.startswith("L.marker("):
            continue
        m_latlon = re.match(r"L\.marker\(\['([\-0-9.]+)', '([\-0-9.]+)'\]", bloco)
        m_nome = re.search(r"Estação ([^<]+)</th>", bloco)
        if not (m_latlon and m_nome):
            continue
        nome_norm = _normaliza(m_nome.group(1).replace("\\/", "/"))  # o JS do mapa escapa a barra: "Niterói \/ BPRV"
        estacoes[nome_norm] = {"lat": float(m_latlon.group(1)), "lon": float(m_latlon.group(2))}
    _cache["mapa"] = estacoes
    return estacoes


class INEAConnector(BaseConnector):
    slug = "inea"
    name = "INEA — Alerta de Cheias"
    website = URL_MAPA
    description = (
        "Pluviômetros/linímetros do INEA (Instituto Estadual do Ambiente-RJ), rede de Alerta de Cheias — "
        "leituras via XML público + coordenadas via a página do mapa oficial (sem API pública unificada)."
    )

    def fetch_stations(self) -> list[dict]:
        # fetch_stations() abre cada rodada: zera o cache para nunca reaproveitar leitura de uma rodada anterior
        # quando o conector roda dentro de um processo longo (rota de admin, carona de outro cron).
        _cache.clear()
        leituras = _fetch_leituras()
        mapa = _fetch_mapa()
        # Metadados já gravados: preservam o código do XML antigo (usado no inventário) e o tipo Plu/Flu
        # quando a tabela por região mostra "-" no nível só por falha momentânea do linímetro.
        anteriores = {
            st.external_id: st.raw_metadata or {}
            for st in Station.objects.filter(source__slug=self.slug).only("external_id", "raw_metadata")
        }
        stations = []
        for nome_norm, linha in leituras.items():
            antes = anteriores.get(nome_norm, {})
            if linha.get("desatualizada") and nome_norm not in anteriores:
                continue  # parada no site do INEA e nunca esteve no painel: não cria estação morta
            if linha.get("fonte_inea"):
                if antes.get("tipo_inea") == "Plu/Flu":
                    linha["tipo"] = "Plu/Flu"
                linha["codigo_pagina"] = linha["codigo"]
                linha["codigo"] = antes.get("codigo_inea") or linha["codigo"]
            geo = mapa.get(nome_norm)
            if geo is None:
                logger.warning(
                    "INEA: estação '%s' (código %s) tem leitura no XML mas não achou coordenada no mapa — ignorada.",
                    linha["nome"], linha["codigo"],
                )
                continue
            municipio = municipio_por_coordenada(geo["lat"], geo["lon"]) or INEA_MUNICIPIO_FIXO.get(nome_norm, "")
            eh_hidrologica = linha["tipo"] == "Plu/Flu"
            stations.append(
                {
                    "external_id": nome_norm,  # ver docstring: os 2 esquemas de código não batem entre si nem são estáveis o bastante — nome normalizado é a chave confiável aqui
                    "name": linha["nome"],
                    "municipality": municipio,
                    "station_type": Station.StationType.HIDROLOGICA if eh_hidrologica else Station.StationType.PLUVIOMETRICA,
                    "status": Station.Status.ATIVA,
                    "latitude": geo["lat"],
                    "longitude": geo["lon"],
                    "altitude_m": None,
                    "raw_metadata": {
                        "codigo_inea": linha["codigo"],
                        "tipo_inea": linha["tipo"],
                        "codigo_pagina_inea": linha.get("codigo_pagina") or antes.get("codigo_pagina_inea") or "",
                        "fonte_leituras": linha.get("fonte_inea") or "alertadecheias/dados.xml",
                        "municipio_reconstruido": True,
                        "acumulados_oficiais": {
                            "referencia": linha["data_hora"].astimezone(dt.timezone.utc).isoformat()
                            if linha["data_hora"]
                            else None,
                            "acc": {k: v for k, v in linha["acc"].items() if v is None or v >= 0},
                        },
                    },
                }
            )
        return stations

    def fetch_readings(self, stations: list[dict]) -> list[dict]:
        leituras = _fetch_leituras()
        readings = []
        for nome_norm, linha in leituras.items():
            if linha["data_hora"] is None:
                continue
            if linha["chuva_mm"] is not None:
                readings.append(
                    {
                        "external_id": nome_norm,
                        "reading_type": Reading.ReadingType.CHUVA_MM,
                        "value": linha["chuva_mm"],
                        "timestamp": linha["data_hora"],
                        "raw_payload": {**linha, "data_hora": linha["data_hora"].isoformat()},
                    }
                )
            if linha["tipo"] == "Plu/Flu" and linha["nivel_m"] is not None:
                readings.append(
                    {
                        "external_id": nome_norm,
                        "reading_type": Reading.ReadingType.NIVEL_M,
                        "value": linha["nivel_m"],
                        "timestamp": linha["data_hora"],
                        "raw_payload": {**linha, "data_hora": linha["data_hora"].isoformat()},
                    }
                )
        return readings

    def pos_ingestao(self, station_objs: dict, station_dicts: list[dict], leituras_criadas: list) -> None:
        from django.utils import timezone

        from core.qualidade import registrar_qualidade_chuva

        snapshots = {
            sd["external_id"]: (sd.get("raw_metadata") or {}).get("acumulados_oficiais") or {} for sd in station_dicts
        }
        gravar_acumulados_oficiais(station_objs, snapshots, {1: "1", 24: "24", 96: "96"})
        registrar_qualidade_chuva(leituras_criadas, timezone.now())
        # 18/12/2026: a tabela do INEA muda de hora em hora e `chuva_mm` é só o último quarto de hora (gravávamos ~75% em 24 h).
        # O valor passa a ser a variação do oficial de 24 h; de madrugada o dia anterior é fechado no total oficial.
        from core.reconciliacao_chuva import ajustar_leituras_novas, fechar_pendentes

        ajustar_leituras_novas(self.slug, leituras_criadas)
        fechar_pendentes(self.slug)
