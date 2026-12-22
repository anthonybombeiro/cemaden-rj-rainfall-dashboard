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


class SimcostaHistoricoTests(TestCase):
    def _regs(self, inicio, n, passo_min=30, hsig=0.5):
        return [
            {"timestamp": (inicio + dt.timedelta(minutes=passo_min * i)).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "Hsig": hsig, "Tp5": 9.1, "Avg_Sal": 33.6}
            for i in range(n)
        ]

    def test_carga_mes_a_mes_sem_duplicar_e_atualiza_o_que_mudou(self):
        ini = dt.datetime(2025, 12, 20, tzinfo=dt.timezone.utc)
        fim = dt.datetime(2026, 2, 10, tzinfo=dt.timezone.utc)
        chamadas = []

        def falso(url, params, timeout, headers):
            a = dt.datetime.fromtimestamp(params["time1"], tz=dt.timezone.utc)
            chamadas.append(a)
            return _resp(self._regs(a, 3))

        with mock.patch("ingestion.simcosta.requests.get", side_effect=falso):
            r1 = simcosta.carregar_historico("RJ-4", ini, fim)
            r2 = simcosta.carregar_historico("RJ-4", ini, fim)
        self.assertEqual([c.date().isoformat() for c in chamadas[:3]], ["2025-12-20", "2026-01-01", "2026-02-01"])
        self.assertEqual(r1["novos"], 9)
        self.assertEqual(r2["novos"], 0)
        self.assertEqual(r2["atualizados"], 0)
        self.assertEqual(BoiaLeitura.objects.count(), 9)
        self.assertEqual(BoiaLeitura.objects.first().dados["Avg_Sal"], 33.6)
        # a fonte corrigiu um valor: a medição gravada passa a espelhar a fonte
        with mock.patch("ingestion.simcosta.requests.get", return_value=_resp(self._regs(ini, 3, hsig=0.7))):
            r3 = simcosta.carregar_historico("RJ-4", ini, ini + dt.timedelta(days=1))
        self.assertEqual(r3["atualizados"], 3)
        self.assertEqual(BoiaLeitura.objects.filter(dados__Hsig=0.7).count(), 3)

    def test_rota_historico(self):
        agora = timezone.now()
        with mock.patch("ingestion.simcosta.requests.get", return_value=_resp(self._regs(agora - dt.timedelta(hours=10), 10, passo_min=60))):
            simcosta.sync(horas=12)
        c = APIClient()
        j = c.get("/api/publico/boias/rj-4/?horas=72").json()
        self.assertEqual(j["codigo"], "RJ-4")
        self.assertEqual(len(j["serie"]), 10)
        self.assertEqual(j["unidades"]["Avg_Sal"], "PSU")
        self.assertEqual(c.get("/api/publico/boias/XX-9/").status_code, 404)
        self.assertEqual(c.get("/api/publico/boias/RJ-4/?inicio=2026-01-01&fim=2026-03-01").status_code, 400)
        self.assertEqual(c.get("/api/publico/boias/RJ-4/?inicio=2026-01-05&fim=2026-01-01").status_code, 400)
        p = c.get("/api/publico/boias/RJ-4/", {"inicio": (agora - dt.timedelta(hours=5, minutes=30)).isoformat(), "fim": agora.isoformat()}).json()
        self.assertEqual(len(p["serie"]), 5)

    def test_admin_historico_exige_superusuario(self):
        from django.contrib.auth import get_user_model

        c = APIClient()
        u = get_user_model().objects.create_user("op", password="x-teste-local")
        c.force_authenticate(u)
        self.assertEqual(c.post("/api/admin/boias/historico/", {"inicio": "2026-01-01"}, format="json").status_code, 403)
        u.is_superuser = True
        u.save()
        with mock.patch("ingestion.simcosta.requests.get", return_value=_resp(self._regs(dt.datetime(2026, 1, 2, tzinfo=dt.timezone.utc), 4))):
            r = c.post("/api/admin/boias/historico/", {"boia": "RJ-4", "inicio": "2026-01-01", "meses": 1}, format="json").json()
        self.assertTrue(r["ok"])
        self.assertEqual(r["novos"], 4)
