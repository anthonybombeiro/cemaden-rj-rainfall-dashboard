"""
Conector para estações pessoais (PWS) do Weather Underground / The Weather
Company (IBM) no estado do RJ.

Ao contrário de uma tentativa anterior (descartada) de descobrir a rede
inteira de estações por engenharia reversa, este conector só consulta
códigos de estação específicos e já conhecidos, vindos de fontes externas
confiáveis — Defesas Civis municipais (Rio das Ostras, Casimiro de Abreu,
Macaé) e uma planilha repassada por terceiros cobrindo mais municípios do
RJ (filtrada para manter só estações a até 40km do município de
referência). Essa é a forma pretendida de uso da API: consultar dados de
estações cujo ID você já tem, com uma chave de API própria (não a chave
pública embutida no site, usada só numa investigação inicial e
descartada).

Como conseguir a chave (self-service, gratuito, sem precisar negociar
com a IBM):
  1. Criar conta em https://www.wunderground.com/signup
  2. Em "My Profile" > "My Devices", adicionar um dispositivo PWS (não
     precisa ter uma estação de verdade, é só um passo burocrático)
  3. Gerar a chave em https://www.wunderground.com/member/api-keys
  4. Configurar em WUNDERGROUND_API_KEY no .env

Endpoint usado: GET https://api.weather.com/v2/pws/observations/current
(mesma API que a própria página do Wunderground usa, sem CAPTCHA nem
bloqueio para consultas de estações já conhecidas).
"""

from __future__ import annotations

import datetime as dt
import logging
import time

import requests
from django.conf import settings

from core.models import Reading, Station
from core.municipios import municipio_por_coordenada
from core.outros_estados import municipio_e_uf_wunderground

from ingestion.wunderground_bairros import nomes_de_exibicao

from .base import TETO_PLAUSIVEL_BALDE_MM, BaseConnector, bucket_from_running_daily_detalhe

logger = logging.getLogger("ingestion")

CURRENT_URL = "https://api.weather.com/v2/pws/observations/current"
# Observações de ~5 min do dia (cada uma com o `precipTotal` corrido) — usadas só para
# recuperar lacunas de coleta (06/10/2026).
ALL_1DAY_URL = "https://api.weather.com/v2/pws/observations/all/1day"
LACUNA_MIN = dt.timedelta(minutes=45)  # intervalo sem leitura nossa que dispara a recuperação
MAX_LACUNAS_POR_RODADA = 0  # 05/11/2026: sem chamadas extras (a chave tem cota diária de ~1,5 mil chamadas)
# 05/11/2026: a TWC limitou a chave a ~1,5 mil chamadas/dia. Cada estação é consultada 1 vez a cada
# RODADAS_POR_CICLO rodadas de 15 min (= 2 h): ~109 estações x 12/dia ≈ 1,3 mil chamadas.
RODADAS_POR_CICLO = 8

# Passadas pelas Defesas Civis municipais (setembro/2026). Nome/município
# confirmados consultando cada código nesta mesma API.
# 05/11/2026: estações de Macaé que o portal de telemetria de Macaé (UFRJ/DC) já repassa com
# histórico — passam a ser coletadas por lá (conector macae_ufrj), poupando chamadas à API da TWC.
MIGRADAS_PARA_MACAE = {
    "IMACA6", "IMACA7", "IMACA13", "IMACA15", "IMACA26", "IMACA28", "IMACA30", "IMACA31", "IMACA32",
    "IMACA36", "IMACA41", "IMACA42", "IMACA46", "IMACA52", "IMACA53", "IMACA56", "IMACA58", "IMACA60",
}

