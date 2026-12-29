from unittest import mock

from django.db import connection
from django.test import TransactionTestCase

from core.models import RiskAlert
from ingestion.connectors import cemaden_rj_alertas as alertas

HIDRO = "<table><tr>" + "".join(f"<td>{c}</td>" for c in ("1", "SUL I", "Barra do Piraí", "7", "1", "MUITO ALTO", "29/12/2026", "10:00:00", "2026", "x", "29/12/2026", "10:05:00", "2026", "y", "z")) + "</tr></table>"


class ConexaoDuranteDownloadTest(TransactionTestCase):
    def test_banco_solto_em_cada_download_e_grava_depois(self):
        abertas = []

        def baixar(url, **_):
            abertas.append(connection.connection is not None)
            r = mock.MagicMock()
            r.__enter__.return_value = r
            r.iter_content.return_value = [HIDRO if "municipio_hidro" in url else "<table></table>"]
            return r

        with mock.patch.object(alertas.requests, "get", side_effect=baixar), mock.patch.object(connection, "close", side_effect=lambda: setattr(connection, "connection", None)) as fechar:
            aberta = connection.connection
            resultado = alertas.sync()
        self.assertEqual((abertas, fechar.call_count, resultado.errors), ([False] * 6, 6, []))
        self.assertEqual(RiskAlert.objects.get(municipio="Barra do Piraí").risco, "muito_alto")
        del aberta
