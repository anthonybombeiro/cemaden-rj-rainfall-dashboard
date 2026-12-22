"""Monitoramento dos rios (21/11/2026): estações hidrológicas automáticas agrupadas por REDEC e por rio, com a série horária do nível.

Base da aba Hidrologia > "Monitoramento dos rios" (equivalente à tabela que a REDEC monta à mão: Transb., 08h…Atual, Fonte).
- REDEC: pelo município da estação (`core/data/municipio_redec.json`); as estações de MG da bacia do Muriaé ficam na REDEC Noroeste.
- Rio: `Station.rio_monitorado` (inventário do INEA; editável no Admin) → senão a tabela `RIO_POR_ESTACAO` abaixo (estações da ANA, que vêm sem rio no inventário).
  Quem ficar sem rio aparece como "Rio a definir": basta preencher `rio_monitorado` no Admin da estação.
- Usinas e barramentos (Cgh/Pch/Uel/Uhe/Ugh) ENTRAM (29/11/2026, pedido do usuário): estão nos rios e o nível/vazão delas importam. O rio vem do inventário da ANA (`raw_metadata["rio_nome"]`).
- Vazão (m³/s): série horária própria (`vazao_*`), com o mesmo critério de horas do nível; o front alterna Nível/Vazão.
- Colunas relativas a AGORA (22/11/2026): "Atual", 1 h atrás, 2 h atrás… (não são horas do relógio). Cada coluna vale a última leitura até aquele
  instante, no máximo 60 min antes (INEA lê a cada 15 min; ANA, de 15 a 60); `t` traz o horário real da leitura (tooltip no front).
- Tendência (seta): atual × leitura de 3 h antes (2 h / 1 h se faltar); estável se a variação for menor que ≈1 cm/h (mínimo 2 cm)."""

from __future__ import annotations

import datetime as dt
import re
import unicodedata

from django.utils import timezone

from core.models import Reading, Station
from core.municipios import canonico_ou_original
from core.niveis_monitoramento import municipios_redec
from core.outros_estados import UF_DO_MUNICIPIO

SEM_RIO = "Rio a definir"
# Município de MG (SGB/CPRM, bacia do Muriaé) → REDEC Noroeste (mesma regra de `fetchMunicipioRedecMap` no front)
MG_NOROESTE = {"patrocinio do muriae", "carangola"}
# Município de MG no Rio Paraibuna (a montante de Três Rios) → REDEC Sul I (29/11/2026): a cheia do Paraibuna chega a Três Rios/Sapucaia
MG_SUL_I = {"matias barbosa", "belmiro braga", "simao pereira", "juiz de fora"}

# Nome da estação (sem acento, minúsculo) → rio. Só entra o que é conhecido com segurança; o resto fica "Rio a definir".
RIO_POR_ESTACAO = {
    "aperibe": "Rio Pomba",
    "santo antonio de padua ii": "Rio Pomba",
    "campos - ponte municipal": "Rio Paraíba do Sul",
    "itaocara": "Rio Paraíba do Sul",
    "paraiba do sul": "Rio Paraíba do Sul",
    "sao fidelis": "Rio Paraíba do Sul",
    "carangola": "Rio Carangola",
    "porciuncula": "Rio Carangola",
    "cardoso moreira": "Rio Muriaé",
    "itaperuna": "Rio Muriaé",
    "patrocinio do muriae": "Rio Muriaé",
    "guapimirim": "Rio Guapimirim",
    "lagoa feia - fazenda modelo e caraes": "Lagoa Feia",
    "yacht club lagoa de cima": "Lagoa de Cima",
    "manuel duarte": "Rio Preto",
    "sobraji": "Rio Paraibuna",
    "uhe sobragi jusante": "Rio Paraibuna",
    "pch monte serrat montante 1": "Rio Paraibuna",
    "pch paciencia jusante": "Rio Paraibuna",
    "ponte do baiao": "Rio Macaé",
}
# Grafias do inventário do INEA a corrigir
RIO_CORRIGIDO = {"macacu": "Rio Macacu", "lagoa dp campelo": "Lagoa do Campelo", "rio paraibuna": "Rio Paraibuna"}
MINUSCULAS = {"do", "da", "de", "dos", "das", "e", "ou"}

