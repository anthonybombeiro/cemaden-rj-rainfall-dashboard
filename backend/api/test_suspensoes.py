"""Suspensão manual de estações por dado espúrio (02/12/2026)."""
import datetime as dt

from django.utils import timezone

from core import suspensoes
from core.models import Reading, SuspensaoEstacao

from .test_meteorologia import Base, local


class SuspensoesApiTest(Base):
    def test_suspende_lista_prorroga_e_reativa(self):
        est = self.estacao("wunderground", "São José do Barreiro", "Angra dos Reis")
        r = self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": ["vento"], "duracao_h": 24, "motivo": "Rajada de 222 km/h"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        item = r.data["itens"][0]
        self.assertEqual((item["variavel"], item["ativa"], item["criado_por"]), ("vento", True, "Técnico"))
        self.assertAlmostEqual((item["fim"] - item["inicio"]).total_seconds(), 24 * 3600, delta=5)

        # mesma variável de novo: atualiza em vez de duplicar
        r = self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": ["vento"], "duracao_h": None, "motivo": "Lista negra"}, format="json")
        self.assertEqual(SuspensaoEstacao.objects.count(), 1)
        self.assertTrue(r.data["itens"][0]["indefinida"])

        lista = self.client.get("/api/suspensoes/").data["itens"]
        self.assertEqual([x["estacao"] for x in lista], ["São José do Barreiro"])

        sid = lista[0]["id"]
        self.assertEqual(self.client.post(f"/api/suspensoes/{sid}/prorrogar/", {"duracao_h": 6}, format="json").status_code, 200)
        r = self.client.post(f"/api/suspensoes/{sid}/reativar/", {}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertFalse(r.data["ativa"])
        self.assertEqual(self.client.get("/api/suspensoes/").data["itens"], [])
        self.assertEqual(len(self.client.get("/api/suspensoes/", {"estado": "todas"}).data["itens"]), 1)

    def test_estacao_inteira_engole_as_outras_variaveis_e_validacoes(self):
        est = self.estacao("inmet", "Resende", "Resende")
        r = self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": ["chuva", "todas"], "duracao_h": 12, "motivo": "Defeito"}, format="json")
        self.assertEqual([x["variavel"] for x in r.data["itens"]], ["todas"])
        self.assertEqual(self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": [], "motivo": "x y z"}, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": ["chuva"], "motivo": ""}, format="json").status_code, 400)
        futuro = (timezone.localtime() + dt.timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
        self.assertEqual(self.client.post("/api/suspensoes/", {"station_id": est.id, "variaveis": ["chuva"], "motivo": "abc", "inicio": futuro}, format="json").status_code, 400)

    def test_exige_login(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get("/api/suspensoes/").status_code, (401, 403))


class SuspensaoNosCalculosTest(Base):
    def test_rankings_ignoram_o_periodo_suspenso_e_voltam_com_dados_reais(self):
        a = self.estacao("inmet", "Piraí A", "Piraí")
        b = self.estacao("inmet", "Mangaratiba B", "Mangaratiba")
        ref = local(2026, 11, 3, 6)
        self.chuva(a, ref - dt.timedelta(hours=3), 90.0)  # espúrio
        self.chuva(b, ref - dt.timedelta(hours=3), 30.0)
        s = SuspensaoEstacao.objects.create(station=a, variavel="chuva", inicio=ref - dt.timedelta(hours=5), fim=ref - dt.timedelta(hours=1), motivo="espúrio")

        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00"})
        self.assertEqual([i["municipio"] for i in r.data["itens"]], ["Mangaratiba"])

        # suspensão de OUTRA variável não tira a chuva
        s.variavel = "vento"
        s.save()
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00"})
        self.assertEqual([i["municipio"] for i in r.data["itens"]], ["Piraí", "Mangaratiba"])

        # estação inteira tira; reativada com "dados reais" volta a contar
        s.variavel = "todas"
        s.save()
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00"})
        self.assertEqual([i["municipio"] for i in r.data["itens"]], ["Mangaratiba"])
        s.encerrado_em = s.fim
        s.dados_reais = True
        s.save()
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00"})
        self.assertEqual([i["municipio"] for i in r.data["itens"]], ["Piraí", "Mangaratiba"])

    def test_excluir_leituras_com_varias_variaveis(self):
        est = self.estacao("inmet", "Resende", "Resende")
        agora = timezone.now()
        temp = self.chuva(est, agora - dt.timedelta(minutes=30), 30.0, tipo=Reading.ReadingType.TEMPERATURA_C)
        raj = self.chuva(est, agora - dt.timedelta(minutes=30), 61.0, tipo=Reading.ReadingType.VENTO_RAJADA_MS)
        SuspensaoEstacao.objects.create(station=est, variavel="vento", inicio=agora - dt.timedelta(hours=1), motivo="rajada impossível")
        qs = suspensoes.excluir_leituras(Reading.objects.filter(station=est), ["temperatura", "vento"], agora - dt.timedelta(hours=2))
        self.assertEqual(list(qs.values_list("id", flat=True)), [temp.id])
        self.assertNotIn(raj.id, qs.values_list("id", flat=True))
        self.assertEqual(suspensoes.ids_suspensos("vento"), {est.id})
        self.assertEqual(suspensoes.ids_suspensos("chuva"), set())

    def test_suspensao_futura_ou_vencida_nao_vale_agora(self):
        est = self.estacao("inmet", "Resende", "Resende")
        agora = timezone.now()
        SuspensaoEstacao.objects.create(station=est, variavel="chuva", inicio=agora - dt.timedelta(hours=30), fim=agora - dt.timedelta(hours=6), motivo="vencida")
        self.assertEqual(suspensoes.ids_suspensos("chuva"), set())


class PublicoChuvaTest(Base):
    """Página pública /chuva (03/12/2026): sem login, sem as estações com chuva suspensa."""

    def test_sem_login_e_sem_suspensas(self):
        from core.calculo_compartilhado import esquecer

        esquecer("publico:chuva")
        a = self.estacao("inmet", "Piraí A", "Piraí")
        b = self.estacao("inmet", "Mangaratiba B", "Mangaratiba")
        agora = timezone.now()
        self.chuva(a, agora - dt.timedelta(minutes=30), 12.0)
        self.chuva(b, agora - dt.timedelta(minutes=30), 4.0)
        SuspensaoEstacao.objects.create(station=b, variavel="chuva", inicio=agora - dt.timedelta(hours=2), motivo="espúrio")
        self.client.force_authenticate(None)
        r = self.client.get("/api/publico/chuva/")
        self.assertEqual(r.status_code, 200)
        nomes = [e["name"] for e in r.data["estacoes"]]
        self.assertIn("Piraí A", nomes)
        self.assertNotIn("Mangaratiba B", nomes)
        e = next(x for x in r.data["estacoes"] if x["name"] == "Piraí A")
        self.assertNotIn("latitude", e)
        self.assertEqual(e["acumulado_1h_mm"], 12.0)

    def test_calculo_guardado_entre_processos_e_refeito_apos_suspensao(self):
        """O cache padrão some a cada chamada na hospedagem; o de arquivo, não. Suspender uma estação refaz a tabela na hora."""
        from unittest import mock

        from django.core.cache import cache

        from api import publico_chuva_views as pub
        from api.suspensoes_views import _limpar_caches
        from core.calculo_compartilhado import esquecer

        esquecer(pub.CHAVE_CACHE)
        self.addCleanup(esquecer, pub.CHAVE_CACHE)
        with mock.patch.object(pub, "montar", return_value={"estacoes": []}) as montar:
            self.client.get("/api/publico/chuva/")
            cache.clear()  # o que acontece quando o processo termina
            self.client.get("/api/publico/chuva/")
            self.assertEqual(montar.call_count, 1)
            _limpar_caches()
            self.client.get("/api/publico/chuva/")
            self.assertEqual(montar.call_count, 2)
