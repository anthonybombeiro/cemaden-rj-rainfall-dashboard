import datetime as dt
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from api.apoio_testes import criar_usuario
from core import plantao
from core.models import AvisoMeteorologico, ConfiguracaoPlantao, InformativoMeteorologico, ItemPlantao, PendenciaTecnica, Reading, RiskAlert, Source, Station, SuspensaoEstacao


def local(ano, mes, dia, h=0, m=0):
    return timezone.make_aware(dt.datetime(ano, mes, dia, h, m))


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = criar_usuario("tecnico", "tecnico", password="x", first_name="Técnico")
        self.client.force_authenticate(self.user)
        RiskAlert.objects.create(tipo="meteorologico", redec="SUL II", municipio="Piraí", risco="baixo")
        RiskAlert.objects.create(tipo="meteorologico", redec="COSTA VERDE", municipio="Mangaratiba", risco="baixo")
        RiskAlert.objects.create(tipo="meteorologico", redec="CAPITAL", municipio="Rio de Janeiro", risco="baixo")

    def estacao(self, slug, nome, municipio):
        fonte, _ = Source.objects.get_or_create(slug=slug, defaults={"name": slug})
        return Station.objects.create(source=fonte, external_id=nome, name=nome, municipality=municipio, station_type=Station.StationType.PLUVIOMETRICA, latitude=-22.5, longitude=-43.1)

    def chuva(self, est, quando, mm, tipo=Reading.ReadingType.CHUVA_MM):
        return Reading.objects.create(station=est, reading_type=tipo, value=mm, timestamp=quando)


