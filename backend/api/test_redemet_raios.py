import datetime as dt
from unittest.mock import Mock, patch

import requests
from django.contrib.auth import get_user_model
from django.core.cache import caches
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api import redemet_raios_views as r

RIO = {"la": "-22.90", "lo": "-43.20"}
MANAUS = {"la": -3.1, "lo": -60.0}


class MontarQuadrosTest(TestCase):
    def test_ordena_por_horario_e_fica_so_com_o_entorno_do_rj(self):
        q = r.montar_quadros({"anima": ["2026-12-27 21:10:00", "2026-12-27 21:00:00"], "stsc": [[RIO, MANAUS], []]})
        self.assertEqual(q, [{"data": "2026-12-27 21:00:00", "pontos": []}, {"data": "2026-12-27 21:10:00", "pontos": [[-22.9, -43.2]]}])

    def test_um_horario_sem_aninhamento_e_outros_formatos_de_hora(self):
        self.assertEqual(r.montar_quadros({"anima": "202612272100", "stsc": [RIO]})[0]["data"], "2026-12-27 21:00:00")
        self.assertEqual(r.montar_quadros({"anima": ["2026-12-27T21:00Z"], "stsc": [[RIO]]})[0]["data"], "2026-12-27 21:00:00")

    def test_hora_sem_data_como_na_documentacao(self):
        def horas(agora, *anima):
            return [q["data"] for q in r.montar_quadros({"anima": list(anima), "stsc": [[RIO]] * len(anima)}, dt.datetime(*agora))]

        self.assertEqual(horas((2027, 1, 2, 15, 5, 40), "14:58"), ["2027-01-02 14:58:00"])
        # virada do dia, e relógio da fonte um pouco adiantado
        self.assertEqual(horas((2027, 1, 2, 0, 5), "23:50", "00:08"), ["2027-01-01 23:50:00", "2027-01-02 00:08:00"])
        # hora de Brasília: a mesma hora, gravada em UTC
        self.assertEqual(horas((2027, 1, 2, 1, 5), "21:45", "21:58"), ["2027-01-02 00:45:00", "2027-01-02 00:58:00"])
        with self.assertRaises(r.FormatoInesperado):
            horas((2027, 1, 2, 15, 5), "06:00")

    def test_formato_diferente_e_recusado(self):
        for d in ({}, {"anima": ["25:00"], "stsc": [[RIO]]}, {"anima": [], "stsc": [[RIO]]}, {"anima": ["2026-12-27 21:00:00"], "stsc": [[{"lat": 1}]]}):
            with self.assertRaises(r.FormatoInesperado):
                r.montar_quadros(d)


@override_settings(REDEMET_API_KEY="chave-de-teste")
class RedemetRaiosViewTest(TestCase):
    def setUp(self):
        caches["arquivo"].delete("redemet:stsc:v1")
        self.addCleanup(caches["arquivo"].delete, "redemet:stsc:v1")
        self.cli = APIClient()
        self.cli.force_authenticate(get_user_model().objects.create_user("u", password="x"))

    def _get(self, **kw):
        with patch.object(r, "_get_com_retentativa", **kw) as m:
            return self.cli.get("/api/imagery/raios-redemet/"), m

    def test_devolve_os_quadros_e_reaproveita_a_consulta(self):
        resposta = Mock(json=lambda: {"status": True, "data": {"anima": ["2026-12-27 21:00:00"], "stsc": [[RIO]]}})
        j, _ = self._get(return_value=resposta)
        self.assertEqual(j.json()["frames"], [{"data": "2026-12-27 21:00:00", "pontos": [[-22.9, -43.2]]}])
        _, m = self._get(return_value=resposta)
        m.assert_not_called()

    def test_falha_da_fonte_ou_formato_novo_viram_502(self):
        self.assertEqual(self._get(side_effect=requests.ConnectionError("x"))[0].status_code, 502)
        resposta, _ = self._get(return_value=Mock(json=lambda: {"data": {"stsc": "?"}}))
        self.assertEqual(resposta.status_code, 502)
        self.assertIn("campos: ['stsc']", resposta.json()["detail"])

    @override_settings(REDEMET_API_KEY="")
    def test_sem_chave_responde_503(self):
        self.assertEqual(self.cli.get("/api/imagery/raios-redemet/").status_code, 503)
