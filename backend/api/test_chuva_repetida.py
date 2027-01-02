"""Chuva que voltava todo dia no mesmo horário (02/01/2027) e a limpeza do que ficou gravado."""
import datetime as dt
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import caches
from django.test import SimpleTestCase, TestCase

from core.limpeza_chuva_repetida import desfazer, limpar
from core.models import ChuvaDiaria, Reading, Source, Station
from core.reconciliacao_chuva import TZ, ajustar_leituras_novas, chuva_do_intervalo, fechar_pendentes


def L(d, h, m=0):
    return dt.datetime(2026, 12, d, h, m, tzinfo=TZ)


class RegraTest(SimpleTestCase):
    def test_sem_subida_e_oficial_zerado_nao_e_chuva(self):
        self.assertEqual(chuva_do_intervalo(0.0, 0.0, 18.869, 0.0), 0.0)

    def test_subida_do_oficial_nunca_e_cortada(self):
        # a chuva velha ainda está na nossa soma, mas o oficial subiu 5: chove agora
        self.assertEqual(chuva_do_intervalo(5.0, 0.0, 0.0, 18.9), 5.0)

    def test_chuva_nova_escondida_pela_que_saiu_conta(self):
        # saíram 10 e entraram 12: o oficial só sobe 2
        self.assertEqual(chuva_do_intervalo(12.0, 10.0, 10.0, 0.0), 12.0)


class Base(TestCase):
    def setUp(self):
        caches["arquivo"].clear()
        self.src = Source.objects.create(slug="cemaden_mctic", name="CEMADEN")
        self.st = self._estacao("7584")

    def _estacao(self, ext):
        return Station.objects.create(source=self.src, external_id=ext, name=ext, municipality="Rio Bonito", station_type="pluviometrica", latitude=-22.7, longitude=-42.6)

    def _l(self, t, v, a24, a48=None, st=None):
        return Reading.objects.create(station=st or self.st, reading_type="chuva_mm", value=v, timestamp=t, raw_payload={"ultimovalor": 0, "acc24hr": a24, "acc48hr": a24 if a48 is None else a48})

    def _soma(self, d):
        return round(sum(Reading.objects.filter(station=self.st, timestamp__gt=L(d, 0), timestamp__lte=L(d + 1, 0)).values_list("value", flat=True)), 2)


class AoVivoRepetidaTest(Base):
    def test_chuva_antiga_nao_volta_no_dia_seguinte(self):
        """A fonte tirou os 18,9 da janela às 15h20; nós os tínhamos gravados às 16h20."""
        self._l(L(18, 16, 20), 18.9, 18.9)
        for d, h, a24 in ((19, 14, 18.9), (19, 15, 0), (19, 16, 0), (20, 14, 0), (20, 15, 0), (20, 16, 0)):
            if h == 14 and d == 20:
                self._l(L(20, 11, 20), 0, 0)
            nova = self._l(L(d, h, 20), 0, a24 or "-")
            ajustar_leituras_novas("cemaden_mctic", [({"reading_type": "chuva_mm", "raw_payload": nova.raw_payload}, nova)])
        self.assertEqual((self._soma(18), self._soma(19), self._soma(20)), (18.9, 0, 0))


class FechamentoParadasTest(Base):
    def test_estacao_parada_nao_gasta_o_limite_da_rodada(self):
        viva = self._estacao("9999")  # id maior que o da parada
        self._l(L(17, 0), 0, 0, st=viva)
        self._l(L(1, 12), 0, 0)
        with mock.patch("django.utils.timezone.now", return_value=L(17, 1, 30)):
            self.assertEqual(fechar_pendentes("cemaden_mctic", limite=1)["fechados"], 1)
        self.assertEqual(ChuvaDiaria.objects.get().station, viva)


class LimpezaTest(Base):
    AGORA = L(22, 6)

    def setUp(self):
        super().setUp()
        # 18/12: chuva real de 18,9. 19 a 21/12: repetição gravada, com a fonte em zero. 20/12 teve ainda 4,0 reais às 10h20.
        for d in (18, 19, 20, 21):
            for h in range(24):
                t = L(d, h, 20)
                a24 = 18.9 if L(18, 16) < t < L(19, 16) else 4.0 if L(20, 10) < t < L(21, 10) else 0
                a48 = 22.9 if L(20, 10) < t < L(20, 16) else 18.9 if L(18, 16) < t < L(20, 16) else 4.0 if L(20, 10) < t < L(22, 10) else 0
                v = 18.9 if h == 16 else 4.0 if (d, h) in ((20, 10), (21, 10)) else 0
                self._l(t, v, a24, a48)

    def _valores(self):
        return list(Reading.objects.order_by("id").values_list("value", "raw_payload"))

    def test_simulacao_conta_e_nao_grava(self):
        antes = self._valores()
        r = limpar(self.st, dt.date(2026, 12, 18), agora=self.AGORA)
        self.assertEqual(self._valores(), antes)
        self.assertFalse(ChuvaDiaria.objects.exists())
        self.assertAlmostEqual(r["mm_retirados"], 60.7, places=1)
        self.assertEqual([d["data"][-2:] for d in r["dias"]], ["19", "20", "21"])

    def test_limpa_guarda_o_valor_antigo_e_desfaz(self):
        antes = self._valores()
        r = limpar(self.st, dt.date(2026, 12, 18), aplicar=True, agora=self.AGORA)
        self.assertEqual([self._soma(d) for d in (18, 19, 20, 21)], [18.9, 0, 4.0, 0])
        self.assertEqual(Reading.objects.get(timestamp=L(20, 10, 20)).value, 4.0)  # a chuva real fica no horário dela
        self.assertEqual(limpar(self.st, dt.date(2026, 12, 18), aplicar=True, agora=self.AGORA)["leituras"], 0)  # repetir não muda
        self.assertEqual(desfazer(self.st, dt.date(2026, 12, 18), aplicar=True)["leituras"], r["leituras"])
        self.assertEqual(self._valores(), antes)

    def test_rota_so_para_administrador_e_simula_por_padrao(self):
        antes = self._valores()
        U = get_user_model()
        corpo = {"acao": "chuva_repetida", "fonte": "cemaden_mctic", "desde": "2026-12-18"}
        self.client.force_login(U.objects.create_user("plantao", password="x"))
        self.assertEqual(self.client.post("/api/admin/auditoria-chuva/", corpo, content_type="application/json").status_code, 403)
        self.client.force_login(U.objects.create_superuser("adm", password="x"))
        r = self.client.post("/api/admin/auditoria-chuva/", corpo, content_type="application/json")
        self.assertEqual((r.status_code, r.json()["aplicado"], r.json()["proximo_offset"]), (200, False, None))
        self.assertEqual(self._valores(), antes)
        self.assertEqual(self.client.post("/api/admin/auditoria-chuva/", {**corpo, "fonte": "inmet"}, content_type="application/json").status_code, 400)
