import datetime as dt
from unittest import mock

from django.test import SimpleTestCase, TestCase

from core.models import ChuvaDiaria, Reading, Source, Station
from core.reconciliacao_chuva import (
    TZ,
    acumulados_do_payload,
    ajustar_leituras_novas,
    fechar_dia,
    fechar_pendentes,
    total_oficial_do_dia,
)


def L(d, h, m=0):
    """Hora local (Brasília)."""
    return dt.datetime(2026, 12, d, h, m, tzinfo=TZ)


class FuncoesPurasTest(SimpleTestCase):
    def test_extratores(self):
        self.assertEqual(acumulados_do_payload("cemaden_mctic", {"acc1hr": "-", "acc24hr": 0.2, "acc96hr": "12.8"}), {1.0: 0.0, 24.0: 0.2, 96.0: 12.8})
        self.assertEqual(acumulados_do_payload("inea", {"acc": {"1": 2.2, "4": None, "24": 37, "720": 107}}), {1.0: 2.2, 24.0: 37.0})
        self.assertEqual(acumulados_do_payload("alerta_rio", {"data": {"m05": 0.4, "h01": -99.99, "h24": 10.8, "mes": 200}}), {5 / 60: 0.4, 24.0: 10.8})
        self.assertEqual(acumulados_do_payload("inmet", {"x": 1}), {})

    def test_total_do_dia_prefere_48_menos_24_da_meia_noite_seguinte(self):
        retratos = [(L(17, 0, 10), {24.0: 30.0, 48.0: 31.0}), (L(18, 0, 0), {24.0: 72.6, 48.0: 102.6})]
        self.assertEqual(total_oficial_do_dia(retratos, dt.date(2026, 12, 16)), (30.0, "oficial_48_24", L(18, 0, 0)))
        self.assertEqual(total_oficial_do_dia(retratos, dt.date(2026, 12, 17))[:2], (72.6, "oficial_24"))
        self.assertIsNone(total_oficial_do_dia([(L(17, 3), {24.0: 1.0})], dt.date(2026, 12, 16)))  # longe da meia-noite


class AoVivoTest(TestCase):
    """CEMADEN Nacional manda a chuva em lote: o `ultimovalor` (0,4) não é a chuva do intervalo (25,0 pela variação de 24 h)."""

    def setUp(self):
        self.src = Source.objects.create(slug="cemaden_mctic", name="CEMADEN")
        self.st = Station.objects.create(source=self.src, external_id="18798", name="G2", municipality="São João da Barra", station_type="pluviometrica", latitude=-21.6, longitude=-41.0)

    def _l(self, t, v, a24):
        return Reading.objects.create(station=self.st, reading_type="chuva_mm", value=v, timestamp=t, raw_payload={"ultimovalor": v, "acc24hr": a24})

    def test_variacao_de_24h_vira_o_valor_e_guarda_o_da_fonte(self):
        self._l(L(16, 19, 45), 0.2, 0.2)  # 24 h antes, dentro de (19:30, 20:00] de ontem: 0,2 sai da janela no intervalo
        self._l(L(17, 19, 30), 0.0, 0.6)
        nova = self._l(L(17, 20), 0.4, 25.6)
        out = ajustar_leituras_novas("cemaden_mctic", [({"reading_type": "chuva_mm", "raw_payload": nova.raw_payload}, nova)])
        nova.refresh_from_db()
        self.assertEqual(out["ajustadas"], 1)
        self.assertAlmostEqual(nova.value, 25.6 - 0.6 + 0.2, places=3)
        self.assertEqual(nova.raw_payload["_valor_fonte"], 0.4)


class WundergroundDiferencaTest(TestCase):
    """18/12/2026, estação 135: às 01h03 o `precipTotal` ainda era o de ontem (58,17) e foi gravado de novo como chuva de hoje."""

    def setUp(self):
        src = Source.objects.create(slug="wunderground", name="WU")
        self.st = Station.objects.create(source=src, external_id="IRIO135", name="Rio", municipality="Rio de Janeiro", station_type="meteorologica", latitude=-22.9, longitude=-43.2)
        Reading.objects.create(station=self.st, reading_type="chuva_mm", value=2.04, timestamp=L(17, 23, 3), raw_payload={"metric": {"precipTotal": 58.17}})

    def test_estacao_que_nao_zerou_nao_duplica(self):
        from ingestion.connectors.wunderground import balde_pela_diferenca

        self.assertEqual(balde_pela_diferenca("IRIO135", 58.17, L(18, 1, 3)), (0.0, None))
        self.assertEqual(balde_pela_diferenca("IRIO135", 60.17, L(18, 1, 3)), (2.0, None))

    def test_estacao_que_zerou_conta_o_total_novo(self):
        from ingestion.connectors.wunderground import balde_pela_diferenca

        self.assertEqual(balde_pela_diferenca("IRIO135", 1.5, L(18, 1, 3)), (1.5, None))

    def test_historico_da_virada_sem_zerar_e_corrigido(self):
        from core.auditoria_chuva import wunderground_viradas

        dup = Reading.objects.create(station=self.st, reading_type="chuva_mm", value=58.17, timestamp=L(18, 1, 3), raw_payload={"metric": {"precipTotal": 58.17}})
        ok = Reading.objects.create(station=self.st, reading_type="chuva_mm", value=0.5, timestamp=L(18, 3, 3), raw_payload={"metric": {"precipTotal": 58.67}})
        self.assertEqual(wunderground_viradas(L(17, 0))["leituras"], 1)
        dup.refresh_from_db()
        self.assertEqual(dup.value, 58.17)  # simulação não grava
        r = wunderground_viradas(L(17, 0), aplicar=True)
        dup.refresh_from_db()
        ok.refresh_from_db()
        self.assertEqual((dup.value, dup.raw_payload["_valor_fonte"], ok.value, r["mm_removidos"]), (0.0, 58.17, 0.5, 58.17))

    def test_sem_anterior_volta_ao_metodo_antigo(self):
        from ingestion.connectors.wunderground import balde_pela_diferenca

        self.assertIsNone(balde_pela_diferenca("OUTRA", 3.0, L(18, 1, 3)))


