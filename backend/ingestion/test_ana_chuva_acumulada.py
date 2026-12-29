import datetime as dt

from django.test import TestCase

from core.models import BaldeCorrigido, Reading, Source, Station
from ingestion.connectors import ana_hidroweb as ana


class ChuvaAcumuladaAnaTest(TestCase):
    """02/12/2026: a UHE Ilha dos Pombos (58652000) manda Chuva_Adotada como total acumulado (sobe e zera), e o painel somava como balde."""

    def test_incrementos_de_acumulado(self):
        # sobe, fica parado, zera (cai) e volta a subir
        self.assertEqual(ana.incrementos_de_acumulado([4.0, 4.0, 0.0, 0.8, 27.6, 40.8, 40.8, 41.8]), [0.0, 0.0, 0.0, 0.8, 26.8, 13.2, 0.0, 1.0])
        self.assertEqual(ana.incrementos_de_acumulado([]), [])

    def test_queda_passageira_nao_conta_duas_vezes(self):
        # 25/11/2026: 57,6 → 43,2 → 57,6 dava 115,2 mm; o contador marcou 57,6
        self.assertEqual(ana.incrementos_de_acumulado([0.0, 57.6, 43.2, 57.6, 58.0]), [0.0, 57.6, 0.0, 0.0, 0.4])

    def test_depois_de_03_12_o_valor_ja_e_do_intervalo(self):
        fonte = Source.objects.create(slug="ana", name="ANA")
        est = Station.objects.create(source=fonte, external_id="58652000", name="Uhe Ilha Dos Pombos Barramento", latitude=-21.8, longitude=-42.6)
        corte = ana.CHUVA_ACUMULADA_ATE["58652000"]
        for horas, b in ((-3, 4.0), (-2, 4.8), (-1, 4.8), (0, 0.3), (1, 0.3), (2, 0.5)):
            Reading.objects.create(station=est, reading_type="chuva_mm", value=b, timestamp=corte + dt.timedelta(hours=horas), raw_payload={"bruto": str(b)})
        ana.corrigir_chuva_acumulada(est)
        valores = list(Reading.objects.filter(station=est).order_by("timestamp").values_list("value", flat=True))
        self.assertEqual(valores, [0.0, 0.8, 0.0, 0.3, 0.3, 0.5])

    def test_corrige_historico_audita_e_e_idempotente(self):
        fonte = Source.objects.create(slug="ana", name="ANA")
        est = Station.objects.create(source=fonte, external_id="58652000", name="Uhe Ilha Dos Pombos Barramento", latitude=-21.8, longitude=-42.6)
        t0 = ana.CHUVA_ACUMULADA_ATE["58652000"] - dt.timedelta(hours=6)
        brutos = [4.0, 0.0, 27.6, 40.8, 40.8, 41.8]
        for i, b in enumerate(brutos):
            Reading.objects.create(station=est, reading_type=Reading.ReadingType.CHUVA_MM, value=b, timestamp=t0 + dt.timedelta(hours=i), raw_payload={"bruto": f"{b:.2f}"})
        # nível não é tocado
        Reading.objects.create(station=est, reading_type=Reading.ReadingType.NIVEL_M, value=3.2, timestamp=t0, raw_payload={"bruto": "320"})

        self.assertEqual(ana.corrigir_chuva_acumulada(est), 4)  # 0,0 e 27,6 já estavam certos
        valores = list(Reading.objects.filter(station=est, reading_type="chuva_mm").order_by("timestamp").values_list("value", flat=True))
        self.assertEqual(valores, [0.0, 0.0, 27.6, 13.2, 0.0, 1.0])
        self.assertAlmostEqual(sum(valores), 41.8)
        self.assertEqual(BaldeCorrigido.objects.filter(modo="acumulado").count(), 4)
        self.assertEqual(Reading.objects.get(station=est, reading_type="nivel_m").value, 3.2)
        # segunda passada não muda nada nem duplica a auditoria
        self.assertEqual(ana.corrigir_chuva_acumulada(est), 0)
        self.assertEqual(BaldeCorrigido.objects.count(), 4)
