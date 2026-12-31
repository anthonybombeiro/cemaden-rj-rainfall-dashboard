"""Resumo das 06h30: sugestão por período, envio só de texto, checklist e livro. O Telegram é sempre simulado."""
import datetime as dt
import importlib
from unittest import mock

from django.apps import apps
from django.test import override_settings

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core import importacao_resumos as imp, livro, resumo_observado as ro
from core.models import DestinoTelegram, DifusaoTelegram, ItemPlantao, Reading, ResumoObservado, RiskAlert, RotaTelegram

URL = "/api/resumo-observado/"
DIA = dt.date(2026, 12, 30)
TURNO = dt.date(2026, 12, 29)
AGORA = local(2026, 12, 30, 6, 31)
SECO = "Durante a noite de ontem (29/12), a madrugada e manhã de hoje (30/12), não houve registro de chuva significativa no estado."


class SugestaoTest(Base):
    def setUp(self):
        super().setUp()
        self.pirai = self.estacao("inmet", "Piraí A", "Piraí")
        self.manga = self.estacao("inea", "Mangaratiba A", "Mangaratiba")
        self.rio = self.estacao("alerta_rio", "Rocinha", "Rio de Janeiro")

    def leituras_secas(self, *horas):
        for h in horas or (local(2026, 12, 29, 20), local(2026, 12, 30, 2), local(2026, 12, 30, 5)):
            self.chuva(self.pirai, h, 0)

    def sugerir(self, agora=AGORA):
        return ro.sugerir(DIA, agora)

    def test_dia_seco_igual_ao_modelo_da_equipe(self):
        self.leituras_secas()
        s = self.sugerir()
        self.assertEqual((s["texto"], s["avisos"]), (SECO, []))

    def test_abaixo_de_2_mm_nao_e_significativa(self):
        self.leituras_secas()
        for m in (10, 20, 30):
            self.chuva(self.manga, local(2026, 12, 29, 21, m), 0.6)  # 1,8 mm
        self.assertEqual(self.sugerir()["texto"], SECO)
        self.chuva(self.manga, local(2026, 12, 29, 22), 0.2)  # 2,0 mm
        self.assertIn("houve registro de chuva fraca na REDEC Costa Verde. Durante a madrugada e manhã de hoje (30/12), não houve", self.sugerir()["texto"])

    def test_limites_dos_periodos(self):
        self.leituras_secas()
        self.chuva(self.pirai, local(2026, 12, 29, 18), 9)  # fecha o intervalo anterior às 18h
        self.chuva(self.pirai, local(2026, 12, 30, 0), 3)  # fecha a noite
        self.chuva(self.manga, local(2026, 12, 30, 4), 4)  # fecha a madrugada
        self.chuva(self.rio, local(2026, 12, 30, 6, 30), 5)  # fecha a manhã
        self.chuva(self.rio, local(2026, 12, 30, 6, 40), 50)
        self.assertEqual([[(r["regiao"], r["mm"]) for r in p["chuva"]] for p in self.sugerir(local(2026, 12, 30, 7))["periodos"]], [[("SUL II", 3)], [("COSTA VERDE", 4)], [("CAPITAL", 5)]])

    def test_intensidade_pela_hora_mais_chuvosa_e_da_mais_forte_para_a_mais_fraca(self):
        self.leituras_secas(local(2026, 12, 30, 2), local(2026, 12, 30, 5))
        for h in (19, 20, 21, 22):
            self.chuva(self.manga, local(2026, 12, 29, h), 4)  # 16 mm, mas 4 mm/h: fraca
        self.chuva(self.pirai, local(2026, 12, 29, 20, 10), 15)
        self.chuva(self.pirai, local(2026, 12, 29, 21), 15)  # a leitura das 21h00 ainda é da hora das 20h: 30 mm/h
        self.chuva(self.rio, local(2026, 12, 29, 22), 8)
        self.assertEqual(
            self.sugerir()["periodos"][0]["frase"],
            "Durante a noite de ontem (29/12), houve registro de chuva moderada a forte na REDEC Sul II, chuva fraca a moderada na Capital, e chuva fraca na REDEC Costa Verde.",
        )

    def test_sem_leitura_nao_diz_que_esta_seco(self):
        self.leituras_secas(local(2026, 12, 29, 20), local(2026, 12, 30, 5))
        s = self.sugerir()
        self.assertEqual(s["texto"], "Durante a noite de ontem (29/12), não houve registro de chuva significativa no estado. Agora pela manhã, não houve registro de chuva significativa no estado.")
        self.assertIn("Madrugada: nenhuma leitura", s["avisos"][0])

    def test_antes_da_hora(self):
        self.leituras_secas(local(2026, 12, 29, 20), local(2026, 12, 30, 1))
        s = self.sugerir(local(2026, 12, 30, 2))
        self.assertIn("a madrugada de hoje (30/12)", s["texto"])
        self.assertNotIn("manhã", s["texto"])
        self.assertEqual([a.split(".")[0] for a in s["avisos"]], ["Madrugada: ainda em andamento", "Manhã cedo: ainda não começou"])

    def test_vento_entra_no_texto_e_leitura_suspensa_ou_amadora_nao_conta(self):
        self.leituras_secas()
        wu = self.estacao("wunderground", "WU", "Mangaratiba")
        self.chuva(wu, local(2026, 12, 29, 20), 40)
        R = Reading.ReadingType.VENTO_RAJADA_MS
        self.chuva(wu, local(2026, 12, 29, 20), 30, R)
        self.chuva(self.manga, local(2026, 12, 29, 20), 14, R)  # 50 km/h
        self.chuva(self.pirai, local(2026, 12, 29, 20), 90, R)  # defeito
        self.chuva(self.rio, local(2026, 12, 30, 1), 15, R)
        s = self.sugerir()
        self.assertEqual(s["texto"], (
            "Durante a noite de ontem (29/12), não houve registro de chuva significativa no estado. "
            "Durante a madrugada de hoje (30/12), não houve registro de chuva significativa no estado, mas houve registro de vento forte na Capital. "
            "Agora pela manhã, não houve registro de chuva significativa no estado."
        ))
        self.assertEqual(s["periodos"][1]["rajadas"][0]["kmh"], 54)

    def test_chuva_e_vento_na_mesma_frase(self):
        self.leituras_secas(local(2026, 12, 30, 2), local(2026, 12, 30, 5))
        self.chuva(self.manga, local(2026, 12, 29, 20), 30)
        self.chuva(self.rio, local(2026, 12, 29, 20), 22, Reading.ReadingType.VENTO_RAJADA_MS)  # 79 km/h
        self.chuva(self.pirai, local(2026, 12, 29, 20), 15, Reading.ReadingType.VENTO_RAJADA_MS)
        self.assertEqual(
            self.sugerir()["periodos"][0]["frase"],
            "Durante a noite de ontem (29/12), houve registro de chuva moderada a forte na REDEC Costa Verde, vento muito forte na Capital, e vento forte na REDEC Sul II.",
        )

    def test_onde(self):
        T = ro.inf.ORDEM_TEXTO
        self.assertEqual(ro.onde(T), "em todo o estado")
        self.assertEqual(ro.onde(["NORTE", "CAPITAL", "SUL I"]), "na Capital e nas REDECs Sul I e Norte")
        self.assertEqual(ro.onde([r for r in T if r not in ("NORTE", "CAPITAL")]), "em todo o estado, exceto na Capital e na REDEC Norte")


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN="123:teste")
class EnvioTest(Base):
    def setUp(self):
        super().setUp()
        self.ops = DestinoTelegram.objects.create(nome="00 CEMADEN-RJ Operações", chat_id="-100")
        self.sala = DestinoTelegram.objects.create(nome="SALA DE SITUAÇÃO CEMADEN-RJ", chat_id="-200")
        RotaTelegram.objects.create(tipo="resumo", etapa="divulgacao", destino=self.ops)
        self.status, self.chamadas = 200, []
        for alvo, efeito in (("core.telegram.requests.post", self.post), ("django.utils.timezone.now", lambda: self.agora)):
            p = mock.patch(alvo, side_effect=efeito)
            p.start()
            self.addCleanup(p.stop)
        self.agora = AGORA

    def post(self, url, **k):
        self.chamadas.append((url.rsplit("/", 1)[1], k.get("json")))
        return mock.Mock(status_code=self.status, json=lambda: {"ok": True, "result": {}} if self.status == 200 else {"description": "bot was kicked"})

    def enviar(self, **extra):
        return self.client.post(f"{URL}envio/", {"dia": "2026-12-30", "hora": "06:30", "texto": SECO, **extra}, format="json")

    def test_envia_so_texto_no_modelo_marca_o_checklist_e_vai_ao_livro(self):
        r = self.enviar()
        self.assertEqual((r.status_code, len(self.chamadas)), (200, 1), r.data)
        metodo, corpo = self.chamadas[0]
        self.assertEqual((metodo, corpo["chat_id"]), ("sendMessage", "-100"))
        self.assertEqual(corpo["text"], f"CEMADEN-RJ\n\nRESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS\n\nData: 30/12/2026\nHora: 06h30\n\n{SECO}")
        self.assertEqual((r.data["envio"]["estado"], r.data["envio"]["imagens"], r.data["registro"]["enviado_por"]), ("divulgado", 0, "Técnico"))
        item = ItemPlantao.objects.get()
        self.assertEqual((item.data, item.codigo, item.feito_por), (TURNO, "resumo_plantao", "Técnico"))
        linha = next(x for x in livro.linhas_do_turno(TURNO) if "Resumo das condições" in x["texto"])
        self.assertEqual((linha["texto"], linha["hora"]), ("Resumo das condições observadas enviado", "06:31"))

    def test_falha_do_telegram_guarda_o_texto_e_nao_marca(self):
        self.status = 403
        self.assertEqual(self.enviar().status_code, 502)
        r = ResumoObservado.objects.get()
        self.assertEqual((r.texto, r.enviado_em, ItemPlantao.objects.count(), DifusaoTelegram.objects.count()), (SECO, None, 0, 0))

    def test_clique_repetido_e_correcao(self):
        self.enviar()
        self.assertEqual(self.enviar().status_code, 409)
        self.agora = AGORA + dt.timedelta(minutes=10)
        self.assertEqual(self.enviar(texto="Corrigido.").status_code, 200)
        self.assertEqual((len(self.chamadas), ItemPlantao.objects.get().feito_em), (2, AGORA))  # vale a hora do primeiro
        self.assertTrue(ResumoObservado.objects.get().texto_enviado.endswith("Corrigido."))

    def test_so_o_de_hoje_e_com_grupo_marcado(self):
        self.assertEqual(self.enviar(dia="2026-12-29").status_code, 409)
        self.assertEqual(self.enviar(destinos=[self.sala.id]).status_code, 400)  # grupo que não é deste tipo
        self.assertEqual(self.enviar(texto=" ").status_code, 400)
        self.assertEqual(self.enviar(hora="6h").status_code, 400)
        self.agora = local(2026, 12, 30, 3, 50)
        self.assertEqual(self.enviar().status_code, 409)
        self.assertEqual(self.chamadas, [])

    def test_repetir_so_no_grupo_que_falhou(self):
        RotaTelegram.objects.create(tipo="resumo", etapa="divulgacao", destino=self.sala)
        original = self.post
        with mock.patch("core.telegram.requests.post", side_effect=lambda url, **k: mock.Mock(status_code=403, json=lambda: {"description": "x"}) if k["json"]["chat_id"] == "-200" else original(url, **k)):
            envio = self.enviar().data["envio"]
        self.assertEqual([e["ok"] for e in envio["entregas"]], [True, False])
        r = self.client.post(f"/api/telegram/envios/{envio['id']}/repetir/", {}, format="json")
        self.assertEqual(([e["ok"] for e in r.data["entregas"]], self.chamadas[-1][1]["chat_id"]), ([True, True], "-200"))

    def test_salvar_abrir_e_historico(self):
        self.assertIsNone(self.client.get(URL).data["registro"])
        r = self.client.post(URL, {"dia": "2026-12-30", "hora": "06:40", "texto": "Rascunho"}, format="json")
        self.assertEqual((r.data["registro"]["hora"], r.data["registro"]["enviado_em"], r.data["no_checklist"]), ("06:40", None, None))
        ItemPlantao.objects.create(data=dt.date(2026, 12, 27), codigo="resumo_plantao", feito_por="Outro")
        itens = self.client.get("/api/producao/historico/", {"tipo": "resumo", "mes": "2026-12"}).data["itens"]
        self.assertEqual([(i["ref"]["data"], i["situacao"]) for i in itens], [("2026-12-30", "Salvo, sem envio"), ("2026-12-28", "Só no checklist")])

    def test_so_a_meteorologia_grava(self):
        self.client.force_authenticate(criar_usuario("geologo", "geo"))
        self.assertEqual((self.client.get(URL).status_code, self.client.post(URL, {"texto": "x"}, format="json").status_code, self.enviar().status_code), (200, 403, 403))

    def test_migracao_marca_o_grupo_00_e_o_repositorio(self):
        RotaTelegram.objects.all().delete()
        painel = DestinoTelegram.objects.create(nome="PainelIntegradoCemadenRJ", chat_id="-300")
        importlib.import_module("core.migrations.0067_resumo_observado").marcar_grupos(apps, None)
        self.assertEqual(set(RotaTelegram.objects.values_list("tipo", "destino_id")), {("resumo", self.ops.id), ("resumo", painel.id)})


