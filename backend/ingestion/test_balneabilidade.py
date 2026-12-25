"""Cópia do boletim de balneabilidade do INEA: baixa, não repete, tenta de novo e nunca troca o arquivo bom por um ruim."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import tempfile
from pathlib import Path
from unittest import mock

import requests
from django.test import SimpleTestCase, override_settings

from ingestion import balneabilidade as b

LINK = "https://www.inea.rj.gov.br/wp-content/uploads/2026/12/Site-Boletim-de-Balneabilidade-do-Estado-do-RJ-18-12.pdf"
PDF = b"%PDF-1.7 boletim de teste %%EOF"


def _pagina(link=LINK):
    return mock.Mock(text=f'<a href="{link}">Boletim</a>')


def _pdf(conteudo=PDF, tamanho=None, modificado="Fri, 18 Dec 2026 18:00:00 GMT"):
    r = mock.MagicMock(headers={"Content-Length": str(tamanho or len(conteudo)), "Last-Modified": modificado})
    r.iter_content.side_effect = lambda n: iter([conteudo])
    r.__enter__.return_value = r
    return r


class BalneabilidadeTests(SimpleTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.pasta = Path(tmp.name) / "balneabilidade"
        cfg = override_settings(BALNEABILIDADE_DIR=str(self.pasta))
        cfg.enable()
        self.addCleanup(cfg.disable)

    def _rodar(self, *respostas):
        with mock.patch("ingestion.balneabilidade.requests.get", side_effect=respostas) as get:
            return b.sincronizar_se_vencido(), get.call_count

    def _estado(self):
        return json.loads((self.pasta / "estado.json").read_text(encoding="utf-8"))

    def _envelhecer(self, horas):
        e = self._estado()
        e["tentado_em"] = (b._agora() - dt.timedelta(hours=horas)).isoformat()
        (self.pasta / "estado.json").write_text(json.dumps(e), encoding="utf-8")

    def test_baixa_e_registra_o_boletim(self):
        self.assertEqual(self._rodar(_pagina(), _pdf())[0], "boletim novo baixado")
        e = self._estado()
        self.assertEqual((self.pasta / "boletim.pdf").read_bytes(), PDF)
        self.assertEqual((e["url"], e["sha256"], e["erro"]), (LINK, hashlib.sha256(PDF).hexdigest(), ""))
        self.assertTrue(e["verificado_em"])

    def test_so_volta_ao_inea_depois_de_6_horas_e_nao_baixa_o_mesmo_pdf(self):
        self._rodar(_pagina(), _pdf())
        self.assertEqual(self._rodar(), (None, 0))
        self._envelhecer(7)
        mesmo = _pdf()
        self.assertEqual(self._rodar(_pagina(), mesmo)[0], "sem boletim novo")
        mesmo.iter_content.assert_not_called()

    def test_falha_de_rede_guarda_o_pdf_bom_e_tenta_de_novo_em_1_hora(self):
        self._rodar(_pagina(), _pdf())
        antes = self._estado()["verificado_em"]
        self._envelhecer(7)
        self.assertEqual(self._rodar(requests.ConnectTimeout("x"))[0], "falhou (ConnectTimeout)")
        self.assertEqual(self._estado()["verificado_em"], antes)
        self.assertEqual((self.pasta / "boletim.pdf").read_bytes(), PDF)
        self.assertEqual(self._rodar(), (None, 0))
        self._envelhecer(1.1)
        self.assertEqual(self._rodar(_pagina(), _pdf())[0], "sem boletim novo")

    def test_nao_aceita_pdf_cortado_nem_pagina_de_erro(self):
        self._rodar(_pagina(), _pdf())
        for ruim in (_pdf(PDF + b"x", tamanho=9999), _pdf(b"<html>bloqueado</html>")):
            self._envelhecer(7)
            self.assertIn("falhou", self._rodar(_pagina(), ruim)[0])
            self.assertEqual((self.pasta / "boletim.pdf").read_bytes(), PDF)
            self.assertFalse((self.pasta / "boletim.pdf.tmp").exists())

    def test_so_segue_link_do_proprio_inea(self):
        saida, chamadas = self._rodar(_pagina("https://exemplo.com/Boletim-de-Balneabilidade.pdf"))
        self.assertIn("fora do site do INEA", saida)
        self.assertEqual(chamadas, 1)

    def test_desligado_fora_do_servidor(self):
        with override_settings(BALNEABILIDADE_DIR="/pasta/que/nao/existe/balneabilidade"):
            self.assertEqual(self._rodar(), (None, 0))
