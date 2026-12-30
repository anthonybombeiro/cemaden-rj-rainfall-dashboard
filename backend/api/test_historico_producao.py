import datetime as dt
from unittest import mock

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core.models import AvisoMeteorologico, Briefing, DifusaoTelegram, ItemPlantao, NivelMonitoramentoRegistro, OcorrenciaPlantao, PanoramaMeteorologico, Tendencia

URL = "/api/producao/historico/"
D = dt.date


class HistoricoProducaoTest(Base):
    def lista(self, tipo, mes="2026-12", **q):
        with mock.patch("django.utils.timezone.now", return_value=local(2026, 12, 30, 12)):
            r = self.client.get(URL, {"tipo": tipo, "mes": mes, **q})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(all("_busca" not in i for i in r.data["itens"]))
        return r.data["itens"]

    def test_briefing_junta_o_painel_e_o_checklist(self):
        Briefing.objects.create(data=D(2026, 12, 28), periodo="noite", numero=725, ano=2026, enviado_em=local(2026, 12, 28, 18), enviado_por="Ana",
                                panorama={"conteudo": {"futuro_texto": "Pancadas à noite."}, "validado": None}, partes={"geo": {"mapas": {"deslizamento": {"Petrópolis": "alto"}}, "por": "Beto"}})
        Briefing.objects.create(data=D(2026, 12, 28), periodo="dia", ano=2026)
        ItemPlantao.objects.create(data=D(2026, 12, 28), codigo="briefing_noite", numero=725)  # o mesmo, não repete
        ItemPlantao.objects.create(data=D(2026, 12, 27), codigo="briefing_dia", numero=724, feito_por="Ana")
        itens = self.lista("briefing")
        self.assertEqual([(i["dia"], i["ref"]["periodo"], i["situacao"]) for i in itens], [
            ("2026-12-29", "dia", "Não marcado como enviado"), ("2026-12-28", "noite", "Enviado"), ("2026-12-28", "dia", "Só no checklist"),
        ])
        self.assertEqual(itens[1]["trecho"], "Pancadas à noite.")
        self.assertEqual(itens[1]["titulo"], "Briefing nº 725/2026 · Noite (18h)")
        self.assertEqual(len(self.lista("briefing", busca="PETROPOLIS")), 1)
        self.assertEqual(len(self.lista("briefing", busca="725 noite")), 1)
        self.assertEqual(self.lista("briefing", busca="deslizamento"), [])  # nome interno do campo não é texto

    def test_busca_procura_em_doze_meses_e_o_mes_so_nele(self):
        Tendencia.objects.create(data=D(2026, 3, 5), numero=20, ano=2026, resumo="Frente fria com ressaca")
        Tendencia.objects.create(data=D(2026, 12, 28), numero=104, ano=2026, resumo="Calor", dias=[{"texto": "Rajadas de vento"}])
        self.assertEqual([i["ref"]["data"] for i in self.lista("tendencia")], ["2026-12-28"])
        self.assertEqual([i["ref"]["data"] for i in self.lista("tendencia", busca="ressaca")], ["2026-03-05"])
        self.assertEqual(len(self.lista("tendencia", busca="rajadas")), 1)
        self.assertEqual(self.lista("tendencia", mes="2026-11"), [])

    def test_plantao_conta_so_o_que_e_obrigatorio(self):
        for c in ("troca_inicio", "sraas", "acumulados_enviar"):
            ItemPlantao.objects.create(data=D(2026, 12, 29), codigo=c, feito_por="Ana")
        i = self.lista("plantao")[0]
        self.assertRegex(i["situacao"], r"^2 de \d+ feitos")
        self.assertIn("Sem marca: Panorama Diário", i["trecho"])
        ac = self.lista("acumulados")  # a tabela do plantão do dia 29 fecha às 06 h do dia 30
        self.assertEqual((ac[0]["ref"]["data"], ac[0]["situacao"]), ("2026-12-30", "Enviado"))

    def test_acumulados_do_ultimo_plantao_do_mes_caem_no_mes_seguinte(self):
        ItemPlantao.objects.create(data=D(2026, 11, 30), codigo="acumulados_criar")
        self.assertEqual([i["dia"] for i in self.lista("acumulados")], ["2026-12-01"])
        self.assertEqual(self.lista("acumulados", mes="2026-11"), [])

    def test_livro_panorama_aviso_e_telegram(self):
        OcorrenciaPlantao.objects.create(data=D(2026, 12, 20), operador="Ana", texto="Granizo em Itaperuna")
        PanoramaMeteorologico.objects.create(inicio=local(2026, 12, 31, 18), fim=local(2027, 1, 1, 6), conteudo={"futuro_texto": "Céu claro"}, validado_por="Bia")
        AvisoMeteorologico.objects.create(numero=9, ano=2026, vigencia_inicio=local(2026, 12, 10, 8), vigencia_fim=local(2026, 12, 11, 8), texto="**Vento** forte")
        DifusaoTelegram.objects.create(tipo="tendencia", titulo="Tendência nº 104/2026", resumo="x", estado="divulgado", criado_por="Ana", entregas=[{"nome": "Grupo A", "ok": True}])
        self.assertEqual(len(self.lista("livro", busca="granizo itaperuna")), 1)
        p = self.lista("panorama")[0]
        self.assertEqual((p["dia"], p["titulo"]), ("2026-12-31", "Panorama das 18h às 06h"))
        a = self.lista("aviso")[0]
        self.assertEqual((a["titulo"], a["situacao"]), ("Aviso nº 9/2026", "Rascunho"))
        self.assertNotIn("**", a["trecho"])
        mes = DifusaoTelegram.objects.get().criado_em.strftime("%Y-%m")
        self.assertIn("chegou a Grupo A", self.lista("telegram", mes=mes)[0]["trecho"])

    def test_parametros_e_acesso(self):
        self.assertEqual(self.client.get(URL, {"tipo": "x"}).status_code, 400)
        self.assertEqual(self.client.get(URL, {"tipo": "livro", "mes": "2026-13"}).status_code, 400)
        self.client.logout()
        self.client.force_authenticate(None) if hasattr(self.client, "force_authenticate") else None
        self.assertIn(self.client.get(URL, {"tipo": "livro"}).status_code, (401, 403))


class RegistrosNivelPorDiaTest(Base):
    def test_filtra_o_dia_local(self):
        for h in (local(2026, 12, 28, 23, 50), local(2026, 12, 29, 0, 10)):
            with mock.patch("django.utils.timezone.now", return_value=h):
                NivelMonitoramentoRegistro.objects.create(municipio="Niterói", nivel=2, nivel_anterior=1, registrado_por="Ana")
        r = self.client.get("/api/monitoramento/registros/", {"dia": "2026-12-28"})
        self.assertEqual(len(r.data), 1, r.data)
        self.assertEqual(self.client.get("/api/monitoramento/registros/", {"dia": "ontem"}).status_code, 400)
