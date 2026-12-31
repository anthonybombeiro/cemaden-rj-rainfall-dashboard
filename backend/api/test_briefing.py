import datetime as dt
import re
from unittest import mock

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core import briefing, livro, panorama
from core.models import AvisoMauTempo, AvisoMeteorologico, Briefing, ItemPlantao, PanoramaMeteorologico, Previsao, PrevisaoDia, Reading, RiskAlert, Tendencia

TURNO = dt.date(2026, 12, 24)  # quinta-feira


def previsao(data, regiao, tmax=30, tmin=20, icone="ceuClaro", vento="Fraco/Moderado", direcao="SE-NE"):
    return Previsao.objects.create(data=data, regiao=regiao, temperatura_maxima=tmax, temperatura_minima=tmin, umidade_maxima=95, umidade_minima=40, icone=icone, vento_velocidade=vento, vento_direcao=direcao)


class BriefingTest(Base):
    URL = "/api/briefings/"
    CHAVE = {"data": "2026-12-24", "periodo": "noite"}

    def salvar(self, **extra):
        area = extra.pop("area", "")
        return self.client.post(f"{self.URL}{area}/" if area else self.URL, {**self.CHAVE, **extra}, format="json")

    def enviar(self, enviado=True, **extra):
        return self.client.post(f"{self.URL}envio/", {**self.CHAVE, "enviado": enviado, **extra}, format="json")

    def test_salva_e_marca_no_checklist_e_no_livro(self):
        self.assertEqual(self.enviar().status_code, 404)
        r = self.salvar(area="met", conteudo={"aviso": "Calor ☀️🌧", "lixo": "x"})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["registro"]["partes"]["met"]["conteudo"]["aviso"], "Calor ☀️🌧")
        self.assertNotIn("lixo", r.data["registro"]["partes"]["met"]["conteudo"])
        self.assertEqual(self.enviar().status_code, 400)  # sem número
        self.salvar(numero="717")
        with mock.patch("django.utils.timezone.now", return_value=local(2026, 12, 24, 18, 46)):
            r = self.enviar()
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["registro"]["partes"]["met"]["conteudo"]["aviso"], "Calor ☀️🌧")  # salvar só o número não apaga o texto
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
        r = self.salvar(area="geo", conteudo={"geo_previsao": "Sem mudança."})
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
        self.assertEqual((r.data["numeracao"]["ultimo"], r.data["numeracao"]["repetido_em"]), (716, None))
        r = self.salvar(numero=716)
        self.assertEqual(r.status_code, 200)  # avisa, não impede
        self.assertEqual(r.data["numeracao"]["repetido_em"], "2026-12-24")

    def proximo(self, data, periodo):
        r = self.client.get(self.URL, {"data": data, "periodo": periodo}).data["numeracao"]["proximo"]
        return r["numero"], [(x["data"], x["periodo"]) for x in r["sem_registro"]]

    def test_numero_continua_a_sequencia(self):
        Briefing.objects.create(data=dt.date(2026, 12, 23), periodo="noite", ano=2026, numero=715)
        ItemPlantao.objects.create(data=dt.date(2026, 12, 23), codigo="briefing_dia", numero=716)  # sai em 24/12, às 06 h
        self.assertEqual(self.proximo("2026-12-24", "noite"), (717, []))
        self.assertEqual(self.client.get(self.URL, self.CHAVE).data["numeracao"]["proximo"]["anterior"], {"numero": 716, "data": "2026-12-24", "periodo": "dia"})
        # o das 18 h de 24/12 ainda não está no painel: conta com ele e avisa
        self.assertEqual(self.proximo("2026-12-24", "dia"), (718, [("2026-12-24", "noite")]))
        self.assertEqual(self.proximo("2026-12-23", "noite"), (None, []))  # o seguinte ao anterior já foi usado depois
        self.assertEqual(self.proximo("2027-06-01", "noite"), (None, []))  # longe demais para supor

    def test_numero_recomeca_no_ano_novo(self):
        Briefing.objects.create(data=dt.date(2026, 12, 31), periodo="noite", ano=2026, numero=731)
        self.assertEqual(self.proximo("2026-12-31", "dia"), (1, []))
        self.assertEqual(self.proximo("2027-01-01", "noite"), (2, [("2027-01-01", "dia")]))

    def test_checklist_recebe_o_numero_sozinho(self):
        ItemPlantao.objects.create(data=dt.date(2026, 12, 23), codigo="briefing_dia", numero=716)
        url = "/api/plantao/checklist/"
        r = self.client.post(url, {"data": "2026-12-24", "codigo": "briefing_noite", "feito": True}, format="json")
        self.assertEqual(r.data["feito"]["numero"], 717)
        r = self.client.post(url, {"data": "2026-12-25", "codigo": "briefing_noite", "feito": True}, format="json")
        self.assertIsNone(r.data["feito"]["numero"])  # falta o das 06 h de 25/12: a pessoa confere

    def test_briefing_da_manha_de_1o_de_janeiro_conta_no_ano_novo(self):
        Briefing.objects.create(data=dt.date(2026, 12, 31), periodo="noite", ano=2026, numero=731)
        r = self.client.post(self.URL, {"data": "2026-12-31", "periodo": "dia", "numero": 1}, format="json")
        self.assertEqual((r.data["ano"], r.data["numeracao"]["ultimo"]), (2027, None))
        self.assertEqual(briefing.numeracao("briefing_noite", dt.date(2026, 12, 30), 731)["repetido_em"], "2026-12-31")

    def test_validacoes(self):
        self.assertEqual(self.client.get(self.URL, {"data": "x", "periodo": "dia"}).status_code, 400)
        self.assertEqual(self.client.get(self.URL, {"data": "2026-12-24"}).status_code, 400)
        for n in ("0", "abc", "-1", "²", "123456"):
            self.assertEqual(self.salvar(numero=n).status_code, 400, n)
        self.assertFalse(Briefing.objects.exists())
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.URL, self.CHAVE).status_code, (401, 403))

    def test_cada_area_valida_a_sua_parte(self):
        self.salvar(area="hidro", conteudo={"hidro_previsao": "Rio Muriaé pode subir.", "geo_previsao": "não é minha"}, mapas={"hidrologico": {"Quatis": "alto", "X": "lixo"}, "incendio": {"Quatis": "alto"}})
        r = self.salvar(area="geo", conteudo={"geo_previsao": "Solo úmido na Serrana."})
        p = r.data["registro"]["partes"]
        self.assertEqual(p["hidro"]["conteudo"]["hidro_previsao"], "Rio Muriaé pode subir.")
        self.assertNotIn("geo_previsao", p["hidro"]["conteudo"])
        self.assertEqual(p["hidro"]["mapas"], {"hidrologico": {"Quatis": "alto"}})
        self.assertEqual((p["geo"]["por"], p["geo"]["conteudo"]["geo_previsao"]), ("Técnico", "Solo úmido na Serrana."))
        self.assertNotIn("met", p)
        self.assertEqual(self.salvar(area="outra").status_code, 404)

    def test_especialista_so_grava_a_sua_parte(self):
        self.client.force_authenticate(criar_usuario("hidrologo", "hidro", first_name="Hidrólogo"))
        r = self.salvar(area="hidro", conteudo={"hidro_previsao": "Estável."})
        self.assertEqual((r.status_code, r.data["registro"]["partes"]["hidro"]["por"]), (200, "Hidrólogo"))
        for area in ("met", "geo", ""):
            self.assertEqual(self.salvar(area=area, numero=1).status_code, 403, area)
        self.assertEqual(self.enviar().status_code, 403)
        # o meteorologista envia, mas não escreve pela geologia
        self.client.force_authenticate(criar_usuario("meteorologista", "met", first_name="Meteorologista"))
        self.salvar(numero=717)
        r = self.enviar(partes={"met": {"conteudo": {"aviso": "Da tela"}}, "geo": {"conteudo": {"geo_previsao": "Não é minha"}}})
        partes = r.data["registro"]["partes"]
        self.assertEqual((partes["met"]["conteudo"]["aviso"], partes["geo"]["conteudo"]["geo_previsao"]), ("Da tela", ""))

    def test_enviado_fica_guardado_como_saiu_e_desfazer_volta_ao_vivo(self):
        inicio, fim = briefing.janela(TURNO, "noite")
        texto = {"atual_texto": "Sem chuva.", "futuro_texto": "Céu claro."}
        PanoramaMeteorologico.objects.create(inicio=inicio, fim=fim, conteudo=texto, validado_por="Meteorologista")
        self.salvar(numero=717)
        self.salvar(area="geo", conteudo={"geo_previsao": "Estável."}, numero=9)  # a parte não mexe no número
        r = self.enviar(partes={"met": {"conteudo": {"aviso": "Como estava na tela"}}})
        p = r.data["registro"]["partes"]
        self.assertEqual((p["met"]["conteudo"]["aviso"], p["met"]["por"], p["geo"]["por"]), ("Como estava na tela", "", "Técnico"))
        self.assertIn("hidro", p)
        PanoramaMeteorologico.objects.update(conteudo={**texto, "futuro_texto": "Mudou."})
        r = self.client.get(self.URL, self.CHAVE)
        self.assertEqual((r.data["panorama"]["conteudo"]["futuro_texto"], r.data["panorama"]["validado"]["por"]), ("Céu claro.", "Meteorologista"))
        r = self.enviar(False)
        self.assertEqual((r.data["panorama"]["conteudo"]["futuro_texto"], list(r.data["registro"]["partes"])), ("Mudou.", ["geo"]))

    def test_marcar_pelo_checklist_tambem_guarda(self):
        self.salvar(numero=717)
        item = {"data": "2026-12-24", "codigo": "briefing_noite"}
        self.client.post("/api/plantao/checklist/", {**item, "feito": True}, format="json")
        b = Briefing.objects.get()
        self.assertEqual(sorted(b.partes), ["geo", "hidro", "met"])
        self.assertIsNotNone(b.panorama)
        self.client.post("/api/plantao/checklist/", {**item, "feito": False}, format="json")
        b.refresh_from_db()
        self.assertEqual((b.partes, b.panorama), ({}, None))

    def ressaca(self, texto, emitido, ate, n="1/2026"):
        AvisoMauTempo.objects.create(numero_externo=n, area="DELTA", tipo="RESSACA", categoria="ressaca", descricao=texto, emitido_em=emitido, valido_ate=ate)

    def test_ressaca_entra_em_todos_os_briefings_da_vigencia(self):
        # começa às 21 h de 24/12 (00Z de 25/12) e vai até a meia-noite de 26 para 27/12
        self.ressaca("RESSACA ENTRE PARATY/RJ E ARRAIAL DO CABO/RJ A PARTIR DE 250000Z. ONDAS DE SE 2.5 METROS. VÁLIDO ATÉ 270300Z.", local(2026, 12, 24, 5), local(2026, 12, 27, 0))
        tem = lambda d, p: bool(briefing.sugerir_briefing(dt.date(2026, 12, d), p)["met"]["conteudo"]["ressaca"])  # noqa: E731
        self.assertEqual(
            [tem(23, "dia"), tem(24, "noite"), tem(24, "dia"), tem(25, "noite"), tem(25, "dia"), tem(26, "noite"), tem(26, "dia")],
            [False, True, True, True, True, True, False],  # manhã de 24 (antes de começar) … noite de 26 (último) … manhã de 27
        )
        texto = briefing.sugerir_briefing(TURNO, "noite")["met"]["conteudo"]["ressaca"]
        self.assertIn("válido de 24/12/2026 às 21h00 até 27/12/2026 às 00h00", texto)
        self.assertIn("A PARTIR DE 24/12 às 21h00", texto)

    def test_ressaca_que_comeca_a_tarde_ja_sai_de_manha(self):
        self.ressaca("RESSACA A PARTIR DE 241900Z.", local(2026, 12, 23, 9), local(2026, 12, 25, 21))  # 16 h de 24/12
        self.assertTrue(briefing.sugerir_briefing(dt.date(2026, 12, 23), "dia")["met"]["conteudo"]["ressaca"])
        self.assertFalse(briefing.sugerir_briefing(dt.date(2026, 12, 23), "noite")["met"]["conteudo"]["ressaca"])

    def test_avisos_que_valem_no_periodo(self):
        for n, a, b in ((13, local(2026, 12, 23), local(2026, 12, 27, 23, 59)), (12, local(2026, 12, 15), local(2026, 12, 18))):
            AvisoMeteorologico.objects.create(numero=n, ano=2026, estado="emitido", vigencia_inicio=a, vigencia_fim=b, texto="Calor **extremo**.")
        self.assertEqual(
            briefing.sugerir_briefing(TURNO, "noite")["met"]["conteudo"]["aviso"],
            "Aviso meteorológico n° 13/2026\nCalor extremo.\nInício: 23/12/2026 às 00h00. Fim: 27/12/2026 às 23h59.",
        )

    def test_riscos_de_moderado_para_cima_com_mapa_e_texto(self):
        R = lambda tipo, redec, risco, municipio="": RiskAlert.objects.create(tipo=tipo, redec=redec, risco=risco, municipio=municipio)  # noqa: E731
        R("incendio", "SERRANA I", "alto"), R("incendio", "CAPITAL", "moderado"), R("incendio", "NORTE", "baixo")
        R("meteorologico", "CAPITAL", "baixo"), R("meteorologico", "NORTE", "muito_alto")
        R("hidrologico", "SUL I", "alto"), R("hidrologico", "SUL I", "alto", "Quatis"), R("hidrologico", "SUL I", "alto", "Barra Mansa"), R("hidrologico", "NOROESTE", "moderado")
        R("geologico", "SERRANA I", "alto"), R("geologico", "SERRANA I", "alto", "Petrópolis"), R("geologico", "SERRANA I", "moderado", "Teresópolis"), R("geologico", "CAPITAL", "baixo", "Rio de Janeiro")
        r = briefing.riscos_do_painel()
        self.assertEqual(r["incendio"]["texto"], "Risco ALTO: região Serrana I.\nRisco MODERADO: região Capital.")
        self.assertEqual((r["incendio"]["mapa"]["Rio de Janeiro"], r["incendio"]["mapa"]["Petrópolis"]), ("moderado", "alto"))
        self.assertEqual(r["severidade"]["texto"], "Severidade MUITO ALTA: região Norte.")
        self.assertEqual(r["hidrologico"]["texto"], "Risco ALTO: Barra Mansa e Quatis.\nRisco MODERADO: região Noroeste.")
        self.assertEqual((r["hidrologico"]["mapa"]["Quatis"], r["hidrologico"]["mapa"]["Itaperuna"]), ("alto", "moderado"))
        self.assertNotIn("Resende", r["hidrologico"]["mapa"])  # Sul I, mas a fonte não lista o município
        self.assertEqual(r["deslizamento"]["texto"], "Risco ALTO: Petrópolis.\nRisco MODERADO: Teresópolis.")

    def test_todos_os_municipios_cabem_no_texto(self):
        """Há dias com mais de 50 municípios no mesmo nível: todos são citados, em ordem alfabética, e nada se perde ao gravar."""
        from core.niveis_monitoramento import municipios_redec

        todos = municipios_redec()
        for m, i in todos.items():
            RiskAlert.objects.create(tipo="geologico", redec=i["regiao"], municipio=m, risco="moderado")
            RiskAlert.objects.create(tipo="hidrologico", redec=i["regiao"], municipio=m, risco="muito_alto")
        for campo, area in (("deslizamento", "geo"), ("hidrologico", "hidro")):
            r = briefing.riscos_do_painel()[campo]
            nomes = re.split(r", | e ", r["texto"].split(": ")[1].rstrip("."))
            self.assertEqual((len(todos), set(nomes)), (92, set(todos)))
            self.assertLess(nomes.index("Paraíba do Sul"), nomes.index("Paraty"))
            limpa = briefing.limpar_parte(area, {"conteudo": {campo: r["texto"]}, "mapas": {campo: r["mapa"]}})
            self.assertEqual((limpa["conteudo"][campo], len(limpa["mapas"][campo])), (r["texto"], 92))

    def test_rio_em_transbordo(self):
        e = {"name": "Itaperuna", "rio": "Rio Muriaé", "classe": "transbordo", "atual_m": 4.52, "transbordo_m": 4.2, "tendencia": "subindo"}
        informes = {"informes": [{"municipio": "Itaperuna", "uf": "RJ", "estacoes": [e, {**e, "classe": "alerta"}]}]}
        with mock.patch("core.nowcasting_hidrologia.gerar", return_value=informes):
            c = briefing.sugerir_briefing(TURNO, "noite", local(2026, 12, 24, 18))["hidro"]["conteudo"]
        self.assertEqual(c["transbordo"], "Rio Muriaé em Itaperuna: 4,52 m, cota de transbordo 4,20 m, subindo.")


