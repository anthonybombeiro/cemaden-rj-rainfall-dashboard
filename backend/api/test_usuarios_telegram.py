"""Usuários do painel e Telegram dos avisos: só administrador, senha provisória, e nada sai para o Telegram em modo teste."""
from __future__ import annotations

from unittest import mock

import requests
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

from core import avisos_risco as ar
from core.models import CanalTelegram, EnvioTelegram, PerfilUsuario, UsuarioLog

User = get_user_model()
TOKEN = "123456:segredo-de-teste"
POST = "core.avisos_telegram.requests.post"


class Base(APITestCase):
    def setUp(self):
        self.adm = User.objects.create_superuser("chefe", "chefe@x.org", "x", first_name="Chefe")
        self.op = User.objects.create_user("plantao", "p@x.org", "x", first_name="Plantonista")
        self.client.force_authenticate(self.adm)


class UsuariosTest(Base):
    novo = {"username": "maria", "nome": "Maria", "email": "maria@x.org", "tipo": "hidrologo", "ativo": True}

    def criar(self, **kw):
        return self.client.post("/api/usuarios/", {**self.novo, **kw}, format="json")

    def test_so_administrador(self):
        for quem in (self.op, None):
            self.client.force_authenticate(quem)
            self.assertEqual(self.client.get("/api/usuarios/").status_code, 403)
            self.assertEqual(self.criar().status_code, 403)
            self.assertEqual(self.client.patch(f"/api/usuarios/{self.op.pk}/", {**self.novo, "tipo": "administrador"}, format="json").status_code, 403)
            self.assertEqual(self.client.post(f"/api/usuarios/{self.adm.pk}/redefinir-senha/").status_code, 403)
            self.assertEqual(self.client.get("/api/avisos-risco/telegram/").status_code, 403)
            self.assertEqual(self.client.patch(f"/api/avisos-risco/telegram/{CanalTelegram.objects.first().pk}/", {"ativo": False}, format="json").status_code, 403)

    def test_cria_entra_e_troca_a_senha_provisoria(self):
        r = self.criar()
        self.assertEqual(r.status_code, 201, r.data)
        senha = r.data["senha_provisoria"]
        self.assertEqual((r.data["tipo"], r.data["trocar_senha"], r["Cache-Control"]), ("hidrologo", True, "no-store"))
        self.assertNotIn(senha, str(self.client.get("/api/usuarios/").data))
        self.assertNotIn(senha, str(list(UsuarioLog.objects.values())))
        self.client.force_authenticate(None)
        login = self.client.post("/api/auth/login/", {"username": "maria", "password": senha}, format="json")
        self.assertEqual((login.status_code, login.data["role"], login.data["perfil"], login.data["trocar_senha"]), (200, "operador", "Especialista - Hidrólogo", True))
        self.assertEqual(self.client.post("/api/auth/change-password/", {"current_password": senha, "new_password": "outra-senha-9"}, format="json").status_code, 200)
        self.assertFalse(self.client.get("/api/auth/me/").data["trocar_senha"])

    def test_recusas(self):
        for kw in ({"username": "PLANTAO"}, {"username": "tem espaço"}, {"email": "P@x.org"}, {"email": "nada"}, {"tipo": "chefe"}, {"nome": ""}, {"ativo": "sim"}):
            self.assertEqual(self.criar(**kw).status_code, 400, kw)
        self.assertEqual(User.objects.count(), 2)

    def test_edita_e_nao_perde_o_proprio_acesso(self):
        url = f"/api/usuarios/{self.op.pk}/"
        d = {"nome": "Plantonista", "email": "p@x.org", "tipo": "administrador", "ativo": True}
        self.assertEqual(self.client.patch(url, d, format="json").data["tipo"], "administrador")
        self.op.refresh_from_db()
        self.assertTrue(self.op.is_superuser and self.op.is_staff)
        self.client.patch(url, {**d, "tipo": "geologo", "ativo": False}, format="json")
        self.op.refresh_from_db()
        self.assertFalse(self.op.is_superuser or self.op.is_staff or self.op.is_active)
        self.assertEqual(UsuarioLog.objects.first().detalhe, "Mudou: tipo, ativo")
        eu = f"/api/usuarios/{self.adm.pk}/"
        d = {"nome": "Chefe", "email": "chefe@x.org", "tipo": "administrador", "ativo": True}
        self.assertEqual(self.client.patch(eu, {**d, "tipo": "tecnico"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(eu, {**d, "ativo": False}, format="json").status_code, 400)
        self.assertEqual(self.client.post(eu + "redefinir-senha/").status_code, 400)

    def test_conta_antiga_sem_nome_nem_email_troca_de_tipo(self):
        antiga = get_user_model().objects.create_superuser("antiga", password="x")
        url, d = f"/api/usuarios/{antiga.pk}/", {"nome": "", "email": "", "tipo": "tecnico", "ativo": True}
        self.assertEqual(self.client.patch(url, d, format="json").status_code, 200)
        antiga.refresh_from_db()
        self.assertEqual((antiga.is_superuser, antiga.is_staff, antiga.perfil.tipo), (False, False, "tecnico"))
        self.assertEqual(self.client.patch(url, {**d, "nome": "Fulano", "email": "f@x.org"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, d, format="json").status_code, 400)  # o que foi preenchido não volta a ficar em branco

    def test_redefinir_senha(self):
        senha = self.client.post(f"/api/usuarios/{self.op.pk}/redefinir-senha/").data["senha_provisoria"]
        self.op.refresh_from_db()
        self.assertTrue(self.op.check_password(senha) and self.op.perfil.trocar_senha)


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN=TOKEN)
class TelegramTest(Base):
    def abrir(self, **kw):
        return self.client.post("/api/avisos-risco/avisos/", {"tipo": "hidrologico", "redec": "CAPITAL", "risco": "alto", "municipios": [], **kw}, format="json")

    def boletim(self, esperado=0):
        return self.client.post("/api/avisos-risco/boletins/", {"tipo": "meteorologico", "riscos": {r: "baixo" for r in ar.municipios_por_redec()}, "esperado": esperado}, format="json")

    def test_em_teste_nunca_envia_mesmo_com_token(self):
        with mock.patch(POST) as p:
            a = self.abrir(redec="SERRANA I", municipios=["Petrópolis"]).data["telegram"]
            b = self.boletim().data["telegram"]
        p.assert_not_called()
        self.assertEqual((len(a), a[0]["situacao"], len(b)), (1, "simulado", 11))
        self.assertTrue(a[0]["texto"].startswith(ar.MARCA_TESTE))
        self.assertIn("Panorama do Risco Hidrológico N° 1 - Risco: ALTO - Municípios: Petrópolis - Acompanhe pelo link: https://", a[0]["texto"])
        self.assertEqual({e["redec"] for e in b if e["situacao"] == "sem_canal"}, {"SUL I", "SUL II"})  # canais privados: falta o ID

    def test_em_producao_envia_e_falha_nao_derruba_o_aviso_nem_mostra_o_token(self):
        with mock.patch.object(ar, "MODO", "producao"), mock.patch(POST) as p:
            p.return_value.status_code = 200
            r = self.abrir().data["telegram"][0]
            self.assertEqual((r["situacao"], p.call_args.kwargs["json"]["chat_id"]), ("enviado", "@redeccapital"))
            self.assertNotIn("TESTE", r["texto"])
            p.side_effect = requests.ConnectionError(f"https://api.telegram.org/bot{TOKEN}/sendMessage")
            r = self.abrir(redec="NORTE")
        self.assertEqual((r.status_code, r.data["telegram"][0]["situacao"]), (201, "falhou"))
        tudo = str(list(EnvioTelegram.objects.values())) + str(self.client.get("/api/avisos-risco/telegram/").data)
        self.assertNotIn("segredo", tudo)

    def test_canal_desligado_e_edicao(self):
        c = CanalTelegram.objects.get(redec="CAPITAL")
        url = f"/api/avisos-risco/telegram/{c.pk}/"
        for ruim in ({"chat_id": TOKEN, "ativo": True}, {"chat_id": "canal", "ativo": True}, {"link": "http://outro.com/x", "ativo": True}, {"chat_id": "@abcde"}):
            self.assertEqual(self.client.patch(url, ruim, format="json").status_code, 400, ruim)
        self.assertEqual(self.client.patch(url, {"chat_id": "-1001234567890", "link": "https://t.me/+5E8tX_dm", "ativo": False}, format="json").status_code, 200)
        self.assertEqual(self.abrir().data["telegram"][0]["situacao"], "sem_canal")
        self.assertEqual(len(self.client.get("/api/avisos-risco/telegram/").data["canais"]), 11)

    def test_perfil_limita_o_tipo(self):
        outro = self.abrir(redec="SUL I").data["id"]
        self.client.force_authenticate(self.op)
        self.assertEqual(self.abrir().status_code, 403)  # conta antiga, sem tipo: Operador CEMADEN-RJ
        PerfilUsuario.objects.create(usuario=self.op, tipo="geologo")
        self.client.force_authenticate(User.objects.get(pk=self.op.pk))
        self.assertEqual([a for a in self.client.get("/api/auth/me/").data["pode"] if a.startswith("aviso_")], ["aviso_geologico"])
        self.assertEqual(self.abrir(redec="NORTE").status_code, 403)
        self.assertEqual(self.client.post(f"/api/avisos-risco/avisos/{outro}/atualizar/", {"risco": "baixo", "municipios": [], "esperada": 0}, format="json").status_code, 403)
        self.assertEqual(self.boletim().status_code, 403)
        self.assertEqual(self.abrir(redec="NORTE", tipo="geologico").status_code, 201)
