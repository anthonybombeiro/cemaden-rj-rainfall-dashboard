"""Área de inserção de avisos e alertas (em teste): regras copiadas do painel antigo e isolamento do que está valendo."""
from __future__ import annotations

import datetime as dt
from types import SimpleNamespace
from unittest import mock

from django.contrib.auth import get_user_model
from django.db import OperationalError
from rest_framework.test import APITestCase

from core import avisos_risco as ar
from core.models import AvisoRisco, BoletimRisco, NivelMonitoramento, RiskAlert

URL = "/api/avisos-risco/"


class AvisosRiscoTest(APITestCase):
    def setUp(self):
        self.op = get_user_model().objects.create_superuser("plantao", password="x", first_name="Plantonista")
        self.client.force_authenticate(self.op)

    def abrir(self, **kw):
        return self.client.post(URL + "avisos/", {"tipo": "hidrologico", "redec": "SUL I", "risco": "baixo", "municipios": [], **kw}, format="json")

    def atualizar(self, pk, risco, municipios=(), esperada=0):
        return self.client.post(f"{URL}avisos/{pk}/atualizar/", {"risco": risco, "municipios": list(municipios), "esperada": esperada}, format="json")

    def redec(self, nome="SUL I", tipo="hidrologico"):
        r = self.client.get(URL).data["avisos"][tipo]["redecs"]
        self.assertEqual(len(r), 11)
        return next(x for x in r if x["redec"] == nome)

    def test_exige_login(self):
        self.client.force_authenticate(None)
        for metodo, rota in (("get", ""), ("get", "avisos/"), ("post", "avisos/"), ("post", "avisos/1/atualizar/"), ("get", "boletins/"), ("post", "boletins/")):
            self.assertEqual(getattr(self.client, metodo)(URL + rota).status_code, 403, rota)

    def test_ciclo_abre_atualiza_municipio_e_encerra(self):
        r = self.abrir(risco="moderado")
        self.assertEqual(r.status_code, 201, r.data)
        pk = r.data["id"]
        self.assertEqual((r.data["numero"], r.data["atualizacoes"][0]["registrado_por"]), (1, "Plantonista"))
        self.assertEqual(self.atualizar(pk, "alto", ["Volta Redonda"], 0).status_code, 201)
        s = self.redec()
        risco = {m["municipio"]: m["risco"] for m in s["municipios"]}
        self.assertEqual((risco["Volta Redonda"], risco["Resende"], s["risco_maximo"]), ("alto", "moderado", "alto"))
        # baixar outro município não tira o Alto de Volta Redonda: o máximo da REDEC continua Alto, mesmo com a última atualização em Baixo
        self.atualizar(pk, "baixo", ["Resende"], 1)
        s = self.redec()
        self.assertEqual((s["aviso"]["ultimo_risco"], s["risco_maximo"]), ("baixo", "alto"))
        r = self.atualizar(pk, "muito_baixo", [], 2)
        self.assertIsNotNone(r.data["encerrado_em"])
        s = self.redec()
        self.assertIsNone(s["aviso"])
        self.assertEqual(s["risco_maximo"], "muito_baixo")
        self.assertEqual(self.atualizar(pk, "alto", [], 3).status_code, 409)  # encerrado não reabre
        self.assertEqual(self.abrir().data["numero"], 2)

    def test_recusas(self):
        self.assertEqual(self.abrir(risco="muito_baixo").status_code, 400)
        self.assertEqual(self.abrir(risco="xis").status_code, 400)
        self.assertEqual(self.abrir(redec="SUL IX").status_code, 400)
        self.assertEqual(self.abrir(tipo="meteorologico").status_code, 400)
        self.assertEqual(self.abrir(municipios=["Macaé"]).status_code, 400)  # é da Norte
        self.assertEqual(AvisoRisco.objects.count(), 0)
        pk = self.abrir().data["id"]
        self.assertEqual(self.abrir().status_code, 409)  # um aberto por REDEC e tipo
        self.assertEqual(self.abrir(tipo="geologico").status_code, 201)  # tipos têm numeração e avisos separados
        self.assertEqual(self.atualizar(pk, "muito_baixo", ["Resende"], 0).status_code, 400)
        self.assertEqual(self.atualizar(pk, "alto", [], None).status_code, 400)
        self.assertEqual(self.atualizar(9999, "alto").status_code, 404)

    def test_quem_esta_com_a_tela_velha_nao_passa_por_cima(self):
        pk = self.abrir().data["id"]
        self.assertEqual(self.atualizar(pk, "alto", ["Resende"], 0).status_code, 201)
        r = self.atualizar(pk, "baixo", [], 0)
        self.assertEqual(r.status_code, 409)
        self.assertEqual(self.redec()["risco_maximo"], "alto")

    def test_todos_marcados_vira_redec_inteira(self):
        todos = ar.municipios_por_redec()["COSTA VERDE"]
        r = self.abrir(redec="COSTA VERDE", municipios=todos)
        self.assertEqual(r.data["atualizacoes"][0]["municipios"], [])

    def test_texto_no_modelo_antigo_com_marca_de_teste(self):
        pk = self.abrir().data["id"]
        t = self.atualizar(pk, "muito_alto", ["Volta Redonda", "Barra Mansa"], 0).data["atualizacoes"][1]["texto"]
        self.assertTrue(t.startswith(ar.MARCA_TESTE))
        for trecho in ("Alerta Hidrológico Nº 1/", "Área: REDEC SUL I", "Atualização 01 - ", "Alerta Hidrológico: MUITO ALTO", "Município(s): Barra Mansa; Volta Redonda"):
            self.assertIn(trecho, t)

    def test_horario_do_municipio_so_muda_com_o_risco(self):
        """Trecho real do aviso 3538 (Baixada Fluminense, 23/12/2026) do painel antigo."""
        t = [dt.datetime(2026, 12, 23, 15, m, tzinfo=dt.timezone.utc) for m in range(4)]
        up = lambda risco, muns, q: SimpleNamespace(risco=risco, municipios=muns, registrado_em=q)  # noqa: E731
        s = ar.situacao_municipios("BAIXADA FLUMINENSE", [up("baixo", [], t[0]), up("alto", ["Guapimirim"], t[1]), up("baixo", ["Magé"], t[2]), up("baixo", ["Guapimirim"], t[3])])
        self.assertEqual(s["Magé"], {"risco": "baixo", "desde": t[0]})
        self.assertEqual(s["Guapimirim"], {"risco": "baixo", "desde": t[3]})

    def test_boletim_substitui_o_anterior_e_exige_as_11(self):
        riscos = {r: "baixo" for r in ar.municipios_por_redec()}
        post = lambda **kw: self.client.post(URL + "boletins/", {"tipo": "meteorologico", "riscos": riscos, "esperado": 0, **kw}, format="json")  # noqa: E731
        self.assertEqual(post(riscos={"CAPITAL": "alto"}).status_code, 400)
        self.assertEqual(post(tipo="hidrologico").status_code, 400)
        self.assertEqual(post().status_code, 201)
        self.assertEqual(post().status_code, 409)  # tela velha: já há o nº 1
        self.assertEqual(post(riscos={**riscos, "CAPITAL": "alto"}, esperado=1).status_code, 201)
        self.assertEqual(post(tipo="incendio").data["numero"], 1)
        self.assertEqual(list(BoletimRisco.objects.filter(tipo="meteorologico").values_list("numero", "ativo_chave")), [(2, "meteorologico"), (1, None)])
        self.assertEqual(self.client.get(URL).data["boletins"]["meteorologico"]["vigente"]["riscos"]["CAPITAL"], "alto")
        self.assertEqual(self.client.get(URL + "boletins/?tipo=meteorologico").data["total"], 2)

    def test_em_teste_nao_toca_no_que_esta_valendo(self):
        RiskAlert.objects.create(tipo="hidrologico", redec="SUL I", municipio="", risco="moderado")
        RiskAlert.objects.create(tipo="hidrologico", redec="SUL I", municipio="Resende", risco="alto")
        antes = list(RiskAlert.objects.order_by("id").values())
        pk = self.abrir(risco="muito_alto").data["id"]
        self.atualizar(pk, "muito_baixo", [], 0)
        self.client.post(URL + "boletins/", {"tipo": "meteorologico", "riscos": {r: "muito_alto" for r in ar.municipios_por_redec()}, "esperado": 0}, format="json")
        self.assertEqual(list(RiskAlert.objects.order_by("id").values()), antes)
        self.assertEqual(NivelMonitoramento.objects.count(), 0)
        d = self.client.get(URL).data
        self.assertEqual(d["modo"], "teste")
        self.assertEqual(d["avisos"]["hidrologico"]["oficial"]["municipios"], {"Resende": "alto"})

    def test_banco_ocupado_avisa_e_nao_grava_pela_metade(self):
        with mock.patch.object(ar.AvisoRiscoAtualizacao.objects, "create", side_effect=OperationalError("deadlock")):
            r = self.abrir()
        self.assertEqual((r.status_code, AvisoRisco.objects.count()), (503, 0))
        self.assertIn("nada foi gravado", r.data["erros"][0])
