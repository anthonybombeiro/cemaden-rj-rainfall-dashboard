"""Botão "Enviar ao Telegram" do informativo. O Telegram é sempre simulado: nenhum teste sai para a rede."""

import datetime as dt
from unittest import mock

import requests
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from core.models import InformativoMeteorologico

U = "/api/informativos/"
POST = "core.telegram.requests.post"
TOKEN = "123456:segredo-de-teste"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 50


def resposta(status=200, corpo=None):
    return mock.Mock(status_code=status, json=mock.Mock(return_value=corpo or {}))


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN=TOKEN, TELEGRAM_INFORMATIVO_CHAT_ID="-100123")
class InformativoTelegramTest(APITestCase):
    def setUp(self):
        self.client.force_authenticate(get_user_model().objects.create_superuser("ana", password="x"))
        self.i = self.client.post(U, {"itens": [{"regiao": "SUL I", "chuva_prevista": "moderada"}]}, format="json").data

    def envia(self, **corpo):
        return self.client.post(f"{U}{self.i['id']}/telegram/", corpo, format="json")

    def envia_imagem(self, dados=PNG, **corpo):
        return self.client.post(f"{U}{self.i['id']}/telegram/", {"imagem": SimpleUploadedFile("a.png", dados, "image/png"), **corpo}, format="multipart")

    def muda(self, **campos):
        InformativoMeteorologico.objects.filter(pk=self.i["id"]).update(**campos)

    def test_envia_o_texto_e_registra(self):
        with mock.patch(POST, return_value=resposta()) as post:
            r = self.envia()
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(post.call_args.kwargs["json"]["chat_id"], "-100123")
        self.assertEqual(post.call_args.kwargs["json"]["text"], self.i["texto"].strip())
        self.assertEqual((r.data["estado"], r.data["enviado_por"], r.data["telegram_enviado"]["por"]), ("enviado", "ana", "ana"))

    def test_nao_envia_duas_vezes_mas_envia_a_correcao(self):
        with mock.patch(POST, return_value=resposta()) as post:
            self.envia()
            self.assertEqual(self.envia().status_code, 409)
            self.assertEqual(post.call_count, 1)
            self.client.post(f"{U}{self.i['id']}/reabrir/")
            self.assertEqual(self.envia().status_code, 200)
            self.assertEqual(post.call_count, 2)

    def test_envio_ja_registrado_a_mao_pode_ir_ao_telegram(self):
        antes = self.client.post(f"{U}{self.i['id']}/enviar/").data["enviado_em"]
        with mock.patch(POST, return_value=resposta()):
            r = self.envia()
        self.assertEqual((r.status_code, r.data["enviado_em"]), (200, antes))

    def test_falha_nao_muda_o_estado_nem_mostra_o_token(self):
        casos = [
            {"return_value": resposta(403, {"description": "Forbidden: bot was kicked"})},
            {"side_effect": requests.ConnectTimeout(f"https://api.telegram.org/bot{TOKEN}")},
            {"side_effect": requests.ReadTimeout(f"https://api.telegram.org/bot{TOKEN}")},
        ]
        for caso in casos:
            with mock.patch(POST, **caso):
                r = self.envia()
            self.assertEqual(r.status_code, 502)
            self.assertNotIn(TOKEN, str(r.data))
            i = InformativoMeteorologico.objects.get(pk=self.i["id"])
            self.assertEqual((i.estado, i.enviado_em), ("rascunho", None))

    def test_recusas_sem_chamar_o_telegram(self):
        with mock.patch(POST) as post:
            self.client.patch(f"{U}{self.i['id']}/", {"texto": "🌧" * 2049}, format="json")
            self.assertEqual(self.envia().status_code, 400)
            InformativoMeteorologico.objects.filter(pk=self.i["id"]).update(texto="ok", estado="enviado", enviado_em=timezone.now() - dt.timedelta(days=2))
            self.assertEqual(self.envia().status_code, 409)
            InformativoMeteorologico.objects.filter(pk=self.i["id"]).update(estado="cancelado")
            self.assertEqual(self.envia().status_code, 409)
            post.assert_not_called()

    def test_reenvio_de_vigente(self):
        with mock.patch(POST, return_value=resposta()) as post:
            enviado_em = self.envia().data["enviado_em"]
            self.assertEqual(self.envia(reenviar=True).status_code, 409)  # clique repetido
            h = InformativoMeteorologico.objects.get(pk=self.i["id"]).historico
            h[-1]["em"] = (timezone.now() - dt.timedelta(minutes=5)).isoformat()
            self.muda(historico=h)
            r = self.envia(reenviar=True)
        self.assertEqual((r.status_code, r.data["enviado_em"], r.data["historico"][-1]["detalhe"]), (200, enviado_em, "reenviado ao grupo"))
        self.assertTrue(post.call_args.kwargs["json"]["text"].startswith("🔁 REENVIO\n\nCEMADEN-RJ"))

    def test_reenvio_de_informativo_antigo_avisa_que_venceu(self):
        antigo = dt.datetime(2026, 11, 3, 13, 5, tzinfo=dt.timezone.utc)
        self.muda(estado="enviado", emitido_em=antigo, enviado_em=antigo, importado=True)
        with mock.patch(POST, return_value=resposta()) as post:
            r = self.envia(reenviar=True)
        self.assertEqual((r.status_code, r.data["enviado_em"]), (200, antigo))  # continua vencido: não volta a ser o vigente
        self.assertIn("FORA DA VALIDADE, emitido em 03/11/2026 às 10:05\n\n", post.call_args.kwargs["json"]["text"])
        lista = self.client.get(U).data["informativos"]
        self.assertEqual(lista[0]["telegram_enviado"]["por"], "ana")

    def test_envia_a_imagem_sem_legenda_e_reenvia_com_aviso(self):
        with mock.patch(POST, return_value=resposta()) as post:
            r = self.envia_imagem()
            self.assertEqual((r.status_code, r.data["estado"], r.data["historico"][-1]["detalhe"]), (200, "enviado", "enviado ao grupo (imagem)"))
            self.assertTrue(post.call_args.args[0].endswith("/sendPhoto"))
            self.assertEqual(post.call_args.kwargs["files"]["photo"][1], PNG)
            self.assertEqual(post.call_args.kwargs["data"], {"chat_id": "-100123", "caption": ""})
            antigo = timezone.now() - dt.timedelta(days=2)
            self.muda(emitido_em=antigo, enviado_em=antigo, historico=[])
            self.assertEqual(self.envia_imagem(reenviar="false").status_code, 409)
            self.assertEqual(self.envia_imagem(reenviar="true").status_code, 200)
        self.assertIn("FORA DA VALIDADE", post.call_args.kwargs["data"]["caption"])

    def test_imagem_invalida_ou_recusada_nao_registra(self):
        with mock.patch(POST) as post:
            self.assertEqual(self.envia_imagem(b"<html>").status_code, 400)
            self.assertEqual(self.envia(imagem="texto").status_code, 400)
            with mock.patch("core.telegram.LIMITE_IMAGEM", 10):
                self.assertEqual(self.envia_imagem().status_code, 400)
            post.assert_not_called()
        with mock.patch(POST, return_value=resposta(400, {"description": "not enough rights to send photos"})):
            r = self.envia_imagem()
        self.assertEqual((r.status_code, InformativoMeteorologico.objects.get(pk=self.i["id"]).estado), (502, "rascunho"))
        self.assertIn("send photos", r.data["detail"])

    def test_sem_configuracao(self):
        with override_settings(TELEGRAM_INFORMATIVO_CHAT_ID=""), mock.patch(POST) as post:
            self.assertEqual(self.envia().status_code, 503)
            self.assertFalse(self.client.get(f"{U}{self.i['id']}/").data["telegram_configurado"])
            post.assert_not_called()
