import datetime as dt
from unittest import mock

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone

from core import fechamento_plantao as robo
from core import plantao, telegram
from core.models import ConfiguracaoPontualidade, FechamentoPlantao, ItemPlantao, OcorrenciaPlantao

TURNO = dt.date(2026, 12, 28)  # segunda-feira
MANHA = TURNO + dt.timedelta(days=1)


def as_(h, m=0, dia=MANHA):
    return timezone.make_aware(dt.datetime.combine(dia, dt.time(h, m)))


class FechamentoPlantaoTest(TestCase):
    def setUp(self):
        c = ConfiguracaoPontualidade.obter()
        c.destinatarios = "chefe@example.com"
        c.save()

    def marcar(self, menos=(), atraso=None):
        for i in plantao.itens_do_turno(TURNO):
            if i["condicional"] or i["codigo"] in menos:
                continue
            quando = (i["prazo"] or as_(12, dia=TURNO)) + dt.timedelta(minutes=(atraso or {}).get(i["codigo"], 5))
            ItemPlantao.objects.create(data=TURNO, codigo=i["codigo"], feito_por="Técnico", feito_em=quando)

    def livro(self, enviado=None):
        return OcorrenciaPlantao.objects.create(data=TURNO, criado_por="Técnico", atualizado_por="Técnico", enviado_em=enviado, enviado_por="Técnico" if enviado else "")

    def test_tudo_certo_confirma_uma_vez(self):
        self.marcar()
        self.livro(as_(7, 5))
        for m in (28, 33, 38):
            robo.verificar(as_(7, m))
        self.assertEqual([e.subject for e in mail.outbox], ["Plantão de 28/12: tudo certo"])
        self.assertNotIn("Técnico", mail.outbox[0].body)
        self.assertTrue(FechamentoPlantao.objects.get(data=TURNO).livro_enviado_em)

    def test_livro_enviado_depois_da_conferencia_nao_vira_tudo_certo(self):
        self.marcar()
        o = self.livro()
        with mock.patch("core.avisos_robo.EmailMessage.send", side_effect=OSError):
            robo.verificar(as_(7, 33))
        OcorrenciaPlantao.objects.filter(pk=o.pk).update(enviado_em=as_(7, 36))
        with mock.patch("core.avisos_robo.EmailMessage.send", side_effect=OSError):
            robo.verificar(as_(7, 38))
        robo.verificar(as_(7, 43))
        self.assertNotIn("Plantão de 28/12: tudo certo", [e.subject for e in mail.outbox])

    def test_antes_das_7h30_nao_confere(self):
        self.assertIsNone(robo.verificar(as_(7, 28)))
        self.assertFalse(FechamentoPlantao.objects.exists())

    def test_livro_nao_enviado_avisa_uma_vez_e_encerra(self):
        self.marcar()
        o = self.livro()
        robo.verificar(as_(7, 33))
        robo.verificar(as_(7, 38))
        self.assertEqual([e.subject for e in mail.outbox], ["Plantão de 28/12: livro de ocorrências não enviado"])
        self.assertIn("Foi salvo por Técnico", mail.outbox[0].body)
        OcorrenciaPlantao.objects.filter(pk=o.pk).update(enviado_em=as_(9, 10))
        robo.verificar(as_(9, 13))
        robo.verificar(as_(9, 18))
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn("29/12 às 09h10", mail.outbox[1].body)

    def test_checklist_incompleto_e_atrasado(self):
        self.marcar(menos=("panorama",), atraso={"previsao_enviar": 45, "sraas": 30})
        self.livro(as_(7, 5))
        robo.verificar(as_(7, 33))
        self.assertEqual(mail.outbox[0].subject, "Plantão de 28/12: 1 item do checklist sem marcar, 1 com atraso")
        self.assertIn("Panorama Diário CEMADEN-RJ (10h00)", mail.outbox[0].body)
        self.assertIn("Revisar e enviar a previsão (16h00): Técnico, em 28/12 às 16h45", mail.outbox[0].body)
        self.assertNotIn("Tabela de acumulados", mail.outbox[0].body)  # condicional não conta
        robo.verificar(as_(8, 0))
        self.assertEqual(len(mail.outbox), 1)  # livro no prazo: sem encerramento

    def test_desligado(self):
        ConfiguracaoPontualidade.objects.update(avisar_plantao=False)
        self.assertIsNone(robo.verificar(as_(7, 33)))
        self.assertEqual(mail.outbox, [])

    @override_settings(AVISOS_TELEGRAM_BOT_TOKEN="t", TELEGRAM_ROBO_CHAT_ID="-1")
    def test_telegram_recebe_resumo_sem_nomes(self):
        self.marcar(menos=("panorama",), atraso={"previsao_enviar": 45})
        with mock.patch("core.telegram.enviar_texto") as enviar:
            robo.verificar(as_(7, 33))
            robo.verificar(as_(7, 38))
        enviar.assert_called_once()
        destino, texto = enviar.call_args.args
        self.assertEqual(destino, "-1")
        self.assertIn("Panorama Diário CEMADEN-RJ (10h00)", texto)
        self.assertIn("livro de ocorrências não foi enviado", texto)
        self.assertNotIn("Técnico", texto)
        self.assertEqual(len(mail.outbox), 1)

    @override_settings(AVISOS_TELEGRAM_BOT_TOKEN="t", TELEGRAM_ROBO_CHAT_ID="-1")
    def test_falha_no_telegram_nao_repete_o_email(self):
        with mock.patch("core.telegram.enviar_texto", side_effect=telegram.FalhaTelegram("fora")):
            robo.verificar(as_(7, 33))
            robo.verificar(as_(7, 38))
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("pode não ter chegado ao grupo do Telegram. fora", mail.outbox[0].body)

    @override_settings(AVISOS_TELEGRAM_BOT_TOKEN="t", TELEGRAM_ROBO_CHAT_ID="")
    def test_sem_grupo_so_email(self):
        with mock.patch("core.telegram.enviar_texto") as enviar:
            robo.verificar(as_(7, 33))
        enviar.assert_not_called()
        self.assertEqual(len(mail.outbox), 1)
