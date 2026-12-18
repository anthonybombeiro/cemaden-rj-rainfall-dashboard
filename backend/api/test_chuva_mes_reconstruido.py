import datetime as dt

from django.test import TestCase

from api.chuva_mes_reconstruido import reconstruir_mes
from core.models import AcumuladoOficial, Reading, Source, Station

BRT = dt.timezone(dt.timedelta(hours=-3))


class MesReconstruidoTest(TestCase):
    """17/12/2026: mês do CEMADEN Nacional ficava abaixo do oficial de 96 h (leituras perdidas)."""

    def setUp(self):
        src = Source.objects.create(slug="cemaden_mctic", name="CEMADEN")
        self.st = Station.objects.create(source=src, external_id="X1", name="X1", municipality="Barra do Piraí", station_type="pluviometrica", latitude=-22.4, longitude=-43.8)
        self.agora = dt.datetime(2026, 12, 5, 12, 0, tzinfo=BRT)

    def _leitura(self, dia, hora, v):
        Reading.objects.create(station=self.st, reading_type="chuva_mm", value=v, timestamp=dt.datetime(2026, 12, dia, hora, 0, tzinfo=BRT))

    def _snap24(self, dia, hora, valor):
        AcumuladoOficial.objects.create(station=self.st, janela_h=24, valor_mm=valor, referencia=dt.datetime(2026, 12, dia, hora, 0, tzinfo=BRT))

    def test_dias_perdidos_sao_recuperados_do_oficial_de_24h(self):
        self._leitura(2, 10, 5.0)  # nossa soma do dia 2: 5 mm (oficial diz 30)
        self._snap24(2, 0, 10.0)   # fecha o dia 1 -> 10 mm
        self._snap24(3, 0, 30.0)   # fecha o dia 2 -> 30 mm
        self._snap24(4, 0, 20.0)   # fecha o dia 3 -> 20 mm
        self._snap24(5, 0, 8.0)    # fecha o dia 4 -> 8 mm
        self._leitura(5, 9, 2.0)   # hoje (dia 5): 2 mm
        r = reconstruir_mes([self.st], self.agora)
        self.assertEqual(r[self.st.id], 10 + 30 + 20 + 8 + 2)

    def test_nunca_fica_abaixo_do_calculado(self):
        self._leitura(1, 10, 50.0)
        self._snap24(2, 0, 10.0)  # oficial do dia 1 menor que o nosso: vale o nosso
        self._leitura(3, 10, 4.0)
        self.assertEqual(reconstruir_mes([self.st], self.agora).get(self.st.id), None)  # nada a acrescentar

    def test_estacao_sem_retrato_fica_de_fora(self):
        self._leitura(2, 10, 5.0)
        self.assertEqual(reconstruir_mes([self.st], self.agora), {})
