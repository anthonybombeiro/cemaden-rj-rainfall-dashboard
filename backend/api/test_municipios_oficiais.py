"""Nomes oficiais dos municípios (25/12/2026): "Laje do Muriaé", "Cachoeiras de Macacu" e "Varre-Sai" no código e nos dados já gravados."""
import datetime as dt
import json
from pathlib import Path

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone

from core.models import (
    AvisoMeteorologico, AvisoRisco, AvisoRiscoAtualizacao, MunicipioComSirene, NivelMonitoramento, RecomendacaoAlarme, RiskAlert, Source, Station,
)
from core.municipios import MUNICIPIOS_CANONICOS, canonico_ou_original, normalizar_para_canonico
from core.municipios_fix import renomear_municipios

ROTA = "/api/admin/normalizar-municipios/"
DADOS = Path(__file__).resolve().parent.parent


class NomesOficiaisTest(TestCase):
    def test_lista_igual_ao_mapa_e_as_redecs(self):
        mapa = json.loads((DADOS / "ingestion/data/rj_municipios.geojson").read_text(encoding="utf-8"))
        redec = json.loads((DADOS / "core/data/municipio_redec.json").read_text(encoding="utf-8"))
        self.assertEqual(set(redec), set(MUNICIPIOS_CANONICOS))
        self.assertEqual({f["properties"]["nome"] for f in mapa["features"]}, set(MUNICIPIOS_CANONICOS))

    def test_grafia_antiga_vira_oficial(self):
        for antigo, oficial in (("LAJE DE MURIAE", "Laje do Muriaé"), ("Laje do Muriaé", "Laje do Muriaé"), ("Cachoeira de Macacu", "Cachoeiras de Macacu"),
                                ("Varre-Saí", "Varre-Sai"), ("VARRE SAI", "Varre-Sai"), ("Campo Dos Goytacazes", "Campos dos Goytacazes"),
                                ("Jacarepaguá", "Rio de Janeiro"), ("Juiz De Fora", "Juiz de Fora"), ("Patrocínio Do Muriaé", "Patrocínio do Muriaé"),
                                ("Passa-Vinte", "Passa Vinte"), ("Cunha", "Cunha")):
            self.assertEqual(canonico_ou_original(antigo), oficial)

    def test_outros_estados_nao_viram_municipio_do_rj(self):
        self.assertIsNone(normalizar_para_canonico("Passa Vinte"))
        self.assertIsNone(normalizar_para_canonico("Juiz de Fora"))

    def test_troca_nos_dados_gravados(self):
        agora = timezone.now()
        fonte = Source.objects.create(slug="t", name="t")
        st = Station.objects.create(source=fonte, external_id="1", name="x", latitude=-21.2, longitude=-42.1)
        Station.objects.filter(pk=st.pk).update(municipality="Laje de Muriaé")
        mg = Station.objects.create(source=fonte, external_id="2", name="y", latitude=-21.1, longitude=-42.2)
        Station.objects.filter(pk=mg.pk).update(municipality="Patrocínio Do Muriaé")
        for m in ("Laje de Muriaé", "Laje do Muriaé"):  # os dois: o novo apareceu durante a troca
            NivelMonitoramento.objects.create(municipio=m, nivel=2 if m == "Laje de Muriaé" else 0)
            RiskAlert.objects.bulk_create([RiskAlert(tipo="geologico", redec="NOROESTE", municipio=m, risco="alto")])
        MunicipioComSirene.objects.filter(municipio="Cachoeiras de Macacu").update(municipio="Cachoeira de Macacu", observacao="mantida")
        RecomendacaoAlarme.objects.bulk_create([RecomendacaoAlarme(numero="01_2026", municipio="Cachoeira de Macacu", data=agora.date(), hora=dt.time(1), probabilidade="ALTA")])
        RiskAlert.objects.bulk_create([RiskAlert(tipo="hidrologico", redec="NOROESTE", municipio="Varre-Saí", risco="alto")])
        av = AvisoMeteorologico.objects.create(numero=1, ano=2026, vigencia_inicio=agora, vigencia_fim=agora, idap_municipios=["Areal", "Laje de Muriaé"], texto="Laje de Muriaé")
        risco = AvisoRisco.objects.create(tipo="geologico", redec="NOROESTE", numero=1, criado_em=agora)
        at = AvisoRiscoAtualizacao.objects.create(aviso=risco, sequencia=0, risco="alto", municipios=["Laje de Muriaé"], registrado_em=agora)

        self.assertEqual(renomear_municipios(aplicar=False)["Station"], 2)
        self.assertTrue(Station.objects.filter(municipality="Laje de Muriaé").exists())
        self.client.force_login(User.objects.create_user("comum", password="x"))
        self.assertEqual(self.client.post(ROTA, {"simular": False}, content_type="application/json").status_code, 403)
        self.client.force_login(User.objects.create_superuser("chefe", password="x"))
        self.assertTrue(self.client.post(ROTA, {}, content_type="application/json").json()["simulado"])
        self.assertTrue(Station.objects.filter(municipality="Laje de Muriaé").exists())
        self.assertFalse(self.client.post(ROTA, {"simular": False}, content_type="application/json").json()["simulado"])

        for o in (st, mg, av, at):
            o.refresh_from_db()
        self.assertEqual(st.municipality, "Laje do Muriaé")
        self.assertEqual(mg.municipality, "Patrocínio do Muriaé")
        self.assertEqual([(n.municipio, n.nivel) for n in NivelMonitoramento.objects.all()], [("Laje do Muriaé", 2)])
        self.assertEqual(sorted(RiskAlert.objects.values_list("municipio", flat=True)), ["Laje do Muriaé", "Varre-Sai"])
        self.assertEqual(MunicipioComSirene.objects.get(municipio="Cachoeiras de Macacu").observacao, "mantida")
        self.assertEqual(RecomendacaoAlarme.objects.get().municipio, "Cachoeiras de Macacu")
        self.assertEqual((av.idap_municipios, av.texto), (["Areal", "Laje do Muriaé"], "Laje de Muriaé"))  # texto já redigido não muda
        self.assertEqual(at.municipios, ["Laje do Muriaé"])
        self.assertEqual(renomear_municipios(), {})
