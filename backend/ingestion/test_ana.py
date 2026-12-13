import datetime as dt
import tempfile
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

from django.test import TestCase

from core.models import CotaHidrologica, Reading, Station
from ingestion.connectors import ana_hidroweb as ana

INVENTARIO = [
    # mesma estação física, duas linhas (fluviométrica de 8 dígitos e pluviométrica de 7) — vira uma só
    {"codigoestacao": "58880001", "Estacao_Nome": "PETROPOLIS - FAZENDA SAO JOAO", "Latitude": "-22.5113", "Longitude": "-43.1779", "Altitude": "810", "Tipo_Estacao": "Fluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Municipio_Nome": "PETROPOLIS", "Bacia_Nome": "RIO PARAIBA DO SUL", "Operadora_Sigla": "SGB-CPRM", "Responsavel_Sigla": "ANA", "UF_Estacao": "RJ", "Data_Periodo_Telemetrica_Inicio": "2012-01-01 00:00:00.0", "Data_Periodo_Telemetrica_Fim": None},
    {"codigoestacao": "2243001", "Estacao_Nome": "PETROPOLIS - FAZENDA SAO JOAO", "Latitude": "-22.5113", "Longitude": "-43.1779", "Tipo_Estacao": "Pluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Operadora_Sigla": "SGB-CPRM", "Data_Periodo_Telemetrica_Inicio": "2012-01-01 00:00:00.0", "Data_Periodo_Telemetrica_Fim": None},
    # pluviométrica telemétrica sozinha
    {"codigoestacao": "58880002", "Estacao_Nome": "TERESOPOLIS", "Latitude": "-22.4122", "Longitude": "-42.9658", "Tipo_Estacao": "Pluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Operadora_Sigla": "LIGHT", "Municipio_Nome": "TERESOPOLIS", "Data_Periodo_Telemetrica_Inicio": "2010-01-01 00:00:00.0", "Data_Periodo_Telemetrica_Fim": None},
    # já entra no painel por outra fonte (CEMADEN/INEA/INMET): fica de fora por padrão
    {"codigoestacao": "6", "Estacao_Nome": "DO CEMADEN", "Latitude": "-22.5", "Longitude": "-43.1", "Tipo_Estacao": "Pluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Operadora_Sigla": "CEMADEN"},
    # fora: não opera, convencional (sem telemetria), com fim de telemetria, sem coordenada, tipo desconhecido
    {"codigoestacao": "1", "Estacao_Nome": "PARADA", "Latitude": "-22.5", "Longitude": "-43.1", "Tipo_Estacao": "Fluviometrica", "Operando": "0", "Tipo_Estacao_Telemetrica": "1"},
    {"codigoestacao": "2", "Estacao_Nome": "MANUAL", "Latitude": "-22.5", "Longitude": "-43.1", "Tipo_Estacao": "Pluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "0"},
    {"codigoestacao": "3", "Estacao_Nome": "ENCERRADA", "Latitude": "-22.5", "Longitude": "-43.1", "Tipo_Estacao": "Pluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Data_Periodo_Telemetrica_Fim": "2020-01-01"},
    {"codigoestacao": "4", "Estacao_Nome": "SEM COORD", "Tipo_Estacao": "Pluviometrica", "Operando": "1"},
    {"codigoestacao": "5", "Estacao_Nome": "OUTRO", "Latitude": "-22.5", "Longitude": "-43.1", "Tipo_Estacao": "Sedimentometrica", "Operando": "1"},
]

# resposta do manual (Anexo I), com um valor "ruim" para testar o descarte
SERIE = [
    {"Chuva_Adotada": "0.00", "Chuva_Adotada_Status": "0", "Cota_Adotada": "781.00", "Cota_Adotada_Status": "0", "Data_Atualizacao": "2024-01-02 00:28:03.307", "Data_Hora_Medicao": "2024-01-01 23:00:00.0", "Vazao_Adotada": "13225.42", "Vazao_Adotada_Status": "0", "codigoestacao": "58880001"},
    {"Chuva_Adotada": "2.40", "Chuva_Adotada_Status": "1", "Cota_Adotada": "790.00", "Cota_Adotada_Status": "2", "Data_Atualizacao": "2024-01-02 00:28:03.317", "Data_Hora_Medicao": "2024-01-01 23:15:00.0", "Vazao_Adotada": None, "Vazao_Adotada_Status": "0", "codigoestacao": "58880001"},
]


EXTRAS_MG = [
    {"codigoestacao": "58920000", "Estacao_Nome": "PATROCINIO DO MURIAE", "Latitude": "-21.15056", "Longitude": "-42.21444", "Altitude": "180", "Tipo_Estacao": "Fluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Municipio_Nome": "PATROCINIO DO MURIAE", "Bacia_Nome": "RIO PARAIBA DO SUL", "Operadora_Sigla": "SGB-CPRM", "Responsavel_Sigla": "ANA", "UF_Estacao": "MG", "Data_Periodo_Telemetrica_Inicio": "2012-01-01 00:00:00.0", "Data_Periodo_Telemetrica_Fim": None},
    {"codigoestacao": "58930000", "Estacao_Nome": "CARANGOLA", "Latitude": "-20.73833", "Longitude": "-42.02389", "Altitude": "300", "Tipo_Estacao": "Fluviometrica", "Operando": "1", "Tipo_Estacao_Telemetrica": "1", "Municipio_Nome": "CARANGOLA", "Bacia_Nome": "RIO PARAIBA DO SUL", "Operadora_Sigla": "SGB-CPRM", "Responsavel_Sigla": "ANA", "UF_Estacao": "MG", "Data_Periodo_Telemetrica_Inicio": "2012-01-01 00:00:00.0", "Data_Periodo_Telemetrica_Fim": None},
]


class Resposta:
    def __init__(self, status=200, corpo=None):
        self.status_code, self._corpo = status, corpo

    def json(self):
        return self._corpo


class SessaoFalsa:
    """Simula a API: login por cabeçalhos, séries por estação; conta chamadas."""

    def __init__(self):
        self.logins = 0
        self.consultas = []
        self.token_recusado_uma_vez = False

    def get(self, url, params=None, headers=None, timeout=None):
        if url.endswith("/OAUth/v1"):
            assert headers["Identificador"] == "id" and headers["Senha"] == "senha"
            self.logins += 1
            return Resposta(200, {"status": "OK", "code": 200, "items": {"tokenautenticacao": f"tok{self.logins}", "sucesso": "true", "validade": "Thu Oct 22 12:48:12 GMT-03:00 2026"}})
        assert headers["Authorization"].startswith("Bearer tok")
        if self.token_recusado_uma_vez:
            self.token_recusado_uma_vez = False
            return Resposta(401, {})
        if url.endswith("/HidroInventarioEstacoes/v1"):
            if "Código da Estação" in params:  # estações de fora do RJ pedidas pelo código
                return Resposta(200, {"status": "OK", "code": 200, "items": [i for i in EXTRAS_MG if i["codigoestacao"] == params["Código da Estação"]]})
            assert params["Unidade Federativa"] == "RJ"
            return Resposta(200, {"status": "OK", "code": 200, "items": INVENTARIO})
        if url.endswith("/HidroinfoanaSerieTelemetricaAdotada/v1"):
            self.consultas.append(params["Código da Estação"])
            assert params["Tipo Filtro Data"] == "DATA_LEITURA" and "Range Intervalo de busca" in params and "Data de Busca (yyyy-MM-dd)" in params
            return Resposta(200, {"status": "OK", "code": 200, "items": SERIE if params["Código da Estação"] == "58880001" else []})
        raise AssertionError(url)


class AnaTest(TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        p = mock.patch.object(ana, "_dir_cache", lambda: Path(self.tmp.name))
        p.start()
        self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)
        s = mock.patch.object(ana.time, "sleep", lambda *_: None)
        s.start()
        self.addCleanup(s.stop)
        e = mock.patch.dict("os.environ", {"ANA_HIDRO_INCLUIR": "", "ANA_COTAS_PUBLICAS": "0"})  # sem as estações extras de MG nem consulta de cotas à ANA (rede), salvo nos testes que pedem
        e.start()
        self.addCleanup(e.stop)

    def test_inventario_vira_estacoes_e_descarta_o_que_nao_serve(self):
        con = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", SessaoFalsa()))
        est = con.fetch_stations()
        # o par pluviométrico+fluviométrico vira uma estação só; "do CEMADEN", parada, manual, encerrada, sem coordenada e tipo outro saem
        self.assertEqual([e["external_id"] for e in est], ["58880001", "58880002"])
        flu = est[0]
        self.assertEqual(flu["raw_metadata"]["codigos_ana"], ["2243001", "58880001"])
        self.assertEqual((flu["station_type"], flu["municipality"], flu["name"]), (Station.StationType.HIDROLOGICA, "Petrópolis", "Petropolis - Fazenda Sao Joao"))
        self.assertEqual(est[1]["station_type"], Station.StationType.PLUVIOMETRICA)

    def test_leituras_convertem_unidades_e_descartam_status_ruim(self):
        r = ana.leituras_da_serie("58880001", SERIE, ZoneInfo("America/Sao_Paulo"))
        por = {(x["reading_type"], x["timestamp"].strftime("%H:%M")): x["value"] for x in r}
        # 23:00 (UTC-3) = 02:00 UTC do dia seguinte
        self.assertEqual(por[(Reading.ReadingType.NIVEL_M, "02:00")], 7.81)
        self.assertEqual(por[(Reading.ReadingType.VAZAO_M3S, "02:00")], 13225.42)
        self.assertEqual(por[(Reading.ReadingType.CHUVA_MM, "02:00")], 0.0)
        # cota com status 2 (ruim) e vazão nula não entram; chuva suspeita (1) entra
        self.assertNotIn((Reading.ReadingType.NIVEL_M, "02:15"), por)
        self.assertNotIn((Reading.ReadingType.VAZAO_M3S, "02:15"), por)
        self.assertEqual(por[(Reading.ReadingType.CHUVA_MM, "02:15")], 2.4)

    def test_operadoras_ja_no_painel_so_entram_se_pedido(self):
        with mock.patch.dict("os.environ", {"ANA_HIDRO_EXCLUIR_OPERADORAS": ""}):
            con = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", SessaoFalsa()))
            self.assertIn("6", [e["external_id"] for e in con.fetch_stations()])

    def test_validade_do_token_informada_pela_ana(self):
        self.assertEqual(ana._epoch_validade("Thu Oct 22 12:48:12 GMT-03:00 2026"), dt.datetime(2026, 10, 22, 15, 48, 12, tzinfo=dt.timezone.utc).timestamp())
        self.assertIsNone(ana._epoch_validade("lixo"))

    def test_token_e_reaproveitado_e_renovado_se_recusado(self):
        sessao = SessaoFalsa()
        cli = ana.ClienteAna("id", "senha", sessao)
        cli.inventario("RJ")
        cli.inventario("RJ")
        self.assertEqual(sessao.logins, 1)  # um login só, mesmo com 2 chamadas
        sessao.token_recusado_uma_vez = True
        cli.inventario("RJ")
        self.assertEqual(sessao.logins, 2)  # 401 -> renova uma vez e repete

    def test_sem_credencial_falha_com_mensagem_clara(self):
        with self.assertRaises(ana.AnaErro):
            ana.ClienteAna("", "")

    @mock.patch.object(ana.AnaHidroWebConnector, "prioritarias", return_value=[])  # sem prioridade: testa só o rodízio
    def test_ingestao_completa_em_rodizio_e_sem_duplicar(self, _):
        sessao = SessaoFalsa()
        con = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", sessao))
        con.max_por_execucao = 1  # uma estação por rodada: testa o rodízio
        res = con.run()
        self.assertEqual((res.stations_created, res.errors), (2, []))
        self.assertEqual(sessao.consultas, ["58880001"])
        self.assertEqual(Reading.objects.filter(station__external_id="58880001").count(), 4)  # chuva×2 + cota×1 (a outra é "ruim") + vazão×1 (a outra é nula)
        con2 = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", sessao))
        con2.max_por_execucao = 1
        con2.run()
        self.assertEqual(sessao.consultas, ["58880001", "58880002"])  # cursor avançou
        con3 = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", sessao))
        con3.max_por_execucao = 1
        res3 = con3.run()  # volta à primeira: mesmas leituras → duplicadas ignoradas
        self.assertEqual(res3.readings_created, 0)
        self.assertEqual(sessao.logins, 1)

    def test_estacoes_do_muriae_em_mg_entram_e_ganham_cota_do_sace_sem_sobrescrever(self):
        with mock.patch.dict("os.environ", {"ANA_HIDRO_INCLUIR": ana.EXTRAS_PADRAO}):
            con = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", SessaoFalsa()))
            con.max_por_execucao = 1
            con.run()
            cota = CotaHidrologica.objects.get(station__external_id="58920000")
            self.assertEqual((cota.atencao_cm, cota.alerta_cm, cota.inundacao_cm, cota.responsavel), (400.0, 450.0, 500.0, "SGB-CPRM"))
            self.assertEqual(CotaHidrologica.objects.get(station__external_id="58930000").inundacao_cm, 390.0)
            self.assertEqual(ana.COTAS_SACE["58934000"][:3], (300.0, 370.0, 460.0))  # Porciúncula
            cota.inundacao_cm = 999.0  # ajuste manual no Admin
            cota.save()
            ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", SessaoFalsa())).run()
            self.assertEqual(CotaHidrologica.objects.get(station__external_id="58920000").inundacao_cm, 999.0)


class CotasPublicasFalsas:
    """Simula `ows.snirh.gov.br/.../estacao_alerta/<código>` (HidroWeb Mobile)."""

    ITENS = {
        "58880001": [
            {"codigo": "58880001", "valor_referencia": 66, "tipo_alerta": "Estiagem", "tipo_sensor": "Nivel"},
            {"codigo": "58880001", "valor_referencia": 256, "tipo_alerta": "Atenção", "tipo_sensor": "Nivel"},
            {"codigo": "58880001", "valor_referencia": 314, "tipo_alerta": "Alerta", "tipo_sensor": "Nivel"},
            {"codigo": "58880001", "valor_referencia": 9999, "tipo_alerta": "Alerta", "tipo_sensor": "Vazao"},
        ],
    }

    def __init__(self):
        self.chamadas = []

    def get(self, url, headers=None, timeout=None):
        codigo = url.rsplit("/", 1)[-1]
        self.chamadas.append(codigo)
        return Resposta(200, {"items": self.ITENS.get(codigo, [])})


class CotasDaAnaTest(TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        for alvo, novo in ((ana, mock.patch.object(ana, "_dir_cache", lambda: Path(self.tmp.name))), (ana.time, mock.patch.object(ana.time, "sleep", lambda *_: None))):
            novo.start()
            self.addCleanup(novo.stop)
        self.addCleanup(self.tmp.cleanup)
        e = mock.patch.dict("os.environ", {"ANA_HIDRO_INCLUIR": "", "ANA_COTAS_PUBLICAS": "1"})
        e.start()
        self.addCleanup(e.stop)
        sace = mock.patch.object(ana, "COTAS_SACE", {})  # o código de teste (58880001) é o de São Fidélis, que tem cota do SACE
        sace.start()
        self.addCleanup(sace.stop)

    def conector(self):
        con = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", SessaoFalsa()))
        con._sessao_cotas = CotasPublicasFalsas()
        return con

    def test_le_so_as_cotas_de_nivel(self):
        self.assertEqual(ana.cotas_publicas("58880001", CotasPublicasFalsas()), {"atencao": 256.0, "alerta": 314.0})  # estiagem e vazão ficam de fora
        self.assertIsNone(ana.cotas_publicas("58880002", CotasPublicasFalsas()))

    def test_cria_cota_e_mantem_em_dia_so_a_que_ela_criou(self):
        con = self.conector()
        con.run()
        cota = CotaHidrologica.objects.get(station__external_id="58880001")  # o par pluviométrico+fluviométrico consulta os dois códigos
        self.assertEqual((cota.atencao_cm, cota.alerta_cm, cota.inundacao_cm, cota.responsavel), (256.0, 314.0, None, "ANA"))
        self.assertFalse(CotaHidrologica.objects.filter(station__external_id="58880002").exists())  # sem cota na ANA: nada é criado
        # a ANA revisa a cota: a nossa (responsável ANA) acompanha
        CotasPublicasFalsas.ITENS["58880001"][1]["valor_referencia"] = 260
        self.addCleanup(lambda: CotasPublicasFalsas.ITENS["58880001"][1].update(valor_referencia=256))
        c2 = self.conector()
        c2.atualizar_cotas_publicas({s.external_id: s for s in Station.objects.all()})  # cache de 7 dias: não reconsulta
        self.assertEqual(CotaHidrologica.objects.get(station__external_id="58880001").atencao_cm, 256.0)
        with mock.patch.object(ana, "COTAS_PUBLICAS_VALIDADE_S", 0):
            c2.atualizar_cotas_publicas({s.external_id: s for s in Station.objects.all()})
        self.assertEqual(CotaHidrologica.objects.get(station__external_id="58880001").atencao_cm, 260.0)

    def test_cota_editada_no_admin_ou_de_outra_fonte_nao_e_sobrescrita(self):
        con = self.conector()
        con.run()
        cota = CotaHidrologica.objects.get(station__external_id="58880001")
        cota.atencao_cm, cota.responsavel = 123.0, "CEMADEN-RJ"  # ajuste manual
        cota.save()
        with mock.patch.object(ana, "COTAS_PUBLICAS_VALIDADE_S", 0):
            con.atualizar_cotas_publicas({s.external_id: s for s in Station.objects.all()})
        self.assertEqual(CotaHidrologica.objects.get(station__external_id="58880001").atencao_cm, 123.0)

    def test_falha_da_ana_nao_derruba_a_ingestao(self):
        con = self.conector()
        con._sessao_cotas = mock.Mock(get=mock.Mock(side_effect=ana.requests.ConnectionError("fora do ar")))
        res = con.run()
        self.assertEqual(res.errors, [])
        self.assertEqual(CotaHidrologica.objects.count(), 0)

    def test_estacao_perto_do_alerta_e_lida_antes_do_rodizio(self):
        con = self.conector()
        con.max_por_execucao = 1
        con.run()  # cria as estações e a cota (atenção 256 cm)
        est = Station.objects.get(external_id="58880001")
        agora = dt.datetime.now(dt.timezone.utc)
        Reading.objects.create(station=est, reading_type=Reading.ReadingType.NIVEL_M, value=2.4, timestamp=agora)  # 240 cm ≥ 85% de 256
        sessao = SessaoFalsa()
        c2 = ana.AnaHidroWebConnector(ana.ClienteAna("id", "senha", sessao))
        c2._sessao_cotas = CotasPublicasFalsas()
        c2.max_por_execucao = 1
        self.assertEqual(c2.prioritarias(c2.fetch_stations()), ["58880001"])
        c2.fetch_readings(c2.fetch_stations())
        self.assertEqual(sessao.consultas, ["58880001", "58880002"])  # a prioritária vem primeiro e não gasta a vaga do rodízio (max 1): a outra é lida em seguida
        c2.fetch_readings(c2.fetch_stations())
        self.assertEqual(sessao.consultas[2:], ["58880001", "58880002"])  # sem estacionar o cursor: o rodízio continua a rodar