class ImportacaoTest(Base):
    T = "CEMADEN-RJ\n\nRESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS\n\n"

    def msg(self, quando, texto):
        return {"type": "message", "date_unixtime": str(int(quando.timestamp())), "from": "Fulano", "text": texto}

    def ler(self):
        return imp.ler([
            self.msg(local(2021, 4, 20, 6, 40), self.T + "🗓 Data: 19/04/2021\n🕑 06h40\n\nAo longo da noite, chuva fraca."),
            self.msg(local(2026, 1, 20, 6, 30), self.T + "Data: 20/01/2026\nHora: 06h30\n\nErado."),
            self.msg(local(2026, 1, 20, 6, 50), self.T + "Data: 20/01/2026\nHora: 06h30\n\nCerto."),
            self.msg(local(2026, 1, 21, 15), self.T + "Data: 21/01/2026\nHora: 15h\n\nTarde."),
            self.msg(local(2026, 1, 22, 7), "O resumo das condições de ontem já saiu?"),
        ])

    def test_le_separa_e_lista_duvidas(self):
        resumos, duvidas = self.ler()
        self.assertEqual([(r["dia"], imp.corpo(r["texto"])) for r in resumos], [(dt.date(2021, 4, 20), "Ao longo da noite, chuva fraca."), (dt.date(2026, 1, 20), "Certo.")])
        self.assertEqual([d["problema"].split(":")[0].split(";")[0] for d in duvidas], ["o cabeçalho diz 19/04/2021", "corrige o das 06", "ficou de fora"])
        self.assertNotIn("Fulano", imp.para_json(resumos))

    def test_formas_fora_do_padrao(self):
        frase = "Durante a noite de ontem e madrugada de hoje não houve registro de chuva significativa no estado."
        titulo = "RESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS"
        textos = [
            f"Data: 01/07/2025\nHora: 06h30\n\n{frase}",
            f"CEMADEN-RJ\n\n{titulo.replace(' OBS', 'OBS')}\n\nData: 02/07/2025\nHora: 06h30\n\n{frase}",
            f"CEMADEN-RJ\n\n{titulo}\n\nData: 03/07/2025\nHora: 06h30 {frase}",
            f"CEMADEN-RJ\n\n{titulo}\n\nData: 04/07/2025\nHora: 06h30\n\n{frase} edited 06:07",
            "Data: 05/07/2025\nHora: 06h30\n\nReunião da equipe na sala.",
            "Bom dia, a madrugada foi sem registro de chuva.",
        ]
        resumos, duvidas = imp.ler([{"type": "message", "date": f"2025-07-0{i}T06:35:00", "text": t} for i, t in enumerate(textos, 1)])
        self.assertEqual([(r["dia"].day, imp.corpo(r["texto"])) for r in resumos], [(d, frase) for d in (1, 2, 3, 4)])
        self.assertEqual([d["problema"][:16] for d in duvidas], ["veio sem o títul"])

    def test_importa_uma_vez_so_leitura_e_busca_em_todos_os_anos(self):
        ResumoObservado.objects.create(data=dt.date(2026, 1, 19), texto="Do painel")
        resumos = imp.de_json(imp.para_json(self.ler()[0]))
        self.assertEqual((imp.importar(resumos, dry_run=True)["novos"], ResumoObservado.objects.count()), (1, 1))
        self.assertEqual(imp.importar(resumos), {"novos": 1, "ja_no_painel": ["20/01/2026"]})
        self.assertEqual(imp.importar(resumos)["novos"], 0)
        self.assertEqual((ResumoObservado.objects.get(data=dt.date(2026, 1, 19)).texto, ItemPlantao.objects.count()), ("Do painel", 0))
        r = self.client.get(URL, {"dia": "2021-04-20"}).data
        self.assertEqual((r["registro"]["importado"], "sugestao" in r), (True, False))
        self.assertEqual(self.client.post(URL, {"dia": "2021-04-20", "texto": "x"}, format="json").status_code, 400)
        h = self.client.get("/api/producao/historico/", {"tipo": "resumo", "busca": "ao longo"}).data
        self.assertEqual((h["primeiro"], [i["situacao"] for i in h["itens"]]), ("2021-04", ["Importado do Telegram"]))
