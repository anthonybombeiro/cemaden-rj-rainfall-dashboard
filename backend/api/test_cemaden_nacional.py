"""Cemaden Nacional em Alertas: leitura dos alertas e da previsão, chave de ligar, falha da fonte e o que não pode mudar (ressaca)."""
from __future__ import annotations

import datetime as dt
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import caches
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from core.models import AvisoMauTempo
from ingestion.connectors import cemaden_nacional_alertas as cn

BRUTO = {"atualizado": "30-12-2026 23:00:04 UTC", "alertas": [
    {"cod_alerta": 1, "datahoracriacao": "2026-12-30 10:00:00.1", "ult_atualizacao": "2026-12-30 11:00:00.1", "codibge": 3303906, "evento": "Movimentos de Massa - Moderado", "nivel": "Moderado", "status": 1, "uf": "RJ", "municipio": "PETRÓPOLIS", "latitude": -22.5, "longitude": -43.2},
    {"cod_alerta": 2, "datahoracriacao": "2026-12-29 10:00:00.1", "ult_atualizacao": None, "codibge": 4306601, "evento": "Risco Hidrológico - Muito Alto", "nivel": "Muito Alto", "status": 1, "uf": "RS", "municipio": "DOM PEDRITO", "latitude": None, "longitude": None},
]}
ITEM = "31-12-2026-previsao-de-riscos-geo-hidrologicos"
LISTA = f'<li><div class="subtitulo-noticia">ATUALIZAÇÃO MADRUGADA</div><h2 class="titulo"><a href="{cn.URL_PREVISAO}/{ITEM}">31/12/2026 - Previsão</a></h2></li><h2 class="titulo"><a href="{cn.URL_PREVISAO}/{ITEM}">repetido</a></h2><h2 class="titulo"><a href="https://exemplo.org/outra">Outra</a></h2>'
PAGINA = f"""<h1 class="documentFirstHeading">31/12/2026 - Previsão</h1><span class="documentPublished"><span class="value">30/12/2026 15h31</span></span>
<div property="rnews:articleBody"><p><span><br/></span></p><p><strong>Risco Hidrológico</strong></p><ul><li><p><strong>Região Sudeste:</strong><span> Rio de Janeiro</span></p></li></ul>
<p>Considera-se <strong>ALTA</strong><span> a possibilidade</span><script>x</script></p>
<p><span><dl><dt><a href="/cemaden/pt-br/assuntos/riscos-geo-hidrologicos/{ITEM}/a.png"><img src="x"/></a></dt><dd>Figura 1</dd></dl></span></p>
<p><dl><dt><a href="https://exemplo.org/b.png"><img src="x"/></a></dt></dl></p><p class="callout">Convite</p></div>"""


class LeituraTest(SimpleTestCase):
    def test_alertas(self):
        a = cn.converter_alertas(BRUTO)["alertas"]
        self.assertEqual([x["codigo"] for x in a], [2, 1])  # mais grave primeiro
        self.assertEqual((a[0]["tipo"], a[0]["nivel"], a[0]["evento"], a[0]["latitude"]), ("hidrologico", "muito_alto", "Risco Hidrológico", None))
        self.assertEqual((a[1]["tipo"], a[1]["aberto_em"], a[1]["codibge"]), ("geologico", "2026-12-30 10:00", "3303906"))

    def test_formato_inesperado_nao_vira_lista_vazia(self):
        for ruim in ({}, [], {"alertas": None}):
            with self.assertRaises(ValueError):
                cn.converter_alertas(ruim)

    def test_lista(self):
        self.assertEqual(cn.ler_lista(LISTA), [{"item": ITEM, "titulo": "31/12/2026 - Previsão", "atualizacao": True}])

    def test_boletim(self):
        b = cn.ler_boletim(PAGINA, ITEM)
        self.assertEqual([x["tipo"] for x in b["blocos"]], ["titulo", "topico", "texto", "figura"])  # sem convite nem figura de outro site
        self.assertTrue(b["rj"]["hidrologico"]["cita"])
        self.assertEqual(b["publicado"], "30/12/2026 15h31")
        self.assertTrue(b["blocos"][3]["url"].startswith("https://www.gov.br/cemaden/"))
        self.assertFalse(cn.ler_boletim(PAGINA.replace("Rio de Janeiro", "São Paulo"), ITEM)["rj"]["hidrologico"]["cita"])

    def test_regioes_do_rj_no_texto(self):
        """Frases reais dos boletins de 03/12, 04/12 e 08/11/2026 (encurtadas)."""
        def bloco(texto, tipo="texto"):
            return {"tipo": tipo, "texto": texto}

        r = cn.resumo_rj([
            bloco("Risco Hidrológico", "titulo"),
            bloco("Considera-se MODERADA a possibilidade de eventos nas Regiões Geográficas Intermediárias de São Paulo (SP); Volta Redonda-Barra Mansa, Rio de Janeiro, Macaé-Rio das Ostras-Cabo Frio e Petrópolis (RJ), devido à chuva em Campos dos Goytacazes."),
            bloco("Considera-se MUITO ALTA a possibilidade na Região Geográfica Intermediária de Petrópolis (RJ), em decorrência da chuva."),
            bloco("Risco Geológico", "titulo"),
            bloco("Região Sudeste: Rio de Janeiro e Minas Gerais", "topico"),
            bloco("Considera-se ALTA a possibilidade nas Regiões Geográficas Intermediárias de Juiz de Fora (MG), devido à chuva. Destacam-se municípios do estado do Rio de Janeiro."),
        ])
        self.assertEqual(r["hidrologico"]["regioes"], {"Rio de Janeiro": "moderado", "Volta Redonda - Barra Mansa": "moderado", "Petrópolis": "muito_alto", "Macaé - Rio das Ostras - Cabo Frio": "moderado"})
        self.assertEqual(r["geologico"]["regioes"], {})  # cita o estado sem dizer a região: o mapa não é pintado
        self.assertTrue(r["geologico"]["cita"])
        self.assertEqual(len(r["geologico"]["textos"]), 1)

    def test_titulo_com_erro_de_digitacao(self):
        """O boletim da tarde de 27/12/2026 saiu com "Risco Hidológico"."""
        for texto, parte in (("Risco Hidológico", "hidrologico"), ("Riscos Hidrológicos:", "hidrologico"), ("Risco Geologíco", "geologico"), ("Risco Geólgico", "geologico"),
                             ("Riscos Geo-Hidrológicos", None), ("Risco de chuva", None), ("Risco Hidrológico " + "x" * 60, None)):
            self.assertEqual(cn._parte_do_titulo(texto), parte, texto)


