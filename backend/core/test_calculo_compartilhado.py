import tempfile
from unittest import mock

from django.core.cache import caches
from django.test import SimpleTestCase, override_settings

from core.calculo_compartilhado import compartilhado, esquecer


class CalculoCompartilhadoTest(SimpleTestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        s = override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}, "arquivo": {"BACKEND": "django.core.cache.backends.filebased.FileBasedCache", "LOCATION": pasta.name}})
        s.enable()
        self.addCleanup(s.disable)
        self.calcular = mock.Mock(side_effect=[{"v": 1}, {"v": 2}, {"v": 3}])

    def pedir(self, apos=0.0):
        with mock.patch("core.calculo_compartilhado.time.time", return_value=1000.0 + apos):
            return compartilhado("x", self.calcular, 120, 300)["v"]

    def test_reaproveita_ate_vencer(self):
        self.assertEqual([self.pedir(), self.pedir(119), self.pedir(121)], [1, 1, 2])

    def test_enquanto_outro_calcula_devolve_o_anterior_so_ate_a_tolerancia(self):
        self.pedir()
        caches["arquivo"].add("x:calculando", 1, 60)
        self.assertEqual([self.pedir(200), self.pedir(301)], [1, 2])

    def test_erro_no_calculo_solta_a_trava(self):
        self.calcular.side_effect = [ValueError, {"v": 9}]
        with self.assertRaises(ValueError):
            self.pedir()
        self.assertIsNone(caches["arquivo"].get("x:calculando"))
        self.assertEqual(self.pedir(), 9)

    def test_cache_com_defeito_nao_derruba(self):
        with mock.patch("django.core.cache.backends.filebased.FileBasedCache.get", side_effect=OSError), mock.patch("django.core.cache.backends.filebased.FileBasedCache.add", side_effect=OSError), \
                mock.patch("django.core.cache.backends.filebased.FileBasedCache.set", side_effect=OSError), self.assertLogs("core.calculo_compartilhado", "ERROR"):
            self.assertEqual(self.pedir(), 1)

    def test_esquecer(self):
        self.pedir()
        esquecer("x")
        self.assertEqual(self.pedir(), 2)
