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


class PrazoDaRodadaTest(TransactionTestCase):
    """A hospedagem corta a chamada perto de 180 s: as fontes rápidas vêm antes, e nenhuma tentativa começa tarde demais."""

    def rodar(self, fora):
        """`fora`: trechos dos endereços que respondem 500 (9 s cada). As demais fontes levam 5 s. Devolve [(segundo em que começou, endereço)] e o resultado."""
        relogio, chamadas = [1000.0], []

        def baixar(url, **_):
            chamadas.append((relogio[0] - 1000.0, url.rsplit("/", 1)[-1]))
            r = mock.MagicMock()
            r.__enter__.return_value = r
            falha = any(f in url for f in fora)
            relogio[0] += 9 if falha else 5
            if falha:
                r.raise_for_status.side_effect = alertas.requests.exceptions.HTTPError(response=mock.Mock(status_code=500))
            r.iter_content.return_value = [HIDRO if "municipio_hidro" in url else "<table></table>"]
            return r

        with mock.patch.object(alertas.requests, "get", side_effect=baixar), mock.patch.object(alertas.time, "monotonic", side_effect=lambda: relogio[0]), \
                mock.patch.object(alertas.time, "sleep", side_effect=lambda s: relogio.__setitem__(0, relogio[0] + s)):
            return chamadas, alertas.sync()

    def test_hidrologico_por_municipio_por_ultimo_e_para_no_prazo(self):
        chamadas, resultado = self.rodar(["municipio_hidro"])
        self.assertTrue(all("municipio_hidro" not in u for _, u in chamadas[:5]))
        self.assertGreater(len(chamadas), 5 + 8)
        self.assertLessEqual(chamadas[-1][0], 135)
        self.assertEqual(len(resultado.errors), 1)

    def test_falha_na_fonte_mantem_o_alerta_anterior(self):
        self.rodar([])
        self.rodar(["municipio_hidro"])
        self.assertEqual(RiskAlert.objects.get(municipio="Barra do Piraí").risco, "muito_alto")

    def test_fonte_toda_fora_do_ar_nao_passa_do_limite(self):
        chamadas, resultado = self.rodar(["cemaden/"])
        self.assertLessEqual(chamadas[-1][0], 135)
        self.assertEqual({u for _, u in chamadas if "municipio_hidro" in u}, {"atualizacao_municipio_hidro.php"})
        self.assertEqual(len(resultado.errors), 6)
