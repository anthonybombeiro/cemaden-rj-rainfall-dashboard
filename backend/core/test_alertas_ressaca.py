"""Alerta de ressaca (core/alertas_ressaca.py): desligado não faz nada; ligado manda só ao grupo de revisão, uma vez por nível, e encerra quando o
mar acalma. O Open-Meteo e o Telegram são sempre simulados."""

from __future__ import annotations

import datetime as dt
import json
from unittest import mock

import requests
from django.contrib.auth.models import User
from django.core.cache import caches
from django.test import TestCase, override_settings
from django.utils import timezone

from core import alertas_ressaca as ar
from core.models import AlertaRessaca, DestinoTelegram, DifusaoTelegram, RotaTelegram, VerificacaoRessaca

TOKEN = "123456:segredo-de-teste"
PONTOS = {"Niterói": {"praias": 24, "pontos": [[-22.95, -43.10]]}, "Paraty": {"praias": 38, "pontos": [[-23.2, -44.7]]}}


class OpenMeteoFalso:
    """Devolve a mesma onda em todas as horas, por município (na ordem de PONTOS)."""

    def __init__(self, ondas):
        self.ondas = ondas

    def __call__(self, url, params=None, timeout=None):
        n = len(params["latitude"].split(","))
        inicio = timezone.localtime(timezone.now(), ar.FUSO).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
        horas = [(inicio + dt.timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(48)]
        if "marine" in url:
            corpo = [{"hourly": {"time": horas, "wave_height": [self.ondas[i]] * 48, "wave_period": [11.0] * 48}} for i in range(n)]
        else:
            corpo = [{"hourly": {"time": horas, "wind_speed_10m": [15.0] * 48}} for _ in range(n)]
        r = mock.Mock(status_code=200)
        r.json.return_value = corpo if n > 1 else corpo[0]
        r.raise_for_status.return_value = None
        return r


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN=TOKEN, ALERTAS_RESSACA_LIGADO=True)
class AlertaRessacaTest(TestCase):
    def setUp(self):
        p = mock.patch.object(ar, "pontos", return_value=PONTOS)
        p.start()
        self.addCleanup(p.stop)
        self.rev = DestinoTelegram.objects.create(nome="Revisão", chat_id="-600")
        self.ops = DestinoTelegram.objects.create(nome="Operações", chat_id="-100")
        RotaTelegram.objects.create(tipo="ressaca", etapa="revisao", destino=self.rev)
        RotaTelegram.objects.create(tipo="ressaca", etapa="divulgacao", destino=self.ops)
        self.enviados = []
        t = mock.patch("core.telegram.requests.post", side_effect=self._telegram)
        t.start()
        self.addCleanup(t.stop)

    def _telegram(self, url, **k):
        corpo = k.get("json") or k.get("data")
        self.enviados.append((url.rsplit("/", 1)[1], corpo))
        return mock.Mock(status_code=200, json=lambda: {"result": {"message_id": 1}})

    def passada(self, ondas, **k):
        with mock.patch("core.alertas_ressaca.requests.get", side_effect=OpenMeteoFalso(ondas)):
            return ar.verificar(**k)

    def test_desligado_nao_faz_nada(self):
        with override_settings(ALERTAS_RESSACA_LIGADO=False):
            self.assertIsNone(ar.verificar_se_vencido())
        self.assertEqual(self.enviados, [])
        self.assertFalse(VerificacaoRessaca.objects.exists())

    def test_simulacao_nao_grava_nem_envia(self):
        r = self.passada([2.8, 0.5], simular=True)
        self.assertEqual(r["novos"], ["Niterói"])
        self.assertIn("Niterói: ondas até 2,8 m", r["texto"])
        self.assertEqual(self.enviados, [])
        self.assertFalse(AlertaRessaca.objects.exists())

    def test_vai_so_ao_grupo_de_revisao_e_nao_repete(self):
        r = self.passada([2.8, 0.5])
        self.assertEqual(r["resultado"], "enviado para revisão (1 município(s))")
        self.assertEqual([c["chat_id"] for m, c in self.enviados], ["-600"])  # nada para Operações antes da aprovação
        self.assertTrue(self.enviados[0][1]["text"].startswith("🔎 PARA REVISÃO"))
        d = DifusaoTelegram.objects.get()
        self.assertEqual((d.tipo, d.estado, d.imagens), ("ressaca", "revisao", []))
        self.assertEqual(AlertaRessaca.objects.get().difusao, d)
        self.passada([2.9, 0.5])  # mesmo nível: não sai de novo
        self.assertEqual(len(self.enviados), 1)

    def test_divulgacao_em_texto_depois_de_aprovada(self):
        self.passada([2.8, 0.5])
        d = DifusaoTelegram.objects.get()
        from core import difusao

        difusao.entregar(d, difusao.DIVULGACAO, difusao.destinos("ressaca", difusao.DIVULGACAO), "ana")
        self.assertEqual(self.enviados[-1][1]["chat_id"], "-100")
        self.assertNotIn("PARA REVISÃO", self.enviados[-1][1]["text"])

    def test_sobe_de_atencao_para_alto_e_encerra_quando_acalma(self):
        self.passada([1.8, 0.5])
        self.passada([2.7, 0.5])
        self.assertEqual(len(self.enviados), 2)
        self.assertEqual(list(AlertaRessaca.objects.filter(encerrado_em__isnull=True).values_list("nivel", flat=True)), ["alto"])
        self.passada([0.8, 0.5])
        self.assertFalse(AlertaRessaca.objects.filter(encerrado_em__isnull=True).exists())
        self.assertEqual(len(self.enviados), 2)

    def test_sem_grupo_de_revisao_nao_marca_como_avisado(self):
        RotaTelegram.objects.filter(etapa="revisao").delete()
        r = self.passada([2.8, 0.5])
        self.assertIn("não há grupo de revisão", r["resultado"])
        self.assertFalse(AlertaRessaca.objects.exists())
        self.assertEqual(self.enviados, [])

    def test_uma_passada_por_hora(self):
        with mock.patch("core.alertas_ressaca.requests.get", side_effect=OpenMeteoFalso([0.5, 0.5])):
            self.assertEqual(ar.verificar_se_vencido(), "nenhum alerta novo")
            self.assertIsNone(ar.verificar_se_vencido())
        self.assertEqual(VerificacaoRessaca.objects.count(), 1)

    def test_tela_mostra_todos_com_motivo_sem_gravar_nem_enviar(self):
        caches["arquivo"].clear()
        self.addCleanup(caches["arquivo"].clear)
        self.assertEqual(self.client.get("/api/ressaca/").status_code, 403)
        self.client.force_login(User.objects.create_user("ana", password="x"))
        with override_settings(ALERTAS_RESSACA_LIGADO=False), mock.patch("core.alertas_ressaca.requests.get", side_effect=OpenMeteoFalso([2.8, 1.6])) as rede:
            d = self.client.get("/api/ressaca/").json()
            self.client.get("/api/ressaca/")
        self.assertEqual(rede.call_count, 2)  # onda e vento uma vez só: a segunda visita usa o resultado guardado
        self.assertEqual([(m["municipio"], m["nivel"]) for m in d["municipios"]], [("Niterói", "alto"), ("Paraty", "atencao")])
        self.assertEqual((d["municipios"][0]["ponto"], d["pontos"][1]["nivel"], d["robo_ligado"]), ([-22.95, -43.1], "atencao", False))
        self.assertIn("Não é ressaca", d["municipios"][1]["motivo"])
        self.assertEqual((self.enviados, AlertaRessaca.objects.count(), VerificacaoRessaca.objects.count()), ([], 0, 0))

    def test_tela_avisa_quando_a_previsao_nao_responde(self):
        caches["arquivo"].clear()
        self.client.force_login(User.objects.create_user("ana", password="x"))
        with mock.patch("core.alertas_ressaca.requests.get", side_effect=requests.ConnectionError):
            self.assertEqual(self.client.get("/api/ressaca/").status_code, 503)

    def test_pontos_do_litoral_carregam(self):
        dados = json.loads(ar.ARQUIVO_PONTOS.read_text(encoding="utf-8"))
        self.assertIn("Rio de Janeiro", dados)
        self.assertTrue(all(d["pontos"] for d in dados.values()))
