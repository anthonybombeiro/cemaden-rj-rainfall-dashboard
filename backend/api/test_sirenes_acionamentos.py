import datetime as dt
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import caches
from django.utils import timezone
from rest_framework.test import APITestCase

from core import sirenes
from core.models import AcaoSirene, AlertEvent, AlertRule, SireneAcaoTipo, Source, Station
from ingestion.connectors import cemaden_rj_sirenes_log as log
from ingestion.connectors.cemaden_rj_sirenes import ESTACOES_URL


def h(hora, minuto=0, segundo=0, dia=15):
    return timezone.make_aware(dt.datetime(2026, 12, dia, hora, minuto, segundo))


def linha(data, cidade, estacao, acao):
    return f"<tr>\r\n <td>{data}</td>\r\n <td>{cidade}</td>\r\n <td>{estacao}</td>\r\n <td>OPERADOR SECRETO</td>\r\n <td>10.9.8.7</td>\r\n <td>{acao}</td>\r\n </tr>"


def pagina(*linhas):
    return ('<table id="LogAcoes"><tr><th>Data</th><th>Cidade</th><th>Nome Estação</th><th>Nome Usuário</th><th>IP</th><th>Ação</th></tr>'
            '<script type="text/javascript"> if ("2">0) { x.hidden=true } </script>' + "".join(linhas) + "</table>")


class Sessao:
    """Portal de mentira: só conhece a consulta; qualquer outro endereço é erro."""

    def __init__(self, texto):
        self.texto, self.pedidos = texto, []

    def _r(self, texto):
        return mock.Mock(text=texto, raise_for_status=lambda: None)

    def get(self, url, **_):
        if url == ESTACOES_URL:
            r = self._r("")
            r.json = lambda: [{"cidade": "Petrópolis", "nomeEstacao": "UPA Centro", "equipamento": {"tipoEquipamento": "Cancela"}}]
            return r
        assert url == log.PAGINA_URL, url
        return self._r("")

    def post(self, url, data=None, **_):
        assert url == log.CONSULTA_URL, url
        self.pedidos.append(data)
        return self._r(self.texto)


class Base(APITestCase):
    def setUp(self):
        caches["arquivo"].delete(sirenes.CHAVE_LEITURA)
        self.addCleanup(caches["arquivo"].delete, sirenes.CHAVE_LEITURA)
        self.fonte = Source.objects.create(slug="cemaden_rj_sirenes", name="Sirenes")
        self.regra = AlertRule.objects.create(name=sirenes.REGRA, reading_type="chuva_mm", threshold_value=0)
        for codigo, cat in ((1, "mobilizacao"), (2, "retorno"), (3, "teste"), (5, "teste"), (6, "aviso")):
            SireneAcaoTipo.objects.update_or_create(codigo=codigo, defaults={"nome": str(codigo), "categoria": cat})
        self.x, self.y = self.sirene("Xerém(Piauí) - 86"), self.sirene("Santo Antônio_Barreiros - 90")
        self.b = self.sirene("Vila Nova", "Barra Mansa")

    def sirene(self, nome, cidade="Duque de Caxias"):
        return Station.objects.create(source=self.fonte, external_id=f"{log._normaliza(cidade)}|{log._normaliza(nome)}", name=nome, municipality=cidade,
                                      station_type="sirene", latitude=-22.6, longitude=-43.3)

    def acao(self, st, tipo, em):
        AcaoSirene.objects.create(station=st, tipo=tipo, instante=em)

    def evento(self, st, codigo, em):
        e = AlertEvent.objects.create(rule=self.regra, station=st, value=codigo)
        AlertEvent.objects.filter(pk=e.pk).update(triggered_at=em, resolved_at=em + dt.timedelta(minutes=1))


