"""
Conector da ANA — API HidroWebService (Hidrotelemetria): estações pluviométricas e fluviométricas telemétricas do RJ.

Levantamento completo (OpenAPI `https://www.ana.gov.br/hidrowebservice/api-docs`, manual oficial v20.02.2026 e a resposta da ANA
ao pedido de acesso do CEMADEN-RJ) em docs/ana-hidrowebservice.md. Resumo do que o código respeita:

* Autenticação: `GET /EstacoesTelemetricas/OAUth/v1` com os cabeçalhos `Identificador` e `Senha`; devolve
  `items.tokenautenticacao` (JWT), usado como `Authorization: Bearer <token>`. A validade informada pela ANA é de **10 minutos**
  (o manual diz 60): renovamos com 8 min e nunca fazemos login "à toa" — autenticação em alta frequência é monitorada e pode
  bloquear o IP. O token fica num arquivo (`cache_ana/estado.json`) para as execuções do cron o reaproveitarem.
* Consulta: **uma estação por requisição** (pedido da ANA, para não sobrecarregar), no máximo 30 dias por consulta; não há rate
  limit formal, então: chamadas em série, pausa entre elas e novas tentativas com espera progressiva.
* Estações: `HidroInventarioEstacoes/v1?Unidade Federativa=RJ` (guardado 24 h em disco). Entram as que operam, são telemétricas e
  são pluviométricas ou fluviométricas.
* Leituras: `HidroinfoanaSerieTelemetricaAdotada/v1` → chuva (mm), cota (cm → m) e vazão (m³/s) "adotadas", cada uma com status de
  qualidade (0 ok, 1 suspeito, 2 ruim — as ruins não são gravadas).

Credenciais ficam só no `.env` do servidor (`ANA_HIDRO_IDENTIFICADOR`, `ANA_HIDRO_SENHA`), nunca no código nem em log.

ATENÇÃO — pontos que dependem de teste com a credencial (não havia acesso à API quando este arquivo foi escrito; o manual traz só a
resposta, não o nome exato dos parâmetros de consulta):
  1. (CONFIRMADO em 22/10/2026) os parâmetros são os rótulos do OpenAPI, com acento e espaço; o exemplo em Java do manual dá HTTP 400;
  2. (CONFIRMADO) `Data_Hora_Medicao` está em horário de Brasília (última medição 11:15 atualizada às 11:22, com a hora local 11:49);
  3. (VERIFICADO em 02/12/2026 com chuva real) `Chuva_Adotada` é a chuva do intervalo (balde) em 75 das 76 estações com chuva.
     EXCEÇÃO: a UHE Ilha dos Pombos — Barramento (58652000, Carmo) manda um TOTAL ACUMULADO que sobe e zera (40,8 repetido por 13 h,
     depois 0 e volta a subir); somado como balde, deu 812 mm em 24 h no painel. As estações de `CHUVA_ACUMULADA` têm o acumulado
     convertido em chuva do intervalo em `pos_ingestao` (ver `corrigir_chuva_acumulada`).
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
import os
import time
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from core.models import Reading, Station

from .base import BaseConnector

logger = logging.getLogger("ingestion")

BASE_URL = "https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas"
TOKEN_VALIDADE_S = 8 * 60  # padrão conservador (a ANA respondeu 10 min) quando a resposta não traz a validade
PAUSA_ENTRE_CHAMADAS_S = 0.5
DISTANCIA_PAR_KM = 3.0  # distância máxima entre o código pluviométrico e o fluviométrico da mesma estação
TENTATIVAS = 3
INVENTARIO_VALIDADE_S = 24 * 3600
# Cotas de Atenção, Alerta e Inundação publicadas pela própria ANA (serviço aberto que alimenta o HidroWeb Mobile, sem login):
# `hidro/estacao_alerta/<código>` → itens {tipo_alerta: Estiagem|Atenção|Alerta|Inundação, tipo_sensor: Nivel, valor_referencia (cm)}.
COTAS_PUBLICAS_URL = "https://ows.snirh.gov.br/ords/servicos/hidro/estacao_alerta/{codigo}"
COTAS_PUBLICAS_VALIDADE_S = 7 * 24 * 3600  # cada estação é reconsultada 1 vez por semana
COTAS_PUBLICAS_POR_RODADA = 12
COTAS_PUBLICAS_ORCAMENTO_S = 10.0
COTA_RESPONSAVEL = "ANA"  # as cotas criadas daqui são mantidas em dia; as editadas no Admin (outro responsável) nunca são sobrescritas
PRIORITARIAS_MAX = 20  # estações perto do alerta lidas em TODA rodada (as demais entram no rodízio)
PRIORIDADE_FRACAO_ATENCAO = 0.85

# Nomes dos parâmetros de consulta, CONFIRMADOS em 22/10/2026 com a credencial: são os rótulos do OpenAPI (com acento e espaço);
# os nomes do exemplo em Java do manual (CodigoDaEstacao etc.) devolvem HTTP 400.
PARAMETROS_SERIE = {"estacao": "Código da Estação", "filtro": "Tipo Filtro Data", "data": "Data de Busca (yyyy-MM-dd)", "intervalo": "Range Intervalo de busca"}
PARAMETRO_UF = "Unidade Federativa"
# Quem opera a estação: estas redes já entram no painel pelas suas próprias fontes (CEMADEN, INEA e a empresa que o mantém, INMET);
# a ANA só as republica. Ficam de fora por padrão (ANA_HIDRO_EXCLUIR_OPERADORAS troca a lista; vazio = entram todas).
OPERADORAS_JA_NO_PAINEL = "CEMADEN,INEA-RJ,INFOPER,INMET"
# Estações da bacia do Rio Muriaé monitoradas pelo SGB/CPRM (SACE) em Minas Gerais — fora do inventário "RJ", incluídas à mão (03/11/2026):
# Patrocínio do Muriaé e Carangola. Aparecem na REDEC Noroeste (ver `fetchMunicipioRedecMap`).
# 29/11/2026: Rio Paraibuna (MG), a montante de Três Rios/Sapucaia, a pedido: UHE Sobragi jusante (58521085), PCH Monte Serrat montante 1 (58591000),
# Sobraji (58520000, SGB-CPRM) e PCH Paciência jusante (58490100, CEMIG): aparecem na REDEC Sul I (ver rios_monitoramento).
# + Fazenda do Maninho (58674000, Aperibé, Paraíba do Sul; operadora INEA-RJ, mas o painel não a tinha pela fonte do INEA e a ANA a publica): extras entram mesmo com operadora "já no painel".
EXTRAS_PADRAO = "58920000,58930000,58521085,58591000,58520000,58490100,58674000"
# Cotas de referência do SACE (SGB/CPRM, https://sace.sgb.gov.br, conferidas em 03/11/2026), em cm: código ANA -> (atenção, alerta, inundação, rio).
# Só cria a cota quando a estação ainda não tem: o que já foi editado no Admin não é sobrescrito.
# 04/12/2026: o SACE passou a publicar cotas para Porciúncula e São Fidélis (em 03/11/2026 não havia).
COTAS_SACE = {
    "58920000": (400.0, 450.0, 500.0, "Rio Muriaé"),  # Patrocínio do Muriaé (MG)
    "58930000": (200.0, 300.0, 390.0, "Rio Carangola"),  # Carangola (MG)
    "58934000": (300.0, 370.0, 460.0, "Rio Carangola"),  # Porciúncula
    "58880001": (400.0, 450.0, 500.0, "Rio Paraíba do Sul"),  # São Fidélis
    "58940000": (290.0, 340.0, 400.0, "Rio Muriaé"),  # Itaperuna
    "58960000": (300.0, 500.0, 750.0, "Rio Muriaé"),  # Cardoso Moreira
    "58974000": (800.0, 900.0, 1040.0, "Rio Paraíba do Sul"),  # Campos dos Goytacazes
}


def cotas_publicas(codigo: str, sessao=requests, timeout: float = 15.0) -> dict | None:
    """{"atencao": cm, "alerta": cm, "inundacao": cm} (só as que existem) da ANA para o nível; None se não há nenhuma. Levanta
    `requests.RequestException`/`ValueError` se o serviço falha (quem chama decide não gravar nada)."""
    r = sessao.get(COTAS_PUBLICAS_URL.format(codigo=codigo), headers={"Accept": "application/json"}, timeout=timeout)
    if hasattr(r, "raise_for_status"):
        r.raise_for_status()
    nomes = {"atenção": "atencao", "atencao": "atencao", "alerta": "alerta", "inundação": "inundacao", "inundacao": "inundacao"}
    out: dict = {}
    for item in (r.json() or {}).get("items", []):
        if str(item.get("tipo_sensor") or "").lower() != "nivel":
            continue
        chave = nomes.get(str(item.get("tipo_alerta") or "").strip().lower())
        valor = _num(item.get("valor_referencia"))
        if chave and valor is not None:
            out[chave] = valor
    return out or None


class AnaErro(RuntimeError):
    pass


def _dir_cache() -> Path:
    from django.conf import settings

    d = Path(getattr(settings, "BASE_DIR", ".")) / "cache_ana"
    d.mkdir(exist_ok=True)
    return d


def _ler_json(nome: str) -> dict:
    p = _dir_cache() / nome
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _gravar_json(nome: str, dados: dict) -> None:
    (_dir_cache() / nome).write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")


def _num(v) -> float | None:
    if v is None:
        return None
    try:
        return float(str(v).replace(",", "."))
    except ValueError:
        return None


def _epoch_validade(texto: str) -> float | None:
    """'Thu Oct 22 12:48:12 GMT-03:00 2026' -> epoch (None se não reconhecer)."""
    import re

    m = re.match(r"\w{3} (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) GMT([+-])(\d{2}):?(\d{2}) (\d{4})", texto)
    if not m:
        return None
    meses = {"Jan": 1, "Feb": 2, "Mar": 3, "Apr": 4, "May": 5, "Jun": 6, "Jul": 7, "Aug": 8, "Sep": 9, "Oct": 10, "Nov": 11, "Dec": 12}
    mes, dia, hh, mm_, ss, sinal, oh, om, ano = m.groups()
    if mes not in meses:
        return None
    desloc = dt.timedelta(hours=int(oh), minutes=int(om)) * (1 if sinal == "+" else -1)
    return dt.datetime(int(ano), meses[mes], int(dia), int(hh), int(mm_), int(ss), tzinfo=dt.timezone(desloc)).timestamp()


class ClienteAna:
    """Autenticação com token em cache, chamadas em série e novas tentativas. Não guarda nem loga credenciais."""

    def __init__(self, identificador: str, senha: str, sessao: requests.Session | None = None):
        if not identificador or not senha:
            raise AnaErro("Credenciais da ANA não configuradas (ANA_HIDRO_IDENTIFICADOR / ANA_HIDRO_SENHA).")
        self._id, self._senha = identificador, senha
        self.http = sessao or requests.Session()
        self._ultimo_uso = 0.0

    # -- token
    def token(self, forcar: bool = False) -> str:
        estado = _ler_json("estado.json")
        if not forcar and estado.get("token") and time.time() < float(estado.get("token_ate", 0)):
            return estado["token"]
        r = self.http.get(f"{BASE_URL}/OAUth/v1", headers={"Identificador": self._id, "Senha": self._senha}, timeout=30)
        if r.status_code != 200:
            raise AnaErro(f"Autenticação recusada pela ANA (HTTP {r.status_code}).")
        itens = (r.json() or {}).get("items") or {}
        token = itens.get("tokenautenticacao") or itens.get("token")
        if not token:
            raise AnaErro(f"Resposta de autenticação sem token ({str(itens.get('retorno') or itens.get('respostaautenticacao') or '')[:120]}).")
        # a ANA informa a validade ("Thu Oct 22 12:48:12 GMT-03:00 2026" — medido: 60 min; a resposta por e-mail disse 10 min): usamos o
        # menor entre a validade informada menos 2 min e 25 min, e nunca menos de 5 min
        ate = time.time() + TOKEN_VALIDADE_S
        validade = _epoch_validade(str(itens.get("validade") or ""))
        if validade:
            ate = min(max(validade - 120, time.time() + 300), time.time() + 25 * 60)
        estado.update({"token": token, "token_ate": ate})
        _gravar_json("estado.json", estado)
        return token

    # -- chamadas
    def get(self, rota: str, params: dict) -> list[dict]:
        """GET autenticado → lista `items`. Uma nova autenticação se o token for recusado; espera progressiva em falhas."""
        ultimo: Exception | None = None
        renovou = False
        for tentativa in range(TENTATIVAS):
            espera = PAUSA_ENTRE_CHAMADAS_S - (time.time() - self._ultimo_uso)
            if espera > 0:
                time.sleep(espera)
            try:
                r = self.http.get(f"{BASE_URL}{rota}", params=params, headers={"Authorization": f"Bearer {self.token()}"}, timeout=60)
                self._ultimo_uso = time.time()
                if r.status_code == 401 and not renovou:
                    renovou = True
                    self.token(forcar=True)
                    continue
                if r.status_code >= 500 or r.status_code == 429:
                    raise AnaErro(f"HTTP {r.status_code}")
                if r.status_code != 200:
                    raise AnaErro(f"HTTP {r.status_code} em {rota}")
                corpo = r.json() or {}
                itens = corpo.get("items")
                if isinstance(itens, list):
                    return itens
                if corpo.get("code") not in (None, 200):
                    raise AnaErro(f"{corpo.get('status')} {corpo.get('code')}: {str(corpo.get('message'))[:120]}")
                return []
            except (requests.RequestException, AnaErro, ValueError) as exc:
                ultimo = exc
                time.sleep(2 ** tentativa)  # 1 s, 2 s, 4 s
        raise AnaErro(f"Falha em {rota}: {ultimo}")

    # -- rotas
    def inventario(self, uf: str) -> list[dict]:
        return self.get("/HidroInventarioEstacoes/v1", {PARAMETRO_UF: uf})

    def serie_adotada(self, codigo: str, data: dt.date, intervalo: str = "HORA_6") -> list[dict]:
        p = PARAMETROS_SERIE
        return self.get("/HidroinfoanaSerieTelemetricaAdotada/v1", {p["estacao"]: codigo, p["filtro"]: "DATA_LEITURA", p["data"]: data.isoformat(), p["intervalo"]: intervalo})


def estacao_de_inventario(item: dict) -> dict | None:
    """Item do inventário → estação normalizada (ver `BaseConnector`); None se não serve (sem coordenada, não opera etc.)."""
    from core.municipios import canonico_ou_original, municipio_por_coordenada
    from core.rios_monitoramento import municipio_bonito  # "Patrocínio Do Muriaé" -> "Patrocínio do Muriaé"

    lat, lon = _num(item.get("Latitude")), _num(item.get("Longitude"))
    codigo = str(item.get("codigoestacao") or "").strip()
    if not codigo or lat is None or lon is None:
        return None
    if str(item.get("Operando", "1")) != "1":
        return None
    # só telemétricas: a flag Tipo_Estacao_Telemetrica = 1 (no RJ, 704 das 1.967 do inventário) e sem fim do período telemétrico
    if "Tipo_Estacao_Telemetrica" in item and str(item.get("Tipo_Estacao_Telemetrica")) != "1":
        return None
    if item.get("Data_Periodo_Telemetrica_Fim"):
        return None
    tipo = str(item.get("Tipo_Estacao") or "").lower()
    if tipo.startswith("fluvi"):
        tipo_estacao = Station.StationType.HIDROLOGICA
    elif tipo.startswith("pluvi"):
        tipo_estacao = Station.StationType.PLUVIOMETRICA
    else:
        return None
    municipio = municipio_por_coordenada(lat, lon) or canonico_ou_original(municipio_bonito(str(item.get("Municipio_Nome") or "").title()))
    return {
        "external_id": codigo,
        "name": municipio_bonito(str(item.get("Estacao_Nome") or codigo).title()),
        "municipality": municipio,
        "station_type": tipo_estacao,
        "status": Station.Status.ATIVA,
        "latitude": lat,
        "longitude": lon,
        "altitude_m": _num(item.get("Altitude")),
        "raw_metadata": {
            "ana_codigo": codigo,
            "tipo_ana": item.get("Tipo_Estacao"),
            "bacia": item.get("Bacia_Nome"),
            "operadora": item.get("Operadora_Sigla"),
            "responsavel": item.get("Responsavel_Sigla"),
            "municipio_hidro": item.get("Municipio_Nome"),
            "rio_nome": item.get("Rio_Nome"),
            "uf": item.get("UF_Estacao"),
        },
    }


def consolidar_pares(estacoes: list[dict]) -> list[dict]:
    """A mesma estação física aparece duas vezes no inventário — código pluviométrico (7 dígitos) e fluviométrico (8 dígitos), mesmo
    nome e operadora, coordenadas próximas — e a série devolve os dois juntos (chuva + cota + vazão) por qualquer dos códigos. Fica UMA: a
    fluviométrica (tipo hidrológica), com o código pluviométrico anotado nos metadados. A proximidade é medida em km: arredondar as
    coordenadas separava pares vizinhos que caíam de lados opostos do arredondamento (Porciúncula, 1,7 km, 04/12/2026)."""
    grupos: list[list[dict]] = []
    for e in estacoes:
        for g in grupos:
            if _mesma_estacao(g[0], e):
                g.append(e)
                break
        else:
            grupos.append([e])
    out = []
    for g in grupos:
        flu = [e for e in g if e["station_type"] == Station.StationType.HIDROLOGICA]
        base = (flu or g)[0]
        base["raw_metadata"]["codigos_ana"] = sorted(e["external_id"] for e in g)
        out.append(base)
    return out


def _mesma_estacao(a: dict, b: dict) -> bool:
    if a["name"].strip().lower() != b["name"].strip().lower() or a["raw_metadata"].get("operadora") != b["raw_metadata"].get("operadora"):
        return False
    norte = (a["latitude"] - b["latitude"]) * 111.0
    leste = (a["longitude"] - b["longitude"]) * 111.0 * math.cos(math.radians(a["latitude"]))
    return math.hypot(norte, leste) <= DISTANCIA_PAR_KM


# Estações cuja `Chuva_Adotada` é um total acumulado (sobe e zera), não a chuva do intervalo. Sobrescrever com ANA_HIDRO_CHUVA_ACUMULADA.
CHUVA_ACUMULADA_PADRAO = "58652000"
# 29/12/2026: a UHE Ilha dos Pombos mandou o total até 02/12/2026; de 03/12 em diante o valor já é a chuva do intervalo (oscila com
# resolução de 0,1 mm, sem acumular). Só o trecho antes desta data é convertido.
CHUVA_ACUMULADA_ATE = {"58652000": dt.datetime(2026, 12, 3, 3, 0, tzinfo=dt.timezone.utc)}  # 03/12 00h no RJ
# Queda do total para menos desta fração = contador zerou. Queda menor = falha passageira do sensor (57,6 → 43,2 → 57,6).
FRACAO_ZEROU = 0.2


def incrementos_de_acumulado(brutos: list[float]) -> list[float]:
    """Total acumulado (em ordem de tempo) → chuva de cada intervalo. Se o total cai para perto de zero, o contador zerou: o valor
    novo É a chuva desde a zerada. Queda parcial vale 0 e mantém o maior total como referência; sem isso, a volta ao valor de antes
    contava a mesma chuva duas vezes. O primeiro item não tem anterior e vale 0 (sem como saber quanto choveu antes dele)."""
    out: list[float] = []
    anterior: float | None = None
    for v in brutos:
        if anterior is not None and anterior * FRACAO_ZEROU <= v < anterior:
            out.append(0.0)
            continue
        out.append(0.0 if anterior is None else round(v - anterior if v >= anterior else v, 4))
        anterior = v
    return out


def corrigir_chuva_acumulada(estacao) -> int:
    """Reescreve as leituras de chuva da estação com a chuva de cada intervalo, recalculada a partir do total bruto guardado em
    `raw_payload["bruto"]`. Idempotente (só grava o que difere) e auditado: o valor antigo vai para `BaldeCorrigido` (modo
    "acumulado"), para conferir ou desfazer. Devolve quantas leituras mudaram."""
    from core.models import BaldeCorrigido

    leituras = list(Reading.objects.filter(station=estacao, reading_type=Reading.ReadingType.CHUVA_MM).order_by("timestamp"))
    com_bruto = [(r, _num((r.raw_payload or {}).get("bruto"))) for r in leituras]
    com_bruto = [(r, b) for r, b in com_bruto if b is not None]
    ate = CHUVA_ACUMULADA_ATE.get(estacao.external_id)
    totais = [b for r, b in com_bruto if ate is None or r.timestamp < ate]
    novos = incrementos_de_acumulado(totais) + [b for _, b in com_bruto[len(totais):]]
    mudar = [(r, n) for (r, _), n in zip(com_bruto, novos) if abs(r.value - n) > 1e-6]
    if not mudar:
        return 0
    BaldeCorrigido.objects.bulk_create([
        BaldeCorrigido(
            station=estacao, estacao_nome=estacao.name, fonte="ana", leitura_id=r.id, timestamp=r.timestamp, valor_mm=r.value,
            total_corrido_mm=_num((r.raw_payload or {}).get("bruto")), modo="acumulado", raw_payload=r.raw_payload or {},
        )
        for r, _ in mudar
    ])
    for r, n in mudar:
        r.value = n
    Reading.objects.bulk_update([r for r, _ in mudar], ["value"], batch_size=500)
    logger.info("ANA %s: %d leituras de chuva convertidas de acumulado para chuva do intervalo", estacao.external_id, len(mudar))
    return len(mudar)


def leituras_da_serie(codigo: str, itens: list[dict], fuso: ZoneInfo) -> list[dict]:
    """Itens da série adotada → leituras normalizadas. Cota em cm vira m; status 2 ("ruim") é descartado."""
    out: list[dict] = []
    for it in itens:
        quando = str(it.get("Data_Hora_Medicao") or "")[:19]
        try:
            instante = dt.datetime.strptime(quando, "%Y-%m-%d %H:%M:%S").replace(tzinfo=fuso).astimezone(dt.timezone.utc)
        except ValueError:
            continue
        campos = (
            (Reading.ReadingType.CHUVA_MM, "Chuva_Adotada", 1.0),
            (Reading.ReadingType.NIVEL_M, "Cota_Adotada", 0.01),
            (Reading.ReadingType.VAZAO_M3S, "Vazao_Adotada", 1.0),
        )
        for tipo, campo, fator in campos:
            valor = _num(it.get(campo))
            if valor is None or str(it.get(f"{campo}_Status", "0")) == "2":
                continue
            out.append(
                {
                    "external_id": codigo,
                    "reading_type": tipo,
                    "value": round(valor * fator, 4),
                    "timestamp": instante,
                    "raw_payload": {"status_qc": it.get(f"{campo}_Status"), "bruto": it.get(campo), "atualizado": it.get("Data_Atualizacao")},
                }
            )
    return out


class AnaHidroWebConnector(BaseConnector):
    slug = "ana"
    name = "ANA — Hidrotelemetria (HidroWebService)"
    website = "https://www.ana.gov.br/hidrowebservice/swagger-ui/index.html"
    description = "Estações pluviométricas e fluviométricas telemétricas da ANA no RJ (chuva, cota e vazão)."

    def __init__(self, cliente: ClienteAna | None = None):
        self._cliente = cliente
        self.uf = os.environ.get("ANA_HIDRO_UF", "RJ")
        # 12/12/2026: 40 -> 64 por rodada (ciclo de ~3 rodadas = 45-60 min caía para ~2 = 30 min; o painel aparecia ~1 h atrás da ANA)
        self.max_por_execucao = int(os.environ.get("ANA_HIDRO_MAX_POR_EXECUCAO", "64"))
        self.orcamento_s = float(os.environ.get("ANA_HIDRO_ORCAMENTO_S", "75"))  # tempo máximo lendo estações por rodada
        self.cotas_publicas = os.environ.get("ANA_COTAS_PUBLICAS", "1") not in ("0", "false", "")
        self._sessao_cotas = requests
        self.fuso = ZoneInfo(os.environ.get("ANA_HIDRO_FUSO", "America/Sao_Paulo"))
        self.excluir = {c.strip() for c in os.environ.get("ANA_HIDRO_EXCLUIR", "").split(",") if c.strip()}
        operadoras = os.environ.get("ANA_HIDRO_EXCLUIR_OPERADORAS", OPERADORAS_JA_NO_PAINEL)
        self.excluir_operadoras = {o.strip().upper() for o in operadoras.split(",") if o.strip()}
        self.extras = [c.strip() for c in os.environ.get("ANA_HIDRO_INCLUIR", EXTRAS_PADRAO).split(",") if c.strip()]
        self.chuva_acumulada = {c.strip() for c in os.environ.get("ANA_HIDRO_CHUVA_ACUMULADA", CHUVA_ACUMULADA_PADRAO).split(",") if c.strip()}

    @property
    def cliente(self) -> ClienteAna:
        if self._cliente is None:
            from django.conf import settings

            self._cliente = ClienteAna(getattr(settings, "ANA_HIDRO_IDENTIFICADOR", ""), getattr(settings, "ANA_HIDRO_SENHA", ""))
        return self._cliente

    def _inventario(self) -> list[dict]:
        cache = _ler_json("inventario.json")
        itens_cache = cache.get("itens") or []
        extras_no_cache = all(any(str(i.get("codigoestacao")) == c for i in itens_cache) for c in self.extras)
        if cache.get("uf") == self.uf and extras_no_cache and time.time() - float(cache.get("em", 0)) < INVENTARIO_VALIDADE_S:
            return cache["itens"]
        itens = list(self.cliente.inventario(self.uf))
        for codigo in self.extras:  # estações de outros estados/UF a incluir à mão
            if not any(str(i.get("codigoestacao")) == codigo for i in itens):
                itens += self.cliente.get("/HidroInventarioEstacoes/v1", {"Código da Estação": codigo})
        _gravar_json("inventario.json", {"uf": self.uf, "em": time.time(), "itens": itens})
        return itens

    def fetch_stations(self) -> list[dict]:
        estacoes = [e for e in (estacao_de_inventario(i) for i in self._inventario()) if e]
        estacoes = [e for e in estacoes if e["external_id"] in self.extras or str(e["raw_metadata"].get("operadora") or "").upper() not in self.excluir_operadoras]
        estacoes = [e for e in consolidar_pares(estacoes) if e["external_id"] not in self.excluir]
        return sorted(estacoes, key=lambda e: e["external_id"])

    def pos_ingestao(self, station_objs: dict, station_dicts: list[dict], leituras_criadas: list) -> None:
        from core.models import CotaHidrologica

        # Chuva acumulada → chuva do intervalo (antes de qualquer outra coisa ler essas leituras). Uma falha aqui não para o resto.
        for codigo in self.chuva_acumulada:
            estacao = station_objs.get(codigo)
            if estacao is not None:
                try:
                    corrigir_chuva_acumulada(estacao)
                except Exception:  # noqa: BLE001
                    logger.exception("ANA %s: falha ao converter chuva acumulada", codigo)

        for codigo, (atencao, alerta, inundacao, rio) in COTAS_SACE.items():
            estacao = station_objs.get(codigo)
            if estacao is None:
                continue
            CotaHidrologica.objects.get_or_create(
                station=estacao,
                defaults={
                    "atencao_cm": atencao, "alerta_cm": alerta, "inundacao_cm": inundacao, "rio": rio,
                    "responsavel": "SGB-CPRM", "codigo_referencia": codigo,
                    "observacao": "Cotas de referência do SACE/SGB-CPRM (conferidas em 03/11 e 04/12/2026).",
                },
            )

        if self.cotas_publicas:
            try:
                self.atualizar_cotas_publicas(station_objs)
            except Exception:  # noqa: BLE001 - cota é complemento: nunca derruba a ingestão
                logger.exception("ANA: falha ao atualizar as cotas publicadas pela ANA")

    def atualizar_cotas_publicas(self, station_objs: dict) -> int:
        """Traz Atenção/Alerta/Inundação da ANA para as estações hidrológicas (conferido em 12/12/2026: 25 das 127 estações da ANA no painel têm
        cotas no HidroWeb Mobile e 17 delas estavam "sem cota"). Só cria onde não há cota (ou a cota está vazia) e só mantém em dia as que
        foram criadas aqui (responsável "ANA"): o que alguém editou no Admin, ou veio do INEA/SACE, não é tocado. Cada rodada consulta no
        máximo `COTAS_PUBLICAS_POR_RODADA` estações (as nunca vistas primeiro), com cache de 7 dias em disco."""
        from core.models import CotaHidrologica

        cache = _ler_json("cotas_publicas.json")
        agora = time.time()
        hidro = [s for s in station_objs.values() if s.station_type == Station.StationType.HIDROLOGICA]

        def codigos(est) -> list[str]:
            cods = list((est.raw_metadata or {}).get("codigos_ana") or [])
            return cods or [est.external_id]

        pendentes = [c for est in hidro for c in codigos(est) if agora - float((cache.get(c) or {}).get("em", 0)) > COTAS_PUBLICAS_VALIDADE_S]
        pendentes.sort(key=lambda c: float((cache.get(c) or {}).get("em", 0)))  # nunca consultadas primeiro
        limite = time.time() + COTAS_PUBLICAS_ORCAMENTO_S
        for codigo in pendentes[:COTAS_PUBLICAS_POR_RODADA]:
            if time.time() > limite:
                break
            try:
                cache[codigo] = {"em": time.time(), "cotas": cotas_publicas(codigo, self._sessao_cotas)}
            except (requests.RequestException, ValueError) as exc:
                logger.warning("ANA cotas %s: %s", codigo, exc)
            time.sleep(0.2)
        _gravar_json("cotas_publicas.json", cache)

        mudou = 0
        for est in hidro:
            cotas = next((c for c in ((cache.get(cod) or {}).get("cotas") for cod in sorted(codigos(est), key=len, reverse=True)) if c), None)
            if not cotas:
                continue
            valores = {"atencao_cm": cotas.get("atencao"), "alerta_cm": cotas.get("alerta"), "inundacao_cm": cotas.get("inundacao")}
            atual = CotaHidrologica.objects.filter(station=est).first()
            if atual is None:
                CotaHidrologica.objects.create(
                    station=est, rio=str((est.raw_metadata or {}).get("rio_nome") or "").title(), responsavel=COTA_RESPONSAVEL,
                    codigo_referencia=est.external_id, observacao="Cotas publicadas pela ANA (HidroWeb Mobile), conferidas em 12/12/2026.", **valores,
                )
                mudou += 1
            elif atual.responsavel == COTA_RESPONSAVEL or all(getattr(atual, k) is None for k in valores):
                if any(getattr(atual, k) != v for k, v in valores.items()):
                    for k, v in valores.items():
                        setattr(atual, k, v)
                    atual.responsavel = COTA_RESPONSAVEL
                    atual.save()
                    mudou += 1
        if mudou:
            logger.info("ANA: %d estações com cotas de atenção/alerta/inundação criadas ou atualizadas a partir da ANA", mudou)
        return mudou

    def prioritarias(self, stations: list[dict]) -> list[str]:
        """Estações perto do alerta (nível ≥ 85% da cota de atenção ou já classificadas acima de normal): lidas em toda rodada, para não
        esperar o rodízio. Falha silenciosa (devolve vazio) — é só uma otimização."""
        try:
            from core.models import CotaHidrologica

            ids = {e["external_id"] for e in stations}
            quentes: list[tuple[float, str]] = []
            for cota in CotaHidrologica.objects.filter(station__source__slug="ana", station__external_id__in=ids).select_related("station"):
                ultimo = Reading.objects.filter(station=cota.station, reading_type=Reading.ReadingType.NIVEL_M).order_by("-timestamp").values_list("value", flat=True).first()
                if ultimo is None:
                    continue
                nivel_cm = float(ultimo) * 100
                classe = cota.classificar(nivel_cm)
                perto = cota.atencao_cm is not None and nivel_cm >= PRIORIDADE_FRACAO_ATENCAO * cota.atencao_cm
                if classe in ("atencao", "alerta", "transbordo", "extrema") or perto:
                    quentes.append((-(nivel_cm / (cota.atencao_cm or nivel_cm or 1)), cota.station.external_id))
            return [c for _, c in sorted(quentes)[:PRIORITARIAS_MAX]]
        except Exception:  # noqa: BLE001
            logger.exception("ANA: falha ao listar as estações prioritárias")
            return []

    def fetch_readings(self, stations: list[dict]) -> list[dict]:
        """Lê no máximo `max_por_execucao` estações por rodada, em rodízio (cursor em disco): com ~100 estações o ciclo completo
        leva poucas execuções do cron e cada uma cabe no tempo do servidor compartilhado."""
        if not stations:
            return []
        estado = _ler_json("estado.json")
        inicio = int(estado.get("cursor", 0)) % len(stations)
        quentes = set(self.prioritarias(stations))
        primeiras = [e for e in stations if e["external_id"] in quentes]
        # o rodízio segue a partir do cursor; as prioritárias já lidas nesta rodada não repetem
        rodizio = [e for e in (stations[(inicio + k) % len(stations)] for k in range(len(stations))) if e["external_id"] not in quentes]
        lote = primeiras + rodizio[: self.max_por_execucao]  # as prioritárias não gastam vagas do rodízio
        hoje = dt.datetime.now(self.fuso).date()
        leituras: list[dict] = []
        limite = time.time() + self.orcamento_s
        feitas_rodizio = 0
        for n, est in enumerate(lote):
            if n and time.time() > limite:
                break  # sem estourar o tempo do CGI: o que faltou fica para a próxima rodada (cursor)
            try:
                leituras += leituras_da_serie(est["external_id"], self.cliente.serie_adotada(est["external_id"], hoje), self.fuso)
            except AnaErro as exc:
                logger.warning("ANA %s: %s", est["external_id"], exc)
            if est["external_id"] not in quentes:
                feitas_rodizio += 1
                if feitas_rodizio % 10 == 0:  # grava o cursor aos poucos: se o servidor interromper a rodada, o progresso não se perde
                    parcial = _ler_json("estado.json")
                    parcial["cursor"] = self._cursor_depois(stations, inicio, quentes, feitas_rodizio)
                    _gravar_json("estado.json", parcial)
        estado = _ler_json("estado.json")
        # o cursor anda pelas estações do rodízio, que são todas menos as prioritárias: converte para a posição na lista completa
        estado["cursor"] = self._cursor_depois(stations, inicio, quentes, feitas_rodizio)
        _gravar_json("estado.json", estado)
        return leituras

    @staticmethod
    def _cursor_depois(stations: list[dict], inicio: int, quentes: set, feitas_rodizio: int) -> int:
        """Posição (na lista completa) logo depois da `feitas_rodizio`-ésima estação não prioritária contada a partir de `inicio`."""
        n, vistas = len(stations), 0
        for k in range(n):
            if vistas >= feitas_rodizio:
                return (inicio + k) % n
            if stations[(inicio + k) % n]["external_id"] not in quentes:
                vistas += 1
        return (inicio + n) % n
