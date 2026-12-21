"""Conector das boias do SiMCosta: grava como a fonte publica, sem duplicar, e a rota pública devolve a série."""

from __future__ import annotations

import datetime as dt
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import BoiaLeitura
from ingestion import simcosta


def _resp(regs):
    r = mock.Mock(status_code=200)
    r.json.return_value = regs
    return r


class SimcostaTests(TestCase):
    def setUp(self):
        agora = timezone.now().replace(second=40, microsecond=0)
        self.t1 = (agora - dt.timedelta(minutes=50)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.t2 = (agora - dt.timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.regs = [
            {"timestamp": self.t1, "YEAR": 2026, "Hsig": 0.38, "Tp": 13.3, "Avg_Wnd_Sp": 1.8, "Avg_W_Tmp1": 23.4},
            {"timestamp": self.t2, "YEAR": 2026, "Hsig": 0.36, "Tp": 6.9, "Avg_Wnd_Sp": 0.6, "Avg_W_Tmp1": 23.5},
        ]

    def test_grava_sem_converter_e_sem_duplicar(self):
        with mock.patch("ingestion.simcosta.requests.get", return_value=_resp(self.regs)):
            r1 = simcosta.sync()
            r2 = simcosta.sync()
        self.assertEqual(r1["RJ-4"]["novos"], 2)
        self.assertEqual(r2["RJ-4"]["novos"], 0)
        self.assertEqual(BoiaLeitura.objects.count(), 2)
        ultima = BoiaLeitura.objects.order_by("-instante").first()
        self.assertEqual(ultima.dados["Hsig"], 0.36)
        self.assertNotIn("YEAR", ultima.dados)

    def test_falha_da_fonte_nao_levanta(self):
        ruim = mock.Mock(status_code=502)
        with mock.patch("ingestion.simcosta.requests.get", return_value=ruim), mock.patch("ingestion.simcosta.time.sleep"):
            r = simcosta.sync()
        self.assertIn("falhou", r["RJ-4"])

    def test_rota_publica(self):
        with mock.patch("ingestion.simcosta.requests.get", return_value=_resp(self.regs)):
            simcosta.sync()
        j = APIClient().get("/api/publico/boias/").json()
        self.assertEqual(j["boias"][0]["codigo"], "RJ-4")
        self.assertEqual(len(j["boias"][0]["serie"]), 2)
        self.assertEqual(j["boias"][0]["ultima"]["dados"]["Tp"], 6.9)