class LogTest(Base):
    PAGINA = pagina(
        linha("15/12/2026 21:40:47", "Duque de Caxias", "Xerém(Piauí) - 86", "Em Espera."),
        linha("15/12/2026 21:34:51", "Duque de Caxias", "Xerém(Piauí) - 86", "Retorno à Normalidade."),
        linha("15/12/2026 08:31:02", "Duque de Caxias", "Sem Cadastro", "Teste de Manutenção."),
        linha("15/12/2026 08:30:00", "Barra Mansa", "Vila Nova", "Ação Nova."),
    )

    def test_le_sem_operador_nem_ip_e_nao_repete(self):
        s = Sessao(self.PAGINA)
        with self.assertLogs("ingestion", "WARNING") as registro:
            self.assertEqual(log.sincronizar(s, dt.date(2026, 12, 15), dt.date(2026, 12, 15)), 2)
            self.assertEqual(log.sincronizar(s, dt.date(2026, 12, 15), dt.date(2026, 12, 15)), 0)
        self.assertEqual(s.pedidos[0], {"dataInicial": "2026-12-15", "dataFinal": "2026-12-15"})
        self.assertEqual(list(AcaoSirene.objects.values_list("station_id", "tipo", "instante")), [(self.x.id, "espera", h(21, 40, 47)), (self.x.id, "retorno", h(21, 34, 51))])
        tudo = repr(log.ler(self.PAGINA)) + "".join(registro.output)
        self.assertNotIn("SECRETO", tudo)
        self.assertNotIn("10.9.8.7", tudo)
        self.assertIn("Ação Nova", tudo)

    def test_falha_fica_anotada_e_nao_levanta(self):
        with self.assertLogs("ingestion", "WARNING"):
            self.assertIsNone(log.sincronizar_recente(Sessao("<h3>IDENTIFIQUE-SE</h3>")))
        self.assertEqual(sirenes.situacao_do_log(), {"em": None, "erro": "RuntimeError"})
        self.assertEqual(log.sincronizar_recente(Sessao(pagina())), 0)
        self.assertEqual((sirenes.situacao_do_log()["erro"], bool(sirenes.situacao_do_log()["em"])), ("", True))

    def test_depois_de_parada_le_desde_a_ultima_leitura(self):
        ha3 = timezone.now() - dt.timedelta(days=3)
        caches["arquivo"].set(sirenes.CHAVE_LEITURA, {"em": ha3.isoformat(), "erro": "x"}, 999)
        s = Sessao(pagina())
        log.sincronizar_recente(s)
        self.assertEqual(s.pedidos[0]["dataInicial"], timezone.localdate(ha3 - dt.timedelta(hours=1)).isoformat())

    def test_importar_historico_so_administrador(self):
        url, corpo = "/api/admin/importar-log-sirenes/", {"de": "2026-12-14", "ate": "2026-12-15"}
        U = get_user_model()
        self.client.force_authenticate(U.objects.create_user("t", password="x"))
        self.assertEqual(self.client.post(url, corpo, format="json").status_code, 403)
        self.client.force_authenticate(U.objects.create_superuser("adm", "a@a.com", "x"))
        self.assertEqual(self.client.post(url, {"de": "2026-01-01", "ate": "2026-12-15"}, format="json").status_code, 400)
        s = Sessao(self.PAGINA)
        with mock.patch("ingestion.connectors.cemaden_rj_sirenes._login", return_value=s):
            r = self.client.post(url, corpo, format="json")
        self.assertEqual((r.status_code, r.data["novos"], len(s.pedidos)), (200, 2, 2))


class CancelaEAudioTest(Base):
    URL = "/api/sirenes/acionamentos/?de=2026-12-15&ate=2026-12-15"

    def test_cancela_fica_fora_da_contagem_e_audio_nao_altera_o_estado(self):
        p = self.sirene("Vale do Cuiabá", "Petrópolis")
        s = Sessao(pagina(
            linha("15/12/2026 10:00:00", "Petrópolis", "Vale do Cuiabá", "Mobilizar."),
            linha("15/12/2026 10:01:00", "Petrópolis", "UPA Centro", "Mobilizar."),
            linha("15/12/2026 10:02:00", "Petrópolis", "Vale do Cuiabá", "Acionar Áudio Personalizado."),
            linha("15/12/2026 10:05:00", "Petrópolis", "Vale do Cuiabá", "Em Espera."),
        ))
        cancelas = log.chaves_de_cancela(s.get(ESTACOES_URL).json())
        dia = dt.date(2026, 12, 15)
        self.assertEqual((log.sincronizar(s, dia, dia, cancelas), log.sincronizar(s, dia, dia, cancelas)), (4, 0))
        self.assertFalse(Station.objects.filter(name="UPA Centro").exists())
        self.client.force_authenticate(get_user_model().objects.create_superuser("adm", "a@a.com", "x"))
        d = self.client.get(self.URL).data
        o = {x["tipo"]: x for x in d["ocorrencias"]}
        self.assertEqual((o["mobilizacao"]["quantidade"], o["mobilizacao"]["sirenes"], o["mobilizacao"]["cancelas"]), (1, [p.name], ["UPA Centro"]))
        self.assertEqual(d["totais"]["mobilizacao"], {"ocorrencias": 1, "comandos": 1, "comandos_de_cancela": 1})
        self.assertEqual((o["audio"]["quantidade"], o["desligar"]["quantidade"]), (1, 1))
        self.assertEqual(sirenes.no_periodo(h(0), h(23))["mobilizacao"], {"Petrópolis": {p.id}})