# Ordem das estações DENTRO de cada rio, de MONTANTE (nascente) para JUSANTE (foz) — 30/11/2026, pedido do usuário: quem acompanha a tabela precisa ver o
# "caminhar" da cheia. Nomes sem acento e em minúsculas, como saem de `nome_estacao`. A REDEC continua sendo a divisão principal (cada REDEC mostra só as
# suas estações, na mesma ordem). Estação que não estiver na lista vem depois, por município e, na mesma usina, montante → barramento → jusante.
# Para ajustar ou incluir um rio, basta editar esta tabela (nada no banco).
ORDEM_NO_RIO = {
    "Rio Paraíba do Sul": [
        "uhe funil barramento", "uhe funil jusante 1", "uhe funil jusante 2",
        "uel santa cecilia volta redonda", "uel santa cecilia vargem alegre", "uel santa cecilia barramento", "uel santa cecilia jusante",
        "uel santa cecilia barra do pirai", "uel santa cecilia morsing",
        "paraiba do sul", "uhe simplicio montante", "uhe simplicio anta jusante",
        "uhe ilha dos pombos tres rios", "uhe ilha dos pombos barramento", "uhe ilha dos pombos jusante",
        "fazenda do maninho", "itaocara", "sao fidelis", "campos - ponte municipal",
    ],
    "Rio Paraibuna": [
        "uhe sobragi jusante", "sobraji", "pch paciencia jusante", "pch monte serrat montante 1", "pch monte serrat barramento", "pch monte serrat jusante",
        "pch santa fe i barramento", "pch santa fe i jusante", "uhe ilha dos pombos fazenda piracema",
    ],
    "Rio Piabanha": ["bingen", "correas igreja", "nogueira", "pch piabanha barramento", "pch piabanha jusante"],
    "Rio Preto": [
        "ponte do souza", "manuel duarte", "pch monte serrat manoel duarte",
        "visconde de maua", "pch poco fundo montante", "pch poco fundo barramento", "pch poco fundo jusante", "pch areal barramento", "pch areal jusante",
    ],
    "Rio Macaé": ["macae de cima", "galdinopolis", "sao romao", "ponte do baiao"],
    "Rio Guapiaçu": ["duas barras", "quizanga"],
    "Rio Macacu": ["cachoeiras de macacu", "japuiba"],
    "Rio Bananal": ["rialto", "uhe funil rio bananal"],
    "Ribeirão das Lajes": ["uhe fontes nova res. lajes barramento", "uhe pereira passos barramento", "uhe pereira passos jusante", "pch paracambi barramento", "pch paracambi jusante"],
    "Rio dos Macacos": ["paulo de frontin", "paracambi"],
    "Rio Paquequer": ["paquequer", "uhe ilha dos pombos rio paquequer"],
    "Rio Quitandinha": ["cel veiga", "centro"],
}
_POSICAO_NA_USINA = {"montante": 0, "barramento": 1, "jusante": 2}


def ordem_no_rio(rio: str, nome: str, municipio: str = "") -> tuple:
    """Chave de ordenação da estação dentro do rio (montante → jusante). Listadas em `ORDEM_NO_RIO` vêm primeiro, na ordem da lista."""
    n = _sem_acento(nome)
    lista = ORDEM_NO_RIO.get(rio) or []
    if n in lista:
        return (0, lista.index(n), "", "", 0)
    m = re.search(r"\s+(montante|barramento|jusante)(\s+\d+)?$", n)
    return (1, 0, _sem_acento(municipio), n[: m.start()] if m else n, _POSICAO_NA_USINA[m.group(1)] if m else 1)
