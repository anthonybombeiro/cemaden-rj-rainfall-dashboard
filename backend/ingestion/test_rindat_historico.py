import datetime as dt
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from ingestion import rindat_historico as r

CHEIO = b"\x89PNG" + b"x" * 300
VAZIO = b"\x89PNG" + b"x" * 112


def bloco(item):
    produto, x, y = item
    return produto, f"{x}_{y}", CHEIO if (produto, x, y) == ("raios0015", 46, 54) else VAZIO


class HistoricoRindatTest(SimpleTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name)
        config = override_settings(SEIRHI_DIR=tmp.name)
        config.enable()
        self.addCleanup(config.disable)

    def rodar(self, *horas):
        with patch.object(r, "_hora_da_leitura", side_effect=horas), patch.object(r, "_bloco", bloco):
            return r.sincronizar()

    def indice(self):
        return json.loads((self.site / "rindat-historico/historico.json").read_text())["leituras"]

    def test_guarda_so_os_blocos_com_raios_e_as_sete_ultimas_leituras(self):
        horas = [dt.datetime(2027, 1, 2, 10) + dt.timedelta(minutes=15 * i) for i in range(9)]
        for h in horas:
            self.rodar(h, h)
        self.assertEqual([x["pasta"] for x in self.indice()], [f"{h:%Y%m%d%H%M}" for h in horas[2:]])
        pastas = sorted(p.name for p in (self.site / "rindat-historico").iterdir() if p.is_dir())
        self.assertEqual(pastas, [x["pasta"] for x in self.indice()])
        self.assertEqual(self.indice()[-1]["blocos"]["raios0015"], ["46_54"])
        self.assertEqual([p.name for p in (self.site / "rindat-historico" / pastas[-1]).iterdir()], ["raios0015_46_54.png"])

    def test_leitura_repetida_ou_que_mudou_no_meio_nao_grava(self):
        h = dt.datetime(2027, 1, 2, 10)
        self.assertIn("mudou", self.rodar(h, h + dt.timedelta(minutes=15)))
        self.assertFalse((self.site / "rindat-historico").exists())
        self.rodar(h, h)
        self.assertIsNone(self.rodar(h))

    @override_settings(SEIRHI_DIR="/nao-existe")
    def test_fora_do_servidor_nao_faz_nada(self):
        self.assertIsNone(r.sincronizar())
