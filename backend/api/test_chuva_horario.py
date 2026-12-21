"""Chuva no horário do quadro: soma só as leituras de chuva no intervalo (t − minutos, t]."""

from __future__ import annotations

import datetime as dt

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from core.models import Reading, Source, Station


class ChuvaNoHorarioTests(TestCase):
    def setUp(self):
        fonte = Source.objects.create(slug="teste", name="Teste")
        self.st = Station.objects.create(source=fonte, external_id="X1", name="Estação X", municipality="Rio de Janeiro", latitude=-22.9, longitude=-43.2)
        self.t = dt.datetime(2026, 12, 17, 23, 10, tzinfo=dt.timezone.utc)
        for minutos, mm in [(-70, 9.0), (-50, 2.0), (-10, 3.5), (0, 1.0), (5, 8.0)]:
            Reading.objects.create(station=self.st, reading_type="chuva_mm", value=mm, timestamp=self.t + dt.timedelta(minutes=minutos))
        Reading.objects.create(station=self.st, reading_type="nivel_m", value=99, timestamp=self.t)
        self.c = APIClient()
        self.c.force_authenticate(get_user_model().objects.create_user("u", password="x-teste-local"))

    def test_soma_a_janela(self):
        j = self.c.get("/api/chuva-no-horario/", {"t": "2026-12-17T23:10:00Z", "minutos": 60}).json()
        self.assertEqual(j["valores"][str(self.st.id)], 6.5)

    def test_parametro_invalido(self):
        self.assertEqual(self.c.get("/api/chuva-no-horario/", {"t": "ontem"}).status_code, 400)

    def test_exige_login(self):
        self.assertIn(APIClient().get("/api/chuva-no-horario/", {"t": "2026-12-17T23:10:00Z"}).status_code, (401, 403))