class PanoramaTest(Base):
    URL = "/api/panoramas/"
    NOITE = {"inicio": "2026-12-24T18:00:00-03:00", "fim": "2026-12-25T06:00:00-03:00"}
    TEXTOS = {"atual_texto": "Sem chuva.", "futuro_texto": "Céu claro."}

    def test_sugestao_usa_os_dados_do_painel(self):
        T, U, C = Reading.ReadingType.TEMPERATURA_C, Reading.ReadingType.UMIDADE_PCT, Reading.ReadingType.CHUVA_MM
        rio, pirai = self.estacao("inmet", "Rio", "Rio de Janeiro"), self.estacao("alerta_rio", "Piraí", "Piraí")
        amador = self.estacao("wunderground", "WU", "Mangaratiba")
        for est, h, v, t in (
            (rio, 14, 40.5, T), (rio, 15, 55, T), (pirai, 14, 38, T), (amador, 14, 47, T), (rio, 14, 28, U), (pirai, 7, 98, U),  # 55 °C: sensor com defeito
            (rio, 16, 12, C), (rio, 17, 3.4, C), (pirai, 16, 4, C), (pirai, 9, 30, C), (amador, 16, 90, C),
        ):
            self.chuva(est, local(2026, 12, 24, h, 30), v, t)
        self.chuva(pirai, local(2026, 12, 25, 5, 50), 0)
        self.chuva(rio, local(2026, 12, 23, 22), 45, T)  # fora das últimas 12 h
        for r in Previsao.REGIOES:
            previsao(dt.date(2026, 12, 25), r, tmax=42 if r == "CAPITAL" else 35, tmin=18 if r.startswith("SERRANA") else 22)
        PrevisaoDia.objects.create(data=dt.date(2026, 12, 25), texto_geral="Céu claro a com poucas nuvens.")
        with mock.patch("core.informativo_apoio.chuva_atual_cacheada", return_value={}):
            noite = panorama.sugerir(local(2026, 12, 24, 18), local(2026, 12, 25, 6), local(2026, 12, 24, 18, 10))
            manha = panorama.sugerir(local(2026, 12, 25, 6), local(2026, 12, 25, 18), local(2026, 12, 25, 6))["conteudo"]
        c = noite["conteudo"]
        self.assertEqual(c["atual_temperatura"], "40,5°C Capital")
        self.assertEqual((c["atual_umidade_max"], c["atual_umidade_min"]), ("98%", "28%"))
        self.assertEqual(c["atual_texto"], "Nas últimas 3 horas, os maiores acumulados foram de 15,4 mm em Rio de Janeiro e 4 mm em Piraí. No momento, não há registros significativos de chuva no estado.")
        self.assertEqual(c["futuro_temperatura"], "18°C Serrana I e Serrana II")
        self.assertEqual((c["futuro_ventos"], c["futuro_chuvas"], c["futuro_texto"]), ("SE-NE fracos a moderados", "Sem chuva significativa", "Céu claro a com poucas nuvens."))
        self.assertEqual(noite["faltas"], ["ventos do cenário atual"])
        # a origem diz a estação, para reconhecer a que está fora do padrão
        self.assertTrue(noite["origem"]["atual_temperatura"].startswith("Rio (Rio de Janeiro), "))
        self.assertTrue(noite["origem"]["atual_umidade_max"].startswith("Piraí (Piraí), "))
        self.assertEqual(noite["origem"]["atual_texto"], "Rio (Rio de Janeiro): 15,4 mm; Piraí (Piraí): 4 mm")
        self.assertEqual((noite["origem"]["futuro_ventos"], noite["origem"]["futuro_texto"]), ("Previsão de 25/12, por região", "Texto geral da previsão de 25/12"))
        self.assertNotIn("atual_ventos", noite["origem"])
        self.assertEqual(manha["futuro_temperatura"], "42°C Capital")
        self.assertTrue(manha["atual_texto"].startswith("Durante a madrugada, não houve registro significativo de chuva."))

    def test_valida_e_o_briefing_do_horario_copia(self):
        r = self.client.post(self.URL, {**self.NOITE, "conteudo": {"atual_texto": "Só um"}}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post(self.URL, {**self.NOITE, "conteudo": self.TEXTOS}, format="json")
        self.assertEqual((r.status_code, r.data["registro"]["por"]), (200, "Técnico"))
        self.client.post(self.URL, {**self.NOITE, "conteudo": {**self.TEXTOS, "futuro_texto": "Corrigido."}}, format="json")
        self.assertEqual(PanoramaMeteorologico.objects.count(), 1)
        r = self.client.get("/api/briefings/", {"data": "2026-12-24", "periodo": "noite"})
        self.assertEqual((r.data["panorama"]["conteudo"]["futuro_texto"], r.data["panorama"]["validado"]["por"]), ("Corrigido.", "Técnico"))

    def test_sem_validacao_o_briefing_nao_usa_a_sugestao(self):
        for r in Previsao.REGIOES:
            previsao(dt.date(2026, 12, 25), r)
        self.assertTrue(self.client.get(self.URL, self.NOITE).data["sugestao"]["conteudo"]["futuro_temperatura"])
        p = self.client.get("/api/briefings/", {"data": "2026-12-24", "periodo": "noite"}).data["panorama"]
        self.assertIsNone(p["validado"])
        self.assertEqual(set(p["conteudo"].values()), {""})

    def test_outro_horario(self):
        r = self.client.post(self.URL, {"inicio": "2026-12-24T13:00:00-03:00", "fim": "2026-12-24T18:00:00-03:00", "conteudo": self.TEXTOS}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        for ruim in ({"inicio": "x", "fim": "y"}, {"inicio": self.NOITE["fim"], "fim": self.NOITE["inicio"]}, {"inicio": self.NOITE["inicio"], "fim": "2026-12-26T18:00:00-03:00"}):
            self.assertEqual(self.client.get(self.URL, ruim).status_code, 400)

    def test_sem_dados_diz_o_que_falta(self):
        r = self.client.get(self.URL, {"inicio": "2026-01-11T06:00:00-03:00", "fim": "2026-01-11T18:00:00-03:00"})
        self.assertIsNone(r.data["registro"])
        self.assertIn("previsão de 11/01 (ainda não cadastrada)", r.data["sugestao"]["faltas"])

    def test_imagem_e_chamada_da_capa(self):
        raios, claro = "ceuParcialmenteNubladoChuvaRaios", "ceuClaro"
        self.assertEqual(panorama.icone_dominante([claro, raios, "", "lixo"]), raios)  # empate: a mais severa
        self.assertEqual(panorama.icone_dominante([claro, claro, raios]), claro)
        self.assertEqual(panorama.icone_dominante([]), "")
        self.assertEqual(set(panorama.CHAMADAS), set(Previsao.Icone.values))
        self.assertEqual(panorama.sugerir_chamada(raios, False, 40), "Muito calor, chuva e raios")
        self.assertEqual(panorama.sugerir_chamada(raios, True), "Noite com chuva e raios")
        self.assertTrue(all(len(x) <= 60 for par in panorama.CHAMADAS.values() for x in par))
        for r in Previsao.REGIOES:
            previsao(dt.date(2026, 12, 24), r, icone=raios)
        self.chuva(self.estacao("inmet", "Rio", "Rio de Janeiro"), local(2026, 12, 24, 18), 0)
        for chuva, icone, texto in (({}, "ceuParcialmenteNublado", "Sem chuva significativa"), ({"CAPITAL": {"rotulo": "Forte", "max_1h_mm": 30.0, "estacao": "Tijuca", "municipio": "Rio de Janeiro"}}, "ceuParcialmenteNubladoChuva", "Chuva forte na região Capital")):
            with mock.patch("core.informativo_apoio.chuva_atual_cacheada", return_value=chuva):
                s = panorama.sugerir(local(2026, 12, 24, 18), local(2026, 12, 25, 6), local(2026, 12, 24, 18, 10))
            c = s["conteudo"]
            self.assertEqual((s["chuva"], s["origem"]["atual_chuvas"]), (chuva, "Tijuca (Rio de Janeiro): 30 mm em 1 h" if chuva else "Nenhuma das 1 estações com leitura agora marca chuva"))
            self.assertEqual((c["atual_icone"], c["atual_chuvas"]), (icone, texto))
        self.assertEqual(panorama.limpar_conteudo({"futuro_icone": "outra", "atual_icone": claro})["futuro_icone"], "")

    def test_sem_leitura_nao_diz_que_nao_choveu(self):
        for r in Previsao.REGIOES:
            previsao(dt.date(2026, 12, 24), r)
        noite = local(2026, 12, 24, 18), local(2026, 12, 25, 6), local(2026, 12, 24, 18, 10)
        s = panorama.sugerir(*noite)
        self.assertEqual({s["conteudo"][x] for x in ("atual_texto", "atual_chuvas", "atual_icone")}, {""})
        self.assertIsNone(s["chuva"])
        self.assertIn("chuva registrada antes do panorama", s["faltas"])
        self.assertIn("chuva de agora", s["faltas"])
        self.chuva(self.estacao("inmet", "Rio", "Rio de Janeiro"), local(2026, 12, 24, 15, 30), 0)  # mediu à tarde e parou
        s = panorama.sugerir(*noite)
        self.assertEqual((s["conteudo"]["atual_texto"], s["conteudo"]["atual_chuvas"]), ("Nas últimas 3 horas, não houve registro significativo de chuva.", ""))
        self.assertEqual(s["origem"]["atual_texto"], "Nenhuma das 1 estações com leitura chegou a 1 mm")
        self.assertIn("chuva de agora", s["faltas"])

    def test_lista_de_regioes_nao_sai_cortada(self):
        seca = "ceuClaro"
        for r in Previsao.REGIOES:
            previsao(dt.date(2026, 12, 25), r, icone=seca if r in ("CAPITAL", "NORTE", "SUL I", "SUL II") else "ceuNubladoChuvaRaios")
        c = panorama.sugerir(local(2026, 12, 24, 18), local(2026, 12, 25, 6), local(2026, 12, 24, 12))["conteudo"]
        self.assertGreater(len(c["futuro_chuvas"]), 100)
        self.assertRegex(c["futuro_chuvas"], r"^Chuva com raios nas regiões .+ e \S.+$")

    def test_frase_da_chuva(self):
        f = panorama.frase_chuva_agora({"CAPITAL": {"rotulo": "Moderada"}, "SUL II": {"rotulo": "Fraca"}, "COSTA VERDE": {"rotulo": "Moderada"}})
        self.assertEqual(f, "No momento, há registros de chuva moderada nas regiões Costa Verde e Capital e chuva fraca na região Sul II.")


class TendenciaTest(Base):
    URL = "/api/tendencias/"

    def test_numero_continua_a_sequencia(self):
        ItemPlantao.objects.create(data=dt.date(2026, 12, 21), codigo="tendencia", numero=102)  # segunda
        ItemPlantao.objects.create(data=dt.date(2026, 12, 21), codigo="briefing_noite", numero=711)  # outra sequência
        for dia, numero, faltam in (("2026-12-24", 103, []), ("2026-12-25", 103, []), ("2026-12-28", 104, ["2026-12-24"]), ("2026-12-31", 105, ["2026-12-24", "2026-12-28"])):
            x = self.client.get(self.URL, {"data": dia}).data["numeracao"]["proximo"]
            self.assertEqual((x["numero"], [f["data"] for f in x["sem_registro"]]), (numero, faltam), dia)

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
