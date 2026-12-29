"""Contatos das Defesas Civis: cifrados no banco, só com login, edição por área, conflito, conferência e importação. Todos os dados são fictícios."""
from __future__ import annotations

import json

from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import override_settings
from rest_framework.test import APITestCase

from core import contatos as ct
from core.models import ContatoLog, ContatoMunicipio, ContatoRedec, PerfilUsuario

CHAVE = Fernet.generate_key().decode()
CONTATO = {
    "prefeito": {"nome": "Fulana Fictícia", "telefones": ["(21) 90000-0001", " "], "emails": ["gabinete@exemplo.org"], "gabinete": "", "telefones_gabinete": [], "endereco": "Rua A, 1"},
    "gestores": [{"nome": "Beltrano Fictício", "cargo": "Secretário", "telefones": ["(21) 90000-0002 - ramal 12"], "emails": [], "endereco": ""}, {"nome": " "}],
}
PESSOAIS = ("Fulana", "Beltrano", "90000", "exemplo.org", "Rua A")


@override_settings(CONTATOS_CHAVE=CHAVE)
class ContatosTest(APITestCase):
    def setUp(self):
        U = get_user_model()
        self.adm = U.objects.create_superuser("chefe", "c@x.org", "senha-de-teste-9")
        self.leitor = U.objects.create_user("leitor", "l@x.org", "senha-de-teste-9")
        PerfilUsuario.objects.create(usuario=self.leitor, tipo="avancado")
        self.mun = ContatoMunicipio.objects.get(municipio="Magé")
        self.url = f"/api/contatos/municipios/{self.mun.pk}/"

    def entrar(self, u):
        self.client.force_login(u)

    def corpo(self, **k):
        return {"versao": 0, "contato": CONTATO, "autonomo_sms": True, "autonomo_dca": False, **k}

    def test_sem_login_nao_abre_nada(self):
        for url in ("/api/contatos/", "/api/contatos/registro/", self.url, "/api/contatos/redecs/2/"):
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.assertEqual(self.client.patch(self.url, self.corpo(), format="json").status_code, 403)
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 403)

    def test_os_92_municipios_e_as_11_redecs(self):
        self.entrar(self.leitor)
        r = self.client.get("/api/contatos/")
        self.assertEqual((len(r.data["municipios"]), len(r.data["redecs"]), r.data["prazo_dias"]), (92, 11, 90))
        self.assertEqual(sorted(m["municipio"] for m in r.data["municipios"] if m["autonomo_dca"]), ["Angra dos Reis", "Petrópolis", "Rio de Janeiro"])
        self.assertIn("no-store", r["Cache-Control"])

    def test_gravar_cifra_no_banco_e_nao_vaza_na_lista_nem_no_registro(self):
        self.entrar(self.adm)
        r = self.client.patch(self.url, self.corpo(), format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["contato"]["prefeito"]["telefones"], ["(21) 90000-0001"])
        self.assertEqual(len(r.data["contato"]["gestores"]), 1)
        self.assertTrue(r.data["autonomo_sms"] and r.data["conferido_em"] and r.data["versao"] == 1)
        with connection.cursor() as c:
            c.execute("select * from core_contatomunicipio where id=%s", [self.mun.pk])
            linha = str(c.fetchone())
        publico = linha + json.dumps(list(ContatoLog.objects.values("alvo", "acao", "campos", "autor"))) + self.client.get("/api/contatos/").content.decode()
        for p in PESSOAIS:
            self.assertNotIn(p, publico)
        self.assertIn("prefeito: nome", ContatoLog.objects.get().campos)
        self.assertIn("autonomia no SMS: sim", ContatoLog.objects.get().campos)
        self.entrar(self.leitor)
        r = self.client.get(self.url)
        self.assertEqual(r.data["contato"]["gestores"][0]["nome"], "Beltrano Fictício")
        self.assertIn("no-store", r["Cache-Control"])

    def test_quem_so_consulta_nao_grava(self):
        self.entrar(self.leitor)
        self.assertEqual(self.client.patch(self.url, self.corpo(), format="json").status_code, 403)
        self.assertEqual(self.client.post(self.url, {"versao": 0}, format="json").status_code, 403)
        self.assertEqual(self.client.patch("/api/contatos/redecs/2/", {"versao": 0, "contato": {}}, format="json").status_code, 403)

    def test_tela_velha_nao_apaga_a_mudanca_de_outro(self):
        self.entrar(self.adm)
        self.client.patch(self.url, self.corpo(), format="json")
        r = self.client.patch(self.url, self.corpo(contato={"prefeito": {}, "gestores": []}), format="json")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(len(self.client.get(self.url).data["contato"]["gestores"]), 1)

    def test_conferir_sem_mudar(self):
        self.entrar(self.adm)
        self.assertEqual(self.client.post(self.url, {"versao": 0}, format="json").status_code, 400)  # nada gravado ainda
        self.client.patch(self.url, self.corpo(), format="json")
        self.assertEqual(self.client.post(self.url, {"versao": 1}, format="json").data["versao"], 2)
        self.client.patch(self.url, self.corpo(versao=2), format="json")
        self.assertEqual(list(ContatoLog.objects.values_list("acao", flat=True)), ["Conferir", "Conferir", "Editar"])

    def test_recusa_dado_invalido(self):
        self.entrar(self.adm)
        for contato in (None, [], {"gestores": "x"}, {"prefeito": {"emails": ["sem-arroba"]}}, {"prefeito": {"telefones": ["ligar"]}}, {"prefeito": {"nome": ["x"]}}, {"prefeito": {"nome": "a" * 201}}, {"gestores": [{"nome": "x"}] * 7}):
            self.assertEqual(self.client.patch(self.url, self.corpo(contato=contato), format="json").status_code, 400, contato)
        self.assertEqual(self.client.patch(self.url, self.corpo(autonomo_sms="sim"), format="json").status_code, 400)
        self.assertEqual(ContatoMunicipio.objects.get(pk=self.mun.pk).dados, "")

    def test_coordenador_da_redec(self):
        self.entrar(self.adm)
        d = {"versao": 0, "contato": {"nome": "Sicrano Fictício", "posto": "Ten Cel BM", "telefones": ["(21) 90000-0003"], "emails": []}}
        self.assertEqual(self.client.patch("/api/contatos/redecs/2/", d, format="json").data["contato"]["posto"], "Ten Cel BM")
        self.assertNotIn("Sicrano", ContatoRedec.objects.get(redec=2).dados)
        self.assertEqual(self.client.get("/api/contatos/redecs/12/").status_code, 404)

    def test_sem_chave_ou_com_chave_errada_nada_abre_nem_grava(self):
        self.entrar(self.adm)
        self.client.patch(self.url, self.corpo(), format="json")
        antes = ContatoMunicipio.objects.get(pk=self.mun.pk).dados
        for chave in ("", "curta", Fernet.generate_key().decode()):
            with self.settings(CONTATOS_CHAVE=chave):
                self.assertEqual(self.client.get(self.url).status_code, 503)
                self.assertEqual(self.client.patch(self.url, self.corpo(versao=1), format="json").status_code, 503)
                self.assertEqual(self.client.get("/api/contatos/").status_code, 200)
        self.assertEqual(ContatoMunicipio.objects.get(pk=self.mun.pk).dados, antes)
        with self.settings(CONTATOS_CHAVE=f"{Fernet.generate_key().decode()},{CHAVE}"):  # troca de chave: a antiga ainda lê
            self.assertEqual(self.client.get(self.url).status_code, 200)

    def test_autonomia_vale_no_livro_e_no_nivel(self):
        self.entrar(self.adm)
        self.client.patch(self.url, self.corpo(autonomo_sms=False, autonomo_dca=True), format="json")
        livro = self.client.get("/api/plantao/livro/").data
        self.assertEqual(("Magé" in livro["autonomos"], "Magé" in livro["autonomos_sms"]), (True, False))  # cada canal usa a sua lista
        self.assertTrue(next(n for n in self.client.get("/api/monitoramento/niveis/").data["niveis"] if n["municipio"] == "Magé")["autonomo_dca"])

    @override_settings(ADMIN_TRIGGER_SECRET="segredo-de-teste")
    def test_importacao_simula_pula_quem_ja_tem_e_nao_devolve_dados(self):
        dados = {"municipios": {"Magé": {**CONTATO, "autonomo_sms": True}, "Areal": CONTATO}, "redecs": {"2": {"nome": "Sicrano Fictício"}}}

        def rodar(**k):
            return self.client.post("/api/admin/run/", {"action": "importar_contatos", "dados": dados, **k}, format="json", HTTP_X_ADMIN_SECRET="segredo-de-teste")

        self.assertEqual(json.loads(rodar().data["saida"]), {"municipios": 2, "redecs": 1, "pulados": 0, "simulado": True})
        self.assertFalse(ContatoMunicipio.objects.exclude(dados="").exists())
        r = rodar(simular=False)
        self.assertFalse(any(p in str(r.data) for p in PESSOAIS))
        m = ContatoMunicipio.objects.get(municipio="Magé")
        self.assertEqual((m.autonomo_sms, m.conferido_em, ct.decifrar(m.dados)["gestores"][0]["cargo"]), (True, None, "Secretário"))
        self.assertEqual(json.loads(rodar(simular=False).data["saida"])["pulados"], 3)
        dados["municipios"]["Atlântida"] = CONTATO
        self.assertEqual(rodar(simular=False, substituir=True).status_code, 500)
