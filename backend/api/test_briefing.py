import datetime as dt
from unittest import mock

from api.test_meteorologia import Base, local
from core import briefing, livro
from core.models import AvisoMauTempo, AvisoMeteorologico, Briefing, ItemPlantao, Previsao, PrevisaoDia, Reading, RiskAlert, Tendencia

TURNO = dt.date(2026, 12, 24)  # quinta-feira


def previsao(data, regiao, tmax=30, tmin=20, icone="ceuClaro", vento="Fraco/Moderado", direcao="SE-NE"):
    return Previsao.objects.create(data=data, regiao=regiao, temperatura_maxima=tmax, temperatura_minima=tmin, umidade_maxima=95, umidade_minima=40, icone=icone, vento_velocidade=vento, vento_direcao=direcao)


class BriefingTest(Base):
    URL = "/api/briefings/"
    CHAVE = {"data": "2026-12-24", "periodo": "noite"}

    def salvar(self, **extra):
        return self.client.post(self.URL, {**self.CHAVE, **extra}, format="json")

    def enviar(self, enviado=True, **extra):
        return self.client.post(f"{self.URL}envio/", {**self.CHAVE, "enviado": enviado, **extra}, format="json")

    def test_salva_e_marca_no_checklist_e_no_livro(self):
        self.assertEqual(self.enviar().status_code, 404)
        r = self.salvar(conteudo={"futuro_texto": "Céu claro ☀️🌧", "lixo": "x"})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["registro"]["conteudo"]["futuro_texto"], "Céu claro ☀️🌧")
        self.assertNotIn("lixo", r.data["registro"]["conteudo"])
        self.assertEqual(self.enviar().status_code, 400)  # sem número
        self.salvar(numero="717")
        with mock.patch("django.utils.timezone.now", return_value=local(2026, 12, 24, 18, 46)):
            r = self.enviar()
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["registro"]["conteudo"]["futuro_texto"], "Céu claro ☀️🌧")  # salvar só o número não apaga o texto
        item = ItemPlantao.objects.get(data=TURNO, codigo="briefing_noite")
        self.assertEqual((item.numero, item.feito_por), (717, "Técnico"))
        linha = livro.linhas_do_turno(TURNO)[0]
        self.assertEqual((linha["texto"], linha["hora"], linha["nota"]), ("Briefing das condições meteorológicas n°717/2026 enviado", "18:46", ""))

    def test_corrigir_numero_depois_de_enviado_e_desfazer(self):
        self.salvar(numero=71)
        self.enviar()
        self.assertEqual(self.salvar(numero="").status_code, 400)
        self.salvar(numero=717)
        self.assertEqual(ItemPlantao.objects.get().numero, 717)
        self.assertIsNone(self.enviar(False).data["registro"]["enviado_em"])
        self.assertFalse(ItemPlantao.objects.exists())

    def test_marca_feita_antes_no_checklist_mantem_a_hora(self):
        feito = local(2026, 12, 24, 18, 5)
        ItemPlantao.objects.create(data=TURNO, codigo="briefing_noite", feito_por="Outro", feito_em=feito)
        self.salvar(numero=717)
        self.enviar()
        item = ItemPlantao.objects.get()
        self.assertEqual((item.numero, item.feito_em, item.feito_por), (717, feito, "Outro"))
        self.assertEqual(Briefing.objects.get().enviado_em, feito)

    def test_numero_digitado_no_checklist_antes_de_salvar_o_briefing(self):
        feito = local(2026, 12, 24, 18, 5)
        ItemPlantao.objects.create(data=TURNO, codigo="briefing_noite", feito_por="Outro", feito_em=feito, numero=717)
        r = self.client.get(self.URL, self.CHAVE)
        self.assertEqual((r.data["registro"], r.data["no_checklist"]["numero"], r.data["no_checklist"]["por"]), (None, 717, "Outro"))
        r = self.salvar(conteudo={"atual_texto": "Sem chuva."})
        self.assertEqual((r.data["registro"]["numero"], r.data["registro"]["enviado_por"], r.data["no_checklist"]), (717, "Outro", None))
        self.assertEqual(ItemPlantao.objects.get().feito_em, feito)

    def test_checklist_atualiza_o_briefing(self):
        self.salvar(numero=717)
        url = "/api/plantao/checklist/"
        item = {"data": "2026-12-24", "codigo": "briefing_noite"}
        r = self.client.post(url, {**item, "feito": True}, format="json")
        self.assertEqual(r.data["feito"]["numero"], 717)  # número já digitado no briefing
        self.assertIsNotNone(Briefing.objects.get().enviado_em)
        self.client.post(url, {**item, "numero": "718"}, format="json")
        self.assertEqual(Briefing.objects.get().numero, 718)
        r = self.client.post(url, {**item, "instagram_hora": "18:42"}, format="json")
        self.assertEqual((r.data["feito"]["numero"], Briefing.objects.get().numero), (718, 718))  # só a hora do Instagram: o número fica
        self.salvar(numero=719)
        self.assertEqual(ItemPlantao.objects.get().instagram_hora, "18:42")
        self.client.post(url, {**item, "numero": ""}, format="json")
        self.assertIsNone(Briefing.objects.get().numero)
        self.client.post(url, {**item, "feito": False}, format="json")
        self.assertIsNone(Briefing.objects.get().enviado_em)

    def test_numeracao_mostra_o_ultimo_e_avisa_repetido(self):
        ItemPlantao.objects.create(data=dt.date(2026, 12, 23), codigo="briefing_dia", numero=716)  # digitado só no checklist
        ItemPlantao.objects.create(data=dt.date(2026, 12, 21), codigo="tendencia", numero=900)  # outra numeração
        r = self.client.get(self.URL, self.CHAVE)
        self.assertEqual(r.data["numeracao"], {"ultimo": 716, "repetido_em": None})
        r = self.salvar(numero=716)
        self.assertEqual(r.status_code, 200)  # avisa, não impede
        self.assertEqual(r.data["numeracao"]["repetido_em"], "2026-12-24")

    def test_briefing_da_manha_de_1o_de_janeiro_conta_no_ano_novo(self):
        Briefing.objects.create(data=dt.date(2026, 12, 31), periodo="noite", ano=2026, numero=731)
        r = self.client.post(self.URL, {"data": "2026-12-31", "periodo": "dia", "numero": 1}, format="json")
        self.assertEqual((r.data["ano"], r.data["numeracao"]["ultimo"]), (2027, None))
        self.assertEqual(briefing.numeracao("briefing_noite", dt.date(2026, 12, 30), 731), {"ultimo": 731, "repetido_em": "2026-12-31"})

    def test_validacoes(self):
        self.assertEqual(self.client.get(self.URL, {"data": "x", "periodo": "dia"}).status_code, 400)
        self.assertEqual(self.client.get(self.URL, {"data": "2026-12-24"}).status_code, 400)
        for n in ("0", "abc", "-1", "²", "123456"):
            self.assertEqual(self.salvar(numero=n).status_code, 400, n)
        self.assertFalse(Briefing.objects.exists())
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.URL, self.CHAVE).status_code, (401, 403))

    def test_sugestao_usa_os_dados_do_painel(self):
        T, U = Reading.ReadingType.TEMPERATURA_C, Reading.ReadingType.UMIDADE_PCT
        rio, pirai = self.estacao("inmet", "Rio", "Rio de Janeiro"), self.estacao("alerta_rio", "Piraí", "Piraí")
        amador = self.estacao("wunderground", "WU", "Mangaratiba")
        agora = local(2026, 12, 24, 18, 10)
        self.chuva(rio, agora - dt.timedelta(hours=4), 40.5, T)
        self.chuva(rio, agora - dt.timedelta(hours=20), 45, T)  # fora das últimas 12 h
        self.chuva(rio, agora - dt.timedelta(hours=3), 55, T)  # sensor com defeito
        self.chuva(pirai, agora - dt.timedelta(hours=4), 38, T)
        self.chuva(amador, agora - dt.timedelta(hours=4), 47, T)
        self.chuva(rio, agora - dt.timedelta(hours=4), 28, U)
        self.chuva(pirai, agora - dt.timedelta(hours=11), 98, U)
        for i, r in enumerate(Previsao.REGIOES):
            previsao(dt.date(2026, 12, 25), r, tmax=42 if r == "CAPITAL" else 35, tmin=18 if r.startswith("SERRANA") else 22)
        PrevisaoDia.objects.create(data=dt.date(2026, 12, 25), texto_geral="Céu claro a com poucas nuvens.")
        AvisoMeteorologico.objects.create(numero=13, ano=2026, estado="emitido", vigencia_inicio=local(2026, 12, 23), vigencia_fim=local(2026, 12, 27, 23, 59), texto="Calor **extremo**.")
        AvisoMeteorologico.objects.create(numero=12, ano=2026, estado="emitido", vigencia_inicio=local(2026, 12, 15), vigencia_fim=local(2026, 12, 18), texto="Vencido")
        AvisoMauTempo.objects.create(numero_externo="1/2026", area="DELTA", tipo="RESSACA", categoria="ressaca", descricao="Ressaca entre Paraty e Arraial do Cabo.", emitido_em=local(2026, 12, 24, 9), valido_ate=local(2026, 12, 25, 21))
        RiskAlert.objects.create(tipo="incendio", redec="SERRANA I", risco="alto")
        RiskAlert.objects.create(tipo="incendio", redec="CAPITAL", risco="moderado")
        RiskAlert.objects.create(tipo="hidrologico", redec="SUL I", municipio="Quatis", risco="alto")
        RiskAlert.objects.create(tipo="hidrologico", redec="SUL I", municipio="Barra Mansa", risco="alto")
        RiskAlert.objects.create(tipo="hidrologico", redec="SUL I", risco="alto")
        with mock.patch("core.informativo_apoio.chuva_atual_cacheada", return_value={}):
            noite = briefing.sugerir_briefing(TURNO, "noite", agora)
            dia = briefing.sugerir_briefing(TURNO, "dia", local(2026, 12, 25, 6))["conteudo"]
        c = noite["conteudo"]
        self.assertEqual(c["atual_temperatura"], "40,5°C Capital")
        self.assertEqual((c["atual_umidade_max"], c["atual_umidade_min"]), ("98%", "28%"))
        self.assertEqual(c["atual_texto"], "Não há registros significativos de chuva no estado.")
        self.assertEqual(c["futuro_temperatura"], "18°C Serrana I e Serrana II")
        self.assertEqual(c["futuro_ventos"], "SE-NE fracos a moderados")
        self.assertEqual(c["futuro_chuvas"], "Sem chuva significativa")
        self.assertEqual(c["futuro_texto"], "Céu claro a com poucas nuvens.")
        self.assertEqual(c["aviso"], "Aviso meteorológico n° 13/2026\nCalor extremo.\nInício: 23/12/2026 às 00h00. Fim: 27/12/2026 às 23h59.")
        self.assertIn("Ressaca entre Paraty", c["ressaca"])
        self.assertEqual(c["incendio"], "Risco ALTO: Serrana I\nRisco MODERADO: Capital")
        self.assertEqual(c["hidrologico"], "Risco ALTO: Barra Mansa e Quatis")
        self.assertEqual(c["deslizamento"], "")
        self.assertEqual(noite["faltas"], ["ventos do cenário atual"])
        self.assertEqual(dia["futuro_temperatura"], "42°C Capital")

    def test_sugestao_sem_dados_diz_o_que_falta(self):
        r = self.client.get(self.URL, {"data": "2026-01-10", "periodo": "dia"})
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.data["registro"])
        self.assertIn("previsão de 11/01 (ainda não cadastrada)", r.data["sugestao"]["faltas"])
        self.assertEqual(r.data["sugestao"]["conteudo"]["atual_texto"], "")  # chuva de agora não serve para outro dia

    def test_frase_da_chuva(self):
        f = briefing.frase_chuva_agora({"CAPITAL": {"rotulo": "Moderada"}, "SUL II": {"rotulo": "Fraca"}, "COSTA VERDE": {"rotulo": "Moderada"}})
        self.assertEqual(f, "No momento, há registros de chuva moderada nas regiões Costa Verde e Capital e chuva fraca na região Sul II.")


