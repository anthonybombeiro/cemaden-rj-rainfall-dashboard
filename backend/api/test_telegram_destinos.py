"""Destinos do Telegram: rotas por tipo, revisão, aprovação, divulgação e repetição. O Telegram é sempre simulado."""
from __future__ import annotations

import datetime as dt
import json
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from core.models import DestinoTelegram, DifusaoTelegram, InformativoMeteorologico, PerfilUsuario, RotaTelegram

T = "/api/telegram/"
TOKEN = "123456:segredo-de-teste"


def png(k=0):
    return SimpleUploadedFile("a.png", b"\x89PNG\r\n\x1a\n" + bytes([k]) * 20, "image/png")


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN=TOKEN, TELEGRAM_INFORMATIVO_CHAT_ID="-1")
class DestinosTelegramTest(APITestCase):
    def setUp(self):
        self.client.force_authenticate(get_user_model().objects.create_superuser("ana", password="x"))
        self.ops, self.sala, self.rev = (DestinoTelegram.objects.create(nome=n, chat_id=c) for n, c in (("Operações 🌧", "-100"), ("Sala", "-200"), ("Revisão", "-600")))
        for tipo in ("chuva", "acumulados", "informativo"):
            for destino in (self.ops, self.sala):
                RotaTelegram.objects.create(tipo=tipo, etapa="divulgacao", destino=destino)
        RotaTelegram.objects.create(tipo="acumulados", etapa="revisao", destino=self.rev)
        self.chamadas, self.falham, self.migrou = [], set(), {}
        self.recusam_segundo = ()
        p = mock.patch("core.telegram.requests.post", side_effect=self.post)
        p.start()
        self.addCleanup(p.stop)

    def post(self, url, **k):
        corpo = k.get("data") or k.get("json")
        metodo = url.rsplit("/", 1)[1]
        self.chamadas.append((metodo, corpo, k.get("files")))
        chat = corpo.get("chat_id")
        if chat in self.migrou:
            return mock.Mock(status_code=400, json=lambda: {"description": "upgraded", "parameters": {"migrate_to_chat_id": self.migrou[chat]}})
        if chat in self.falham:
            return mock.Mock(status_code=403, json=lambda: {"description": "bot was kicked"})
        if metodo in self.recusam_segundo and len(self.chamadas) == 2:
            return mock.Mock(status_code=500, json=lambda: {"description": "simulado"})
        foto = {"photo": [{"file_id": "p"}, {"file_id": "G"}]}
        if metodo == "sendDocument" or '"document"' in str(corpo.get("media")):
            foto = {"document": {"file_id": "D"}}
        return mock.Mock(status_code=200, json=lambda: {"result": [foto] * len(json.loads(corpo["media"])) if metodo == "sendMediaGroup" else foto})

    def enviar(self, tipo, fotos=None, **corpo):
        return self.client.post(f"{T}envios/", {"tipo": tipo, "titulo": "Teste", "imagens": fotos or [png()], **corpo}, format="multipart")

    def acao(self, pk, nome, **corpo):
        return self.client.post(f"{T}envios/{pk}/{nome}/", corpo, format="json")

    def entrar_como(self, tipo):
        u = get_user_model().objects.create_user(f"u-{tipo}", password="x")
        PerfilUsuario.objects.update_or_create(usuario=u, defaults={"tipo": tipo})
        self.client.force_authenticate(u)

    def chats(self):
        return [c[1]["chat_id"] for c in self.chamadas]

    def test_tipo_direto_vai_a_todos_e_o_arquivo_sobe_uma_vez(self):
        r = self.enviar("chuva", legenda="Chuva agora")
        self.assertEqual((r.status_code, r.data["estado"], self.chats()), (201, "divulgado", ["-100", "-200"]))
        self.assertTrue(self.chamadas[0][2])
        self.assertIsNone(self.chamadas[1][2])
        self.assertEqual((self.chamadas[1][1]["photo"], self.chamadas[1][1]["caption"]), ("G", "Chuva agora"))
        self.assertEqual(self.enviar("chuva").status_code, 409)  # clique repetido
        self.assertEqual(len(self.chamadas), 2)

    def test_so_os_marcados_e_nunca_um_de_fora(self):
        self.assertEqual(self.enviar("chuva", destinos=f"{self.sala.id},{self.rev.id}").status_code, 201)
        self.assertEqual(self.chats(), ["-200"])
        self.assertEqual(self.enviar("chuva", [png(1)], destinos="").status_code, 400)
        self.sala.ativo = False
        self.sala.save()
        self.enviar("chuva", [png(2)])
        self.assertEqual(self.chats(), ["-200", "-100"])

    def test_revisao_so_divulga_depois_de_aprovado(self):
        r = self.enviar("acumulados", legenda="Top 10", destinos=str(self.rev.id))
        pk = r.data["id"]
        self.assertEqual((r.data["estado"], self.chats()), ("revisao", ["-600"]))
        self.assertTrue(self.chamadas[0][1]["caption"].startswith("🔎 PARA REVISÃO"))
        self.assertEqual(self.acao(pk, "divulgar").status_code, 409)
        self.assertEqual(len(self.chamadas), 1)
        self.assertEqual(self.acao(pk, "aprovar").data["aprovado_por"], "ana")
        r = self.acao(pk, "divulgar")
        self.assertEqual((r.data["estado"], self.chats()[1:]), ("divulgado", ["-100", "-200"]))
        self.assertEqual({(c[1]["photo"], c[1]["caption"], c[2]) for c in self.chamadas[1:]}, {("G", "Top 10", None)})  # a mesma imagem aprovada
        self.assertEqual(self.acao(pk, "divulgar").status_code, 409)

    def test_sem_grupo_de_revisao_nao_sai(self):
        RotaTelegram.objects.filter(etapa="revisao").delete()
        self.assertEqual((self.enviar("acumulados").status_code, self.chamadas), (400, []))

    def test_descartado_nao_sai(self):
        pk = self.enviar("acumulados").data["id"]
        self.acao(pk, "aprovar")
        self.assertEqual(self.acao(pk, "descartar").data["estado"], "descartado")
        for a in ("divulgar", "aprovar", "repetir"):
            self.assertEqual(self.acao(pk, a).status_code, 409, a)
        self.assertEqual(len(self.chamadas), 1)

    def test_falha_parcial_repete_so_o_que_falhou(self):
        self.falham = {"-100"}
        r = self.enviar("chuva")
        self.assertEqual([(e["nome"], e["ok"]) for e in r.data["entregas"]], [("Operações 🌧", False), ("Sala", True)])
        self.assertTrue(self.chamadas[1][2])  # o primeiro falhou: o arquivo sobe no segundo
        self.falham = set()
        r = self.acao(r.data["id"], "repetir")
        self.assertEqual((self.chats()[2:], [e["ok"] for e in r.data["entregas"]]), (["-100"], [True, True]))
        self.assertEqual(self.acao(r.data["id"], "repetir").status_code, 400)

    def test_falha_total_nao_registra_nem_mostra_o_token(self):
        self.falham = {"-100", "-200"}
        r = self.enviar("chuva")
        self.assertEqual((r.status_code, DifusaoTelegram.objects.count()), (502, 0))
        self.assertIn("kicked", r.data["detail"])
        self.assertNotIn(TOKEN, str(r.data))

    def test_grupo_que_virou_supergrupo(self):
        self.migrou = {"-100": -1009}
        self.assertTrue(all(e["ok"] for e in self.enviar("chuva").data["entregas"]))
        self.ops.refresh_from_db()
        self.assertEqual(self.ops.chat_id, "-1009")

    def test_album_e_texto_longo(self):
        r = self.enviar("chuva", [png(1), png(2)], legenda="x" * 1500, destinos=str(self.ops.id))
        self.assertEqual(([c[0] for c in self.chamadas], r.data["imagens"]), (["sendMediaGroup", "sendMessage"], 2))
        self.assertEqual(self.chamadas[1][1]["text"], "x" * 1500)
        self.assertEqual(self.enviar("chuva", [SimpleUploadedFile("a.png", b"<html>")]).status_code, 400)
        self.assertEqual(self.enviar("chuva", [png(k) for k in range(11)]).status_code, 400)

    def test_sirenes_vao_so_com_texto(self):
        RotaTelegram.objects.create(tipo="sirenes", etapa="divulgacao", destino=self.ops)
        r = self.client.post(f"{T}envios/", {"tipo": "sirenes", "titulo": "SIRENES MOBILIZADAS", "legenda": "Barra Mansa: 02 sirenes"}, format="multipart")
        self.assertEqual((r.status_code, [c[0] for c in self.chamadas], self.chamadas[0][1]["text"]), (201, ["sendMessage"], "Barra Mansa: 02 sirenes"))
        self.assertEqual(self.client.post(f"{T}envios/", {"tipo": "chuva", "titulo": "x", "legenda": "sem imagem"}, format="multipart").status_code, 400)

    def briefing(self, n=16, **corpo):
        for etapa, destino in (("revisao", self.rev), ("divulgacao", self.sala)):
            RotaTelegram.objects.get_or_create(tipo="briefing", etapa=etapa, destino=destino)
        return self.enviar("briefing", [png(k) for k in range(n)], **corpo)

    def albuns(self):
        return [(c[1]["chat_id"], len(json.loads(c[1]["media"])), [m["caption"] for m in json.loads(c[1]["media"]) if m.get("caption")]) for c in self.chamadas if c[0] == "sendMediaGroup"]

    def test_carrossel_longo_sai_em_dois_albuns(self):
        r = self.briefing(legenda="Texto")
        self.assertEqual((r.status_code, r.data["imagens"], self.albuns()), (201, 16, [("-600", 8, ["🔎 PARA REVISÃO\n\nTexto"]), ("-600", 8, [])]))
        self.acao(r.data["id"], "aprovar")
        self.recusam_segundo, self.chamadas[:] = ("sendMediaGroup",), []
        r = self.acao(r.data["id"], "divulgar")  # o segundo álbum falha: a repetição manda só ele
        self.assertEqual((r.data["entregas"][-1]["ok"], r.data["entregas"][-1]["enviadas"]), (False, 8))
        self.assertIn("Chegaram as imagens 1 a 8 de 16", r.data["entregas"][-1]["erro"])
        r = self.acao(r.data["id"], "repetir")
        self.assertEqual((r.data["entregas"][-1]["ok"], self.albuns()), (True, [("-200", 8, ["Texto"]), ("-200", 8, []), ("-200", 8, [])]))
        self.assertEqual(self.briefing(21).status_code, 400)

    def test_carrossel_que_nao_chegou_inteiro_a_ninguem_nao_fica_registrado(self):
        self.recusam_segundo = ("sendMediaGroup",)
        r = self.briefing()
        self.assertEqual((r.status_code, DifusaoTelegram.objects.count()), (502, 0))
        self.assertIn("Chegaram as imagens 1 a 8 de 16", r.data["detail"])

    def test_como_arquivo_mantem_o_tipo_na_divulgacao(self):
        r = self.briefing(2, legenda="x" * 1500, como_arquivo="true")
        self.assertEqual([c[0] for c in self.chamadas], ["sendMediaGroup", "sendMessage"])
        self.acao(r.data["id"], "aprovar")
        self.acao(r.data["id"], "divulgar")
        self.assertEqual([(m["type"], m["media"]) for m in json.loads(self.chamadas[2][1]["media"])], [("document", "D")] * 2)

    def test_quem_envia_e_quem_aprova(self):
        pk = self.enviar("acumulados").data["id"]
        self.entrar_como("operador")
        self.assertEqual([self.enviar("chuva").status_code, self.enviar("acumulados", [png(3)]).status_code, self.acao(pk, "aprovar").status_code], [201, 403, 403])
        self.assertNotIn("-100", json.dumps(self.client.get(f"{T}tipos/").data))
        self.entrar_como("avancado")
        self.assertEqual([self.enviar("chuva", [png(4)]).status_code, self.acao(pk, "aprovar").status_code, self.acao(pk, "divulgar").status_code], [403, 200, 403])
        self.entrar_como("ligacao")
        self.assertEqual([self.enviar("chuva").status_code, self.acao(pk, "descartar").status_code, self.client.get(f"{T}destinos/").status_code], [403] * 3)
        self.entrar_como("tecnico")
        self.assertEqual([self.acao(pk, "divulgar").status_code, self.client.post(f"{T}destinos/", {}).status_code], [200, 403])

    def test_cadastro_e_rotas(self):
        self.assertEqual(self.client.post(f"{T}destinos/", {"nome": "X", "chat_id": "abc"}, format="json").status_code, 400)
        r = self.client.post(f"{T}destinos/", {"nome": "Meteo", "chat_id": "-1010"}, format="json")
        novo = r.data["destinos"][-1]["id"]
        self.assertEqual(self.client.post(f"{T}destinos/", {"nome": "Y", "chat_id": "-1010"}, format="json").status_code, 409)
        rota = {"tipo": "aviso", "etapa": "revisao", "destino": novo}
        self.assertIn(rota, self.client.put(f"{T}destinos/", {**rota, "ligado": True}, format="json").data["rotas"])
        self.assertNotIn(rota, self.client.put(f"{T}destinos/", {**rota, "ligado": False}, format="json").data["rotas"])
        self.assertEqual(self.client.put(f"{T}destinos/", {**rota, "tipo": "chuva", "ligado": True}, format="json").status_code, 400)
        self.assertEqual(len(self.client.delete(f"{T}destinos/{self.ops.id}/").data["destinos"]), 3)
        self.assertEqual(self.chamadas, [])

    def test_encontrar_e_conferir_nao_publicam(self):
        canal = {"id": -900, "type": "channel", "title": "Sala"}
        updates = [{"my_chat_member": {"chat": canal}}, {"message": {"chat": {"id": -100, "type": "group", "title": "já"}}}, {"message": {"chat": {"id": 5, "type": "private"}}}]
        respostas = {"getUpdates": updates, "getChat": canal, "getChatMember": {"status": "administrator", "can_post_messages": False}}
        with mock.patch("core.telegram.requests.post", side_effect=lambda url, **k: mock.Mock(status_code=200, json=lambda: {"result": respostas[url.rsplit("/", 1)[1]]})):
            self.assertEqual(self.client.get(f"{T}encontrar/").data, [{"chat_id": "-900", "nome": "Sala", "canal": True}])
            self.assertFalse(self.client.get(f"{T}destinos/{self.sala.id}/").data["ok"])
            respostas["getChatMember"]["can_post_messages"] = True
            self.assertTrue(self.client.get(f"{T}destinos/{self.sala.id}/").data["ok"])

    def test_informativo_vai_aos_grupos_cadastrados(self):
        i = self.client.post("/api/informativos/", {"itens": [{"regiao": "SUL I", "chuva_prevista": "moderada"}]}, format="json").data
        url = f"/api/informativos/{i['id']}/telegram/"
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 400)  # página antiga, sem imagem
        self.falham = {"-100"}
        r = self.client.post(url, {"imagem": png()}, format="multipart")
        self.assertEqual((r.data["estado"], self.chats(), [e["ok"] for e in r.data["telegram_envio"]["entregas"]]), ("enviado", ["-100", "-200"], [False, True]))
        antigo = timezone.now() - dt.timedelta(days=2)
        InformativoMeteorologico.objects.update(emitido_em=antigo, enviado_em=antigo, historico=[])
        self.client.post(url, {"imagem": png(1), "reenviar": "true", "destinos": str(self.sala.id)}, format="multipart")
        self.assertEqual(self.chats()[2:], ["-200"])
        self.assertIn("FORA DA VALIDADE", self.chamadas[-1][1]["caption"])
        self.assertEqual(self.client.post(url, {"imagem": png(2)}, format="multipart").status_code, 409)
        RotaTelegram.objects.filter(tipo="informativo").delete()
        self.assertEqual(self.client.get(f"{T}tipos/").data["tipos"][0]["divulgacao"][0]["id"], 0)  # volta ao grupo do .env
