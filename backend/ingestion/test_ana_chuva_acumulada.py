import datetime as dt

from django.test import TestCase
from django.utils import timezone

from core.models import BaldeCorrigido, Reading, Source, Station
from ingestion.connectors import ana_hidroweb as ana


class ChuvaAcumuladaAnaTest(TestCase):
    """02/12/2026: a UHE Ilha dos Pombos (58652000) manda Chuva_Adotada como total acumulado (sobe e zera), e o painel somava como balde."""

    def test_incrementos_de_acumulado(self):
        # sobe, fica parado, zera (cai) e volta a subir
        self.assertEqual(ana.incrementos_de_acumulado([4.0, 4.0, 0.0, 0.8, 27.6, 40.8, 40.8, 41.8]), [0.0, 0.0, 0.0, 0.8, 26.8, 13.2, 0.0, 1.0])
        self.assertEqual(ana.incrementos_de_acumulado([]), [])

    def test_corrige_historico_audita_e_e_idempotente(self):
        fonte = Source.objects.create(slug="ana", name="ANA")
        est = Station.objects.create(source=fonte, external_id="58652000", name="Uhe Ilha Dos Pombos Barramento", latitude=-21.8, longitude=-42.6)
        t0 = timezone.now().replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=6)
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
