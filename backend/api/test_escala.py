"""Escala do dia: modelo da mensagem, equipe da mesma turma, nomes dos usuários cadastrados, aviso das 7h30, permissões, histórico e envio. Nomes inventados; o Telegram é sempre simulado."""
import datetime as dt
import importlib
from unittest import mock

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import override_settings

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core import escala
from core.models import DestinoTelegram, DifusaoTelegram, EscalaDia, RotaTelegram

URL = "/api/escala/"
AGORA = local(2027, 1, 2, 8)
NOMES = {
    "operador_dia": "Sgt Alfa", "operador_noite": "Subten Bravo", "meteorologista": "Carla", "hidrologo": "Davi", "geologo": "Elisa",
    "tecnico_dia": "Fábio", "tecnico_noite": "Fábio",
}
TEXTO = """Sábado, 02 de janeiro de 2027.

Operador: Sgt Alfa  07h às 19h
Operador: Subten Bravo  19h às 07h

Meteorologista: Carla
Hidrólogo: Davi
Geólogo: Elisa

Téc. Meteorologia:

Fábio  07h às 19h
Fábio  19h às 07h"""


@override_settings(AVISOS_TELEGRAM_BOT_TOKEN="123:teste")
class EscalaTest(Base):
    def setUp(self):
        super().setUp()
        self.grupo = DestinoTelegram.objects.create(nome="Grupo da escala", chat_id="-100")
        RotaTelegram.objects.create(tipo="escala", etapa="divulgacao", destino=self.grupo)
        self.agora, self.status, self.chamadas = AGORA, 200, []
        for alvo, efeito in (("core.telegram.requests.post", self.telegram), ("django.utils.timezone.now", lambda: self.agora)):
            p = mock.patch(alvo, side_effect=efeito)
            p.start()
            self.addCleanup(p.stop)
        for i, (tipo, nome) in enumerate((
            ("operador", "Sgt Alfa"), ("operador", "Subten Bravo"), ("meteorologista", "Carla"), ("hidrologo", "Davi"), ("geologo", "Elisa"), ("tecnico", "Fábio"),
            ("hidrologo", "Gabriela"), ("meteorologista", "Outra Pessoa"),
        )):
            criar_usuario(tipo, f"u{i}", first_name=nome)
        self.client.force_authenticate(criar_usuario("operador", "op", first_name="Operador"))

    def telegram(self, url, **k):
        self.chamadas.append((url.rsplit("/", 1)[1], k.get("json")))
        return mock.Mock(status_code=self.status, json=lambda: {"ok": True, "result": {}} if self.status == 200 else {"description": "bot was kicked"})

    def salvar(self, dia="2027-01-02", **nomes):
        return self.client.post(URL, {"dia": dia, "nomes": {**NOMES, **nomes}}, format="json")

    def enviar(self, dia="2027-01-02", **extra):
        return self.client.post(f"{URL}envio/", {"dia": dia, "nomes": NOMES, **extra}, format="json")

    def test_mensagem_no_modelo_da_equipe(self):
        self.assertEqual(escala.mensagem(dt.date(2027, 1, 2), NOMES), TEXTO)
        self.assertIn("Geólogo: a definir\n", escala.mensagem(dt.date(2027, 1, 2), {**NOMES, "geologo": ""}))
        self.assertEqual(escala.data_por_extenso(dt.date(2027, 1, 1)), "Sexta-feira, 01 de janeiro de 2027.")

    def test_abre_com_a_mesma_turma(self):
        self.assertIsNone(self.client.get(URL).data["turma"])
        self.salvar("2026-12-25")  # 8 dias antes: a mesma turma, duas voltas atrás
        self.salvar("2027-01-01", hidrologo="Gabriela")
        r = self.client.get(URL).data
        self.assertEqual((r["registro"], r["turma"]["dia"], r["turma"]["nomes"]), (None, "2026-12-25", NOMES))
        self.salvar("2026-12-29", meteorologista="  Outra   Pessoa ")
        r = self.client.get(URL).data
        self.assertEqual((r["turma"]["dia"], r["turma"]["nomes"]["meteorologista"]), ("2026-12-29", "Outra Pessoa"))
        self.assertEqual([a["dia"] for a in r["anteriores"]], ["2027-01-01", "2026-12-29", "2026-12-25"])

    def test_nomes_so_dos_usuarios_cadastrados(self):
        r = self.salvar(geologo="Fulano de Fora")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Fulano de Fora não está entre os usuários cadastrados", r.data["detail"])
        self.assertIn({"nome": "Davi", "tipo": "hidrologo"}, self.client.get(URL).data["cadastrados"])
        self.salvar("2026-12-29")
        self.salvar()
        get_user_model().objects.filter(first_name="Davi").update(is_active=False)
        self.assertEqual(self.salvar(geologo="").status_code, 200)  # já estava nesta escala
        self.assertEqual(self.salvar("2027-01-03").status_code, 400)
        self.assertEqual(self.client.get(URL).data["turma"]["nomes"]["hidrologo"], "")
        self.assertNotIn("Davi", [u["nome"] for u in self.client.get(URL).data["cadastrados"]])

    def test_lista_de_usuarios_so_para_quem_edita(self):
        self.client.force_authenticate(criar_usuario("geologo", "geo"))
        self.assertFalse({"cadastrados", "turma", "anteriores"} & set(self.client.get(URL).data))

    def test_aviso_a_partir_das_7h30(self):
        for agora, esperado in ((local(2027, 1, 2, 7, 29), False), (local(2027, 1, 2, 7, 30), True), (local(2027, 1, 3, 6), True)):
            self.agora = agora
            self.assertEqual(self.client.get(URL).data["atrasada"], esperado, agora)
        self.agora = AGORA
        self.assertFalse(self.salvar().data["atrasada"])

    def test_antes_das_7h_vale_a_de_ontem(self):
        self.agora = local(2027, 1, 2, 6, 59)
        self.assertEqual(self.client.get(URL).data["atual"], "2027-01-01")

    def test_salvar_corrigir_e_ver_o_que_falta(self):
        r = self.salvar(geologo="")
        self.assertEqual((r.data["registro"]["faltam"], r.data["registro"]["atualizado_por"]), (["Geólogo"], "Operador"))
        self.assertEqual(self.salvar().data["registro"]["faltam"], [])
        self.assertEqual(EscalaDia.objects.count(), 1)

    def test_recusas(self):
        vazio = self.client.post(URL, {"dia": "2027-01-02", "nomes": {}}, format="json")
        self.assertEqual([vazio.status_code, self.salvar("2027-02-03").status_code, self.salvar("2/1").status_code, self.salvar(geologo="x" * 121).status_code], [400] * 4)
        self.assertEqual((self.salvar("2027-02-02").status_code, EscalaDia.objects.count()), (200, 1))

    def test_quem_grava(self):
        for tipo, esperado in (("operador", 200), ("tecnico", 403), ("geologo", 403), ("hidrologo", 403), ("meteorologista", 403), ("avancado", 403), ("ligacao", 403)):
            self.client.force_authenticate(criar_usuario(tipo, f"{tipo}2"))
            self.assertEqual((tipo, self.client.get(URL).status_code, self.salvar().status_code), (tipo, 200, esperado))
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(URL).status_code, (401, 403))

    def test_envia_so_texto_e_registra(self):
        r = self.enviar()
        self.assertEqual((r.status_code, len(self.chamadas)), (200, 1), r.data)
        metodo, corpo = self.chamadas[0]
        self.assertEqual((metodo, corpo["chat_id"], corpo["text"]), ("sendMessage", "-100", TEXTO))
        self.assertEqual((r.data["registro"]["enviado_por"], r.data["registro"]["texto_enviado"]), ("Operador", TEXTO))
        self.assertEqual(self.enviar().status_code, 409)  # clique repetido
        self.assertEqual(len(self.chamadas), 1)

    def test_falha_guarda_a_escala_sem_marcar_envio(self):
        self.status = 403
        self.assertEqual(self.enviar().status_code, 502)
        self.assertEqual((EscalaDia.objects.get().enviado_em, DifusaoTelegram.objects.count()), (None, 0))

    def test_envio_so_da_atual_em_diante_e_com_grupo(self):
        self.assertEqual(self.enviar("2027-01-01").status_code, 409)
        self.assertEqual(self.enviar(destinos=[]).status_code, 400)
        self.assertEqual(self.chamadas, [])
        self.assertEqual(self.enviar("2027-01-03").status_code, 200)

    def test_migracao_marca_so_o_grupo_00(self):
        RotaTelegram.objects.all().delete()
        ops = DestinoTelegram.objects.create(nome="00 CEMADEN-RJ Operações", chat_id="-200")
        importlib.import_module("core.migrations.0073_escala_dia").marcar_grupo(apps, None)
        self.assertEqual(list(RotaTelegram.objects.values_list("tipo", "etapa", "destino_id")), [("escala", "divulgacao", ops.id)])

    def test_historico_e_busca_por_nome(self):
        self.salvar("2027-01-01", hidrologo="Gabriela")
        self.enviar()
        h = self.client.get("/api/producao/historico/", {"tipo": "escala", "mes": "2027-01"}).data["itens"]
        self.assertEqual([(i["ref"]["data"], i["situacao"]) for i in h], [("2027-01-02", "Enviada"), ("2027-01-01", "Salva, sem envio")])
        h = self.client.get("/api/producao/historico/", {"tipo": "escala", "busca": "gabriela"}).data["itens"]
        self.assertEqual([i["dia"] for i in h], ["2027-01-01"])
