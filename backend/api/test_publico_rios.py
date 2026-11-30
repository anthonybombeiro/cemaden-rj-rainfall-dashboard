from rest_framework.test import APITestCase


class PublicoRiosTest(APITestCase):
    def test_publico_sem_login(self):
        r = self.client.get("/api/publico/rios/?horas=12")
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertEqual(set(d), {"gerado_em", "horas", "estacoes"})
        self.assertEqual(len(d["horas"]), 12)

    def test_janela_invalida_da_400(self):
        self.assertEqual(self.client.get("/api/publico/rios/?horas=5").status_code, 400)
