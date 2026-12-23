"""22/12/2026: o dados.xml do INEA saiu do ar; as leituras passam a vir das tabelas por região."""

from __future__ import annotations

import datetime as dt
from unittest import mock

from django.test import SimpleTestCase

from ingestion.connectors import inea

LINHA_FLU = (
    '<tr><td>Paracambi</td><td>rio dos Macacos</td><td>Paracambi</td><td></td><td>22/12/2026 21:30</td>'
    "<td>ATEN&Ccedil;&Atilde;O</td><td>0.4</td><td>1.2</td><td>0.2</td><td>0.6</td><td>22</td><td>311.8</td>"
    '<td>0.7</td><td>0.75</td><td>0.72</td><td>0.73</td><td><a href="/dados/regiao/224333320.html">ver</a></td></tr>'
)
LINHA_PLU = (
    "<tr><td>Teresópolis</td><td>-</td><td>Comari</td><td></td><td>22/12/2026 21:00</td><td>Rede básica</td>"
    "<td>0</td><td>-</td><td>0</td><td>0</td><td>0</td><td>171</td><td>-</td><td>-</td><td>-</td><td>-</td><td></td></tr>"
)
LINHA_PARADA = (
    "<tr><td>Petrópolis</td><td>-</td><td>Araras</td><td>Estação Pluviométrica</td><td>08/01/2026 15:00</td>"
    "<td>Rede básica</td><td>3</td><td>-</td><td>SD</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td></td></tr>"
)
CABECALHO = "<tr><td>Último</td><td>1h</td><td>4h</td><td>24h</td><td>96h</td><td>30d</td></tr>"


class _Resp:
    def __init__(self, corpo: str):
        self.content = corpo.encode("utf-8")

    def raise_for_status(self):
        return None


class LeiturasPorRegiaoTests(SimpleTestCase):
    def _get(self, url, **_kw):
        if url.endswith("guandu.php"):
            return _Resp("<table>" + CABECALHO + LINHA_FLU + LINHA_PLU + LINHA_PARADA + "</table>")
        return _Resp("<table></table>")

    def test_le_colunas_como_o_xml(self):
        agora = dt.datetime(2026, 12, 23, 1, 0, tzinfo=dt.timezone.utc)
        with mock.patch.object(inea.requests, "get", side_effect=self._get), mock.patch.object(inea.dt, "datetime", wraps=dt.datetime) as fdt:
            fdt.now.return_value = agora
            fdt.strptime = dt.datetime.strptime
            linhas = inea._fetch_leituras_regioes()
        self.assertEqual(set(linhas), {"PARACAMBI", "COMARI", "ARARAS"})
        a = linhas["ARARAS"]
        self.assertTrue(a["desatualizada"])
        self.assertIsNone(a["data_hora"])
        self.assertIsNone(a["chuva_mm"])
        p = linhas["PARACAMBI"]
        self.assertEqual(p["tipo"], "Plu/Flu")
        self.assertEqual(p["codigo"], "224333320")
        self.assertEqual(p["chuva_mm"], 0.4)
        self.assertEqual(p["nivel_m"], 0.7)
        self.assertEqual(p["acc"], {"1": 1.2, "4": 0.2, "24": 0.6, "96": 22.0, "720": 311.8})
        self.assertEqual(p["data_hora"], dt.datetime(2026, 12, 23, 0, 30, tzinfo=dt.timezone.utc))
        c = linhas["COMARI"]
        self.assertEqual(c["tipo"], "Plu")
        self.assertIsNone(c["nivel_m"])
        self.assertIsNone(c["acc"]["1"])

    def test_xml_fora_do_ar_cai_nas_regioes(self):
        inea._cache.clear()
        with mock.patch.object(inea, "_fetch_xml", side_effect=RuntimeError("404")), mock.patch.object(
            inea.requests, "get", side_effect=self._get
        ):
            linhas = inea._fetch_leituras()
        inea._cache.clear()
        self.assertIn("PARACAMBI", linhas)

    def test_todas_as_regioes_falhando_levanta_erro(self):
        def falha(*_a, **_k):
            raise OSError("sem rede")

        with mock.patch.object(inea.requests, "get", side_effect=falha):
            with self.assertRaises(RuntimeError):
                inea._fetch_leituras_regioes()