STATIONS_RJ_COMPLETA = [
    {"external_id": "IRIODA6", "name": "Rio das Ostras", "municipality": "Rio das Ostras", "latitude": -22.527074, "longitude": -41.957646},
    {"external_id": "IRIODA15", "name": "REBIO União", "municipality": "Rio das Ostras", "latitude": -22.426845, "longitude": -42.020862},
    {"external_id": "IRIODA5", "name": "Rio das Ostras", "municipality": "Rio das Ostras", "latitude": -22.43, "longitude": -41.95},
    {"external_id": "IRIODA16", "name": "Rio das Ostras", "municipality": "Rio das Ostras", "latitude": -22.43, "longitude": -41.95},
    {"external_id": "ICASIM3", "name": "Casimiro de Abreu", "municipality": "Casimiro de Abreu", "latitude": -22.473088, "longitude": -42.201497},
    {"external_id": "ICASIM4", "name": "Casimiro de Abreu", "municipality": "Casimiro de Abreu", "latitude": -22.369534, "longitude": -42.208562},
    {"external_id": "ICASIM5", "name": "Barra de São João", "municipality": "Casimiro de Abreu", "latitude": -22.573707, "longitude": -41.985545},
    {"external_id": "IMACA53", "name": "Sana", "municipality": "Macaé", "latitude": -22.325677, "longitude": -42.186135},
    {"external_id": "INOVAF35", "name": "São Pedro da Serra", "municipality": "Nova Friburgo", "latitude": -22.31715, "longitude": -42.323932},
    {"external_id": "INOVAF41", "name": "Lumiar", "municipality": "Nova Friburgo", "latitude": -22.404548, "longitude": -42.43402},
    {"external_id": "IARMAO4", "name": "Armação dos Búzios", "municipality": "Armação dos Búzios", "latitude": -22.75, "longitude": -41.88},
    {"external_id": "IARMAO9", "name": "Armação dos Búzios", "municipality": "Armação dos Búzios", "latitude": -22.75, "longitude": -41.88},
    {"external_id": "ICABOF7", "name": "Tamoios", "municipality": "Cabo Frio", "latitude": -22.732238, "longitude": -41.975914},
    {"external_id": "ICABOF8", "name": "Tamoios", "municipality": "Cabo Frio", "latitude": -22.717779, "longitude": -42.022813},
    {"external_id": "ICABOF4", "name": "Cabo Frio", "municipality": "Cabo Frio", "latitude": -22.884885, "longitude": -42.033956},
    {"external_id": "IARRAI26", "name": "Arraial do Cabo", "municipality": "Arraial do Cabo", "latitude": -22.964696, "longitude": -42.026695},
    # Lote adicional (setembro/2026) — lista repassada por terceiros (não
    # descoberta por varredura própria), filtrada para manter só estações a
    # até 40km do município consultado (campo "distance_km" da planilha
    # original), para não incluir estações de outros estados que só
    # apareceram por serem "a mais próxima" de um município de fronteira.
    {"external_id": "IANGRA31", "name": "Angra dos Reis", "municipality": "Angra dos Reis", "latitude": -23.012, "longitude": -44.298},
    {"external_id": "IANGRA34", "name": "Angra dos Reis", "municipality": "Angra dos Reis", "latitude": -22.99949, "longitude": -44.24549},
    {"external_id": "IAREAL7", "name": "Areal", "municipality": "Areal", "latitude": -22.22684, "longitude": -43.11701},
    {"external_id": "IARMAO3", "name": "Armação dos Búzios", "municipality": "Araruama", "latitude": -22.77118, "longitude": -41.92827},
    {"external_id": "IBARRA137", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.36619, "longitude": -43.86626},
    {"external_id": "IBARRA138", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.36581, "longitude": -43.86441},
    {"external_id": "IBARRA22", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.44419, "longitude": -43.78485},
    {"external_id": "IBARRA57", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.37011, "longitude": -43.86977},
    {"external_id": "IBARRA79", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.45505, "longitude": -43.85439},
    {"external_id": "IBARRA88", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.45842, "longitude": -43.84123},
    {"external_id": "IBARRADO2", "name": "Barra do Piraí", "municipality": "Barra do Piraí", "latitude": -22.44515, "longitude": -43.78394},
    {"external_id": "IBOCAI22", "name": "Bocaina de Minas", "municipality": "Itatiaia", "latitude": -22.29651, "longitude": -44.52643},
    {"external_id": "ICUNHA2", "name": "Cunha", "municipality": "Paraty", "latitude": -23.10686, "longitude": -44.96511},
    {"external_id": "ICUNHA4", "name": "Cunha", "municipality": "Paraty", "latitude": -23.18708, "longitude": -44.93203},
    {"external_id": "ICUNHA6", "name": "Cunha", "municipality": "Paraty", "latitude": -23.07028, "longitude": -44.96467},
    {"external_id": "ICUNHA7", "name": "Cunha", "municipality": "Paraty", "latitude": -23.21659, "longitude": -45.0341},
    {"external_id": "ICUNHA8", "name": "Cunha", "municipality": "Paraty", "latitude": -23.12822, "longitude": -44.93477},
    {"external_id": "ICUNHA9", "name": "Cunha", "municipality": "Paraty", "latitude": -23.02299, "longitude": -45.02363},
    {"external_id": "IITAGU8", "name": "Itaguaí", "municipality": "Itaguaí", "latitude": -22.91842, "longitude": -43.84706},
    {"external_id": "IITATI13", "name": "Itatiaia", "municipality": "Itatiaia", "latitude": -22.42211, "longitude": -44.53963},
    {"external_id": "IITATI4", "name": "Itatiaia", "municipality": "Barra Mansa", "latitude": -22.45121, "longitude": -44.52211},
    {"external_id": "IJUIZD29", "name": "Juiz de Fora", "municipality": "Comendador Levy Gasparian", "latitude": -21.783, "longitude": -43.362},
    {"external_id": "IJUIZD31", "name": "Juiz de Fora", "municipality": "Comendador Levy Gasparian", "latitude": -21.78475, "longitude": -43.34854},
    {"external_id": "IJUIZD37", "name": "Juiz de Fora", "municipality": "Comendador Levy Gasparian", "latitude": -21.7828, "longitude": -43.37049},
    {"external_id": "IJUIZD39", "name": "Juiz de Fora", "municipality": "Comendador Levy Gasparian", "latitude": -21.7766, "longitude": -43.4108},
    {"external_id": "IJUIZD9", "name": "Juiz de Fora", "municipality": "Comendador Levy Gasparian", "latitude": -21.783, "longitude": -43.396},
    {"external_id": "IMACA15", "name": "Macaé", "municipality": "Macaé", "latitude": -22.40134, "longitude": -41.80165},
    {"external_id": "IMACA26", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.3899, "longitude": -41.80611},
    {"external_id": "IMACA30", "name": "Macaé", "municipality": "Casimiro de Abreu", "latitude": -22.40429, "longitude": -41.86027},
    {"external_id": "IMACA31", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.36832, "longitude": -41.78816},
    {"external_id": "IMACA32", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.38228, "longitude": -41.78487},
    {"external_id": "IMACA44", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.403, "longitude": -41.796},
    {"external_id": "IMACA46", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.3888, "longitude": -41.77677},
    {"external_id": "IMACA51", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.337, "longitude": -41.775},
    {"external_id": "IMACA52", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.334, "longitude": -41.73642},
    {"external_id": "IMACA56", "name": "Macaé", "municipality": "Rio das Ostras", "latitude": -22.41, "longitude": -41.808},
    {"external_id": "IMACA58", "name": "Macaé", "municipality": "Carapebus", "latitude": -22.37008, "longitude": -41.77558},
    {"external_id": "IMACA6", "name": "Macaé", "municipality": "Macaé", "latitude": -22.40744, "longitude": -41.84599},
    {"external_id": "IMACA7", "name": "Macaé", "municipality": "Macaé", "latitude": -22.40713, "longitude": -41.84594},
    {"external_id": "IMANGA43", "name": "Mangaratiba", "municipality": "Angra dos Reis", "latitude": -22.92565, "longitude": -44.07865},
    {"external_id": "IMARIC14", "name": "Maricá", "municipality": "Itaboraí", "latitude": -22.95518, "longitude": -42.71384},
    {"external_id": "IMARIC16", "name": "Maricá", "municipality": "Itaboraí", "latitude": -22.96697, "longitude": -42.91351},
    {"external_id": "IMIMOS4", "name": "Mimoso do Sul", "municipality": "Bom Jesus do Itabapoana", "latitude": -21.07611, "longitude": -41.31991},
    {"external_id": "IMINASGE43", "name": "Pequeri", "municipality": "Comendador Levy Gasparian", "latitude": -21.86331, "longitude": -43.13578},
    {"external_id": "INOVAF18", "name": "Nova Friburgo", "municipality": "Cachoeiras de Macacu", "latitude": -22.35354, "longitude": -42.58707},
    {"external_id": "INOVAF23", "name": "Nova Friburgo", "municipality": "Bom Jardim", "latitude": -22.27538, "longitude": -42.48095},
    {"external_id": "INOVAF27", "name": "Nova Friburgo", "municipality": "Bom Jardim", "latitude": -22.23384, "longitude": -42.53723},
    {"external_id": "INOVAF28", "name": "Nova Friburgo", "municipality": "Bom Jardim", "latitude": -22.31564, "longitude": -42.54735},
    {"external_id": "INOVAF30", "name": "Nova Friburgo", "municipality": "Bom Jardim", "latitude": -22.28709, "longitude": -42.53403},
    {"external_id": "INOVAF31", "name": "Nova Friburgo", "municipality": "Bom Jardim", "latitude": -22.32888, "longitude": -42.46636},
    {"external_id": "INOVAF42", "name": "Nova Friburgo", "municipality": "Cachoeiras de Macacu", "latitude": -22.30672, "longitude": -42.59976},
    {"external_id": "INOVAI19", "name": "Nova Iguaçu", "municipality": "Belford Roxo", "latitude": -22.753, "longitude": -43.46},
    {"external_id": "INOVAI21", "name": "Nova Iguaçu", "municipality": "Belford Roxo", "latitude": -22.67262, "longitude": -43.47644},
    {"external_id": "IPARAB10", "name": "Paraíba do Sul", "municipality": "Areal", "latitude": -22.06588, "longitude": -43.33001},
    {"external_id": "IPARAB14", "name": "Paraíba do Sul", "municipality": "Areal", "latitude": -22.19675, "longitude": -43.17392},
    {"external_id": "IPASSA105", "name": "Passa Vinte", "municipality": "Barra Mansa", "latitude": -22.19815, "longitude": -44.2545},
    {"external_id": "IPETRP11", "name": "Petrópolis", "municipality": "Areal", "latitude": -22.36973, "longitude": -43.13015},
    {"external_id": "IPETRP17", "name": "Petrópolis", "municipality": "Duque de Caxias", "latitude": -22.522, "longitude": -43.205},
    {"external_id": "IPETRP21", "name": "Petrópolis", "municipality": "Areal", "latitude": -22.30908, "longitude": -43.04771},
    {"external_id": "IPETRP25", "name": "Petrópolis", "municipality": "Belford Roxo", "latitude": -22.52825, "longitude": -43.21554},
    {"external_id": "IPETRP27", "name": "Petrópolis", "municipality": "Areal", "latitude": -22.25714, "longitude": -43.0573},
    {"external_id": "IPETRP35", "name": "Petrópolis", "municipality": "Areal", "latitude": -22.42808, "longitude": -43.08782},
    {"external_id": "IPETRP36", "name": "Petrópolis", "municipality": "Duque de Caxias", "latitude": -22.44419, "longitude": -43.32945},
    {"external_id": "IPETRP37", "name": "Petrópolis", "municipality": "Areal", "latitude": -22.4266, "longitude": -43.3237},
    {"external_id": "IPETRP7", "name": "Petrópolis", "municipality": "Duque de Caxias", "latitude": -22.496, "longitude": -43.205},
    {"external_id": "IRESEN10", "name": "Resende", "municipality": "Itatiaia", "latitude": -22.35883, "longitude": -44.50266},
    {"external_id": "IRESEN13", "name": "Resende", "municipality": "Itatiaia", "latitude": -22.37285, "longitude": -44.704},
    {"external_id": "IRESEN15", "name": "Resende", "municipality": "Itatiaia", "latitude": -22.42118, "longitude": -44.72877},
    {"external_id": "IRESEN17", "name": "Resende", "municipality": "Itatiaia", "latitude": -22.37692, "longitude": -44.7027},
    {"external_id": "IRESEN20", "name": "Resende", "municipality": "Itatiaia", "latitude": -22.32921, "longitude": -44.52773},
    {"external_id": "IRIOBO1", "name": "Rio Bonito", "municipality": "Araruama", "latitude": -22.70884, "longitude": -42.62648},
    {"external_id": "IRIOCL8", "name": "Rio Claro", "municipality": "Angra dos Reis", "latitude": -22.83148, "longitude": -44.19797},
    {"external_id": "IRIODE105", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.97068, "longitude": -43.39212},
    {"external_id": "IRIODE108", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.82874, "longitude": -43.37221},
    {"external_id": "IRIODE109", "name": "Rio de Janeiro", "municipality": "Rio de Janeiro", "latitude": -23.011, "longitude": -43.328},
    {"external_id": "IRIODE112", "name": "Rio de Janeiro", "municipality": "Itaguaí", "latitude": -22.91584, "longitude": -43.55959},
    {"external_id": "IRIODE113", "name": "Rio de Janeiro", "municipality": "Itaguaí", "latitude": -22.98376, "longitude": -43.49675},
    {"external_id": "IRIODE114", "name": "Rio de Janeiro", "municipality": "Itaboraí", "latitude": -22.93798, "longitude": -43.1829},
    {"external_id": "IRIODE122", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.87591, "longitude": -43.24805},
    {"external_id": "IRIODE130", "name": "Rio de Janeiro", "municipality": "Niterói", "latitude": -22.97067, "longitude": -43.22468},
    {"external_id": "IRIODE135", "name": "Rio de Janeiro", "municipality": "Itaboraí", "latitude": -22.935, "longitude": -43.179},
    {"external_id": "IRIODE144", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.79683, "longitude": -43.20086},
    {"external_id": "IRIODE146", "name": "Rio de Janeiro", "municipality": "Rio de Janeiro", "latitude": -23.03109, "longitude": -43.33812},
    {"external_id": "IRIODE149", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.865, "longitude": -43.229},
    {"external_id": "IRIODE150", "name": "Rio de Janeiro", "municipality": "Itaboraí", "latitude": -22.94851, "longitude": -43.17892},
    {"external_id": "IRIODE157", "name": "Rio de Janeiro", "municipality": "Maricá", "latitude": -22.96192, "longitude": -43.20245},
    {"external_id": "IRIODE159", "name": "Rio de Janeiro", "municipality": "Rio de Janeiro", "latitude": -23.01, "longitude": -43.319},
    {"external_id": "IRIODE165", "name": "Rio de Janeiro", "municipality": "Queimados", "latitude": -23.01586, "longitude": -43.45978},
    {"external_id": "IRIODE170", "name": "Rio de Janeiro", "municipality": "Itaboraí", "latitude": -22.93, "longitude": -43.177},
    {"external_id": "IRIODE81", "name": "Rio de Janeiro", "municipality": "Itaguaí", "latitude": -23.0, "longitude": -43.605},
    {"external_id": "IRIODE85", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.793, "longitude": -43.18},
    {"external_id": "IRIODE89", "name": "Rio de Janeiro", "municipality": "Maricá", "latitude": -22.965, "longitude": -43.183},
    {"external_id": "IRIODE90", "name": "Rio de Janeiro", "municipality": "Belford Roxo", "latitude": -22.865, "longitude": -43.229},
    {"external_id": "IRIODE96", "name": "Rio de Janeiro", "municipality": "Nilópolis", "latitude": -22.98336, "longitude": -43.30811},
    {"external_id": "IRIODEJA96", "name": "Rio de Janeiro", "municipality": "Niterói", "latitude": -22.98195, "longitude": -43.22173},
    {"external_id": "ISEROP9", "name": "Seropédica", "municipality": "Engenheiro Paulo de Frontin", "latitude": -22.699, "longitude": -43.649},
    {"external_id": "ISOPAULO82", "name": "São José do Barreiro", "municipality": "Angra dos Reis", "latitude": -22.70542, "longitude": -44.62803},
    {"external_id": "ITERES23", "name": "Teresópolis", "municipality": "Cachoeiras de Macacu", "latitude": -22.37182, "longitude": -42.86937},
    {"external_id": "ITERES38", "name": "Teresópolis", "municipality": "Cachoeiras de Macacu", "latitude": -22.30064, "longitude": -42.81629},
    {"external_id": "ITERES48", "name": "Teresópolis", "municipality": "Areal", "latitude": -22.42858, "longitude": -42.97821},
    {"external_id": "ITERES52", "name": "Teresópolis", "municipality": "Areal", "latitude": -22.38998, "longitude": -42.90872},
    {"external_id": "IVALEN513", "name": "Valença", "municipality": "Barra do Piraí", "latitude": -22.36756, "longitude": -43.85295},
    {"external_id": "IVALEN520", "name": "Valença", "municipality": "Barra Mansa", "latitude": -22.230437, "longitude": -44.047661},
    {"external_id": "IVALEN530", "name": "Valença", "municipality": "Barra do Piraí", "latitude": -22.28074, "longitude": -43.74289},
    {"external_id": "IVOLTA15", "name": "Volta Redonda", "municipality": "Barra do Piraí", "latitude": -22.49598, "longitude": -44.07209},
]
STATIONS_RJ = [e for e in STATIONS_RJ_COMPLETA if e["external_id"] not in MIGRADAS_PARA_MACAE]


