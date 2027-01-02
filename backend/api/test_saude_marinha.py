"""A coleta da Marinha (avisos de mau tempo e ressaca) na faixa "Fontes" do painel."""
import datetime as dt
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from core.models import AvisoMauTempo, Source
from ingestion.connectors import marinha_avisos

AVISO = "AVISO NR 9/2026 AVISO DE RESSACA EMITIDO ÀS 1300Z - QUI - 31/DEZ/2026 RESSACA ENTRE X E Y. VÁLIDO ATÉ 021200Z."


def pagina(*paragrafos):
    corpo = "".join(f"<p>{p}</p>" for p in ("ÁREA DELTA", *paragrafos))
    return Mock(text=f'<div id="block-govbr-govbr-theme-system-main">{corpo}</div>', raise_for_status=Mock())


class SaudeMarinhaTest(APITestCase):
    def setUp(self):
        self.client.force_login(get_user_model().objects.create_user("consulta", password="x"))

    def coletar(self, **kw):
        with patch.object(marinha_avisos.requests, "get", **kw):
            return marinha_avisos.sync()

    def marinha(self):
        r = self.client.get("/api/fontes/saude/").json()
        return next(f for f in r["fontes"] if f["slug"] == "marinha_avisos"), r["resumo"]["fontes_atrasadas"]

    def envelhecer(self):
        Source.objects.filter(slug="marinha_avisos").update(last_ingested_at=timezone.now() - dt.timedelta(minutes=91))

    def test_coleta_em_dia(self):
        self.assertEqual(self.coletar(return_value=pagina(AVISO)).errors, [])
        self.assertEqual(AvisoMauTempo.objects.get().numero_externo, "9/2026")
        fonte, atrasadas = self.marinha()
        self.assertEqual((fonte["atrasada"], fonte["limite_min"], atrasadas), (False, 90, 0))

    def test_pagina_sem_aviso_nao_e_falha(self):
        self.coletar(return_value=pagina("NÃO HÁ AVISOS EM VIGOR."))
        self.assertFalse(self.marinha()[0]["atrasada"])

    def test_falha_acende_a_faixa_e_a_volta_apaga(self):
        self.coletar(return_value=pagina(AVISO))
        self.envelhecer()
        self.coletar(side_effect=marinha_avisos.requests.ConnectionError("fora do ar"))
        fonte, atrasadas = self.marinha()
        self.assertEqual((fonte["atrasada"], atrasadas), (True, 1))
        self.assertIn("fora do ar", fonte["erro"])
        self.coletar(return_value=pagina(AVISO))
        fonte, atrasadas = self.marinha()
        self.assertEqual((fonte["atrasada"], fonte["erro"], atrasadas), (False, "", 0))

    def test_aviso_que_o_leitor_nao_entende(self):
        """Mudança no formato da página não pode passar por "nenhum aviso". Os que foram lidos são gravados."""
        self.coletar(return_value=pagina(AVISO))
        self.envelhecer()
        self.coletar(return_value=pagina(AVISO, "AVISO NR 10/2026 RESSACA, NOVO FORMATO"))
        fonte, _ = self.marinha()
        self.assertTrue(fonte["atrasada"])
        self.assertIn("10/2026", fonte["erro"])
        self.assertEqual(AvisoMauTempo.objects.count(), 1)