class SirenesHistoricoTest(TestCase):
    """Histórico oficial do portal das sirenes: só a grade de 15 min soma; os registros de 3 em 3 min (Tempo15m deslizante) não."""

    def setUp(self):
        src = Source.objects.create(slug="cemaden_rj_sirenes", name="Sirenes")
        self.st = Station.objects.create(source=src, external_id="TERESOPOLIS|ROSARIO 2", name="Rosário 2", municipality="Teresópolis", station_type="sirene", latitude=-22.4, longitude=-42.9, raw_metadata={"id_estacao_origem": 15, "tem_pluviometro": True})
        Reading.objects.create(station=self.st, reading_type="chuva_mm", value=2.0, timestamp=L(16, 10, 7))  # amostra antiga fora da grade

    def _linha(self, t, m15, h24=0.0, h48=0.0):
        return (t, ["15", "Teresópolis", "Rosário 2", "0", "0", str(m15), "0", "0", "0", str(h24), str(h48), "0", "0", "0", t.strftime("%d/%m/%Y %H:%M:%S")])

    def test_grade_entra_extra_nao_e_dia_fecha_no_oficial(self):
        from core.sirenes_historico import importar

        linhas = [
            self._linha(L(16, 10, 0), 1.0), self._linha(L(16, 10, 3), 2.0), self._linha(L(16, 10, 6), 2.0),  # 2 extras de 3 min
            self._linha(L(16, 10, 15), 2.0), self._linha(L(17, 0, 0), 0.0, h24=3.0, h48=3.0),
        ]
        sim = importar(self.st, dt.date(2026, 12, 16), dt.date(2026, 12, 16), linhas=linhas)
        self.assertEqual((sim["grade_mm"], sim["antes_mm"]), (3.0, 2.0))
        r = importar(self.st, dt.date(2026, 12, 16), dt.date(2026, 12, 16), aplicar=True, linhas=linhas)
        self.assertEqual(r["dias_fechados"], 1)
        dia = Reading.objects.filter(station=self.st, timestamp__gt=L(16, 0), timestamp__lte=L(17, 0))
        self.assertAlmostEqual(sum(dia.values_list("value", flat=True)), 3.0, places=3)
        self.assertEqual(ChuvaDiaria.objects.get().mm, 3.0)


class FechamentoTest(TestCase):
    def setUp(self):
        self.src = Source.objects.create(slug="inea", name="INEA")
        self.st = Station.objects.create(source=self.src, external_id="rialto", name="Rialto", municipality="Rio", station_type="pluviometrica", latitude=-22.9, longitude=-43.2)

    def _l(self, t, v, a24, a1=0.0):
        return Reading.objects.create(station=self.st, reading_type="chuva_mm", value=v, timestamp=t, raw_payload={"chuva_mm": v, "acc": {"1": a1, "24": a24}})

    def test_ajusta_o_dia_para_o_total_oficial_e_registra(self):
        # gravado: só o último quarto de hora de cada hora (0,5); oficial do dia: 12,0
        for h in range(1, 24):
            self._l(L(16, h), 0.5, 0.5 * h * 4, 2.0)
        self._l(L(17, 0), 0.5, 12.0, 2.0)
        r = fechar_dia(self.st, dt.date(2026, 12, 16))
        self.assertEqual((r["mm"], r["origem"]), (12.0, "oficial_24"))
        dia = Reading.objects.filter(timestamp__gt=L(16, 0), timestamp__lte=L(17, 0))
        self.assertAlmostEqual(sum(dia.values_list("value", flat=True)), 12.0, places=2)
        cd = ChuvaDiaria.objects.get()
        self.assertEqual((cd.mm, cd.mm_antes, cd.origem), (12.0, 12.0, "oficial_24"))  # 24 leituras × 0,5

    def test_dia_sem_leitura_ganha_uma_com_o_total(self):
        self._l(L(17, 0), 0.0, 8.0)
        self.assertEqual(fechar_dia(self.st, dt.date(2026, 12, 16))["mm"], 8.0)
        self.assertAlmostEqual(sum(Reading.objects.filter(timestamp__gt=L(16, 0), timestamp__lte=L(17, 0)).values_list("value", flat=True)), 8.0)

    def test_simulacao_nao_grava(self):
        self._l(L(16, 10), 0.5, 3.0)
        self._l(L(17, 0), 0.0, 9.0)
        r = fechar_dia(self.st, dt.date(2026, 12, 16), aplicar=False)
        self.assertEqual((r["mm"], r["antes"]), (9.0, 0.5))
        self.assertFalse(ChuvaDiaria.objects.exists())

    def test_carona_so_de_madrugada(self):
        self._l(L(17, 0), 0.0, 4.0)
        with mock.patch("django.utils.timezone.now", return_value=L(17, 14)):
            self.assertEqual(fechar_pendentes("inea")["fechados"], 0)
        with mock.patch("django.utils.timezone.now", return_value=L(17, 1, 30)):
            self.assertEqual(fechar_pendentes("inea")["fechados"], 1)
        self.assertEqual(ChuvaDiaria.objects.get().mm, 4.0)