class AcumuladosTest(Base):
    def test_um_por_municipio_base_6h_e_sem_wunderground(self):
        a = self.estacao("cemaden_mctic", "Piraí A", "Piraí")
        b = self.estacao("inmet", "Piraí B", "Piraí")
        c = self.estacao("plugfield", "Mangaratiba P", "Mangaratiba")
        w = self.estacao("wunderground", "WU Rio", "Rio de Janeiro")
        mg = self.estacao("ana", "Carangola", "Carangola")  # fora do RJ: sem REDEC
        ref = local(2026, 11, 3, 6)
        dentro = ref - dt.timedelta(hours=3)
        fora = ref - dt.timedelta(hours=24, minutes=1)  # antes da janela
        self.chuva(a, dentro, 60.0)
        self.chuva(a, ref, 7.8)  # leitura das 06 h fecha o período
        self.chuva(a, ref + dt.timedelta(minutes=10), 99.0)  # depois da janela
        self.chuva(b, dentro, 30.0)
        self.chuva(c, dentro, 31.4)
        self.chuva(c, fora, 50.0)
        self.chuva(w, dentro, 90.0)
        self.chuva(mg, dentro, 80.0)
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00", "n": 10})
        self.assertEqual(r.status_code, 200, r.data)
        itens = r.data["itens"]
        self.assertEqual([(i["municipio"], i["valor"]) for i in itens], [("Piraí", 67.8), ("Mangaratiba", 31.4)])
        self.assertEqual(itens[0]["regiao_nome"], "Sul II")
        self.assertEqual(itens[0]["fonte_rotulo"], "CEMADEN/MCTIC")
        self.assertEqual(itens[1]["fonte_rotulo"], "DC Mangaratiba")
        self.assertEqual(itens[0]["posicao"], 1)

    def test_tabela_recomendada_com_tres_estacoes_acima_de_40(self):
        ref = local(2026, 11, 3, 6)
        for i, mun in enumerate(["Piraí", "Mangaratiba", "Rio de Janeiro"]):
            self.chuva(self.estacao("inmet", f"E{i}", mun), ref - dt.timedelta(hours=2), 41 + i)
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-11-03T06:00"})
        self.assertEqual(r.data["estacoes_acima_limiar"], 3)
        self.assertTrue(r.data["tabela_recomendada"])

    def _acumulados(self):
        r = self.client.get("/api/meteorologia/acumulados/", {"ref": self.ref_txt})
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def _tirar(self, est):
        return self.client.post("/api/meteorologia/acumulados/retiradas/", {"ref": self.ref_txt, "station_id": est.id}, format="json")

    def test_tirar_da_publicacao_puxa_o_proximo_registra_quem_e_nao_suspende(self):
        agora = timezone.now().replace(second=0, microsecond=0)
        self.ref_txt = timezone.localtime(agora).strftime("%Y-%m-%dT%H:%M")
        dentro = agora - dt.timedelta(hours=5)
        for i in range(11):
            RiskAlert.objects.create(tipo="meteorologico", redec="NORTE", municipio=f"Município {i:02d}", risco="baixo")
            self.chuva(self.estacao("inmet", f"E{i:02d}", f"Município {i:02d}"), dentro, 50 - i)
        suspeita = self.estacao("inea", "Suspeita", "Piraí")
        vizinha = self.estacao("inmet", "Vizinha", "Piraí")
        self.chuva(suspeita, dentro, 190.0)
        self.chuva(vizinha, dentro, 45.5)
        d = self._acumulados()
        self.assertEqual((d["itens"][0]["station_id"], d["itens"][0]["valor"], len(d["itens"]), d["fora"]), (suspeita.id, 190.0, 10, []))
        login = get_user_model().objects.get().get_username()
        # sai a suspeita: entra a outra estação do mesmo município
        r = self._tirar(suspeita)
        self.assertEqual((r.status_code, r.data["valor"], r.data["municipio"]), (201, 190.0, "Piraí"), r.data)
        self.assertIn(login, r.data["tirado_por"])
        self.assertEqual(self._tirar(suspeita).status_code, 200)  # repetir não duplica o registro
        d2 = self._acumulados()
        self.assertEqual(len(d2["itens"]), 10)
        self.assertEqual([i["valor"] for i in d2["itens"] if i["municipio"] == "Piraí"], [45.5])
        self.assertEqual([(s["id"], s["estacao"], s["valor"]) for s in d2["fora"]], [(r.data["id"], "Suspeita", 190.0)])
        # sai também a vizinha: Piraí deixa a lista e entra o próximo município
        self._tirar(vizinha)
        d3 = self._acumulados()
        self.assertEqual([i["municipio"] for i in d3["itens"]], [f"Município {i:02d}" for i in range(10)])
        self.assertEqual([i["posicao"] for i in d3["itens"]], list(range(1, 11)))
        # não é suspensão: o resto do painel e as outras janelas continuam com o dado
        self.assertFalse(SuspensaoEstacao.objects.exists())
        self.assertIn("Suspeita", str(self.client.get("/api/meteorologia/limiares/").data))
        outra = timezone.localtime(agora - dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M")
        self.assertEqual(self.client.get("/api/meteorologia/acumulados/", {"ref": outra}).data["itens"][0]["estacao"], "Suspeita")
        # colocar de volta: o dado retorna e o registro fica, com quem tirou e quem devolveu
        outro = criar_usuario("meteorologista", "maria", password="x", first_name="Maria", last_name="Silva")
        self.client.force_authenticate(outro)
        self.assertEqual(self.client.post(f"/api/meteorologia/acumulados/retiradas/{r.data['id']}/devolver/").status_code, 200)
        self.assertEqual(self._acumulados()["itens"][0]["estacao"], "Suspeita")
        reg = {x["estacao"]: x for x in self.client.get("/api/meteorologia/acumulados/retiradas/").data["retiradas"]}
        self.assertIn(login, reg["Suspeita"]["tirado_por"])
        self.assertEqual((reg["Suspeita"]["devolvido_por"], reg["Vizinha"]["devolvido_por"]), ("Maria Silva (maria)", ""))
        # estação apagada do cadastro: o registro continua
        suspeita.delete()
        self.assertEqual(len(self.client.get("/api/meteorologia/acumulados/retiradas/").data["retiradas"]), 2)

    def test_tirar_da_publicacao_recusa_pedido_invalido(self):
        url = "/api/meteorologia/acumulados/retiradas/"
        for corpo in ({}, {"station_id": 1}, {"ref": "ontem", "station_id": 1}, {"ref": "2026-12-24T06:00", "station_id": "x"}):
            self.assertEqual(self.client.post(url, corpo, format="json").status_code, 400, corpo)
        self.assertEqual(self.client.post(url, {"ref": "2026-12-24T06:00", "station_id": 999999}, format="json").status_code, 404)
        self.assertEqual(self.client.post(url + "999/devolver/").status_code, 404)

    def test_ref_invalida(self):
        self.assertEqual(self.client.get("/api/meteorologia/acumulados/", {"ref": "ontem"}).status_code, 400)

    def test_exige_login(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/meteorologia/acumulados/").status_code, 403)


class CalendarioTest(Base):
    def test_dias_acima_de_10_mm_no_dia_civil_local(self):
        a = self.estacao("inmet", "Piraí A", "Piraí")
        b = self.estacao("inmet", "Mang", "Mangaratiba")
        # 02/11: 12 mm em Piraí (soma de 2 leituras no mesmo dia local); 03/11 às 00:30 local (= 03:30 UTC) cai em 03/11
        self.chuva(a, local(2026, 11, 2, 10), 7.0)
        self.chuva(a, local(2026, 11, 2, 22), 5.0)
        self.chuva(b, local(2026, 11, 2, 23, 50), 9.0)  # só 9 mm no dia 02
        self.chuva(b, local(2026, 11, 3, 0, 30), 11.0)  # 11 mm no dia 03
        self.chuva(a, local(2026, 11, 1, 12), 3.0)  # abaixo do limiar
        r = self.client.get("/api/resumo/chuva-calendario/", {"mes": "2026-11"})
        self.assertEqual(r.status_code, 200, r.data)
        dias = {d["data"]: d for d in r.data["dias"]}
        self.assertEqual(sorted(dias), ["2026-11-02", "2026-11-03"])
        self.assertEqual(dias["2026-11-02"]["max_mm"], 12.0)
        self.assertEqual(dias["2026-11-02"]["por_regiao"], {"SUL II": {"max_mm": 12.0, "n_estacoes": 1}})
        self.assertEqual(dias["2026-11-03"]["estacoes"][0]["municipio"], "Mangaratiba")

    def test_mes_invalido(self):
        self.assertEqual(self.client.get("/api/resumo/chuva-calendario/", {"mes": "2026-13"}).status_code, 400)


class LimiaresTest(Base):
    def test_alertas(self):
        agora = timezone.now()
        a = self.estacao("inmet", "A", "Piraí")
        b = self.estacao("inmet", "B", "Mangaratiba")
        c = self.estacao("inmet", "C", "Rio de Janeiro")
        self.chuva(a, agora - dt.timedelta(minutes=20), 26.0)  # > 25 mm em 1 h
        self.chuva(b, agora - dt.timedelta(minutes=30), 25.0)  # igual a 25: não passa
        self.chuva(b, agora - dt.timedelta(hours=5), 20.0)
        self.chuva(c, agora - dt.timedelta(hours=8), 41.0)
        self.chuva(a, agora - dt.timedelta(hours=9), 15.0)  # A: 41 em 24 h
        self.chuva(c, agora - dt.timedelta(minutes=50), 1.0)  # C: 42 em 24 h; B: 45 em 24 h
        self.chuva(self.estacao("inmet", "U", "Piraí"), agora - dt.timedelta(minutes=10), 28.0, Reading.ReadingType.UMIDADE_PCT)
        self.chuva(self.estacao("inmet", "V", "Piraí"), agora - dt.timedelta(minutes=10), 45.0, Reading.ReadingType.UMIDADE_PCT)
        r = self.client.get("/api/meteorologia/limiares/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["chuva_1h"]["ativo"])
        self.assertEqual([e["estacao"] for e in r.data["chuva_1h"]["estacoes"]], ["A"])
        self.assertTrue(r.data["acumulado_24h"]["ativo"])
        self.assertEqual(r.data["acumulado_24h"]["n"], 3)
        self.assertTrue(r.data["umidade"]["ativo"])
        self.assertEqual([e["estacao"] for e in r.data["umidade"]["estacoes"]], ["U"])

    def test_sem_alerta(self):
        self.chuva(self.estacao("inmet", "A", "Piraí"), timezone.now() - dt.timedelta(minutes=5), 2.0)
        r = self.client.get("/api/meteorologia/limiares/")
        self.assertFalse(r.data["chuva_1h"]["ativo"])
        self.assertFalse(r.data["acumulado_24h"]["ativo"])
        self.assertFalse(r.data["umidade"]["ativo"])


class AvisoTest(Base):
    def novo(self, **extra):
        r = self.client.post("/api/avisos-meteorologicos/", {"texto": "Chuva **forte** no estado.", "icones": ["chuva"], **extra}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_resumo_da_arte(self):
        a = self.novo(icones=["calor"])
        self.assertEqual((a["resumo"], a["icones"]), ({}, ["calor"]))
        url = f"/api/avisos-meteorologicos/{a['id']}/"
        resumo = {
            "titulo": "Calor extremo", "linha": "Pode chegar a 40 °C.", "fazer": [{"icone": "agua", "texto": "Beba água"}],
            "esperar": [{"icone": "calor", "titulo": "Temperatura", "texto": "**" + "x" * 170 + "**"}],
        }
        r = self.client.patch(url, {"resumo": resumo}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["resumo"], resumo)
        # acima do limite é recusado, nunca cortado
        for ruim in ({"titulo": "x" * 41}, {"esperar": [{"texto": "x" * 171}]}, {"esperar": [{}] * 5}, {"fazer": [{}] * 4}, {"fazer": ["x"]}, "x"):
            self.assertEqual(self.client.patch(url, {"resumo": ruim}, format="json").status_code, 400, ruim)
        # depois de emitido, o resumo da arte ainda muda; o texto oficial não
        self.client.post(url + "emitir/")
        r = self.client.patch(url, {"texto": "outro", "resumo": {**resumo, "titulo": "Calor"}}, format="json")
        self.assertEqual((r.data["resumo"]["titulo"], r.data["texto"]), ("Calor", "Chuva **forte** no estado."))

    def test_numeracao_por_ano_e_fluxo(self):
        a = self.novo()
        b = self.novo()
        self.assertEqual((a["numero"], b["numero"]), (1, 2))
        self.assertEqual(a["estado"], "rascunho")
        r = self.client.post(f"/api/avisos-meteorologicos/{a['id']}/emitir/")
        self.assertEqual(r.data["estado"], "emitido")
        self.assertEqual(r.data["emitido_por"], "Técnico")
        # emitido: só os dados do Idap mudam
        r = self.client.patch(f"/api/avisos-meteorologicos/{a['id']}/", {"texto": "outro", "idap_enviado": True, "idap_municipios": ["Piraí"]}, format="json")
        self.assertEqual(r.data["texto"], "Chuva **forte** no estado.")
        self.assertTrue(r.data["idap_enviado"])
        self.assertEqual(r.data["idap_municipios"], ["Piraí"])
        r = self.client.get("/api/avisos-meteorologicos/", {"vigentes": 1})
        self.assertEqual([x["id"] for x in r.data["avisos"]], [a["id"]])

    def test_validacoes(self):
        a = self.novo()
        url = f"/api/avisos-meteorologicos/{a['id']}/"
        self.assertEqual(self.client.patch(url, {"sms_texto": "x" * 147}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"tv_texto": "x" * 63}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"regioes": ["MARTE"]}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"sistemas": ["ufo"]}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"icones": ["neve"]}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"vigencia_fim": "2020-01-01T00:00"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"sms_texto": "x" * 146, "tv_texto": "y" * 62}, format="json").status_code, 200)

    def test_emitir_exige_texto_e_cancelar_exige_motivo(self):
        r = self.client.post("/api/avisos-meteorologicos/", {}, format="json")
        aid = r.data["id"]
        self.assertEqual(self.client.post(f"/api/avisos-meteorologicos/{aid}/emitir/").status_code, 400)
        self.assertEqual(self.client.post(f"/api/avisos-meteorologicos/{aid}/cancelar/", {}, format="json").status_code, 400)
        r = self.client.post(f"/api/avisos-meteorologicos/{aid}/cancelar/", {"motivo": "duplicado"}, format="json")
        self.assertEqual(r.data["estado"], "cancelado")
        self.assertEqual(self.client.patch(f"/api/avisos-meteorologicos/{aid}/", {"texto": "x"}, format="json").status_code, 409)
        # o número do cancelado não é reaproveitado
        self.assertEqual(self.novo()["numero"], 2)


