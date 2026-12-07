import tempfile
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api import radar_petropolis_views as r


class RadarPetropolisTest(TestCase):
    def setUp(self):
        cache.clear()
        self.dir = tempfile.TemporaryDirectory()
        for i, hhmm in enumerate(["170003", "170503", "171003"]):
            (Path(self.dir.name) / f"iris-focus2612051{hhmm[1:]}.MAX{i:04d}_transparente.png").write_bytes(b"\x89PNG-teste")
        (Path(self.dir.name) / "outro.txt").write_text("x")
        self.cli = APIClient()
        self.cli.force_authenticate(get_user_model().objects.create_user("u", password="x"))

    def tearDown(self):
        self.dir.cleanup()

    def test_lista_os_ultimos_quadros_em_ordem_e_com_limites(self):
        with override_settings(RADAR_PETROPOLIS_DIR=self.dir.name):
            j = self.cli.get("/api/imagery/radar-petropolis/?anima=2").json()
        self.assertEqual([f["data"] for f in j["frames"]], ["2026-12-05 17:05:03", "2026-12-05 17:10:03"])
        (s, o), (n, l) = j["bounds"]
        self.assertAlmostEqual((s + n) / 2, r.LAT_RADAR, places=3)
        self.assertAlmostEqual((o + l) / 2, r.LON_RADAR, places=3)
        self.assertIn("aviso", j)  # quadro antigo: avisa que o envio pode estar parado

    def test_serve_o_png_e_nao_sai_da_pasta(self):
        with override_settings(RADAR_PETROPOLIS_DIR=self.dir.name):
            ok = self.cli.get("/api/imagery/radar-petropolis/img/iris-focus261205170503.MAX0001_transparente.png")
            self.assertEqual(ok.status_code, 200)
            ok.close()  # libera o arquivo (no Windows impede apagar a pasta temporária)
            self.assertEqual(self.cli.get("/api/imagery/radar-petropolis/img/..%2Fsegredo.png").status_code, 404)
            self.assertEqual(self.cli.get("/api/imagery/radar-petropolis/img/outro.txt").status_code, 404)

    def test_exige_login_e_pasta_vazia(self):
        with override_settings(RADAR_PETROPOLIS_DIR=self.dir.name + "/nao-existe"):
            self.assertEqual(self.cli.get("/api/imagery/radar-petropolis/").status_code, 502)
        self.assertIn(APIClient().get("/api/imagery/radar-petropolis/").status_code, (401, 403))