class WundergroundConnector(BaseConnector):
    slug = "wunderground"
    name = "Weather Underground (PWS)"
    website = "https://www.wunderground.com/"
    description = "Estações PWS indicadas pelas Defesas Civis municipais (Rio das Ostras, Casimiro de Abreu, Macaé e região)."

    def fetch_stations(self) -> list[dict]:
        # `observacao_oficial` (última observação da fonte, gravada em
        # `pos_ingestao`) precisa sobreviver ao `update_or_create` desta rodada,
        # senão estação que não respondeu (204) perderia o dado.
        anteriores = {
            st.external_id: (st.raw_metadata or {}).get("observacao_oficial")
            for st in Station.objects.filter(source__slug=self.slug)
        }
        estacoes = []
        nomes = nomes_de_exibicao(STATIONS_RJ)
        for s in STATIONS_RJ:
            # Município da planilha de origem é digitado à mão e tem erro
            # conhecido (2026-10-01, achado pelo usuário: várias estações
            # "Resende" vinham com municipality="Itatiaia", fora do
            # polígono real de Resende no mapa). Ponto-no-polígono contra
            # a malha oficial do IBGE é a fonte confiável; só cai pro
            # valor da planilha se a coordenada não bater em nenhum
            # município (ex: estação fora do RJ ou bem em cima de uma
            # fronteira com erro de precisão do polígono).
            # 05/12/2026: fora do RJ (Cunha SP, Juiz de Fora MG...) vale o município real, não o da planilha (ver core/outros_estados.py)
            municipio_real, uf = municipio_e_uf_wunderground(s["external_id"], municipio_por_coordenada(s["latitude"], s["longitude"]), s["municipality"])
            estacoes.append(
                {
                    "external_id": s["external_id"],
                    "name": nomes[s["external_id"]],
                    "municipality": municipio_real,
                    "station_type": Station.StationType.METEOROLOGICA,
                    "status": Station.Status.DESCONHECIDO,
                    "latitude": s["latitude"],
                    "longitude": s["longitude"],
                    "altitude_m": None,
                    "raw_metadata": {
                        **s,
                        "municipio_planilha": s["municipality"],
                        "uf": uf,
                        "observacao_oficial": anteriores.get(s["external_id"]),
                    },
                }
            )
        return estacoes

    def fetch_readings(self, stations: list[dict]) -> list[dict]:
        api_key = getattr(settings, "WUNDERGROUND_API_KEY", "")
        if not api_key:
            logger.info("WUNDERGROUND_API_KEY não configurado — pulando leituras do Wunderground.")
            return []
        if getattr(settings, "WUNDERGROUND_PAUSADO", False):
            logger.info("Wunderground pausado (chave limitada pela IBM) — sem chamadas à API.")
            return []

        readings: list[dict] = []
        self._obs: dict[str, dict] = {}
        self._lacunas_buscadas = 0
        status_http_msg: dict[str, str] = {}
        status_http: dict[str, int] = {}  # 05/11: diagnóstico (antes as falhas só iam para o log, que ninguém lê)
        # rodízio: o "slot" muda a cada 15 min; a estação i é lida quando i % ciclo == slot
        slot = int(time.time() // 900) % RODADAS_POR_CICLO
        ordenadas = sorted(stations, key=lambda x: x["external_id"])
        for i, st in enumerate(ordenadas):
            if i % RODADAS_POR_CICLO != slot:
                continue
            codigo = st["external_id"]
            try:
                resp = requests.get(
                    CURRENT_URL,
                    params={
                        "stationId": codigo,
                        "format": "json",
                        "units": "m",
                        "numericPrecision": "decimal",
                        "apiKey": api_key,
                    },
                    timeout=15,
                )
                status_http[str(resp.status_code)] = status_http.get(str(resp.status_code), 0) + 1
                if resp.status_code >= 400 and "corpo" not in status_http_msg:
                    status_http_msg["corpo"] = (resp.text or "")[:160].replace(chr(10), " ")
                if resp.status_code == 204:
                    continue  # estação sem leitura recente (comum, não é erro)
                resp.raise_for_status()
                payload = resp.json()
            except Exception as exc:  # noqa: BLE001
                logger.exception("Falha ao buscar leitura Wunderground de %s", codigo)
                if not str(exc).startswith(("401", "403", "429")) and "HTTP" not in str(type(exc)):
                    status_http["erro:" + type(exc).__name__] = status_http.get("erro:" + type(exc).__name__, 0) + 1
                continue

            observacoes = payload.get("observations") or []
            if not observacoes:
                continue
            obs = observacoes[0]
            timestamp = _parse_timestamp(obs.get("obsTimeUtc"))
            if timestamp is None:
                continue

            metric = obs.get("metric") or {}

            def add(reading_type, valor, qc_hint=None):
                if valor is None:
                    return
                leitura = {
                    "external_id": codigo,
                    "reading_type": reading_type,
                    "value": float(valor),
                    "timestamp": timestamp,
                    "raw_payload": obs,
                }
                if qc_hint:
                    leitura["qc_hint"] = qc_hint
                readings.append(leitura)

            # Retrato OFICIAL da observação (03/10/2026), p/ a tabela da fonte:
            # `precipTotal` é o total do dia da própria estação (referência p/
            # conferir nosso "Hoje"), `qcStatus` é o controle de qualidade do
            # Weather Company (1 = aprovado, 0 = reprovado, -1 = não avaliado).
            self._obs[codigo] = {
                "referencia": timestamp.isoformat(),
                "precip_total_mm": (obs.get("metric") or {}).get("precipTotal"),
                "precip_rate_mm_h": (obs.get("metric") or {}).get("precipRate"),
                "qc_status": obs.get("qcStatus"),
                "software": obs.get("softwareType"),
                "bairro": obs.get("neighborhood"),
                "elevacao_m": (obs.get("metric") or {}).get("elev"),
            }

            # Filtro de plausibilidade (2026-09-28, faixa ampliada no mesmo dia após
            # feedback do usuário): a estação "Itatiaia" (IITATI4) chegou a reportar
            # 60°C de máxima e -40°C de mínima (sensor com defeito/mal instalado) —
            # -15°C a 50°C cobre tanto o litoral (recordes de calor do RJ chegam a
            # ~43°C) quanto o Parque Nacional do Itatiaia (~2.700m, onde já geou com
            # temperatura negativa de verdade), com folga, mas descarta esses
            # absurdos. Umidade relativa é sempre 0-100% por definição; fora disso é
            # erro de sensor/transmissão.
            temp_valor = metric.get("temp")
            if temp_valor is not None and -15 <= float(temp_valor) <= 50:
                add(Reading.ReadingType.TEMPERATURA_C, temp_valor)
            umidade_valor = obs.get("humidity")
            if umidade_valor is not None and 0 <= float(umidade_valor) <= 100:
                add(Reading.ReadingType.UMIDADE_PCT, umidade_valor)
            # precipTotal é corrido desde a meia-noite local, não um valor
            # por-janela — convertido pra "balde" (chuva NESSE intervalo),
            # comparando com o que já guardamos hoje pra essa estação, pra
            # ficar escalonado igual às fontes tipo "balde" (ver
            # bucket_from_running_daily em base.py e
            # PRECIPITACAO_BUCKET_SOURCES em api/views.py).
            precip_total = metric.get("precipTotal")
            if precip_total is not None:
                # Se ficamos > 45 min sem coletar esta estação hoje, recupera os baldes
                # intermediários do histórico de 5 min da própria fonte ANTES de calcular
                # o balde atual (assim a chuva não é "jogada" toda no horário da volta).
                self._preencher_lacuna(api_key, codigo, timestamp)
                # 18/12/2026: balde = total agora − total da leitura ANTERIOR (de qualquer dia); se o total caiu, a estação
                # zerou e o balde é o total novo. Antes era "total − soma gravada hoje": estação que não zera à meia-noite
                # (ex.: id 135, Rio de Janeiro) tinha o total de ontem gravado de novo na 1a leitura do dia (58,17 mm em 18/12).
                pela_dif = balde_pela_diferenca(codigo, float(precip_total), timestamp)
                if pela_dif is not None:
                    balde, hint = pela_dif
                else:
                    balde, ja_registrado = bucket_from_running_daily_detalhe("wunderground", codigo, float(precip_total), timestamp)
                    hint = ("ok", "1a leitura do dia: o balde é o total desde 00h") if ja_registrado is None else None
                if obs.get("qcStatus") == 0:
                    hint = ("suspeito", "reprovado no controle de qualidade do Wunderground (qcStatus 0)")
                add(Reading.ReadingType.CHUVA_MM, balde, qc_hint=hint)
            add(Reading.ReadingType.VENTO_DIR_GRAUS, obs.get("winddir"))
            # Extras (2026-09-25). A pressão do Weather Company é ao NÍVEL DO MAR (ex.: 1016 hPa
            # numa estação a 1729 m); o endpoint "current" não traz máxima/mínima.
            # Filtros de plausibilidade (2026-09-25): há estações com pressão "ao nível do mar" de
            # ~900 hPa e orvalho de -34 °C (sensor/configuração errados) — melhor descartar.
            pressao = metric.get("pressure")
            if pressao is not None and 950 <= float(pressao) <= 1060:
                add(Reading.ReadingType.PRESSAO_NM_HPA, pressao)
            orvalho = metric.get("dewpt")
            temp_atual = metric.get("temp")
            if orvalho is not None and -15 <= float(orvalho) <= 32 and (temp_atual is None or float(orvalho) <= float(temp_atual) + 1):
                add(Reading.ReadingType.PONTO_ORVALHO_C, orvalho)
            add(Reading.ReadingType.UV_INDICE, obs.get("uv"))
            radiacao = obs.get("solarRadiation")
            if radiacao is not None and float(radiacao) >= 0:
                add(Reading.ReadingType.RADIACAO_WM2, radiacao)
            # windSpeed/windGust vêm em km/h (convenção "metric" da Weather
            # Company) — convertendo para m/s para bater com o padrão do
            # resto do projeto (Reading.ReadingType.VENTO_MS).
            vento_kmh = metric.get("windSpeed")
            if vento_kmh is not None:
                add(Reading.ReadingType.VENTO_MS, vento_kmh / 3.6)
            rajada_kmh = metric.get("windGust")
            if rajada_kmh is not None:
                add(Reading.ReadingType.VENTO_RAJADA_MS, rajada_kmh / 3.6)

        # Sem nenhuma leitura gravável e com respostas de erro/204: mostra o motivo em
        # Source.last_ingest_error (aparece na faixa de saúde das fontes).
        if not readings and status_http and set(status_http) != {"200"}:
            raise RuntimeError(f"Wunderground sem leituras; respostas HTTP: {status_http} {status_http_msg.get('corpo', '')}")
        return readings

    def _preencher_lacuna(self, api_key: str, codigo: str, ts_atual: dt.datetime) -> int:
        """Recupera baldes de chuva perdidos hoje a partir de `observations/all/1day`
        (diferença entre `precipTotal` consecutivos, mesma lógica do balde corrido).
        Idempotente; no máximo `MAX_LACUNAS_POR_RODADA` estações por rodada."""
        from django.db.models import Sum
        from django.utils import timezone

        from core.models import Reading

        if self._lacunas_buscadas >= MAX_LACUNAS_POR_RODADA:
            return 0
        estacao = Station.objects.filter(source__slug=self.slug, external_id=codigo).first()
        if estacao is None:
            return 0
        inicio_hoje = timezone.localtime(timezone.now()).replace(hour=0, minute=0, second=0, microsecond=0)
        hoje = Reading.objects.filter(
            station=estacao, reading_type=Reading.ReadingType.CHUVA_MM, timestamp__gte=inicio_hoje
        )
        ultima = hoje.order_by("-timestamp").values_list("timestamp", flat=True).first()
        if ultima is None or ts_atual - ultima < LACUNA_MIN:
            return 0  # 1a leitura do dia (o balde já é o total) ou sem lacuna
        self._lacunas_buscadas += 1
        try:
            resp = requests.get(
                ALL_1DAY_URL,
                params={"stationId": codigo, "format": "json", "units": "m", "numericPrecision": "decimal", "apiKey": api_key},
                timeout=20,
            )
            if resp.status_code != 200:
                return 0
            observacoes = resp.json().get("observations") or []
        except Exception:  # noqa: BLE001
            logger.exception("Falha ao buscar histórico do dia do Wunderground de %s", codigo)
            return 0
        acumulado = hoje.aggregate(total=Sum("value"))["total"] or 0.0
        criadas = 0
        for o in sorted(observacoes, key=lambda x: x.get("epoch") or 0):
            t = _parse_timestamp(o.get("obsTimeUtc"))
            total = (o.get("metric") or {}).get("precipTotal")
            if t is None or total is None or t <= ultima or t >= ts_atual:
                continue
            total = float(total)
            if total > acumulado + 1e-9 and total - acumulado <= TETO_PLAUSIVEL_BALDE_MM:
                _, nova = Reading.objects.get_or_create(
                    station=estacao,
                    reading_type=Reading.ReadingType.CHUVA_MM,
                    timestamp=t,
                    defaults={"value": round(total - acumulado, 4), "raw_payload": {"fonte": "historico_5min"}},
                )
                criadas += int(nova)
                acumulado = total
        if criadas:
            logger.info("wunderground/%s: %d balde(s) recuperado(s) do histórico de 5 min.", codigo, criadas)
        return criadas

    def pos_ingestao(self, station_objs: dict, station_dicts: list[dict], leituras_criadas: list) -> None:
        from django.utils import timezone

        from core.qualidade import registrar_qualidade_chuva

        for codigo, obs in getattr(self, "_obs", {}).items():
            estacao = station_objs.get(codigo)
            if estacao is None:
                continue
            meta = dict(estacao.raw_metadata or {})
            meta["observacao_oficial"] = obs
            estacao.raw_metadata = meta
            estacao.save(update_fields=["raw_metadata"])
        registrar_qualidade_chuva(leituras_criadas, timezone.now())


def _total_do_payload(p) -> float | None:
    """`precipTotal` guardado com a leitura (observação inteira da API ou linha do histórico de 5 min)."""
    if not isinstance(p, dict):
        return None
    v = (p.get("metric") or {}).get("precipTotal", p.get("precipTotal"))
    try:
        return float(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def balde_pela_diferenca(codigo: str, total: float, ts: dt.datetime):
    """(balde, dica_de_qualidade) pela diferença do total corrido da estação para o da leitura anterior (até 26 h antes).
    Devolve None se não há leitura anterior com total (aí vale o método antigo, pelo total desde 00h)."""
    from django.utils import timezone

    anteriores = (
        Reading.objects.filter(
            station__source__slug="wunderground", station__external_id=codigo, reading_type=Reading.ReadingType.CHUVA_MM,
            timestamp__lt=ts, timestamp__gte=ts - dt.timedelta(hours=26),
        ).order_by("-timestamp").values_list("timestamp", "raw_payload")[:5]
    )
    for t_ant, p in anteriores:
        total_ant = _total_do_payload(p)
        if total_ant is None:
            continue
        if total >= total_ant - 0.01:
            balde, dica = max(total - total_ant, 0.0), None
        else:
            # o total caiu: a estação zerou o contador (normalmente na virada do dia) e o balde é o total novo
            balde = total
            mesmo_dia = timezone.localtime(t_ant).date() == timezone.localtime(ts).date()
            dica = ("suspeito", f"total regrediu no mesmo dia ({total_ant:.1f} -> {total:.1f} mm): contador reiniciou?") if mesmo_dia else None
        if balde > TETO_PLAUSIVEL_BALDE_MM:
            logger.warning("wunderground/%s: balde de %.1f mm passou do teto de plausibilidade, descartado.", codigo, balde)
            return None, ("invalido", "balde acima do teto de plausibilidade")
        return round(balde, 4), dica
    return None


def _parse_timestamp(valor: str | None) -> dt.datetime | None:
    if not valor:
        return None
    try:
        return dt.datetime.strptime(valor, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except ValueError:
        logger.warning("Timestamp Wunderground inesperado: %r", valor)
        return None
