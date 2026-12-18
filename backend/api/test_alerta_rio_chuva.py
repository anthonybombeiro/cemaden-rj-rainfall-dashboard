import datetime as dt
from unittest import mock

from django.test import TestCase

from core.models import Reading, Source, Station
from ingestion.connectors import alerta_rio

BRT = dt.timezone(dt.timedelta(hours=-3))


def obj(read_at, m05, m15, h01=0.0):
    return {"name": "Barra/Itanhangá", "read_at": read_at.isoformat(), "data": {"m05": m05, "m15": m15, "h01": h01, "h24": 0, "h96": 0, "mes": 0}}


class AlertaRioChuvaTest(TestCase):
    """18/12/2026: mistura do portal com o JSON em horários diferentes e picos espúrios do feed (350,6 mm em 5 min)."""

    def setUp(self):
        src = Source.objects.create(slug="alerta_rio", name="Alerta Rio")
        self.st = Station.objects.create(source=src, external_id="17", name="Alerta Rio - Barra/Itanhangá", municipality="Rio de Janeiro", station_type="pluviometrica", latitude=-23.0, longitude=-43.3)
        self.t0 = dt.datetime(2026, 12, 18, 10, 0, tzinfo=BRT)
        Reading.objects.create(station=self.st, reading_type="chuva_mm", value=0.4, timestamp=self.t0, raw_payload=obj(self.t0, 0.4, 0.6))
        self.c = alerta_rio.AlertaRioConnector()
        self.by = {alerta_rio._normalizar("Barra/Itanhangá"): "17"}

    def _rodar(self, json_obj, portal):
        resp = mock.Mock(status_code=200)
        resp.json.return_value = {"objects": [json_obj]}
        with mock.patch.object(alerta_rio.requests, "get", return_value=resp), mock.patch.object(alerta_rio, "_fetch_portal", return_value=portal), \
                mock.patch("django.utils.timezone.now", return_value=self.t0 + dt.timedelta(minutes=12)):
            return self.c._fetch_chuvas(self.by)

    def test_portal_de_outro_horario_nao_entra_e_10min_sai_do_json(self):
        t = self.t0 + dt.timedelta(minutes=10)
        portal = {alerta_rio._normalizar("Barra/Itanhangá"): {"numero": "17", "localizacao": "x", "hora": "10:20", "acc": {"m10": 5.0}}}
        r = self._rodar(obj(t, 0.2, 1.0), portal)
        self.assertAlmostEqual(r[0]["value"], 1.0 - 0.4)  # m15 − m05 da leitura de 10 min antes; o 5,0 do portal (10:20) não entra

    def test_portal_do_mesmo_horario_vale(self):
        t = self.t0 + dt.timedelta(minutes=10)
        portal = {alerta_rio._normalizar("Barra/Itanhangá"): {"numero": "17", "localizacao": "x", "hora": "10:10", "acc": {"m10": 0.8}}}
        self.assertAlmostEqual(self._rodar(obj(t, 0.2, 1.0), portal)[0]["value"], 0.8)

    def test_pico_espurio_nao_e_gravado(self):
        t = self.t0 + dt.timedelta(minutes=10)
        self.assertEqual(self._rodar(obj(t, 350.6, 350.6), {}), [])
