import datetime as dt
from importlib import import_module

from django.apps import apps
from django.test import TestCase
from django.utils import timezone

from core.models import Reading, Source, Station
from ingestion.connectors import ana_hidroweb as ana


def item(codigo, tipo, lat, lon, nome="Porciuncula"):
    return {"external_id": codigo, "name": nome, "station_type": tipo, "latitude": lat, "longitude": lon, "raw_metadata": {"operadora": "SGB-CPRM"}}


class ParesAnaTest(TestCase):
    def test_par_dos_dois_lados_do_arredondamento_vira_um(self):
        saida = ana.consolidar_pares([
            item("2042027", Station.StationType.PLUVIOMETRICA, -20.9692, -42.0517),
            item("58934000", Station.StationType.HIDROLOGICA, -20.9614, -42.0378),
            item("99999999", Station.StationType.HIDROLOGICA, -21.30, -42.05),  # mesmo nome, longe: outra estação
        ])
        self.assertEqual([e["external_id"] for e in saida], ["58934000", "99999999"])
        self.assertEqual(saida[0]["raw_metadata"]["codigos_ana"], ["2042027", "58934000"])

    def test_migracao_leva_o_que_falta_e_apaga_o_repetido(self):
        fonte, _ = Source.objects.get_or_create(slug="ana", defaults={"name": "ANA"})
        repetida, certa = (
            Station.objects.create(source=fonte, external_id=c, name="Porciuncula", latitude=-20.96, longitude=-42.04) for c in ("2042027", "58934000")
        )
        agora = timezone.now()
        for estacao, quando in ((repetida, agora), (certa, agora), (repetida, agora - dt.timedelta(hours=1))):
            Reading.objects.create(station=estacao, reading_type=Reading.ReadingType.CHUVA_MM, value=1.0, timestamp=quando)
        import_module("core.migrations.0042_juntar_porciuncula_ana").junta(apps, None)
        self.assertFalse(Station.objects.filter(external_id="2042027").exists())
        self.assertEqual(Reading.objects.filter(station=certa).count(), 2)
