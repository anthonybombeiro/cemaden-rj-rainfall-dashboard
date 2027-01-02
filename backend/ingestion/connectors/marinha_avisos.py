"""
Avisos de mau tempo do Serviço Meteorológico Marinho (SMM), operado pelo
Centro de Hidrografia da Marinha (CHM) — METAREA V (Atlântico Sul, área de
responsabilidade do Brasil). Ver docs/fontes-de-dados.md (seção "Avisos de
mau tempo") para o levantamento completo.

Achado em 01/10/2026: a página é protegida por um desafio anti-robô do
Cloudflare que bloqueia `curl` (HTTP 403 "Just a moment..."), mas **não**
bloqueia a biblioteca Python `requests` pura — nenhum header especial,
nenhum Selenium, nenhuma automação de navegador foi necessária. Testado de
forma reproduzível (isolado, com espera entre chamadas). Outras páginas do
mesmo site (tábua de maré, BNDO, cartas sinóticas) continuam bloqueadas
mesmo com `requests` — é proteção configurada por página, não pelo domínio
inteiro, então essa mesma técnica NÃO deve ser assumida como válida para
outras rotas do `marinha.mil.br` sem testar de novo.

Só ingerimos as ÁREAS CHARLIE e DELTA da METAREA V — juntas cobrem o
litoral do RJ (DELTA confirmado por teste real: "ÁREA COSTEIRA ENTRE
ARRAIAL DO CABO/RJ E VITÓRIA/ES"; CHARLIE confirmado pelo diretor do
CEMADEN-RJ, usuário deste projeto). Outras áreas (ALFA, BRAVO, SUL
OCEÂNICA, etc.) aparecem na mesma página mas não são relevantes aqui e são
ignoradas.

Formato da página: um `<div id="block-govbr-govbr-theme-system-main">` com
uma sequência de `<p>`: um parágrafo só com o nome da área (ex: "ÁREA
DELTA"), seguido de um `<p>` por aviso dentro dela — primeiro em
português, depois a mesma sequência se repete em inglês (ignorada aqui,
preferimos sempre o texto em português). Exemplo real de um `<p>` de
aviso:

    AVISO NR 716/2026AVISO DE VENTO FORTEEMITIDO ÀS 1200Z - SEG -
    28/SET/2026ÁREA COSTEIRA ENTRE ARRAIAL DO CABO/RJ E VITÓRIA/ES ATÉ 300
    MN DA COSTA A PARTIR DE 291800Z. VENTO NE FORÇA 7 COM
    RAJADAS.VÁLIDO ATÉ 010000Z.

Não é HTML estruturado (não tem tag por campo) — os campos são extraídos
desse texto corrido por regex. O número do aviso (`numero_externo`) é
sequencial em toda a METAREA V, não reinicia por área, então serve como
chave única de upsert mesmo que um aviso apareça listado em mais de uma
área (raro, mas o `update_or_create` por número cobre isso sem duplicar).

"VÁLIDO ATÉ DDHHMMZ" só traz dia+hora, sem mês/ano explícitos — inferimos
o mês a partir da data de emissão: se o dia de validade é >= dia de
emissão, mesmo mês; senão, mês seguinte (com rollover de ano em
dezembro→janeiro). Avisos desse tipo são sempre de curta duração (poucos
dias), então essa heurística é segura dentro do intervalo observado.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import requests
from bs4 import BeautifulSoup
from django.utils import timezone

logger = logging.getLogger("ingestion")

URL = "https://www.marinha.mil.br/chm/dados-do-smm-avisos-de-mau-tempo/avisos-de-mau-tempo"
TZ_UTC = dt.timezone.utc

# Só essas duas áreas cobrem o litoral do RJ — ver docstring do módulo.
AREAS_RELEVANTES = {"CHARLIE", "DELTA"}

_MESES = {
    "JAN": 1, "FEV": 2, "MAR": 3, "ABR": 4, "MAI": 5, "JUN": 6,
    "JUL": 7, "AGO": 8, "SET": 9, "OUT": 10, "NOV": 11, "DEZ": 12,
}

# Casa um `<p>` de aviso em português, ex:
#   "AVISO NR 716/2026AVISO DE VENTO FORTEEMITIDO ÀS 1200Z - SEG -
#    28/SET/2026ÁREA COSTEIRA ENTRE ... VÁLIDO ATÉ 010000Z."
_AVISO_RE = re.compile(
    r"AVISO\s+NR\s+(?P<numero>\d+/\d+)\s*"
    r"AVISO\s+DE\s+(?P<tipo>.+?)\s*"
    r"EMITIDO\s+ÀS\s+(?P<emit_hora>\d{2})(?P<emit_min>\d{2})Z\s*-\s*\w+\s*-\s*"
    r"(?P<emit_dia>\d{2})/(?P<emit_mes>\w{3})/(?P<emit_ano>\d{4})\s*"
    r"(?P<descricao>.+?)\s*"
    r"VÁLIDO\s+ATÉ\s+(?P<val_dia>\d{2})(?P<val_hora>\d{2})(?P<val_min>\d{2})Z\.?\s*$",
    re.IGNORECASE | re.DOTALL,
)


# --------------------------------------------------------------------------- polígonos e filtro geográfico (18/10/2026)
# A página da Marinha traz um mapa SVG (viewBox 818x1017) com o polígono de cada aviso em coordenadas de pixel, numa projeção
# Mercator. Calibração obtida em 18/10/2026 casando os vértices de 6 avisos que trazem coordenadas no texto (ex.: "27.9S048.1W,
# 25S046.9W…"), com resíduo de ~1 px (~0,05°):
#     x = AX * lon + BX            y = CY * ln(tan(45° + lat/2)) + DY     (lat/lon em graus; ln em radianos)
# Se a Marinha mudar o mapa, `_calibracao_ok` falha nos avisos com coordenadas no texto e o polígono é descartado (aviso fica
# "sem_poligono" e cai na regra antiga por área).
CAL_AX, CAL_BX, CAL_CY, CAL_DY = 19.2693, 1129.495, -1078.491, 199.560
DISTANCIA_LITORAL_KM = 100.0  # "litoral do RJ" = até 100 km (~54 mn) da costa do estado (inclui a própria faixa costeira)
RJ_GEOJSON = Path(__file__).resolve().parent.parent / "data" / "rj_municipios.geojson"
RJ_BBOX = (-45.1, -23.5, -40.8, -20.6)  # lon_min, lat_min, lon_max, lat_max (com folga)
_rj_pontos = None


def _px_para_lonlat(x: float, y: float):
    lon = (x - CAL_BX) / CAL_AX
    merc = (y - CAL_DY) / CAL_CY
    lat = math.degrees(2 * math.atan(math.exp(merc)) - math.pi / 2)
    return [round(lon, 4), round(lat, 4)]


def _parse_poligonos(html_texto: str) -> dict:
    """{numero: {"categoria", "cor", "geometry": Polygon}} a partir do SVG de avisos da página."""
    ini = html_texto.find('viewBox="0 0 818 1017"')
    if ini < 0:
        return {}
    fim = html_texto.find("</svg>", ini)
    svg = html_texto[ini:fim]
    saida = {}
    padrao = re.compile(
        r'<g id="aviso-\d+-area"[^>]*data-categoria="([^"]*)" data-numero="([^"]*)"[^>]*>(.*?)</g>', re.S
    )
    for categoria, numero, corpo in padrao.findall(svg):
        pts = re.search(r'class="area-aviso" points="([^"]+)"', corpo)
        if not pts:
            continue
        cor = re.search(r'class="area-aviso"[^>]*stroke="(#[0-9a-fA-F]{3,8})"', corpo)
        try:
            anel = [_px_para_lonlat(*map(float, p.split(","))) for p in pts.group(1).split()]
        except ValueError:
            continue
        if len(anel) < 3:
            continue
        if anel[0] != anel[-1]:
            anel.append(anel[0])
        saida[numero] = {
            "categoria": categoria,
            "cor": cor.group(1) if cor else None,
            "geometry": {"type": "Polygon", "coordinates": [anel]},
        }
    return saida


def _carregar_rj_pontos():
    """Vértices do contorno dos municípios do RJ (decimados) para medir a distância à costa."""
    global _rj_pontos
    if _rj_pontos is None:
        geo = json.loads(RJ_GEOJSON.read_text(encoding="utf-8"))
        pts = []
        for f in geo["features"]:
            g = f["geometry"]
            partes = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for pol in partes:
                pts.extend(pol[0][::4])
        _rj_pontos = pts
    return _rj_pontos


def _ponto_no_anel(lon: float, lat: float, anel) -> bool:
    dentro = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def _densificar(anel, passo_graus: float = 0.05):
    saida = []
    for (x1, y1), (x2, y2) in zip(anel, anel[1:]):
        n = max(1, int(max(abs(x2 - x1), abs(y2 - y1)) / passo_graus))
        for k in range(n):
            saida.append((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n))
    return saida


def toca_litoral_rj(geometry: dict, distancia_km: float = DISTANCIA_LITORAL_KM) -> bool:
    """True se a área do aviso contém parte do RJ ou chega a até `distancia_km` da costa/contorno do estado."""
    anel = geometry["coordinates"][0]
    folga = distancia_km / 100.0 + 0.1  # graus (aprox.)
    lons = [p[0] for p in anel]
    lats = [p[1] for p in anel]
    if max(lons) < RJ_BBOX[0] - folga or min(lons) > RJ_BBOX[2] + folga or max(lats) < RJ_BBOX[1] - folga or min(lats) > RJ_BBOX[3] + folga:
        return False
    rj = _carregar_rj_pontos()
    if any(_ponto_no_anel(lon, lat, anel) for lon, lat in rj[::25]):  # área contém o estado
        return True
    limite2 = distancia_km**2
    for lon, lat in _densificar(anel):
        for rlon, rlat in rj:
            dx = (lon - rlon) * 111.32 * math.cos(math.radians(lat))
            dy = (lat - rlat) * 110.57
            if dx * dx + dy * dy <= limite2:
                return True
    return False


def _parse_emitido_em(match: re.Match) -> dt.datetime | None:
    mes = _MESES.get(match.group("emit_mes").upper())
    if mes is None:
        return None
    try:
        return dt.datetime(
            int(match.group("emit_ano")), mes, int(match.group("emit_dia")),
            int(match.group("emit_hora")), int(match.group("emit_min")),
            tzinfo=TZ_UTC,
        )
    except ValueError:
        return None


def _parse_valido_ate(match: re.Match, emitido_em: dt.datetime | None) -> dt.datetime | None:
    if emitido_em is None:
        return None
    dia = int(match.group("val_dia"))
    hora = int(match.group("val_hora"))
    minuto = int(match.group("val_min"))
    ano, mes = emitido_em.year, emitido_em.month
    if dia < emitido_em.day:
        mes += 1
        if mes > 12:
            mes = 1
            ano += 1
    try:
        return dt.datetime(ano, mes, dia, hora, minuto, tzinfo=TZ_UTC)
    except ValueError:
        return None


def _parse_avisos_pt(texto_paragrafos: list[str], ilegiveis: list[str] | None = None) -> list[dict]:
    """Recebe a lista de textos de `<p>` (área + avisos, só a parte em
    português — ver `fetch_avisos`) e devolve uma lista de dicts, um por
    aviso, já filtrada pelas áreas relevantes. `ilegiveis` recebe o número dos avisos que a página traz e o leitor não entendeu."""
    avisos: list[dict] = []
    area_atual: str | None = None

    for texto in texto_paragrafos:
        texto_limpo = texto.strip()
        if not texto_limpo:
            continue

        m_area = re.fullmatch(r"ÁREA\s+(\w+(?:\s+\w+)?)", texto_limpo, re.IGNORECASE)
        if m_area:
            area_atual = m_area.group(1).upper().strip()
            continue

        if area_atual is None:
            continue

        match = _AVISO_RE.search(texto_limpo)
        if match is None:
            logger.warning("Aviso de mau tempo não casou com o regex esperado (área %s): %r", area_atual, texto_limpo[:200])
            if ilegiveis is not None and (m_nr := re.search(r"AVISO\s+NR\s+(\d+/\d+)", texto_limpo, re.IGNORECASE)):
                ilegiveis.append(m_nr.group(1))
            continue

        emitido_em = _parse_emitido_em(match)
        avisos.append({
            "numero_externo": match.group("numero"),
            "area": area_atual,
            "tipo": match.group("tipo").strip(" -"),
            "descricao": match.group("descricao").strip(" -"),
            "emitido_em": emitido_em,
            "valido_ate": _parse_valido_ate(match, emitido_em),
            "raw_payload": {"texto_pt": texto_limpo},
        })

    return avisos


def fetch_avisos(ilegiveis: list[str] | None = None) -> list[dict]:
    resp = requests.get(URL, timeout=30)
    resp.raise_for_status()
    poligonos = _parse_poligonos(resp.text)

    soup = BeautifulSoup(resp.text, "html.parser")
    bloco = soup.find("div", id="block-govbr-govbr-theme-system-main")
    if bloco is None:
        raise ValueError("Bloco de conteúdo principal não encontrado na página de avisos de mau tempo.")

    paragrafos = [p.get_text(" ", strip=True) for p in bloco.find_all("p")]

    # A página repete a mesma sequência de áreas/avisos primeiro em
    # português, depois em inglês ("ALPHA AREA", "WARNING NR ..."). Paramos
    # de considerar parágrafos assim que a seção em inglês começa, pra não
    # tentar casar o regex de avisos (que é específico de português) contra
    # o bloco em inglês.
    fim_pt = len(paragrafos)
    for i, p in enumerate(paragrafos):
        if re.fullmatch(r"\w+\s+AREA", p.strip(), re.IGNORECASE):
            fim_pt = i
            break

    avisos = _parse_avisos_pt(paragrafos[:fim_pt], ilegiveis)
    saida = []
    for a in avisos:
        poli = poligonos.get(a["numero_externo"])
        if poli:
            a["categoria"] = poli["categoria"]
            a["geojson"] = poli["geometry"]
            a["sem_poligono"] = False
            a["afeta_rj"] = toca_litoral_rj(poli["geometry"])
            a["raw_payload"] = {**a["raw_payload"], "cor": poli["cor"]}
        else:
            # sem polígono na página: mantém a regra antiga por área (CHARLIE e DELTA cobrem o litoral do RJ)
            a["categoria"] = ""
            a["geojson"] = None
            a["sem_poligono"] = True
            a["afeta_rj"] = a["area"] in AREAS_RELEVANTES
        saida.append(a)
    return saida


@dataclass
class AvisosSyncResult:
    upserted: int = 0
    errors: list[str] = field(default_factory=list)

    def summary(self) -> str:
        return f"avisos de mau tempo atualizados: {self.upserted} | erros: {len(self.errors)}"


def _registrar_coleta(erros: list[str]) -> None:
    """Para a faixa "Fontes" do painel (api/saude_views.py). Com erro, a hora da última coleta boa não muda, e a faixa acende ao passar do limite."""
    from core.models import Source

    fonte, _ = Source.objects.get_or_create(slug="marinha_avisos", defaults={"name": "Marinha (avisos de mau tempo e ressaca)", "website": URL})
    fonte.last_ingest_error = "; ".join(erros)
    if not erros:
        fonte.last_ingested_at = timezone.now()
    fonte.save(update_fields=["last_ingested_at", "last_ingest_error"])


def sync() -> AvisosSyncResult:
    from core.models import AvisoMauTempo

    result = AvisosSyncResult()
    ilegiveis: list[str] = []
    try:
        avisos = fetch_avisos(ilegiveis)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Falha ao buscar avisos de mau tempo da Marinha")
        result.errors.append(str(exc))
        _registrar_coleta(result.errors)
        return result

    for dados in avisos:
        AvisoMauTempo.objects.update_or_create(
            numero_externo=dados["numero_externo"],
            defaults={k: v for k, v in dados.items() if k != "numero_externo"},
        )
        result.upserted += 1

    if ilegiveis:
        result.errors.append(f"avisos que o painel não conseguiu ler: {', '.join(ilegiveis)}")
    _registrar_coleta(result.errors)
    return result
