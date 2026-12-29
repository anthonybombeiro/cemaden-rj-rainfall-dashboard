"""Botão "Enviar ao Telegram" do briefing. O Telegram é sempre simulado: nenhum teste sai para a rede."""

import datetime as dt
import json
from unittest import mock

import requests
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from api.test_meteorologia import Base
from core.models import Briefing, ItemPlantao

POST = "core.telegram.requests.post"
TOKEN = "123:segredo"
PNG, JPG = b"\x89PNG\r\n\x1a\nx", b"\xff\xd8\xffx"


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN=TOKEN, TELEGRAM_BRIEFING_CHAT_ID="-100")
class BriefingTelegramTest(Base):
    CHAVE = {"data": "2026-12-24", "periodo": "noite"}

    def setUp(self):
        super().setUp()
        self.client.post("/api/briefings/", {**self.CHAVE, "numero": "717"}, format="json")

    def enviar(self, n=8, dados=JPG, **extra):
        corpo = {**self.CHAVE, "lote": 1, "lotes": 1, "inicio": 1, "total": 8, **extra}
        corpo["imagens"] = [SimpleUploadedFile(f"{k}.jpg", dados, "image/jpeg") for k in range(n)]
        return self.client.post("/api/briefings/telegram/", corpo, format="multipart")

    def test_envia_album_registra_e_nao_marca_como_enviado(self):
        with mock.patch(POST, return_value=mock.Mock(status_code=200)) as post:
            r = self.enviar()
        self.assertEqual((r.status_code, r.data["registro"]["telegram"]["por"]), (200, "Técnico"), r.data)
        self.assertTrue(post.call_args[0][0].endswith("/sendMediaGroup"))
        media = json.loads(post.call_args[1]["data"]["media"])
        self.assertEqual((len(media), media[0]["type"], media[0]["caption"]), (8, "photo", "Briefing nº 717/2026 · 24/12/2026 · Noite (18h)\nCards 1 a 8 de 8"))
        self.assertEqual([x[0] for x in post.call_args[1]["files"].values()][:2], ["briefing-01.jpg", "briefing-02.jpg"])
        self.assertIsNone(r.data["registro"]["enviado_em"])
        self.assertFalse(ItemPlantao.objects.exists())

    def test_dois_lotes_so_o_ultimo_registra(self):
        with mock.patch(POST, return_value=mock.Mock(status_code=200)) as post:
            r = self.enviar(lotes=2, total=16)
            self.assertIsNone(r.data["registro"]["telegram"])
            r = self.enviar(lote=2, lotes=2, inicio=9, total=16, dados=PNG, como_arquivo="true")
        self.assertTrue(r.data["registro"]["telegram"])
        media = json.loads(post.call_args[1]["data"]["media"])
        self.assertEqual(media[7], {"type": "document", "media": "attach://i7", "caption": "Briefing nº 717/2026 · 24/12/2026 · Noite (18h)\nCards 9 a 16 de 16"})
        self.assertEqual(post.call_args[1]["files"]["i0"][0], "briefing-09.png")

    def test_reenvio(self):
        with mock.patch(POST, return_value=mock.Mock(status_code=200)) as post:
            self.enviar()
            self.assertEqual(self.enviar(reenviar="true").status_code, 409)  # menos de um minuto
            Briefing.objects.update(telegram_em=dt.datetime(2026, 12, 24, 21, tzinfo=dt.timezone.utc))
            self.assertEqual(self.enviar().status_code, 409)  # outra pessoa já enviou e esta tela não sabia
            self.assertEqual((self.enviar(reenviar="true").status_code, post.call_count), (200, 2))
        self.assertTrue(json.loads(post.call_args[1]["data"]["media"])[0]["caption"].startswith("🔁 REENVIO\n"))

    def test_falha_nao_registra_nem_mostra_o_token(self):
        for falha in ({"side_effect": requests.ConnectTimeout(TOKEN)}, {"side_effect": requests.ReadTimeout(TOKEN)}, {"return_value": mock.Mock(status_code=429, json=lambda: {"description": "Too Many Requests"})}):
            with mock.patch(POST, **falha):
                r = self.enviar()
            self.assertEqual(r.status_code, 502)
            self.assertNotIn(TOKEN, str(r.data))
        self.assertIsNone(Briefing.objects.get().telegram_em)

    def test_recusas_sem_chamar_o_telegram(self):
        with mock.patch(POST) as post:
            self.assertEqual([self.enviar(n=1).status_code, self.enviar(n=11, total=11).status_code, self.enviar(dados=b"<html>").status_code, self.enviar(lote="x").status_code], [400] * 4)
            with mock.patch("core.telegram.LIMITE_IMAGEM", 2):
                self.assertEqual(self.enviar().status_code, 400)
            Briefing.objects.update(numero=None)
            self.assertEqual(self.enviar().status_code, 400)
            with override_settings(TELEGRAM_BRIEFING_CHAT_ID=""):
                self.assertEqual(self.enviar().status_code, 503)
                self.assertFalse(self.client.get("/api/briefings/", self.CHAVE).data["telegram_configurado"])
        post.assert_not_called()
