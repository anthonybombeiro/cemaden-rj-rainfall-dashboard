"""Convite de usuário novo: e-mail, confirmação com o link pessoal e senha padrão que não abre o painel sozinha."""
from __future__ import annotations

import re
from datetime import datetime, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core import mail
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from core.models import UsuarioLog

User = get_user_model()
PADRAO = "padrao-de-teste-1"


@override_settings(SENHA_PADRAO_USUARIOS=PADRAO, SITE_URL="https://painel.teste")
class ConviteTest(APITestCase):
    novo = {"username": "maria.silva", "nome": "Maria <b>", "email": "Maria@x.org", "tipo": "hidrologo", "ativo": True}

    def setUp(self):
        self.adm = User.objects.create_superuser("chefe", "chefe@x.org", "x")
        self.client.force_authenticate(self.adm)
        self.fora = APIClient()

    def criar(self, **kw):
        return self.client.post("/api/usuarios/", {**self.novo, **kw}, format="json")

    def codigo(self, n=-1):
        uid, token = re.search(r"https://painel\.teste/#confirmar=([^.\s]+)\.(\S+)", mail.outbox[n].body).groups()
        return {"uid": uid, "token": token}

    def entrar(self, usuario, senha):
        return APIClient().post("/api/auth/login/", {"username": usuario, "password": senha}, format="json")

    def confirmar(self, **kw):
        return self.fora.post("/api/auth/confirmar/", kw, format="json")

    def test_convida_confirma_e_entra(self):
        r = self.criar()
        self.assertEqual((r.status_code, r.data["convite"]["enviado"], r.data["aguardando_confirmacao"]), (201, True, True))
        self.assertNotIn("senha_provisoria", r.data)
        m = mail.outbox[0]
        self.assertEqual(m.to, ["Maria@x.org"])
        html = m.alternatives[0][0]
        for parte in (m.body, html):
            self.assertIn("maria.silva", parte)
            self.assertIn(PADRAO, parte)
            self.assertIn("Hidrólogo", parte)
        self.assertNotIn("<b>!", html.replace("&lt;b&gt;", ""))
        # a senha padrão sozinha não entra no painel nem no /admin/
        self.assertEqual(self.entrar("maria.silva", PADRAO).status_code, 403)
        self.assertEqual(self.entrar("maria.silva", "outra").status_code, 401)
        self.assertFalse(self.client.login(username="maria.silva", password=PADRAO))
        c = self.codigo()
        self.assertEqual(self.confirmar(**c).data["username"], "maria.silva")
        for provisoria, nova in (("errada", "minha-senha-9"), (PADRAO, "curta"), (PADRAO, PADRAO), (PADRAO, "maria.silva")):
            self.assertEqual(self.confirmar(**c, senha_provisoria=provisoria, nova_senha=nova).status_code, 400)
        r = self.confirmar(**c, senha_provisoria=PADRAO, nova_senha="minha-senha-9")
        self.assertEqual((r.status_code, r.data["tipo"], r.data["trocar_senha"]), (200, "hidrologo", False))
        self.assertEqual(self.fora.get("/api/auth/me/").data["username"], "maria.silva")
        self.assertEqual(self.confirmar(**c).status_code, 410)  # link usado
        self.assertEqual(self.entrar("maria.silva", "minha-senha-9").status_code, 200)
        self.assertEqual(self.entrar("maria@X.org", "minha-senha-9").status_code, 200)
        self.assertEqual(self.entrar("maria.silva", PADRAO).status_code, 401)
        self.assertEqual(list(UsuarioLog.objects.order_by("id").values_list("acao", flat=True)), ["Cadastrar", "Enviar convite", "Confirmar cadastro"])
        self.assertNotIn(PADRAO, str(list(UsuarioLog.objects.values())))

    def test_link_invalido_vencido_e_conta_desativada(self):
        self.criar()
        c = self.codigo()
        self.assertEqual(self.confirmar(uid="x", token="y").status_code, 410)
        self.assertEqual(self.confirmar(uid=c["uid"], token=c["token"][:-1] + "!").status_code, 410)
        with mock.patch.object(PasswordResetTokenGenerator, "_now", return_value=datetime.now() + timedelta(days=8)):
            self.assertEqual(self.confirmar(**c).status_code, 410)
        User.objects.filter(username="maria.silva").update(is_active=False)
        self.assertEqual(self.confirmar(**c).status_code, 410)

    def test_reenviar(self):
        pk = self.criar().data["id"]
        self.assertTrue(self.client.post(f"/api/usuarios/{pk}/convite/").data["convite"]["enviado"])
        self.assertEqual(self.confirmar(**self.codigo()).status_code, 200)
        self.assertEqual(self.client.post(f"/api/usuarios/{self.adm.pk}/convite/").status_code, 400)
        self.client.force_authenticate(User.objects.get(pk=pk))
        self.assertEqual(self.client.post(f"/api/usuarios/{pk}/convite/").status_code, 403)

    def test_falha_do_email_mantem_a_conta(self):
        with mock.patch("django.core.mail.EmailMultiAlternatives.send", side_effect=OSError("x")):
            r = self.criar()
        self.assertEqual((r.status_code, r.data["convite"]["enviado"]), (201, False))
        self.assertTrue(User.objects.get(username="maria.silva").is_active)

    def test_conta_inativa_nao_recebe_convite(self):
        self.assertIn("senha_provisoria", self.criar(ativo=False).data)
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(SENHA_PADRAO_USUARIOS="")
    def test_convite_desligado_segue_como_antes(self):
        r = self.criar()
        self.assertEqual(self.entrar("maria.silva", r.data["senha_provisoria"]).status_code, 200)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.client.post(f"/api/usuarios/{r.data['id']}/convite/").status_code, 503)