FONTE_ROTULO = {"inea": "INEA", "ana": "ANA"}
JANELAS_H = (12, 24, 48)


def _sem_acento(txt: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", txt or "") if unicodedata.category(c) != "Mn").lower().strip()


SIGLAS_USINA = {"pch", "uhe", "uel", "cgh", "ugh"}


def nome_estacao(nome: str) -> str:
    """Nome da ANA vem em "Title Case" simples: "Uhe Ilha Dos Pombos" → "UHE Ilha dos Pombos" (siglas de usina em maiúsculas, preposições em minúsculas)."""
    palavras = (nome or "").split(" ")
    return " ".join(p.upper() if p.lower() in SIGLAS_USINA else p.lower() if (i and p.lower() in MINUSCULAS) else p for i, p in enumerate(palavras))


def municipio_bonito(nome: str) -> str:
    """"Juiz De Fora" → "Juiz de Fora" (municípios de MG que a ANA entrega em Title Case)."""
    return " ".join(p.lower() if (i and p.lower() in MINUSCULAS) else p for i, p in enumerate((nome or "").split(" ")))


def _titulo_rio(nome: str) -> str:
    """"RIO PARAÍBA DO SUL" → "Rio Paraíba do Sul"."""
    palavras = (nome or "").strip().lower().split()
    return " ".join(p if (i and p in MINUSCULAS) else p.capitalize() for i, p in enumerate(palavras))


def rio_da_estacao(station: Station) -> str:
    bruto = (station.rio_monitorado or "").strip()
    if not bruto:
        bruto = RIO_POR_ESTACAO.get(_sem_acento(re.sub(r"\s+", " ", station.name or "")), "")
    if not bruto:  # estações da ANA: rio do inventário
        bruto = _titulo_rio(str((station.raw_metadata or {}).get("rio_nome") or ""))
    if not bruto:
        return SEM_RIO
    return RIO_CORRIGIDO.get(_sem_acento(bruto), bruto)


def uf_do_municipio(municipio: str) -> str:
    """UF do município (RJ, salvo os de outros estados que aparecem no painel). 22/12/2026: Belmiro Braga e os outros de MG continuam
    agrupados na REDEC que recebe a água (decisão de 29/11), mas o rótulo mostrado passa a ser "MG"."""
    return _UF_SEM_ACENTO.get(_sem_acento(municipio), "RJ")


_UF_SEM_ACENTO = {_sem_acento(m): uf for m, uf in UF_DO_MUNICIPIO.items()}


def redec_da_estacao(station: Station) -> tuple[int | None, str]:
    mun = canonico_ou_original(station.municipality or "")
    info = municipios_redec().get(mun)
    if info:
        return info["redec"], info["regiao"]
    if _sem_acento(mun) in MG_NOROESTE:
        return 11, "NOROESTE"
    if _sem_acento(mun) in MG_SUL_I:
        return 5, "SUL I"
    return None, ""


def marcas_horarias(horas: int, agora: dt.datetime | None = None) -> list[dt.datetime]:
    """Marcas relativas ao momento atual: 1 h atrás, 2 h atrás… `horas` h atrás (da mais recente para a mais antiga)."""
    agora = timezone.localtime(agora or timezone.now())
    return [agora - dt.timedelta(hours=k) for k in range(1, horas + 1)]


def _valor_na_hora(leituras: list[tuple[dt.datetime, float]], marca: dt.datetime) -> tuple[dt.datetime, float] | None:
    """Última leitura (horário, valor) em (marca - 60 min, marca]. `leituras` ordenada por horário."""
    ini = marca - dt.timedelta(minutes=60)
    escolhido = None
    for ts, v in leituras:
        if ts > marca:
            break
        if ts > ini:
            escolhido = (ts, v)
    return escolhido


# Tendência: compara a leitura atual com a de 3 h antes (ou 2 h / 1 h, se faltar); muda de estável se passar de ≈1 cm por hora.
TENDENCIA_REFS_H = (3, 2, 1)
TENDENCIA_MAX_IDADE_H = 3  # leitura atual mais velha que isso: sem tendência


def calcular_tendencia(atual_m: float | None, atual_em: dt.datetime | None, serie: list[dict], agora: dt.datetime) -> dict:
    """`serie[k-1]` é a leitura de k horas atrás. Retorna {tendencia: subindo|descendo|estavel|None, variacao_cm, tendencia_h}."""
    vazio = {"tendencia": None, "variacao_cm": None, "tendencia_h": None}
    if atual_m is None or atual_em is None or (agora - atual_em) > dt.timedelta(hours=TENDENCIA_MAX_IDADE_H):
        return vazio
    for k in TENDENCIA_REFS_H:
        if k <= len(serie) and serie[k - 1]["v"] is not None:
            delta = round((atual_m - serie[k - 1]["v"]) * 100)
            limite = max(2, k)
            tend = "subindo" if delta >= limite else "descendo" if delta <= -limite else "estavel"
            return {"tendencia": tend, "variacao_cm": delta, "tendencia_h": k}
    return vazio


def calcular_tendencia_vazao(atual: float | None, atual_em: dt.datetime | None, serie: list[dict], agora: dt.datetime) -> dict:
    """Igual à do nível, em m³/s: estável se a variação for menor que 3 % da vazão de referência (mínimo 0,5 m³/s)."""
    vazio = {"tendencia": None, "variacao": None, "tendencia_h": None}
    if atual is None or atual_em is None or (agora - atual_em) > dt.timedelta(hours=TENDENCIA_MAX_IDADE_H):
        return vazio
    for k in TENDENCIA_REFS_H:
        if k <= len(serie) and serie[k - 1]["v"] is not None:
            ref = serie[k - 1]["v"]
            delta = round(atual - ref, 1)
            limite = max(0.5, abs(ref) * 0.03)
            tend = "subindo" if delta >= limite else "descendo" if delta <= -limite else "estavel"
            return {"tendencia": tend, "variacao": delta, "tendencia_h": k}
    return vazio


def montar(horas: int = 12, agora: dt.datetime | None = None) -> dict:
    if horas not in JANELAS_H:
        raise ValueError(f"horas deve ser uma de {JANELAS_H}")
    agora = agora or timezone.now()
    marcas = marcas_horarias(horas, agora)
    desde = marcas[-1] - dt.timedelta(minutes=60)  # a marca mais antiga é a última da lista
    NIVEL, VAZAO = Reading.ReadingType.NIVEL_M, Reading.ReadingType.VAZAO_M3S
    # Estações hidrológicas (sem juntar com a tabela de leituras, que é enorme: o DISTINCT sobre ela levava ~8 s); as sem leitura nos últimos 7 dias saem abaixo.
    estacoes = list(Station.objects.filter(station_type=Station.StationType.HIDROLOGICA).select_related("source", "cota"))
    ids = [s.id for s in estacoes]
    por_estacao: dict[int, list[tuple[dt.datetime, float]]] = {i: [] for i in ids}
    por_vazao: dict[int, list[tuple[dt.datetime, float]]] = {i: [] for i in ids}
    for r in Reading.objects.filter(station_id__in=ids, reading_type__in=(NIVEL, VAZAO), timestamp__gte=desde).order_by("timestamp").values("station_id", "reading_type", "timestamp", "value"):
        (por_estacao if r["reading_type"] == NIVEL else por_vazao)[r["station_id"]].append((r["timestamp"], r["value"]))
    # "Atual" = a leitura mais nova. Dentro da janela já carregada ela é a última da lista; só quem não tem leitura na janela
    # vai buscar nos últimos 7 dias (consulta pequena: com ~180 estações a varredura de 7 dias levava ~8 s).
    ultimas, ultimas_vazao = {}, {}
    for tipo, lista, destino in ((NIVEL, por_estacao, ultimas), (VAZAO, por_vazao, ultimas_vazao)):
        faltam = []
        for i in ids:
            if lista[i]:
                ts, v = lista[i][-1]
                destino[i] = {"station_id": i, "timestamp": ts, "value": v}
            else:
                faltam.append(i)
        if faltam:
            for r in Reading.objects.filter(station_id__in=faltam, reading_type=tipo, timestamp__gte=agora - dt.timedelta(days=7)).order_by("timestamp").values("station_id", "timestamp", "value"):
                destino[r["station_id"]] = r  # a mais nova sobrescreve
    estacoes = [s for s in estacoes if s.id in ultimas or s.id in ultimas_vazao]  # sem leitura de nível/vazão nos últimos 7 dias: fora
    saida = []
    for s in estacoes:
        cota = getattr(s, "cota", None)
        redec, regiao = redec_da_estacao(s)

        def classe(v_m):
            if v_m is None:
                return None
            return cota.classificar(v_m * 100) if cota else "sem_cota"

        serie = []
        for m in marcas:
            achado = _valor_na_hora(por_estacao[s.id], m)
            v = achado[1] if achado else None
            serie.append({"v": v, "c": classe(v), "t": achado[0].isoformat() if achado else None})
        ult = ultimas.get(s.id)
        atual_m = ult["value"] if ult else None
        tend = calcular_tendencia(atual_m, ult["timestamp"] if ult else None, serie, agora)
        serie_vazao = []
        for m in marcas:
            achado = _valor_na_hora(por_vazao[s.id], m)
            serie_vazao.append({"v": achado[1] if achado else None, "t": achado[0].isoformat() if achado else None})
        uv = ultimas_vazao.get(s.id)
        vazao = {
            "vazao_atual": uv["value"] if uv else None,
            "vazao_atual_em": uv["timestamp"].isoformat() if uv else None,
            "vazao_serie": serie_vazao,
            **{"vazao_" + k: v for k, v in calcular_tendencia_vazao(uv["value"] if uv else None, uv["timestamp"] if uv else None, serie_vazao, agora).items()},
        }
        saida.append(
            {
                "id": s.id,
                "name": nome_estacao(s.name),
                "municipality": municipio_bonito(canonico_ou_original(s.municipality or "")),
                "redec": redec,
                "regiao": regiao,
                "rio": rio_da_estacao(s),
                "fonte": FONTE_ROTULO.get(s.source.slug, s.source.slug.upper()),
                "transbordo_m": (cota.inundacao_cm / 100 if cota and cota.inundacao_cm is not None else None),
                # 22/12/2026: cotas de referência, UF e posição (texto do Nowcasting, mapa dos informes e área a montante)
                "atencao_m": (cota.atencao_cm / 100 if cota and cota.atencao_cm is not None else None),
                "alerta_m": (cota.alerta_cm / 100 if cota and cota.alerta_cm is not None else None),
                "extrema_m": (cota.extrema_calculada_cm / 100 if cota and cota.extrema_calculada_cm is not None else None),
                "uf": uf_do_municipio(municipio_bonito(canonico_ou_original(s.municipality or ""))),
                "latitude": s.latitude,
                "longitude": s.longitude,
                "atual_m": atual_m,
                "atual_em": ult["timestamp"].isoformat() if ult else None,
                "atual_classe": classe(atual_m),
                **tend,
                **vazao,
                "serie": serie,
            }
        )
    saida.sort(key=lambda e: (e["redec"] or 99, e["rio"] == SEM_RIO, e["rio"], ordem_no_rio(e["rio"], e["name"], e["municipality"]), e["name"]))
    return {"gerado_em": agora.isoformat(), "horas": [m.isoformat() for m in marcas], "estacoes": saida}