class ConsultaTest(Base):
    URL = "/api/sirenes/acionamentos/?de=2026-12-15&ate=2026-12-15"

    def setUp(self):
        super().setUp()
        self.client.force_authenticate(get_user_model().objects.create_superuser("adm", "a@a.com", "x"))

    def test_junta_municipio_mostra_desligada_e_nao_repete_o_que_o_painel_viu(self):
        self.acao(self.x, "mobilizacao", h(10))
        self.acao(self.y, "mobilizacao", h(10, 5))
        self.acao(self.x, "espera", h(10, 9))
        self.evento(self.x, 1, h(10, 1))  # o mesmo comando, lido depois pelo painel
        self.evento(self.b, 6, h(12))  # só o painel viu
        self.acao(self.b, "aviso", h(23, dia=14))  # fora do período
        d = self.client.get(self.URL).data
        self.assertEqual([(o["tipo"], o["municipio"], o["quantidade"], o["exata"]) for o in d["ocorrencias"]],
                         [("aviso", "Barra Mansa", 1, False), ("desligar", "Duque de Caxias", 1, True), ("mobilizacao", "Duque de Caxias", 2, True)])
        self.assertEqual(self.client.get(self.URL + "&tipo=aviso").data["totais"], {"aviso": {"ocorrencias": 1, "comandos": 1, "comandos_de_cancela": 0}})

    def test_sirene_que_volta_ao_ar_ainda_mobilizada_nao_e_toque_novo(self):
        """Casos reais de 15/12/2026: o painel reabriu o evento de sirene que continuava mobilizada."""
        self.acao(self.x, "mobilizacao", h(16, 15, 12))
        self.evento(self.x, 1, h(16, 58, 4))
        self.acao(self.x, "espera", h(17, 11, 21))
        self.acao(self.y, "mobilizacao", h(18, 2, 44))
        self.evento(self.y, 1, h(18, 34, 49))
        self.evento(self.y, 1, h(19, 3, 56))
        self.acao(self.y, "retorno", h(21, 34, 29))
        self.evento(self.x, 1, h(20))  # depois de parada, sem comando no log: toque que só o painel viu
        d = self.client.get(self.URL + "&tipo=mobilizacao").data
        self.assertEqual([(o["inicio"], o["exata"]) for o in d["ocorrencias"]], [(h(20), False), (h(18, 2, 44), True), (h(16, 15, 12), True)])

    def test_teste_longo_e_um_so_e_termina_quando_a_ultima_para(self):
        self.acao(self.x, "teste", h(8, 29))
        self.acao(self.x, "espera", h(8, 31))
        self.acao(self.y, "teste", h(11))
        self.acao(self.y, "espera", h(11, 4))
        (o,) = self.client.get(self.URL).data["ocorrencias"]
        self.assertEqual((o["tipo"], o["quantidade"], o["inicio"], o["fim"]), ("teste", 2, h(8, 29), h(11, 4)))

    def test_simulado_e_teste_sao_separados_e_aviso_distante_e_outro(self):
        self.evento(self.x, 3, h(9))
        self.evento(self.y, 5, h(9))
        self.acao(self.b, "aviso", h(14))
        self.acao(self.b, "aviso", h(15))
        self.assertEqual(sorted(o["tipo"] for o in self.client.get(self.URL).data["ocorrencias"]), ["aviso", "aviso", "simulado", "teste"])

    def test_periodo_invalido_e_sem_login(self):
        for q in ("de=2026-12-15&ate=2026-12-14", "de=2026-02-31", "de=2024-01-01&ate=2026-01-01"):
            self.assertEqual(self.client.get(f"/api/sirenes/acionamentos/?{q}").status_code, 400, q)
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.URL).status_code, (401, 403))
