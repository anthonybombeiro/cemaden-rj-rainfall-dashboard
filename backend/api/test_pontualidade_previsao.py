import datetime as dt
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from api.apoio_testes import criar_usuario
from core import pontualidade_previsao as robo
from core.models import ConfiguracaoPontualidade, PresencaPainel, Previsao, PrevisaoAdiamento, PrevisaoDia, PrevisaoPontualidade

HOJE = dt.date(2026, 12, 28)
AMANHA = HOJE + dt.timedelta(days=1)


def as_(h, m=0, dia=HOJE):
    return timezone.make_aware(dt.datetime.combine(dia, dt.time(h, m)))


def lancar(em, regioes=None, texto=True):
    for r in regioes if regioes is not None else Previsao.REGIOES:
        p = Previsao.objects.create(data=AMANHA, regiao=r, temperatura_maxima=30, temperatura_minima=20, umidade_maxima=90, umidade_minima=50)
        Previsao.objects.filter(pk=p.pk).update(criado_em=em)
    if texto:
        d = PrevisaoDia.objects.create(data=AMANHA, texto_geral="Sem chuva.")
        PrevisaoDia.objects.filter(pk=d.pk).update(criado_em=em)


class RoboDaPrevisaoTest(APITestCase):
    def setUp(self):
        U = get_user_model().objects
        self.met = criar_usuario("meteorologista", "met", password="x", first_name="Meteorologista")
        self.tec = criar_usuario("tecnico", "tec", password="x", first_name="Técnico")
        U.create_superuser("chefe", password="x", first_name="Chefe")
        c = ConfiguracaoPontualidade.obter()
        c.destinatarios = "chefe@example.com\n"
        c.save()

    def linha(self):
        return PrevisaoPontualidade.objects.get(data_previsao=AMANHA)

    def test_no_prazo_confirma_uma_vez(self):
        lancar(as_(15, 20))
        for h, m in ((15, 58), (16, 3), (16, 33), (18, 3)):
            robo.verificar(as_(h, m))
        self.assertEqual(self.linha().situacao, "no_prazo")
        self.assertEqual([e.subject for e in mail.outbox], ["Previsão de 29/12 concluída no prazo"])
        self.assertIn("concluída no painel às 15h20", mail.outbox[0].body)

    def test_feita_dias_antes_confirma_com_a_data(self):
        lancar(as_(10, 0, HOJE - dt.timedelta(days=1)))
        robo.verificar(as_(16, 3))
        self.assertIn("em 27/12 às 10h00", mail.outbox[0].body)

    def test_confirmacao_nao_sai_depois_da_vespera(self):
        PrevisaoPontualidade.objects.create(data_previsao=AMANHA, prazo=as_(16), situacao="no_prazo", concluida_em=as_(15))
        robo.verificar(as_(4, 3, AMANHA))
        self.assertEqual(mail.outbox, [])

    def test_antes_do_prazo_nao_grava_nada(self):
        self.assertIsNone(robo.verificar(as_(15, 58)))
        self.assertFalse(PrevisaoPontualidade.objects.exists())

    def test_ninguem_entrou(self):
        robo.verificar(as_(16, 3))
        self.assertEqual(mail.outbox, [])  # espera até 16h30 para saber o motivo
        robo.verificar(as_(16, 33))
        self.assertEqual(self.linha().motivo, "nao_entrou")
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Técnico (Técnico em Meteorologia): não entrou", mail.outbox[0].body)
        self.assertNotIn("Chefe", mail.outbox[0].body)  # administrador não é cobrado

    def test_avisos_nao_se_repetem(self):
        for h, m in ((16, 33), (16, 38), (17, 50), (18, 3), (18, 8), (23, 50)):
            robo.verificar(as_(h, m))
        self.assertEqual([("segundo aviso" in e.subject) for e in mail.outbox], [False, True])

    def test_adiou_pelo_painel(self):
        self.client.force_authenticate(self.tec)
        self.assertEqual(self.client.post("/api/previsoes/adiar/", {"data": AMANHA.isoformat()}, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/previsoes/adiar/", {"data": "x"}, format="json").status_code, 400)
        PrevisaoAdiamento.objects.update(criado_em=as_(16, 5))
        robo.verificar(as_(16, 33))
        self.assertEqual(self.linha().motivo, "adiou")
        self.assertIn("Técnico, às 16h05", mail.outbox[0].body)

    def test_painel_aberto_saiu_antes_e_incompleta(self):
        robo.registrar_presenca(self.met, as_(9))
        robo.verificar(as_(16, 33))
        self.assertEqual(self.linha().motivo, "saiu_antes")
        PrevisaoPontualidade.objects.all().delete()  # outro cenário: o motivo não muda depois do aviso
        robo.registrar_presenca(self.met, as_(16, 35))
        robo.verificar(as_(16, 38))
        self.assertEqual(self.linha().motivo, "painel_aberto")
        self.assertIn("primeiro às 09h00, último às 16h35", self.linha().detalhe)
        PrevisaoPontualidade.objects.all().delete()  # outro cenário: o motivo não muda depois do aviso
        lancar(as_(16, 40), regioes=["CAPITAL"], texto=False)
        robo.verificar(as_(16, 43))
        self.assertEqual(self.linha().motivo, "incompleta")

    def test_encerramento_informa_o_atraso(self):
        robo.verificar(as_(16, 33))
        lancar(as_(17, 10))
        robo.verificar(as_(17, 13))
        robo.verificar(as_(17, 18))
        self.assertEqual(self.linha().situacao, "atrasada")
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn("1 h 10 min de atraso", mail.outbox[1].subject)

    def test_preencher_depois_do_aviso_nao_muda_o_motivo(self):
        robo.registrar_presenca(self.met, as_(16, 20))
        robo.verificar(as_(16, 33))
        lancar(as_(16, 45), regioes=Previsao.REGIOES[:5], texto=False)
        robo.verificar(as_(16, 48))
        lancar(as_(16, 50), regioes=Previsao.REGIOES[5:])
        robo.verificar(as_(16, 53))
        self.assertEqual(self.linha().motivo, "painel_aberto")
        self.assertIn("Motivo registrado: Painel aberto após o prazo, sem adiar.", mail.outbox[-1].body)

    def test_adiar_depois_do_aviso_fica_registrado(self):
        robo.verificar(as_(16, 33))
        robo.registrar_adiamento(self.tec, AMANHA, as_(16, 40))
        robo.verificar(as_(16, 43))
        self.assertEqual(self.linha().motivo, "adiou")

    def test_pequeno_atraso_so_avisa_na_conclusao(self):
        robo.verificar(as_(16, 3))
        lancar(as_(16, 10))
        robo.verificar(as_(16, 13))
        self.assertEqual((self.linha().situacao, self.linha().motivo), ("atrasada", "nao_entrou"))
        self.assertEqual([e.subject for e in mail.outbox], ["Previsão de 29/12 concluída, com 10 min de atraso"])

    def test_concluida_depois_da_meia_noite_e_nunca_concluida(self):
        robo.verificar(as_(16, 33))
        lancar(as_(6, 0, AMANHA))
        robo.verificar(as_(6, 3, AMANHA))
        self.assertEqual(self.linha().situacao, "atrasada")
        self.assertIn("14 h 00 min", mail.outbox[-1].subject)
        Previsao.objects.all().delete()
        PrevisaoPontualidade.objects.update(situacao="pendente")
        robo.verificar(as_(0, 3, AMANHA + dt.timedelta(days=1)))
        self.assertEqual(self.linha().situacao, "nao_feita")

    def test_falha_no_email_tenta_de_novo(self):
        with mock.patch("core.avisos_robo.EmailMessage.send", side_effect=OSError):
            robo.verificar(as_(16, 33))
        self.assertIsNone(self.linha().aviso_em)
        robo.verificar(as_(16, 38))
        self.assertEqual(len(mail.outbox), 1)

    def test_sem_destinatario_ou_desligado_nao_envia(self):
        ConfiguracaoPontualidade.objects.update(destinatarios="")
        robo.verificar(as_(16, 33))
        self.assertEqual(self.linha().motivo, "nao_entrou")
        ConfiguracaoPontualidade.objects.update(ativo=False, destinatarios="chefe@example.com")
        self.assertIsNone(robo.verificar(as_(18, 3)))
        self.assertEqual(mail.outbox, [])

    def test_so_a_meteorologia_conta(self):
        geo = criar_usuario("geologo", "geo", password="x", first_name="Geólogo")
        robo.registrar_presenca(geo, as_(16, 10))
        self.client.force_authenticate(geo)
        self.assertEqual(self.client.post("/api/previsoes/adiar/", {"data": AMANHA.isoformat()}, format="json").status_code, 403)
        robo.verificar(as_(16, 33))
        self.assertEqual(self.linha().motivo, "nao_entrou")
        self.assertNotIn("Geólogo", self.linha().detalhe)

    def test_sem_ninguem_classificado_o_aviso_diz(self):
        get_user_model().objects.filter(is_superuser=False).update(is_active=False)
        robo.verificar(as_(16, 33))
        self.assertIn("nenhuma conta ativa está classificada", self.linha().detalhe)

    def test_login_e_consultas_registram_presenca_sem_duplicar(self):
        self.client.post("/api/auth/login/", {"username": "tec", "password": "x"}, format="json")
        self.client.get("/api/auth/me/")
        self.client.get("/api/previsoes/cobertura/")
        self.assertEqual(PresencaPainel.objects.filter(usuario=self.tec).count(), 1)
        with mock.patch("core.pontualidade_previsao.PresencaPainel.objects.get_or_create", side_effect=RuntimeError):
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    @override_settings(AVISOS_TELEGRAM_BOT_TOKEN="t", TELEGRAM_ROBO_CHAT_ID="-1")
    def test_telegram_diz_o_motivo_sem_nomes(self):
        robo.registrar_adiamento(self.tec, AMANHA, as_(16, 5))
        with mock.patch("core.telegram.enviar_texto") as enviar:
            robo.verificar(as_(16, 33))
        texto = enviar.call_args.args[1]
        self.assertIn("Motivo: Pediu para lembrar depois.", texto)
        self.assertNotIn("Técnico", texto)
        self.assertIn("Técnico, às 16h05", mail.outbox[0].body)
