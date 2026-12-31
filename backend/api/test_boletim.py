import datetime as dt
import json
import tempfile
from pathlib import Path
from unittest import mock

from django.test import override_settings

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core import boletim, livro, telegram
from core.models import (
    AlertEvent, AlertRule, BoletimExtraordinario, DestinoTelegram, DifusaoTelegram, InformativoEnvio, InformativoMeteorologico, OcorrenciaPlantao, PanoramaMeteorologico, Reading, RiskAlert,
    RotaTelegram, SireneAcaoTipo, Station,
)

URL = "/api/boletins/"
AGORA = local(2026, 12, 30, 21, 10)


class BoletimTest(Base):
    def em(self, quando):
        p = mock.patch("django.utils.timezone.now", return_value=quando)
        p.start()
        self.addCleanup(p.stop)

    def setUp(self):
        super().setUp()
        self.em(AGORA)

    def criar(self):
        r = self.client.post(URL, {}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def acao(self, b, nome, **dados):
        return self.client.post(f"{URL}{b['id']}/{nome}/", dados, format="json")

    def mudar(self, b, **dados):
        return self.client.patch(f"{URL}{b['id']}/", dados, format="json")

    def secao(self, corpo, campo):
        return next(s for s in corpo["secoes"] if s["campo"] == campo)

    # ------------------------------------------------ número, data e hora
    def test_numero_data_e_hora_sao_automaticos_e_o_rascunho_reserva_o_numero(self):
        self.assertEqual(self.client.get(URL).data["proximo"], 44)  # o último fora do painel foi o 43
        b = self.criar()
        self.assertEqual((b["numero"], b["ano"], b["data"], b["referencia"][:16]), (44, 2026, "2026-12-30", "2026-12-30T21:10"))
        de_novo = self.client.post(URL, {}, format="json")  # dois cliques não gastam dois números
        self.assertEqual((de_novo.status_code, de_novo.data["id"]), (200, b["id"]))
        self.acao(b, "enviar")
        self.assertEqual(self.criar()["numero"], 45)
        self.assertEqual([x["numero"] for x in self.client.get(URL).data["boletins"]], [44, 45])

    def test_sequencia_recomeca_no_ano_e_o_rascunho_que_vira_o_ano_acompanha(self):
        b = self.criar()
        self.em(local(2027, 1, 1, 0, 20))
        r = self.acao(b, "atualizar")
        self.assertEqual((r.data["numero"], r.data["ano"], r.data["data"]), (1, 2027, "2027-01-01"))

    def test_descartar_devolve_o_numero_e_corrigir_nao_aceita_repetido(self):
        b = self.criar()
        self.acao(b, "enviar")
        c = self.criar()
        self.assertEqual(self.mudar(c, numero=44).status_code, 400)
        self.assertEqual(self.mudar(c, numero="").status_code, 400)
        self.assertEqual(self.mudar(c, numero=50).data["numero"], 50)
        self.assertEqual(self.client.delete(f"{URL}{c['id']}/").status_code, 204)
        self.assertEqual(self.criar()["numero"], 45)
        self.assertEqual(self.client.delete(f"{URL}{b['id']}/").status_code, 409)  # enviado não se descarta

    # ------------------------------------------------ cenários e riscos
    def test_cenarios_vem_do_panorama_que_vale_na_hora(self):
        b = self.criar()
        self.assertIsNone(b["panorama"])
        PanoramaMeteorologico.objects.create(inicio=local(2026, 12, 30, 6), fim=local(2026, 12, 30, 18), conteudo={"futuro_texto": "manhã"})
        PanoramaMeteorologico.objects.create(inicio=local(2026, 12, 30, 18), fim=local(2026, 12, 31, 6), conteudo={"futuro_texto": "noite"}, validado_por="Ana")
        p = self.client.get(f"{URL}{b['id']}/").data["panorama"]
        self.assertEqual((p["conteudo"]["futuro_texto"], p["por"], p["fim"][:16]), ("noite", "Ana", "2026-12-31T06:00"))

    def test_quatro_riscos_texto_corrigido_e_volta_ao_painel(self):
        for tipo in ("meteorologico", "incendio", "hidrologico", "geologico"):
            RiskAlert.objects.create(tipo=tipo, redec="COSTA VERDE", municipio="", risco="alto")
        b = self.criar()
        self.assertEqual([s["campo"] for s in b["secoes"]], ["hidrologico", "deslizamento", "severidade", "incendio", "idap", "dca", "toque", "mobilizadas"])
        self.assertEqual(self.secao(b, "severidade")["texto"], "🔴 Severidade Alta: região Costa Verde.")
        self.assertIn("🔴 Risco Alto", self.secao(b, "incendio")["texto"])
        s = self.secao(self.mudar(b, textos={"incendio": "Texto da equipe"}).data, "incendio")
        self.assertEqual((s["texto"], s["editado"]), ("Texto da equipe", True))
        self.assertIn("Risco Alto", s["painel"])
        self.assertFalse(self.secao(self.mudar(b, textos={"incendio": None}).data, "incendio")["editado"])
        self.assertEqual(self.mudar(b, textos={"inventada": "x"}).status_code, 400)

    def test_estado_todo_abaixo_de_nivel_mais_alto_vira_demais_municipios(self):
        self.assertEqual(
            boletim._com_marca("Risco ALTO: Piraí.\nRisco MODERADO: todo o estado."), "🔴 Risco Alto: Piraí.\n🟠 Risco Moderado: demais municípios."
        )
        self.assertEqual(boletim._com_marca("Risco MODERADO: todo o estado."), "🟠 Risco Moderado: todo o estado.")

    def test_risco_novo_do_painel_entra_sozinho(self):
        novo = {"severidade": {"texto": "", "mapa": {}}, "calor_extremo": {"texto": "Risco ALTO: Piraí.", "mapa": {}}}
        with mock.patch("core.briefing.riscos_do_painel", return_value=novo):
            s = self.secao(self.criar(), "calor_extremo")
        self.assertEqual((s["titulo"], s["texto"]), ("Calor extremo", "🔴 Risco Alto: Piraí."))

    # ------------------------------------------------ chuva
    def chover(self):
        self.a, self.b2, self.m, self.r = (self.estacao("inmet", "Piraí A", "Piraí"), self.estacao("inea", "Piraí B", "Piraí"), self.estacao("inmet", "Mangaratiba A", "Mangaratiba"), self.estacao("inmet", "Rio A", "Rio de Janeiro"))
        antes = AGORA - dt.timedelta(hours=5)
        for e, mm in ((self.a, 120), (self.b2, 60), (self.m, 100), (self.r, 49.9)):
            self.chuva(e, antes, mm)

    def faixas(self, corpo):
        return [[(i["municipio"], i["valor"]) for i in f["itens"]] for f in corpo["chuva"]["faixas"]]

    def test_faixas_de_24h_tirar_e_devolver_so_neste_boletim(self):
        self.chover()
        b = self.criar()
        self.assertEqual(b["chuva"]["com_leitura"], 4)
        self.assertEqual([f["rotulo"] for f in b["chuva"]["faixas"]], ["Acima de 100 mm", "Entre 50 e 100 mm"])
        self.assertEqual(self.faixas(b), [[("Piraí", 120.0)], [("Mangaratiba", 100.0)]])
        r = self.acao(b, "tirar", station_id=self.a.id).data
        self.assertEqual(self.faixas(r), [[], [("Mangaratiba", 100.0), ("Piraí", 60.0)]])  # entra a outra estação do município
        self.assertEqual((r["chuva"]["fora"][0]["valor"], r["chuva"]["fora"][0]["por"]), (120.0, "Técnico"))
        self.assertEqual(Reading.objects.filter(station=self.a).count(), 1)
        self.assertEqual(self.client.get("/api/meteorologia/acumulados/", {"ref": "2026-12-30T21:10"}).data["itens"][0]["valor"], 120.0)
        self.assertEqual(self.faixas(self.acao(b, "devolver", station_id=self.a.id).data)[0], [("Piraí", 120.0)])
        self.assertEqual(self.acao(b, "tirar", station_id=99999).status_code, 400)

    def test_trocar_para_uma_hora_e_escolher_a_hora(self):
        e = self.estacao("inmet", "Piraí A", "Piraí")
        self.chuva(e, local(2026, 12, 30, 19, 30), 45)
        self.chuva(e, local(2026, 12, 30, 21, 0), 40)
        b = self.criar()
        r = self.mudar(b, chuva_modo="1h").data
        self.assertEqual(self.faixas(r), [[]])  # 40 não passa de 40
        r = self.mudar(b, chuva_fim="2026-12-30T20:00").data
        self.assertEqual((self.faixas(r), r["chuva"]["inicio"][11:16]), ([[("Piraí", 45.0)]], "19:00"))
        self.assertEqual(self.mudar(b, chuva_fim="2026-12-30T22:00").status_code, 400)
        self.assertEqual(self.mudar(b, chuva_modo="6h").status_code, 400)

    def test_validar_fixa_os_dados_avisa_mudanca_e_cai_ao_mexer(self):
        self.chover()
        b = self.criar()
        r = self.acao(b, "validar").data["chuva"]
        self.assertEqual((r["validada"]["por"], r["mudou"]), ("Técnico", False))
        self.chuva(self.m, AGORA - dt.timedelta(hours=1), 30)
        r = self.client.get(f"{URL}{b['id']}/").data
        self.assertEqual((self.faixas(r)[1], r["chuva"]["mudou"]), ([("Mangaratiba", 100.0)], True))
        self.assertIsNone(self.acao(b, "tirar", station_id=self.a.id).data["chuva"]["validada"])

    # ------------------------------------------------ alertas e sirenes
    def test_sirenes_por_categoria_sem_teste_e_codigo_desconhecido_so_na_nota(self):
        C = SireneAcaoTipo.Categoria
        for codigo, cat in ((901, C.MOBILIZACAO), (902, C.AVISO), (903, C.TESTE), (904, C.OUTRO), (905, C.OUTRO)):
            SireneAcaoTipo.objects.create(codigo=codigo, nome="Acionamento código 904 (nome a confirmar)" if codigo == 904 else str(codigo), categoria=cat)
        regra = AlertRule.objects.create(name="Sirene de alarme tocando", reading_type="chuva_mm", threshold_value=0)

        def tocar(nome, municipio, codigo, inicio, fim=None):
            e = self.estacao("cemaden_rj_sirenes", nome, municipio)
            Station.objects.filter(pk=e.pk).update(station_type="sirene")
            ev = AlertEvent.objects.create(rule=regra, station=e, value=codigo)
            AlertEvent.objects.filter(pk=ev.pk).update(triggered_at=inicio, resolved_at=fim)

        h = lambda n: AGORA - dt.timedelta(hours=n)  # noqa: E731
        tocar("S1", "Piraí", 901, h(2))
        tocar("S2", "Piraí", 901, h(30), h(20))  # começou antes, mas ainda valia nas 24 h
        tocar("S3", "Mangaratiba", 902, h(3), h(2))
        tocar("S4", "Mangaratiba", 903, h(3), h(2))
        tocar("S5", "Mangaratiba", 904, h(3), h(2))
        tocar("S7", "Barra Mansa", 905, h(3), h(2))  # retorno à normalidade: conhecido, fica fora sem aviso
        tocar("S6", "Rio de Janeiro", 901, h(40), h(30))  # fora do período
        b = self.criar()
        self.assertEqual((self.secao(b, "mobilizadas")["texto"], self.secao(b, "toque")["texto"]), ("Piraí: 02 sirenes", "Mangaratiba: 01 sirene"))
        self.assertIn("sem nome confirmado: Mangaratiba: 01 sirene.", self.secao(b, "toque")["nota"])
        self.assertNotIn("Barra Mansa", self.secao(b, "toque")["nota"])

    def test_alertas_do_informativo_e_avulsos_do_livro(self):
        i = InformativoMeteorologico.objects.create(numero=210, ano=2026, estado="enviado", enviado_em=AGORA)
        InformativoEnvio.objects.create(informativo=i, tipo="idap", canal="SMS", regioes=["SUL II"], enviado_em=local(2026, 12, 30, 20))
        OcorrenciaPlantao.objects.create(data=dt.date(2026, 12, 29), ocorrencias=[
            {"tipo": "envio", "hora": "02:00", "texto": "Cell Broadcast sobre chuvas intensas para o município Piraí, enviado", "envio": {"canal": "Cell Broadcast"}},
            {"tipo": "envio", "hora": "10:00", "texto": "antigo demais", "envio": {"canal": "Cell Broadcast"}},
            {"tipo": "outra", "hora": "02:00", "texto": "não é envio"},
        ])
        b = self.criar()
        self.assertEqual(self.secao(b, "dca")["texto"], "- Cell Broadcast sobre chuvas intensas para o município Piraí (30/12, 02h00)")
        self.assertRegex(self.secao(b, "idap")["texto"], r"^- Idap \(SMS\) do informativo n°210/2026 .*\(30/12, 20h00\)$")

    # ------------------------------------------------ envio, livro, histórico, importados
    def test_enviado_fica_como_saiu_entra_no_livro_e_pode_ser_desfeito(self):
        RiskAlert.objects.create(tipo="hidrologico", redec="COSTA VERDE", municipio="", risco="alto")
        self.chover()
        b = self.criar()
        r = self.acao(b, "enviar").data
        saiu = self.secao(r, "hidrologico")["texto"]
        self.assertIn("Alto", saiu)
        RiskAlert.objects.filter(tipo="hidrologico").delete()
        self.assertEqual(self.secao(self.client.get(f"{URL}{b['id']}/").data, "hidrologico")["texto"], saiu)
        self.assertEqual(self.mudar(b, chuva_modo="1h").status_code, 409)
        self.assertIn("Boletim extraordinário n°44/2026 enviado", [x["texto"] for x in livro.linhas_do_turno(dt.date(2026, 12, 30))])
        r = self.acao(b, "desfazer").data
        self.assertEqual((r["enviado_em"], self.secao(r, "hidrologico")["texto"]), (None, ""))

    def test_historico_e_importados(self):
        itens = [{"numero": 43, "ano": 2026, "data": "2026-12-17", "hora": "22:15", "texto": "*BOLETIM* CENÁRIO ATUAL Chuva em Petrópolis"}]
        self.assertEqual(boletim.importar(itens, dry_run=True)["novos"], 1)
        self.assertEqual(boletim.importar(itens)["novos"], 1)
        self.assertEqual(boletim.importar(itens), {"novos": 0, "ja_no_painel": 1})
        b = self.criar()
        self.assertEqual(b["numero"], 44)
        h = self.client.get("/api/producao/historico/", {"tipo": "boletim", "mes": "2026-12"}).data
        self.assertEqual([(i["titulo"], i["situacao"]) for i in h["itens"]], [("Boletim nº 44/2026 · 21h10", "Rascunho"), ("Boletim nº 43/2026 · 22h15", "Importado do Telegram")])
        self.assertEqual(len(self.client.get("/api/producao/historico/", {"tipo": "boletim", "busca": "petropolis"}).data["itens"]), 1)
        antigo = BoletimExtraordinario.objects.get(numero=43)
        self.assertEqual(self.mudar({"id": antigo.id}, numero=1).status_code, 400)
        self.assertNotIn("secoes", self.client.get(f"{URL}{antigo.id}/").data)

    def test_importar_de_novo_com_numero_em_texto_nao_duplica(self):
        item = {"numero": "3", "ano": "2026", "data": "2026-01-23", "hora": "21:00", "texto": "Boletim"}
        self.assertEqual([boletim.importar([item])["novos"], boletim.importar([item])["novos"]], [1, 0])

    def test_importar_no_servidor_so_administrador_e_com_o_arquivo(self):
        url = "/api/admin/importar-boletins/"
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 403)
        chefe = criar_usuario("chefe", "admin", password="x")
        chefe.is_superuser = True
        chefe.save()
        self.client.force_authenticate(chefe)
        with tempfile.TemporaryDirectory() as pasta, mock.patch.object(boletim, "ARQUIVO", Path(pasta) / "b.json"):
            self.assertEqual(self.client.post(url, {}, format="json").status_code, 404)
            boletim.ARQUIVO.write_text(json.dumps([{"numero": "3", "ano": 2026, "data": "2026-01-23", "hora": "21:00", "texto": "🔴 Boletim"}]), encoding="utf-8")
            r = [self.client.post(url, corpo, format="json").data["novos"] for corpo in ({"dry_run": True}, {}, {})]
        self.assertEqual((r, BoletimExtraordinario.objects.count()), ([1, 1, 0], 1))

    def test_so_a_meteorologia_grava(self):
        b = self.criar()
        self.client.force_authenticate(criar_usuario("hidrologo", "hidro", password="x"))
        self.assertEqual(self.client.get(f"{URL}{b['id']}/").status_code, 200)
        self.assertEqual(self.acao(b, "validar").status_code, 403)
        self.assertEqual(self.client.post(URL, {}, format="json").status_code, 403)


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN="1:x")
class BoletimTelegramTest(Base):
    def setUp(self):
        super().setUp()
        for etapa, nome in (("revisao", "06"), ("divulgacao", "00")):
            RotaTelegram.objects.create(tipo="boletim", etapa=etapa, destino=DestinoTelegram.objects.create(nome=nome, chat_id=f"-{nome}1"))

    def mandar(self, texto):
        return self.client.post("/api/telegram/envios/", {"tipo": "boletim", "titulo": "Boletim nº 44/2026", "legenda": texto})

    def test_so_texto_passa_por_revisao_e_e_divulgado(self):
        with mock.patch.object(telegram, "_chamar") as c:
            r = self.mandar("Texto do boletim")
            self.assertEqual(r.status_code, 201, r.data)
            self.assertEqual((c.call_args[0][0], c.call_args[1]["json"]["text"]), ("sendMessage", "🔎 PARA REVISÃO\n\nTexto do boletim"))
            self.assertEqual(self.mandar("Texto do boletim").status_code, 409)
            pk = r.data["id"]
            self.client.post(f"/api/telegram/envios/{pk}/aprovar/")
            r = self.client.post(f"/api/telegram/envios/{pk}/divulgar/", {}, format="json")
            self.assertEqual((r.data["estado"], c.call_args[1]["json"]["text"], c.call_args[1]["json"]["chat_id"]), ("divulgado", "Texto do boletim", "-001"))
            self.assertEqual(self.mandar("").status_code, 400)

    def test_texto_longo_sai_em_partes_e_repete_so_o_que_faltou(self):
        texto = "\n".join(f"Linha {i} " + "x" * 90 for i in range(80))
        partes = telegram.dividir(texto)
        self.assertEqual("\n".join(partes), texto)
        self.assertTrue(all(telegram.tamanho(p) <= 4096 for p in partes))
        with mock.patch.object(telegram, "_chamar", side_effect=[None, telegram.FalhaTelegram("caiu")]):
            r = self.mandar(texto)
        self.assertEqual(r.status_code, 502)
        self.assertFalse(DifusaoTelegram.objects.exists())
