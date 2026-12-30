import datetime as dt
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from core.models import Source, Station

URL = "/api/sirenes/relogio/"
CHAVE = "chave-de-teste"


@override_settings(SIRENES_RELOGIO_CHAVE=CHAVE, ADMIN_TRIGGER_SECRET="outro-segredo")
class SirenesRelogioTest(TestCase):
    """Agendador externo das sirenes (30/12/2026): a chave só atualiza as sirenes."""

    def setUp(self):
        fonte = Source.objects.create(slug="cemaden_rj_sirenes", name="Sirenes")
        self.sirene = Station.objects.create(source=fonte, external_id="1", name="Sirene 1", latitude=-22.9, longitude=-43.2)
        p = mock.patch("ingestion.connectors.cemaden_rj_sirenes.sync")
        self.sync = p.start()
        self.addCleanup(p.stop)

    def idade(self, segundos):
        Station.objects.filter(pk=self.sirene.pk).update(updated_at=timezone.now() - dt.timedelta(seconds=segundos))

    def chamar(self, chave=CHAVE):
        return self.client.post(URL, HTTP_X_RELOGIO_CHAVE=chave)

    def test_sem_a_chave_certa_nao_atualiza(self):
        self.idade(600)
        for chave in ("", "errada", "outro-segredo", "não-ascii"):
            self.assertEqual(self.chamar(chave).status_code, 401)
        self.assertEqual(self.client.post(URL).status_code, 401)
        with override_settings(SIRENES_RELOGIO_CHAVE=""):
            self.assertEqual(self.chamar("").status_code, 401)
        self.assertEqual(self.client.get(URL, HTTP_X_RELOGIO_CHAVE=CHAVE).status_code, 405)
        self.sync.assert_not_called()

    def test_a_chave_nao_abre_a_administracao(self):
        r = self.client.post("/api/admin/run/", {"action": "sync_sirenes"}, content_type="application/json", HTTP_X_ADMIN_SECRET=CHAVE)
        self.assertEqual(r.status_code, 401)

    def test_atualiza_quando_vencido_e_pula_quando_recente(self):
        self.idade(120)
        self.sync.side_effect = lambda: (self.idade(0), mock.Mock())[1]
        self.assertEqual(self.chamar().json(), {"ok": True, "pulado": False})
        self.assertEqual(self.chamar().json(), {"ok": True, "pulado": True})
        self.assertEqual(self.sync.call_count, 1)

    def test_portal_fora_do_ar_responde_200_sem_dizer_que_deu_certo(self):
        self.idade(600)
        for falha in (None, RuntimeError("fora")):  # o conector devolve o erro no resultado; se levantar, também não derruba
            self.sync.side_effect = falha
            r = self.chamar()
            self.assertEqual((r.status_code, r.json()), (200, {"ok": False, "pulado": False}))
