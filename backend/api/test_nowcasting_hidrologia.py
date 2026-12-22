import datetime as dt

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from core import nowcasting_hidrologia as nh
from core.models import CotaHidrologica, Reading, Source, Station

BRT = dt.timezone(dt.timedelta(hours=-3))


class NowcastingHidrologiaTest(APITestCase):
    def setUp(self):
        self.agora = dt.datetime(2026, 11, 21, 14, 20, tzinfo=BRT)
        inea = Source.objects.create(slug="inea", name="INEA")

        def est(ext, nome, mun, rio, atencao, alerta, inund, leituras):
            s = Station.objects.create(source=inea, external_id=ext, name=nome, municipality=mun, station_type="hidrologica", latitude=-22.0, longitude=-43.0, rio_monitorado=rio)
            CotaHidrologica.objects.create(station=s, atencao_cm=atencao, alerta_cm=alerta, inundacao_cm=inund)
            for (h, m), v in leituras:
                Reading.objects.create(station=s, reading_type="nivel_m", value=v, timestamp=dt.datetime(2026, 11, 21, h, m, tzinfo=BRT))
            return s

        # sobe de 1,00 a 3,40 em 3 h: passa do transbordo (3,35) agora
        est("1", "Bingen", "Petrópolis", "Rio Piabanha", 200, 300, 335, [((11, 5), 1.00), ((12, 5), 2.50), ((13, 5), 3.10), ((14, 5), 3.40)])
        # já estava em alerta há horas (permanece)
        est("2", "Quitandinha", "Petrópolis", "Rio Quitandinha", 100, 150, 400, [((11, 5), 1.60), ((12, 5), 1.62), ((13, 5), 1.63), ((14, 5), 1.64)])
        # entra em alerta agora (Carapebus): era atenção há 1 h
        est("3", "Lagoa de Carapebus (Régua 10)", "Carapebus", "", 100, 150, 250, [((11, 5), 1.10), ((12, 5), 1.20), ((13, 5), 1.30), ((14, 5), 1.55)])
        # normal: fora do informe
        est("4", "Tranquila", "Magé", "Rio Inhomirim", 300, 400, 500, [((13, 5), 1.0), ((14, 5), 1.0)])
        # alerta, mas leitura velha (5 h): fora
        est("5", "Velha", "Itaboraí", "Rio Velho", 100, 150, 400, [((9, 5), 1.60)])

    def test_so_estacoes_em_alerta_ou_acima_e_com_leitura_recente(self):
        d = nh.gerar(agora=self.agora)
        muns = [i["municipio"] for i in d["informes"]]
        self.assertEqual(sorted(muns), ["Carapebus", "Petrópolis"])
        # mais grave primeiro: Petrópolis (transbordo) antes de Carapebus (alerta)
        self.assertEqual([i["classe"] for i in d["informes"]], ["transbordo", "alerta"])
        # com atenção incluída entra também quem só está em atenção
        self.assertGreaterEqual(len(nh.gerar(agora=self.agora, incluir_atencao=True)["informes"]), 2)

    def test_texto_no_modelo_da_redec(self):
        d = nh.gerar(agora=self.agora)
        car = next(i for i in d["informes"] if i["municipio"] == "Carapebus")
        linhas = car["texto"].splitlines()
        # modelo de 22/12/2026: cabeçalho SEDEC/CEMADEN, "NOWCASTING HIDROLÓGICO – REDEC n", sem a linha final
        self.assertEqual(linhas[:3], ["SEDEC-RJ", "CEMADEN-RJ", ""])
        self.assertTrue(linhas[3].startswith("NOWCASTING HIDROLÓGICO – REDEC"))
        self.assertEqual(linhas[4], "Município: Carapebus")
        self.assertEqual(linhas[5], "Data: 21/11/2026 – 14:20")
        self.assertEqual(linhas[6], "Evento: Alerta para inundação")
        self.assertIn("Lagoa de Carapebus (Régua 10), entrou em cota de Alerta!", car["texto"])
        self.assertIn("nível 1,55 m (alerta 1,50 m · transbordo 2,50 m)", car["texto"])
        self.assertIn("leitura 14:05", car["texto"])
        self.assertNotIn("seguem monitorando", car["texto"])
        self.assertNotIn("INFORME OPERACIONAL", car["texto"])
        # negrito do WhatsApp nos títulos
        neg = next(i for i in nh.gerar(agora=self.agora, negrito=True)["informes"] if i["municipio"] == "Carapebus")
        self.assertTrue(neg["texto"].startswith("*SEDEC-RJ*\n*CEMADEN-RJ*"))
        self.assertIn("*NOWCASTING HIDROLÓGICO – REDEC", neg["texto"])

    def test_municipio_de_mg_mostra_mg(self):
        inea = Source.objects.get(slug="inea")
        s = Station.objects.create(source=inea, external_id="58520000", name="Sobraji", municipality="Belmiro Braga", station_type="hidrologica", latitude=-21.9, longitude=-43.4, rio_monitorado="Rio Paraibuna")
        CotaHidrologica.objects.create(station=s, atencao_cm=100, alerta_cm=150, inundacao_cm=400)
        for h, v in ((11, 1.6), (12, 1.6), (13, 1.6), (14, 1.6)):
            Reading.objects.create(station=s, reading_type="nivel_m", value=v, timestamp=dt.datetime(2026, 11, 21, h, 5, tzinfo=BRT))
        inf = next(i for i in nh.gerar(agora=self.agora)["informes"] if i["municipio"] == "Belmiro Braga")
        self.assertEqual(inf["uf"], "MG")
        self.assertEqual(inf["redec"], 5)  # continua agrupado na REDEC que recebe a água
        self.assertIn("NOWCASTING HIDROLÓGICO – MG", inf["texto"])
        self.assertIn("Município: Belmiro Braga/MG", inf["texto"])
        self.assertNotIn("REDEC", inf["texto"])

    def test_resumo_e_situacao(self):
        d = nh.gerar(agora=self.agora)
        muns = [i["municipio"] for i in d["resumo"]["itens"]]
        self.assertIn("Petrópolis", muns)
        self.assertNotIn("Magé", muns)  # normal e sem variação
        pet = next(i for i in d["resumo"]["itens"] if i["municipio"] == "Petrópolis")
        self.assertIn("no Rio Piabanha, Bingen, leitura de 3,40 m, com elevação de +240 cm/3h", pet["linha"])
        self.assertTrue(d["resumo"]["texto"].splitlines()[3].startswith("Resumo do monitoramento hidrológico – 21/11/2026, às 14h20"))
        s = nh.situacao("Petrópolis", agora=self.agora)
        self.assertEqual(s["estacoes"], 2)
        self.assertTrue(s["texto"].startswith("PETRÓPOLIS – Situação (21/11, 14h)"))
        self.assertIn("🌊 Rio Piabanha (Bingen):", s["texto"])
        self.assertIn("• Pico: é o nível atual (3,40 m)", s["texto"])
        self.assertIn("• Subida de 2,40 m desde o mínimo", s["texto"])
        self.assertIn("• Cotas de referência: atenção 2,00 m · alerta 3,00 m · transbordo 3,35 m", s["texto"])

    def test_nota_hidrologica_numeracao(self):
        from core.models import NotaHidrologica

        self.client.force_authenticate(get_user_model().objects.create_user("p", password="x"))
        r = self.client.post("/api/notas-hidrologicas/", {"texto": "Nota 1"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual((r.data["numero"], r.data["atualizacao"]), (1, 0))
        r2 = self.client.post("/api/notas-hidrologicas/", {"texto": "Atualização", "atualiza": r.data["id"]}, format="json")
        self.assertEqual((r2.data["numero"], r2.data["atualizacao"]), (1, 1))
        r3 = self.client.post("/api/notas-hidrologicas/", {"texto": "Nota 2"}, format="json")
        self.assertEqual(r3.data["numero"], 2)
        self.assertEqual(NotaHidrologica.objects.count(), 3)
        rasc = self.client.get(f"/api/notas-hidrologicas/rascunho/?atualiza={r.data['id']}")
        self.assertEqual(rasc.data["atualizacao"], 2)
        self.assertIn("Atualização 02", rasc.data["texto"])
        self.assertIn("O monitoramento permanece contínuo", rasc.data["texto"])
        self.assertEqual(self.client.post("/api/notas-hidrologicas/", {"texto": ""}, format="json").status_code, 400)

    def test_varias_estacoes_do_mesmo_municipio_e_verbos(self):
        d = nh.gerar(agora=self.agora)
        pet = next(i for i in d["informes"] if i["municipio"] == "Petrópolis")
        self.assertEqual(pet["evento"], "Transbordamento (cota de transbordo atingida)")
        self.assertEqual([e["name"] for e in pet["estacoes"]], ["Bingen", "Quitandinha"])
        self.assertIn("Bingen (Rio Piabanha), ultrapassou a cota de Transbordo!", pet["texto"])
        self.assertIn("Quitandinha", pet["texto"])
        self.assertIn("permanece em cota de Alerta.", pet["texto"])
        self.assertIn("subindo (+240 cm em 3 h)", pet["texto"])

    def test_api_exige_login(self):
        self.assertIn(self.client.get("/api/stations/nowcasting-hidrologia/").status_code, (401, 403))
        self.client.force_authenticate(get_user_model().objects.create_user("u", password="x"))
        r = self.client.get("/api/stations/nowcasting-hidrologia/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("informes", r.data)