class TendenciaTest(Base):
    URL = "/api/tendencias/"

    def dias(self, n=4, **extra):
        return [{"data": (TURNO + dt.timedelta(days=i)).isoformat(), "texto": "Céu claro.", "tmax": 40, "tmin": 18, "icone": "ceuClaro", **extra} for i in range(1, n + 1)]

    def salvar(self, **extra):
        return self.client.post(self.URL, {"data": "2026-12-24", **extra}, format="json")

    def test_sugestao_pela_previsao_das_redecs(self):
        amanha = TURNO + dt.timedelta(days=1)
        previsao(amanha, "CAPITAL", 42, 24, "ceuParcialmenteNubladoChuva")
        previsao(amanha, "SERRANA I", 30, 17, "ceuClaro")
        r = self.client.get(self.URL, {"data": "2026-12-24"})
        dias = r.data["sugestao"]["dias"]
        self.assertEqual([d["data"] for d in dias], ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"])
        self.assertEqual((dias[0]["tmax"], dias[0]["tmin"], dias[0]["icone"]), (42, 17, "ceuParcialmenteNubladoChuva"))
        self.assertEqual((dias[1]["tmax"], dias[1]["icone"]), (None, ""))
        self.assertEqual(r.data["sugestao"]["sem_previsao"], ["2026-12-26", "2026-12-27", "2026-12-28"])

    def test_salva_e_envia(self):
        r = self.salvar(numero=103, resumo="Alta pressão.", dias=self.dias())
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(f"{self.URL}envio/", {"data": "2026-12-24"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(ItemPlantao.objects.get(codigo="tendencia").numero, 103)
        self.assertEqual(self.client.get(f"{self.URL}envio/").status_code, 405)

    def test_enviada_fora_de_segunda_e_quinta_entra_no_livro(self):
        self.client.post(self.URL, {"data": "2026-12-22", "numero": 102}, format="json")
        with mock.patch("django.utils.timezone.now", return_value=local(2026, 12, 22, 15, 58)):
            self.client.post(f"{self.URL}envio/", {"data": "2026-12-22"}, format="json")
        self.assertEqual([x["texto"] for x in livro.linhas_do_turno(dt.date(2026, 12, 22))], ["Tendência meteorológica n°102/2026 enviada"])

    def test_dias_invalidos(self):
        pulou = self.dias(2)
        pulou[1]["data"] = "2026-12-28"
        for ruim in ([], self.dias(6), pulou, self.dias(tmin=41), self.dias(tmax="x"), self.dias(tmax=90), "x"):
            self.assertEqual(self.salvar(dias=ruim).status_code, 400, ruim)
        self.assertFalse(Tendencia.objects.exists())
        self.assertEqual(self.salvar(dias=self.dias(3, tmax="", tmin=None, icone="x")).data["registro"]["dias"][0], {"data": "2026-12-25", "texto": "Céu claro.", "tmax": None, "tmin": None, "icone": ""})