class PlantaoTest(Base):
    def test_itens_do_turno_em_ordem_e_cruzando_a_meia_noite(self):
        itens = plantao.itens_do_turno(dt.date(2026, 11, 3))  # terça: sem tendência; dia 3: sem simulado
        codigos = [i["codigo"] for i in itens]
        self.assertEqual(codigos[0], "troca_inicio")
        self.assertEqual(codigos[-1], "passagem")
        self.assertNotIn("tendencia", codigos)
        self.assertNotIn("simulado", codigos)
        self.assertLess(codigos.index("briefing_noite_salvar"), codigos.index("verif_obs"))
        verif = next(i for i in itens if i["codigo"] == "verif_obs")
        self.assertEqual(timezone.localtime(verif["prazo"]).date(), dt.date(2026, 11, 4))
        self.assertEqual(timezone.localtime(next(i for i in itens if i["codigo"] == "passagem")["prazo"]).date(), dt.date(2026, 11, 4))

    def test_tendencia_na_segunda_e_simulado_no_dia_10(self):
        self.assertIn("tendencia", [i["codigo"] for i in plantao.itens_do_turno(dt.date(2026, 11, 2))])  # segunda
        self.assertIn("tendencia", [i["codigo"] for i in plantao.itens_do_turno(dt.date(2026, 11, 5))])  # quinta
        self.assertIn("simulado", [i["codigo"] for i in plantao.itens_do_turno(dt.date(2026, 11, 10))])

    def test_turno_antes_das_7h_ainda_e_o_de_ontem(self):
        self.assertEqual(plantao.turno_de(local(2026, 11, 3, 6, 59)), dt.date(2026, 11, 2))
        self.assertEqual(plantao.turno_de(local(2026, 11, 3, 7, 0)), dt.date(2026, 11, 3))

    def test_marcar_desmarcar_e_compartilhar(self):
        r = self.client.post("/api/plantao/checklist/", {"data": "2026-11-03", "codigo": "sraas", "feito": True, "observacao": "ok"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["feito"]["por"], "Técnico")
        outro = criar_usuario("tecnico", "outro", password="x", first_name="Outro")
        self.client.force_authenticate(outro)
        g = self.client.get("/api/plantao/checklist/", {"data": "2026-11-03"})
        item = next(i for i in g.data["itens"] if i["codigo"] == "sraas")
        self.assertEqual(item["feito"]["por"], "Técnico")
        self.assertEqual(self.client.post("/api/plantao/checklist/", {"data": "2026-11-03", "codigo": "sraas", "feito": False}, format="json").data["feito"], None)
        self.assertFalse(ItemPlantao.objects.exists())

    def test_item_inexistente(self):
        r = self.client.post("/api/plantao/checklist/", {"data": "2026-11-03", "codigo": "tendencia"}, format="json")  # terça: não tem
        self.assertEqual(r.status_code, 400)

    def test_pendencias_do_turno_anterior(self):
        hoje = plantao.turno_de()
        ontem = hoje - dt.timedelta(days=1)
        ItemPlantao.objects.create(data=ontem, codigo="troca_inicio")
        g = self.client.get("/api/plantao/checklist/")
        cods = [p["codigo"] for p in g.data["pendencias_anteriores"]]
        self.assertNotIn("troca_inicio", cods)
        self.assertNotIn("passagem", cods)
        self.assertNotIn("acumulados_criar", cods)  # condicional não é pendência
        self.assertIn("sraas", cods)


class LivroTest(Base):
    def test_salva_e_recupera_com_destinatarios_da_configuracao(self):
        ConfiguracaoPlantao.obter().__class__.objects.filter(pk=1).update(destinatarios_lo="a@exemplo.org\n\nb@exemplo.org\n")
        g = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertEqual(g.status_code, 200, g.data)
        self.assertIsNone(g.data["registro"])
        self.assertEqual(g.data["destinatarios"], ["a@exemplo.org", "b@exemplo.org"])
        corpo = {"data": "2026-11-03", "operador": "Fulano", "tecnico_encerra": "A", "hora_encerra": "07:00", "texto": "texto final", "ocorrencias": [{"tipo": "radar", "texto": "Radar fora das 15h às 19h"}, {"tipo": "x", "texto": "  "}]}
        r = self.client.post("/api/plantao/livro/", corpo, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["criado"])
        self.assertEqual(len(r.data["registro"]["ocorrencias"]), 1)
        r = self.client.post("/api/plantao/livro/", {**corpo, "texto": "editado"}, format="json")
        self.assertFalse(r.data["criado"])
        g = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertEqual(g.data["registro"]["texto"], "editado")

    def test_preenche_informativos_do_turno(self):
        inf = InformativoMeteorologico.objects.create(numero=7, ano=2026, estado="enviado", emitido_em=local(2026, 11, 3, 13, 5), enviado_em=local(2026, 11, 3, 13, 5))
        inf.regioes.create(regiao="SUL II", chuva_atual="moderada")
        inf.regioes.create(regiao="CAPITAL")
        InformativoMeteorologico.objects.create(numero=8, ano=2026, estado="enviado", emitido_em=local(2026, 11, 2, 12), enviado_em=local(2026, 11, 2, 12))  # turno anterior
        g = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertEqual([(i["numero"], i["regioes"]) for i in g.data["automatico"]["informativos"]], [(7, ["SUL II"])])


class LivroEnvioTest(Base):
    """Envio do L.O. por e-mail (nos testes o Django guarda as mensagens em memória: nada sai de verdade)."""

    URL = "/api/plantao/livro/enviar/"
    CORPO = {"data": "2026-11-03", "assunto": "Ocorrências Gerais – 03/11/26 07/00h", "texto": "Data: 03/11/26\nOcorrências:\n- nada"}

    def setUp(self):
        super().setUp()
        from django.core import mail

        self.mail = mail
        ConfiguracaoPlantao.obter().__class__.objects.filter(pk=1).update(destinatarios_lo="a@exemplo.org\n\nb@exemplo.org\n")

    def test_envia_aos_destinatarios_e_marca_o_turno(self):
        r = self.client.post(self.URL, self.CORPO, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["enviado_para"], ["a@exemplo.org", "b@exemplo.org"])
        self.assertEqual(len(self.mail.outbox), 1)
        self.assertEqual(self.mail.outbox[0].to, ["a@exemplo.org", "b@exemplo.org"])
        self.assertEqual(self.mail.outbox[0].subject, self.CORPO["assunto"])
        g = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertIsNotNone(g.data["registro"]["enviado_em"])
        self.assertEqual(g.data["registro"]["enviado_para"], ["a@exemplo.org", "b@exemplo.org"])

    def test_nao_envia_duas_vezes_sem_reenviar(self):
        self.client.post(self.URL, self.CORPO, format="json")
        r = self.client.post(self.URL, self.CORPO, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(len(self.mail.outbox), 1)
        r = self.client.post(self.URL, {**self.CORPO, "reenviar": True}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(self.mail.outbox), 2)

    def test_teste_vai_so_para_a_conta_remetente_e_nao_marca_enviado(self):
        from django.conf import settings

        r = self.client.post(self.URL, {**self.CORPO, "teste": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.mail.outbox[0].to, [settings.EMAIL_HOST_USER])
        self.assertTrue(self.mail.outbox[0].subject.startswith("[TESTE] "))
        g = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertIsNone(g.data["registro"])

    def test_teste_usa_o_email_de_teste_da_configuracao(self):
        ConfiguracaoPlantao.obter().__class__.objects.filter(pk=1).update(destinatario_teste="teste@exemplo.org")
        r = self.client.post(self.URL, {**self.CORPO, "teste": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.mail.outbox[0].to, ["teste@exemplo.org"])
        self.assertEqual(r.data["enviado_para"], ["teste@exemplo.org"])

    def test_teste_para_outro_endereco_so_administrador(self):
        r = self.client.post(self.URL, {**self.CORPO, "teste": True, "para": "alguem@exemplo.org"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(len(self.mail.outbox), 0)
        self.user.is_superuser = True
        self.user.save()
        r = self.client.post(self.URL, {**self.CORPO, "teste": True, "para": "alguem@exemplo.org"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.mail.outbox[0].to, ["alguem@exemplo.org"])
        self.assertEqual(self.client.post(self.URL, {**self.CORPO, "teste": True, "para": "isso-nao-e-email"}, format="json").status_code, 400)

    def test_validacoes(self):
        self.assertEqual(self.client.post(self.URL, {**self.CORPO, "texto": "  "}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.URL, {**self.CORPO, "data": "x"}, format="json").status_code, 400)
        ConfiguracaoPlantao.obter().__class__.objects.filter(pk=1).update(destinatarios_lo="")
        r = self.client.post(self.URL, self.CORPO, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(len(self.mail.outbox), 0)
        self.client.logout()
        self.client.force_authenticate(None)
        self.assertIn(self.client.post(self.URL, self.CORPO, format="json").status_code, (401, 403))


class ImportacaoAvisosTest(Base):
    """O módulo de avisos entrou sem o histórico: o nº 1 foi reservado e cancelado, o nº 2 virou rascunho. A importação devolve os números reais."""

    def setUp(self):
        super().setUp()
        from core.models import AvisoMeteorologico

        self.AM = AvisoMeteorologico
        self.cancelado = AvisoMeteorologico.objects.create(numero=1, ano=2026, estado="cancelado", vigencia_inicio=local(2026, 11, 4, 16), vigencia_fim=local(2026, 11, 5, 16), motivo_cancelamento="gerado errado")
        self.rascunho = AvisoMeteorologico.objects.create(numero=2, ano=2026, vigencia_inicio=local(2026, 11, 7, 9), vigencia_fim=local(2026, 11, 8, 9), texto="meu texto")

    def test_importa_numeros_reais_e_renumera_o_rascunho(self):
        from core.importacao_avisos import importar

        r = importar()
        self.assertEqual(r["criados"], [1, 2, 3, 4, 5, 6, 7, 8])
        self.assertEqual(r["lacunas"], [])
        self.rascunho.refresh_from_db()
        self.cancelado.refresh_from_db()
        self.assertEqual((self.rascunho.numero, self.rascunho.estado, self.rascunho.texto), (9, "rascunho", "meu texto"))  # conteúdo preservado, número = max + 1
        self.assertEqual((self.cancelado.numero, self.cancelado.estado), (0, "cancelado"))  # nunca apagado
        self.assertEqual(self.AM.objects.filter(ano=2026, estado="emitido").count(), 8)
        self.assertEqual(self.AM.objects.get(ano=2026, numero=1).estado, "emitido")

    def test_repetir_nao_duplica(self):
        from core.importacao_avisos import importar

        importar()
        r = importar()
        self.assertEqual(r["criados"], [])
        self.assertEqual(r["ja_existiam"], [1, 2, 3, 4, 5, 6, 7, 8])
        self.assertEqual(self.AM.objects.filter(ano=2026).count(), 10)

    def test_corrige_sistemas_de_aviso_ja_importado(self):
        from core.importacao_avisos import importar

        importar()
        self.AM.objects.filter(ano=2026, numero=1).update(sistemas=["frente_fria", "transporte_umidade"])
        r = importar()
        self.assertEqual(r["atualizados"], [1])
        self.assertEqual(self.AM.objects.get(ano=2026, numero=1).sistemas, ["frente_fria", "canal_umidade"])

    def test_dry_run_nao_grava(self):
        from core.importacao_avisos import importar

        r = importar(dry_run=True)
        self.assertEqual(r["criados"], [1, 2, 3, 4, 5, 6, 7, 8])
        self.assertEqual(self.AM.objects.filter(ano=2026).count(), 2)
        self.rascunho.refresh_from_db()
        self.assertEqual(self.rascunho.numero, 2)

    def test_nao_sobrescreve_aviso_emitido_diferente(self):
        from core.importacao_avisos import importar

        self.rascunho.estado, self.rascunho.emitido_em = "emitido", timezone.now()
        self.rascunho.save()
        r = importar()
        self.assertTrue(any("nº 2/2026" in e for e in r["erros"]))
        self.rascunho.refresh_from_db()
        self.assertEqual((self.rascunho.numero, self.rascunho.texto), (2, "meu texto"))

    def test_proximo_aviso_depois_da_importacao(self):
        from core.importacao_avisos import importar

        importar()
        # A numeração recomeça a cada ano: a data fica presa em 2026, o ano dos avisos importados.
        with mock.patch("django.utils.timezone.now", return_value=local(2026, 11, 10, 12)):
            resp = self.client.post("/api/avisos-meteorologicos/", {}, format="json")
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.json()["numero"], 10)  # 9 é o rascunho de hoje


class ImportacaoHistoricoAvisosTest(Base):
    def test_importa_2024_e_2025_com_lacunas_e_e_repetivel(self):
        from core.importacao_avisos_historico import importar_historico
        from core.models import AvisoMeteorologico

        a = importar_historico(2024)
        self.assertEqual(len(a["criados"]), 20)
        self.assertEqual(a["lacunas"], [15, 16])
        b = importar_historico(2025)
        self.assertEqual(len(b["criados"]), 16)
        self.assertEqual(b["lacunas"], [1, 6, 17])
        self.assertEqual(importar_historico(2025)["criados"], [])  # repetir não duplica
        a3 = AvisoMeteorologico.objects.get(ano=2024, numero=3)
        self.assertIn("COSTA VERDE", a3.regioes)
        a19 = AvisoMeteorologico.objects.get(ano=2025, numero=19)
        self.assertEqual(a19.vigencia_fim.year, 2026)
        self.assertTrue(all(x.vigencia_fim > x.vigencia_inicio for x in AvisoMeteorologico.objects.all()))

    def test_dry_run_nao_grava(self):
        from core.importacao_avisos_historico import importar_historico
        from core.models import AvisoMeteorologico

        importar_historico(2024, dry_run=True)
        self.assertEqual(AvisoMeteorologico.objects.count(), 0)


class PublicoAvisosTest(Base):
    def test_publico_so_mostra_emitido_vigente_sem_login(self):
        from core.models import AvisoMeteorologico

        agora = timezone.now()
        base = dict(ano=agora.year, vigencia_inicio=agora - dt.timedelta(hours=1), vigencia_fim=agora + dt.timedelta(hours=5), texto="Texto **forte**", sistemas=["frente_fria"], icones=["chuva"])
        AvisoMeteorologico.objects.create(numero=1, estado="emitido", emitido_em=agora, **base)
        AvisoMeteorologico.objects.create(numero=2, estado="rascunho", **base)
        AvisoMeteorologico.objects.create(numero=3, estado="cancelado", **base)
        AvisoMeteorologico.objects.create(numero=4, estado="emitido", emitido_em=agora, **{**base, "vigencia_inicio": agora - dt.timedelta(days=3), "vigencia_fim": agora - dt.timedelta(days=2)})
        self.client.logout()
        r = self.client.get("/api/publico/avisos/")
        self.assertEqual(r.status_code, 200)
        av = r.json()["avisos"]
        self.assertEqual([a["numero"] for a in av], [1])
        self.assertEqual(av[0]["sistemas"], ["Frente fria"])
        self.assertNotIn("historico", av[0])
        self.assertNotIn("idap_protocolo", av[0])


class LivroLinhasTest(Base):
    """Linhas automáticas do L.O. no formato dos e-mails reais (core/livro.py)."""

    DATA = dt.date(2026, 11, 3)

    def linhas(self):
        r = self.client.get("/api/plantao/livro/", {"data": self.DATA.isoformat()})
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["linhas"]

    def informativo(self, numero, quando, **regioes):
        i = InformativoMeteorologico.objects.create(numero=numero, ano=2026, estado="enviado", emitido_em=quando, enviado_em=quando)
        for regiao, chuva in regioes.items():
            i.regioes.create(regiao=regiao.replace("_", " "), chuva_prevista=chuva)
        return i

    def marca(self, codigo, quando):
        ItemPlantao.objects.create(data=self.DATA, codigo=codigo, feito_por="Técnico", feito_em=quando)

    def test_ordem_de_hora_blocos_e_limites_do_turno(self):
        self.marca("resumo_plantao", local(2026, 11, 4, 6, 59))
        self.marca("maxmin_obs", local(2026, 11, 4, 0, 20))
        self.marca("previsao_enviar", local(2026, 11, 3, 15, 30))
        self.marca("verif_obs", local(2026, 11, 3, 23, 0))  # não é linha dos e-mails
        self.informativo(206, local(2026, 11, 3, 18, 59), SUL_II="moderada", SERRANA_I="moderada")
        self.informativo(207, local(2026, 11, 3, 19, 0), SUL_II="moderada")
        self.informativo(208, local(2026, 11, 4, 7, 0), SUL_II="moderada")  # turno seguinte
        self.assertEqual(
            [(x["bloco"], x["hora"], x["mostra_hora"], x["texto"]) for x in self.linhas()],
            [
                ("dia", "15:30", True, "Previsão para o dia seguinte enviada"),
                ("dia", "18:59", True, "Informativo meteorológico n°206/2026 sobre chuva moderada nas regiões Sul II e Serrana I, enviado"),
                ("noite", "19:00", True, "Informativo meteorológico n°207/2026 sobre chuva moderada na região Sul II, enviado"),
                ("noite", "00:20", False, "Coletados os dados de temperatura (Tmax/Tmin)"),
                ("noite", "06:59", True, "Resumo das condições observadas enviado"),
            ],
        )

    def test_intensidades_diferentes_dizem_que_e_a_maxima(self):
        self.informativo(206, local(2026, 11, 3, 13), SUL_II="fraca", SERRANA_I="moderada_forte")
        self.assertIn("sobre chuva (intensidade máxima: moderada a forte) nas regiões Sul II e Serrana I", self.linhas()[0]["texto"])

    def test_marca_fora_do_turno_pede_a_hora(self):
        self.marca("resumo_plantao", local(2026, 11, 4, 7, 5))
        x = self.linhas()[0]
        self.assertEqual((x["bloco"], x["hora"]), ("noite", ""))
        self.assertIn("confira", x["nota"])

    def test_sms_marcado_por_regiao_entra_uma_vez(self):
        i = self.informativo(206, local(2026, 11, 3, 13), SUL_II="forte", SERRANA_I="forte", NORTE="forte")
        i.regioes.filter(regiao="SUL II").update(sms_enviado=True, sms_enviado_em=local(2026, 11, 3, 13, 10))
        i.regioes.filter(regiao="SERRANA I").update(sms_enviado=True, sms_enviado_em=local(2026, 11, 3, 13, 11))
        sms = [x for x in self.linhas() if x["chave"].startswith("sms:")]
        self.assertEqual([(x["hora"], x["texto"]) for x in sms], [("13:10", "Idap (SMS) do informativo n°206/2026 para as regiões Sul II e Serrana I, enviado")])
        # o mesmo SMS também registrado em "Validar envio pela Idap": fica só a linha da validação
        for n, canal in enumerate(("SMS", "TV por assinatura", "DCA")):
            i.envios.create(tipo="idap", canal=canal, regioes=["SUL II", "SERRANA I"], enviado_em=local(2026, 11, 3, 13, 12) + dt.timedelta(seconds=n), validado_em=timezone.now())
        idap = [x for x in self.linhas() if not x["chave"].startswith("informativo:")]
        self.assertEqual([x["texto"] for x in idap], ["Idap (SMS+TV) e Cell Broadcast do informativo n°206/2026 para as regiões Sul II e Serrana I, enviado"])
        self.assertEqual(idap[0]["nota"], "")

    def test_sms_do_aviso_conta_no_turno_do_envio(self):
        base = {"ano": 2026, "vigencia_inicio": local(2026, 11, 2, 9), "vigencia_fim": local(2026, 11, 5, 9), "estado": "emitido"}
        AvisoMeteorologico.objects.create(numero=13, emitido_em=local(2026, 11, 2, 9), idap_enviado=True, idap_enviado_em=local(2026, 11, 3, 8), idap_municipios=["Piraí"], **base)
        AvisoMeteorologico.objects.create(numero=14, emitido_em=local(2026, 11, 3, 9), **base)
        self.assertEqual([x["texto"] for x in self.linhas()], ["Idap (SMS+TV) do aviso n°13/2026 para o município Piraí, enviado", "Aviso meteorológico n°14/2026 para todo o estado, enviado"])

    def test_salvar_guarda_so_correcoes_e_linhas_novas_continuam_entrando(self):
        self.marca("previsao_enviar", local(2026, 11, 3, 16, 5))
        corpo = {
            "data": "2026-11-03", "formato": 2, "operador": "A", "operador_noite": "B", "observacao": " Internet instável ", "texto": "t",
            "ajustes": {"item:previsao_enviar": {"hora": "15:30", "lixo": 1}, "x": {"hora": "25:00"}, "y": "z"},
            "ocorrencias": [{"tipo": "outra", "texto": "Radar fora", "hora": "20:10", "bloco": "noite"}, {"tipo": "outra", "texto": "Outra", "hora": "9h", "bloco": "tarde"}],
        }
        r = self.client.post("/api/plantao/livro/", corpo, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        reg = r.data["registro"]
        self.assertEqual((reg["formato"], reg["operador_noite"], reg["observacao"]), (2, "B", "Internet instável"))
        self.assertEqual(reg["ajustes"], {"item:previsao_enviar": {"hora": "15:30"}})
        self.assertEqual([(o["hora"], o["bloco"]) for o in reg["ocorrencias"]], [("20:10", "noite"), ("", "")])
        self.informativo(207, local(2026, 11, 4, 2), SUL_II="moderada")
        self.assertEqual([x["chave"].split(":")[0] for x in self.linhas()], ["item", "informativo"])

    def test_numero_digitado_no_checklist_entra_na_linha(self):
        quando = local(2026, 11, 3, 18, 2)
        url, corpo = "/api/plantao/checklist/", {"data": "2026-11-03", "codigo": "briefing_noite"}
        self.assertEqual(self.client.post(url, {**corpo, "numero": "615"}, format="json").status_code, 409)  # ainda não marcado
        self.marca("briefing_noite", quando)
        self.assertIn("Sem número", self.linhas()[0]["nota"])
        for ruim in ("abc", "0", "-1", "1234567"):
            self.assertEqual(self.client.post(url, {**corpo, "numero": ruim}, format="json").status_code, 400, ruim)
        r = self.client.post(url, {**corpo, "numero": "615"}, format="json")
        self.assertEqual((r.status_code, r.data["feito"]["numero"], r.data["feito"]["por"]), (200, 615, "Técnico"))
        x = self.linhas()[0]
        self.assertEqual((x["texto"], x["hora"], x["nota"]), ("Briefing das condições meteorológicas n°615/2026 enviado", "18:02", ""))
        self.client.post(url, {**corpo, "numero": ""}, format="json")
        self.assertEqual(self.linhas()[0]["texto"], "Briefing das condições meteorológicas enviado")
        self.marca("panorama", quando)
        self.assertEqual(self.client.post(url, {**corpo, "codigo": "panorama", "numero": "1"}, format="json").status_code, 400)

    def test_hora_do_instagram_opcional(self):
        self.marca("briefing_noite", local(2026, 11, 3, 18, 2))
        url, corpo = "/api/plantao/checklist/", {"data": "2026-11-03", "codigo": "briefing_noite"}
        self.client.post(url, {**corpo, "numero": "615"}, format="json")
        self.assertEqual(self.client.post(url, {**corpo, "instagram_hora": "25:00"}, format="json").status_code, 400)
        r = self.client.post(url, {**corpo, "instagram_hora": "17:42"}, format="json")
        self.assertEqual((r.data["feito"]["numero"], r.data["feito"]["instagram_hora"]), (615, "17:42"))  # um campo não apaga o outro
        self.assertEqual(self.linhas()[0]["texto"], "Briefing das condições meteorológicas n°615/2026 postado no Instagram às 17h42 e enviado")
        ItemPlantao.objects.create(data=dt.date(2026, 11, 5), codigo="tendencia", numero=88, instagram_hora="16:01", feito_em=local(2026, 11, 5, 16, 8))
        r = self.client.get("/api/plantao/livro/", {"data": "2026-11-05"})
        self.assertEqual(r.data["linhas"][0]["texto"], "Tendência meteorológica n°88/2026 postada no Instagram às 16h01 e enviada")

    def test_pendencias_antes_do_envio(self):
        def pend():
            return [(p["chave"], p["tipo"], p["texto"]) for p in self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data["pendencias"]]

        self.assertEqual([p[0] for p in pend()], ["item:previsao_enviar", "item:maxmin_obs", "item:resumo_plantao"])
        for codigo in ("previsao_enviar", "maxmin_obs", "resumo_plantao", "briefing_noite"):
            self.marca(codigo, local(2026, 11, 3, 18))
        self.assertEqual(pend(), [("item:briefing_noite", "numero", "Briefing noturno no Instagram: sem número.")])
        ItemPlantao.objects.filter(codigo="briefing_noite").update(numero=573)
        ItemPlantao.objects.create(data=dt.date(2026, 11, 2), codigo="tendencia", numero=573)  # outra sequência
        ItemPlantao.objects.create(data=dt.date(2025, 11, 2), codigo="briefing_noite", numero=573)  # outro ano
        self.assertEqual(pend(), [])
        ItemPlantao.objects.create(data=dt.date(2026, 11, 1), codigo="briefing_dia", numero=573)
        self.assertEqual(pend()[0][2], "Briefing noturno no Instagram: o n°573 já foi usado no plantão de 01/11 (Briefing diário no Instagram).")

    def test_briefing_da_manha_de_ano_novo_usa_o_ano_do_envio(self):
        ItemPlantao.objects.create(data=dt.date(2026, 12, 31), codigo="briefing_dia", numero=1, feito_em=local(2027, 1, 1, 6, 30))
        r = self.client.get("/api/plantao/livro/", {"data": "2026-12-31"})
        self.assertEqual(r.data["linhas"][0]["texto"], "Briefing das condições meteorológicas n°1/2027 enviado")

    def test_envio_avulso_guarda_os_dados_validos(self):
        envio = {"canal": "Idap (SMS)", "assunto": " chuvas intensas ", "regioes": ["SUL II", "MARTE"], "municipios": ["Magé", "Atlântida"], "lixo": 1}
        corpo = {"data": "2026-11-03", "formato": 2, "ocorrencias": [
            {"tipo": "envio", "texto": "Idap (SMS) sobre x, enviado", "hora": "11:44", "envio": envio},
            {"tipo": "envio", "texto": "y", "envio": {"canal": "Pombo"}}, {"tipo": "outra", "texto": "z", "envio": "w"},
        ]}
        o = self.client.post("/api/plantao/livro/", corpo, format="json").data["registro"]["ocorrencias"]
        self.assertEqual(o[0]["envio"], {"canal": "Idap (SMS)", "assunto": "chuvas intensas", "regioes": ["SUL II"], "municipios": ["Magé"]})
        self.assertEqual(["envio" in x for x in o], [True, False, False])
        self.assertEqual(self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data["autonomos"], ["Angra dos Reis", "Petrópolis", "Rio de Janeiro"])

    def test_pendencia_tecnica_passa_de_turno_ate_ser_resolvida(self):
        def no_turno(dia):
            r = self.client.get("/api/plantao/livro/", {"data": f"2026-11-{dia:02d}"})
            return [(p["categoria_rotulo"], bool(p["resolvida"])) for p in r.data["pendencias_tecnicas"]]

        url, corpo = "/api/plantao/pendencias/", {"data": "2026-11-03", "categoria": "internet", "descricao": " Instável  à noite ", "desde": "2026-11-01"}
        for ruim in ({"categoria": "x"}, {"descricao": " "}, {"desde": "2026-11-04"}, {"data": "2999-01-01"}, {"data": "ontem"}):
            self.assertEqual(self.client.post(url, {**corpo, **ruim}, format="json").status_code, 400, ruim)
        r = self.client.post(url, corpo, format="json")
        self.assertEqual((r.status_code, r.data["descricao"], r.data["desde"], r.data["criada_por"]), (201, "Instável à noite", "2026-11-01", "Técnico"))
        self.assertEqual([no_turno(d) for d in (2, 3, 6)], [[], [("Internet", False)], [("Internet", False)]])  # não muda livro anterior ao registro
        pk = r.data["id"]
        self.assertEqual(self.client.post(f"{url}{pk}/reabrir/").status_code, 409)
        self.assertEqual(self.client.post(f"{url}{pk}/resolver/", {"solucao": "Roteador trocado"}, format="json").data["resolvida"]["solucao"], "Roteador trocado")
        self.assertEqual(self.client.post(f"{url}{pk}/resolver/").status_code, 409)
        PendenciaTecnica.objects.filter(pk=pk).update(resolvida_em=local(2026, 11, 5, 6, 59))  # ainda no turno de 04/11
        self.assertEqual([no_turno(d) for d in (3, 4, 5)], [[("Internet", False)], [("Internet", True)], []])
        self.assertEqual(self.client.post(f"{url}{pk}/reabrir/").status_code, 200)
        self.assertEqual(no_turno(5), [("Internet", False)])
        self.assertEqual([h["acao"] for h in PendenciaTecnica.objects.get(pk=pk).historico], ["abriu", "resolveu: Roteador trocado", "reabriu"])
        self.assertEqual(len(self.client.get(url).data["pendencias"]), 1)
        self.client.force_authenticate(criar_usuario("avancado", "consulta", password="x"))
        self.assertEqual(self.client.post(url, corpo, format="json").status_code, 403)

    def test_nome_de_quem_preenche_e_lista_de_tecnicos(self):
        criar_usuario("tecnico", "ana", password="x", first_name="Ana Souza")
        criar_usuario("tecnico", "saiu", password="x", first_name="Saiu", is_active=False)
        criar_usuario("tecnico", "semnome", password="x")
        geologo = criar_usuario("geologo", "geo", password="x", first_name="Geo")
        r = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data
        self.assertEqual((r["usuario_atual"], r["tecnicos"]), ("Técnico", ["Ana Souza", "Técnico"]))
        self.client.force_authenticate(geologo)
        self.assertEqual(self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data["usuario_atual"], "")

    def test_email_com_logotipo_e_assinatura(self):
        c = ConfiguracaoPlantao.obter()
        c.destinatarios_lo, c.assinatura_lo = "a@exemplo.org", "<nome do tecnico>\r\nRua X, s/n\r\n\r\n(21) 0000"
        c.save()
        corpo = {"data": "2026-11-03", "assunto": "x", "reenviar": True}
        nome = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data["usuario_atual"]
        self.assertTrue(nome)
        texto = "Data: 03/11/2026\n- Vento > 60 km/h & chuva.\n\nAna Souza\nRua X, s/n\n\n(21) 0000"
        self.assertEqual(self.client.post("/api/plantao/livro/enviar/", {**corpo, "texto": texto}, format="json").status_code, 200)
        m = mail.outbox[-1]
        html = m.alternatives[0][0]
        self.assertEqual(m.body, texto.replace("Ana Souza", nome))  # a tela era de outra pessoa: vale quem está logado e envia
        self.assertEqual(self.client.get("/api/plantao/livro/", {"data": "2026-11-03"}).data["registro"]["texto_enviado"], m.body)
        self.assertIn("<li>Vento &gt; 60 km/h &amp; chuva.</li>", html)
        self.assertLess(html.index("cid:assinatura-cemadenrj"), html.index(nome))
        bruto = m.message()
        self.assertEqual(bruto.get_content_type(), "multipart/related")
        self.assertIn("<assinatura-cemadenrj>", [p["Content-ID"] for p in bruto.walk()])
        # texto sem a assinatura do Admin (livro antigo): vai inteiro, sem logotipo
        self.client.post("/api/plantao/livro/enviar/", {**corpo, "texto": "texto antigo"}, format="json")
        self.assertNotIn("cid:", mail.outbox[-1].alternatives[0][0])
        self.assertEqual(mail.outbox[-1].attachments, [])
        self.client.force_login(get_user_model().objects.create_superuser("adm", password="x"))
        self.assertContains(self.client.get(f"/admin/core/configuracaoplantao/{c.pk}/change/"), "&lt;nome do técnico&gt;")

    def test_assinatura_e_texto_enviado(self):
        c = ConfiguracaoPlantao.obter()
        c.destinatarios_lo, c.assinatura_lo = "a@exemplo.org", "CEMADEN-RJ\nTel.\n"
        c.save()
        self.client.post("/api/plantao/livro/enviar/", {"data": "2026-11-03", "assunto": "x", "texto": "enviado"}, format="json")
        r = self.client.get("/api/plantao/livro/", {"data": "2026-11-03"})
        self.assertEqual(r.data["assinatura"], "CEMADEN-RJ\nTel.")
        self.assertEqual(r.data["registro"]["texto_enviado"], "enviado")
