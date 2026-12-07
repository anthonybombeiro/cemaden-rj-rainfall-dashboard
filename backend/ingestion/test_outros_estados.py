from django.test import SimpleTestCase

from core.outros_estados import INEA_MUNICIPIO_FIXO, municipio_e_uf_wunderground


class OutrosEstadosTest(SimpleTestCase):
    def test_fora_do_rj_usa_municipio_real_e_nao_o_da_planilha(self):
        self.assertEqual(municipio_e_uf_wunderground("ICUNHA2", None, "Paraty"), ("Cunha", "SP"))
        self.assertEqual(municipio_e_uf_wunderground("IJUIZD9", None, "Comendador Levy Gasparian"), ("Juiz de Fora", "MG"))
        self.assertEqual(municipio_e_uf_wunderground("ISOPAULO82", None, "Angra dos Reis"), ("São José do Barreiro", "SP"))
        self.assertEqual(municipio_e_uf_wunderground("IMIMOS4", None, "Bom Jesus do Itabapoana"), ("Mimoso do Sul", "ES"))

    def test_dentro_do_rj_vale_o_poligono_e_sem_cadastro_vale_a_planilha(self):
        self.assertEqual(municipio_e_uf_wunderground("IRESEN10", "Resende", "Itatiaia"), ("Resende", "RJ"))
        self.assertEqual(municipio_e_uf_wunderground("IRIODE146", None, "Rio de Janeiro"), ("Rio de Janeiro", "RJ"))

    def test_visconde_de_maua_e_de_resende(self):
        self.assertEqual(INEA_MUNICIPIO_FIXO["VISCONDE DE MAUA"], "Resende")