@override_settings(CEMADEN_NACIONAL_ALERTAS_LIGADO=True)
class RotasTest(APITestCase):
    def setUp(self):
        caches["arquivo"].clear()
        self.client.force_login(get_user_model().objects.create_user("consulta", password="x"))

    def test_exige_login(self):
        self.client.logout()
        for rota in ("alertas", "previsao"):
            self.assertIn(self.client.get(f"/api/cemaden-nacional/{rota}/").status_code, (401, 403))

    def test_desligado_nao_consulta_a_fonte(self):
        with override_settings(CEMADEN_NACIONAL_ALERTAS_LIGADO=False), patch.object(cn.requests, "get") as get:
            self.assertFalse(self.client.get("/api/cemaden-nacional/alertas/").json()["ligado"])
        get.assert_not_called()

    def test_uma_leitura_serve_a_todos(self):
        with patch.object(cn, "buscar_alertas", return_value=cn.converter_alertas(BRUTO)) as buscar:
            for _ in range(3):
                self.assertEqual(len(self.client.get("/api/cemaden-nacional/alertas/").json()["alertas"]), 2)
        buscar.assert_called_once()

    def test_fonte_fora_do_ar(self):
        with patch.object(cn, "buscar_alertas", side_effect=OSError("fora")) as buscar:
            for _ in range(2):
                self.assertEqual(self.client.get("/api/cemaden-nacional/alertas/").status_code, 502)
        buscar.assert_called_once()
        with patch("api.cemaden_nacional_views.VALIDADE_FALHA_S", -1), patch.object(cn, "buscar_alertas", return_value=cn.converter_alertas(BRUTO)):
            self.assertEqual(self.client.get("/api/cemaden-nacional/alertas/").status_code, 200)  # voltou: não espera os 5 min

    def test_previsao_so_abre_boletim_da_lista(self):
        with patch.object(cn, "_pagina", side_effect=[LISTA, PAGINA]) as pagina:
            r = self.client.get("/api/cemaden-nacional/previsao/").json()
            self.assertEqual(r["boletim"]["item"], ITEM)
            self.assertEqual(self.client.get("/api/cemaden-nacional/previsao/?item=../outra").status_code, 404)
        self.assertEqual(pagina.call_count, 2)

    def test_ressaca_da_marinha_segue_igual(self):
        """A tela mudou de lugar; a rota dos avisos da Marinha e a ressaca do briefing não."""
        from core.briefing import _texto_ressaca

        agora = timezone.now()
        AvisoMauTempo.objects.create(numero_externo="9/2026", area="DELTA", tipo="RESSACA", categoria="ressaca", descricao="RESSACA ENTRE X E Y.", emitido_em=agora, valido_ate=agora + dt.timedelta(days=1))
        r = self.client.get("/api/avisos-mau-tempo/?ativo=true").json()
        self.assertEqual([a["categoria"] for a in r["results"]], ["ressaca"])
        self.assertIn("9/2026", _texto_ressaca(agora, agora + dt.timedelta(hours=12)))
