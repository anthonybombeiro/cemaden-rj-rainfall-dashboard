"""23/12/2026: preenchimento da lacuna do INEA de 22/12 pelas páginas das estações."""

from __future__ import annotations

import datetime as dt

from django.test import TestCase

from core.models import AcumuladoOficial, ChuvaDiaria, Reading, Source, Station
from core.reconciliacao_chuva import TZ
from ingestion import inea_preenchimento as pre


def _linha(data, chuva, a1, a4, a24, a96, a30, nivel):
    return "<tr>" + "".join(f"<td>{v}</td>" for v in (data, chuva, a1, a4, a24, a96, a30, nivel)) + "</tr>"


PAGINA = "<table><tr><th>Data e Hora</th><th>Chuva</th><th>Nível</th></tr>" + "".join([
    _linha("22/12/2026 22:00", "0.0", "0.0", "0.0", "2.0", "21", "311", "0.79"),
    _linha("22/12/2026 10:45", "0.6", "1.0", "1.0", "2.0", "21", "311", "0.85"),
    _linha("22/12/2026 10:30", "0.4", "0.4", "0.4", "1.4", "20", "310", "0.83"),
    _linha("22/12/2026 10:15", "Dado Nulo", "0.0", "0.0", "1.0", "20", "310", "Dado Nulo"),
    _linha("22/12/2026 10:00", "0.0", "0.0", "0.0", "1.0", "20", "310", "0.82"),
]) + "</table>"


def _utc(h, m, dia=22):
    return dt.datetime(2026, 12, dia, h, m, tzinfo=TZ).astimezone(dt.timezone.utc)


class PreenchimentoIneaTests(TestCase):
    def setUp(self):
        fonte = Source.objects.create(slug="inea", name="INEA")
        self.st = Station.objects.create(
            source=fonte, external_id="PARACAMBI", name="Paracambi", latitude=-22.6, longitude=-43.7,
            raw_metadata={"codigo_pagina_inea": "224333320", "tipo_inea": "Plu/Flu"},
        )
        for ts, v, a24 in ((_utc(10, 0), 0.0, 1.0), (_utc(22, 0), 0.6, 2.0), (_utc(0, 0, 23), 0.0, 2.0)):
            Reading.objects.create(station=self.st, reading_type="chuva_mm", value=v, timestamp=ts, raw_payload={"acc": {"24": a24}})
        self.ini, self.fim = _utc(9, 0), _utc(23, 0)

    def test_simulacao_nao_grava(self):
        r = pre.preencher_estacao(self.st, self.ini, self.fim, aplicar=False, html=PAGINA)
        self.assertEqual((r["chuva"], r["nivel"]), (2, 4))
        self.assertEqual(Reading.objects.count(), 3)

    def test_grava_so_a_lacuna_e_fecha_o_dia_no_oficial(self):
        r = pre.preencher_estacao(self.st, self.ini, self.fim, html=PAGINA)
        self.assertEqual((r["chuva"], r["nivel"]), (2, 4))  # 10h00 e 22h00 já existiam; 10h15 é "Dado Nulo"
        novas = Reading.objects.filter(raw_payload__fonte_inea="dados/regiao/224333320.html", reading_type="chuva_mm")
        self.assertEqual(sorted(n.timestamp for n in novas), [_utc(10, 30), _utc(10, 45)])
        self.assertEqual(novas.get(timestamp=_utc(10, 45)).raw_payload["acc"]["24"], 2.0)
        dia = Reading.objects.filter(reading_type="chuva_mm", timestamp__gt=_utc(0, 0), timestamp__lte=_utc(0, 0, 23))
        self.assertAlmostEqual(sum(dia.values_list("value", flat=True)), 2.0)  # soma do dia = 24 h oficial da meia-noite
        self.assertEqual(ChuvaDiaria.objects.get(station=self.st).origem, "oficial_24")
        self.assertEqual(Reading.objects.filter(reading_type="nivel_m").count(), 4)
        self.assertEqual(AcumuladoOficial.objects.filter(referencia=_utc(10, 0)).count(), 3)
        # segunda passada não duplica nada
        r2 = pre.preencher_estacao(self.st, self.ini, self.fim, html=PAGINA)
        self.assertEqual((r2["chuva"], r2["nivel"]), (0, 0))

    def test_sem_codigo_pula(self):
        self.st.raw_metadata = {}
        self.assertEqual(pre.preencher_estacao(self.st, self.ini, self.fim, html=PAGINA)["pulada"], "sem código da página")

    def test_pagina_real_tem_as_colunas(self):
        linhas = pre._linhas_pagina(PAGINA)
        self.assertEqual(len(linhas), 5)
        self.assertIsNone(linhas[3]["chuva_mm"])
        self.assertEqual(linhas[1]["acc"], {"1": 1.0, "4": 1.0, "24": 2.0, "96": 21.0, "720": 311.0})
