import datetime as dt
from unittest import mock

from cryptography.fernet import Fernet
from django.test import SimpleTestCase, override_settings

from api.apoio_testes import criar_usuario
from api.test_meteorologia import Base, local
from core import alertas_idap as ai
from core import alertas_modelos, boletim, livro, pontos_apoio
from core.models import AlertaModelo, AlertaPopulacao, AvisoMeteorologico, ContatoMunicipio, PontoApoio, ProtocoloMunicipio, RecomendacaoAlarme, SireneProtocolo

URL = "/api/alertas/"
AGORA = local(2026, 12, 30, 21, 10)
VENTO = {
    "categoria": "Vendaval", "nivel": 2, "severidade": "Moderada", "urgencia": "Esperado", "confianca": "Provável", "acao": "Preparar", "inicio": "2026-12-31T00:00", "fim": "2026-12-31T07:00",
    "regioes": ["BAIXADA LITORÂNEA"], "descricao": "Rajadas de vento na próxima madrugada (31/12).", "recomendacoes": "Fechar janelas;\nEvitar árvores;", "sms": True,
    "texto_sms": "Previsão de rajadas de vento moderado a forte na próxima madrugada (31/12). Emergência, ligue 193 ou 199.",
}


class _Base(Base):
    def setUp(self):
        super().setUp()
        p = mock.patch("django.utils.timezone.now", return_value=AGORA)
        p.start()
        self.addCleanup(p.stop)
        ContatoMunicipio.objects.filter(municipio__in=["Angra dos Reis", "Petrópolis", "Rio de Janeiro"]).update(autonomo_sms=True, autonomo_dca=True)

    def vento(self, **extra):
        return {**VENTO, "municipios": ai.nao_autonomos("BAIXADA LITORÂNEA"), **extra}

    def criar(self, **dados):
        r = self.client.post(URL, dados, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def acao(self, a, nome, status=200, **dados):
        r = self.client.post(f"{URL}{a['id']}/{nome}/", dados, format="json")
        self.assertEqual(r.status_code, status, r.data)
        return r.data

    def mudar(self, a, status=200, **dados):
        r = self.client.patch(f"{URL}{a['id']}/", dados, format="json")
        self.assertEqual(r.status_code, status, r.data)
        return r.data

    def direcao(self):
        self.client.force_authenticate(criar_usuario("ligacao", "oficial", first_name="Oficial"))


class ModelosTest(SimpleTestCase):
    def test_mensagens_iniciais_cabem_e_usam_opcoes_do_portal(self):
        campos = {"hoje": "30/12", "amanha": "31/12", "data": "30/12", "periodo": "na próxima madrugada (31/12)", "municipio": "Nova Friburgo", "bairro": "Alto Floresta", "rio": "Bengalas", "ponto": "E.M. Rui Barbosa"}
        for nome, cat, nivel, acao, desc, rec, sms, tv, _s, _v in alertas_modelos.MODELOS:
            with self.subTest(nome=nome, categoria=cat):
                self.assertIn(cat, ai.CATEGORIAS)
                self.assertTrue(acao == "" or acao in ai.ACOES)
                self.assertLessEqual(len(ai.preencher(sms, campos)), ai.LIMITE_SMS)
                self.assertLessEqual(len(ai.preencher(tv, campos)), ai.LIMITE_TV)
                self.assertNotIn("[", ai.preencher(desc + rec + sms + tv, campos))
                if nivel >= 4:
                    self.assertRegex(sms, ai._AUTOPROTECAO)
                    self.assertIn(acao, ai.GERA_DCA)
                if cat in ai.LENTAS:
                    self.assertLessEqual(nivel, 3)


class FluxoTest(_Base):
    def test_texto_do_grupo_no_modelo_da_equipe(self):
        a = self.criar(**self.vento())
        self.assertEqual(a["erros"], [])
        t = a["texto_aprovacao"]
        self.assertTrue(t.startswith("SEDEC-RJ\nCEMADEN-RJ\n\nALERTA VIA IDAP\n\nEnvio de SMS para todos os municípios da região Baixada Litorânea.\n\n- Tipo: Vendaval"), t)
        self.assertIn("- Vigência: 00h00 de 31/12 até às 07h00 de 31/12", t)
        self.assertIn("- Severidade: Moderada\n- Urgência: Esperado\n- Confiança: Provável\n- Ação necessária: Preparar", t)
        self.assertIn("* Fechar janelas;\n* Evitar árvores;", t)

    def test_regiao_com_autonomo_diz_nao_autonomos(self):
        a = self.criar(**{**self.vento(), "regioes": ["COSTA VERDE"], "municipios": ai.nao_autonomos("COSTA VERDE")})
        self.assertIn("todos os municípios não autônomos da região Costa Verde", a["para_quem"])

    def test_pedir_aprovar_enviar_e_livro(self):
        a = self.criar(**self.vento())
        self.assertEqual(self.acao(a, "pedir")["estado"], "aprovacao")
        self.acao(a, "aprovar", 403)  # técnico não aprova pelo painel
        self.direcao()
        b = self.acao(a, "aprovar")
        self.assertEqual((b["estado"], b["aprovado_por"], b["aprovado_via"]), ("aprovado", "Oficial", "painel"))
        self.acao(a, "enviar", 403)  # quem só aprova não registra envio
        self.client.force_authenticate(self.user)
        c = self.acao(a, "enviar", enviado_em="2026-12-30T21:05", id_idap="206.400")
        self.assertEqual((c["estado"], c["id_idap"]), ("enviado", "206400"))
        linhas = [x["texto"] for x in livro.linhas_do_turno(dt.date(2026, 12, 30))]
        self.assertIn("Idap (SMS) de vendaval para todos os municípios da região Baixada Litorânea, enviado", linhas)
        self.assertIn("vendaval", boletim.alertas(AGORA - dt.timedelta(hours=24), AGORA)[0]["idap"])
        self.mudar(a, 409, texto_sms="x")
        self.acao(a, "desfazer")
        self.assertEqual(AlertaPopulacao.objects.get(pk=a["id"]).estado, "aprovado")

    def test_aprovacao_pelo_grupo_pede_o_nome(self):
        a = self.criar(**self.vento())
        self.acao(a, "aprovar", 400, via="grupo")
        b = self.acao(a, "aprovar", via="grupo", por="Diretor")
        self.assertEqual((b["estado"], b["aprovado_por"], b["aprovado_via"]), ("aprovado", "Diretor", "grupo"))

    def test_mudar_depois_de_aprovado_volta_a_rascunho_mas_aviso_a_comdec_nao(self):
        a = self.criar(**self.vento())
        self.acao(a, "aprovar", via="grupo", por="Diretor")
        self.assertEqual(self.mudar(a, criterios={"comdec_em": "20:50", "redec_em": "20:52"})["estado"], "aprovado")
        self.assertEqual(self.mudar(a, texto_sms=VENTO["texto_sms"])["estado"], "aprovado")  # igual ao que estava
        b = self.mudar(a, texto_sms="Outro texto")
        self.assertEqual((b["estado"], b["aprovado_por"]), ("rascunho", ""))

    def test_devolver_pede_motivo(self):
        a = self.criar(**self.vento())
        self.acao(a, "pedir")
        self.direcao()
        self.acao(a, "devolver", 400)
        self.assertEqual(self.acao(a, "devolver", motivo="Corrigir a data")["historico"][-1]["nota"], "Corrigir a data")

    def test_versao_antiga_e_recusada(self):
        a = self.criar(**self.vento())
        self.mudar(a, area="Centro", versao=a["versao"])
        self.mudar(a, 409, area="Outro", versao=a["versao"])

    def test_registrar_envio_que_ja_saiu_nao_e_impedido_pelas_regras(self):
        a = self.criar(categoria="Vendaval", municipios=["Cabo Frio"], sms=True, texto_sms="x" * 160, enviado_em="2026-12-30T20:00", id_idap="1")
        self.assertEqual(a["estado"], "enviado")
        r = self.client.post(URL, {"categoria": "Vendaval", "municipios": ["Cabo Frio"], "sms": True, "enviado_em": "2026-12-30T20:00", "id_idap": "1"}, format="json")
        self.assertEqual(r.status_code, 400)  # mesmo ID da Idap

    def test_rascunho_descartado_e_pedido_cancelado(self):
        a = self.criar(**self.vento())
        self.assertEqual(self.client.delete(f"{URL}{a['id']}/").status_code, 204)
        b = self.criar(**self.vento())
        self.acao(b, "pedir")
        self.assertEqual(self.client.delete(f"{URL}{b['id']}/").status_code, 409)
        self.assertEqual(self.acao(b, "cancelar")["estado"], "cancelado")

    def test_duplicar_e_atualizar(self):
        a = self.criar(**self.vento(area="Centro", criterios={"comdec_em": "20:00", "gatilho": "G"}))
        c = self.acao(a, "duplicar", 201, municipios=["Araruama"])
        self.assertEqual((c["municipios"], c["area"], c["criterios"]["comdec_em"], c["criterios"]["gatilho"]), (["Araruama"], "", "", "G"))
        self.acao(a, "atualizar", 409)
        self.acao(a, "enviar")
        self.assertEqual(self.acao(a, "atualizar", 201)["anterior"], a["id"])


class RegrasTest(_Base):
    def tem(self, lista, trecho):
        self.assertTrue(any(trecho in x for x in lista), lista)

    def test_nm2_e_nm3_sem_tv_nem_cell_broadcast(self):
        self.tem(self.criar(**self.vento(dca=True))["erros"], "não pode sair por TV nem por Cell Broadcast")
        self.tem(self.criar(**self.vento(severidade="Muito alta", acao="Abrigar-se"))["erros"], "marca o Cell Broadcast sozinha")

    def test_limites_vigencia_e_colchetes(self):
        a = self.criar(**self.vento(texto_sms="x" * 147, fim="2027-01-01T02:00", descricao="Risco em [bairro]"))
        self.tem(a["erros"], "147 caracteres")
        self.tem(a["erros"], "passa de 24 horas")
        self.tem(a["erros"], "entre colchetes")
        self.acao(a, "pedir", 400)

    def test_severo_avisa_o_que_falta_sem_impedir(self):
        a = self.criar(**self.vento(nivel=4, severidade="Muito alta", confianca="Observado", acao="Abrigar-se", dca=True, texto_sms="Risco de alagamentos."))
        self.assertEqual(a["erros"], [])
        for t in ("população exposta", "Sem área delimitada", "não diz o que a pessoa deve fazer", "COMDEC e à REDEC"):
            self.tem(a["avisos"], t)
        self.assertTrue(a["gera_dca"])

    def test_ressaca_nunca_e_severo_e_mais_de_2h_tambem_nao(self):
        a = self.criar(**self.vento(categoria="Ressaca", nivel=4, criterios={"antecedencia": "mais_2h"}))
        self.tem(a["erros"], "evolui devagar")
        self.tem(a["erros"], "mais de 2 horas")

    def test_autonomo_gera_aviso(self):
        self.tem(self.criar(**self.vento(regioes=[], municipios=["Petrópolis"]))["avisos"], "Petrópolis envia SMS pela própria conta")

    def test_data_do_texto_fora_da_vigencia_gera_aviso(self):
        self.tem(self.criar(**self.vento(inicio="2027-01-01T00:00", fim="2027-01-01T07:00"))["avisos"], "fala em 31/12, fora da vigência")
        self.assertFalse([x for x in self.criar(**self.vento())["avisos"] if "vigência" in x])

    def test_periodo(self):
        p = lambda i, f: ai.periodo(i, f, AGORA)  # noqa: E731
        self.assertEqual(p(local(2026, 12, 31, 0), local(2026, 12, 31, 7)), "na próxima madrugada (31/12)")
        self.assertEqual(p(None, local(2026, 12, 31, 0)), "hoje (30/12)")
        self.assertEqual(p(None, local(2026, 12, 31, 18)), "hoje (30/12) e amanhã (31/12)")
        self.assertEqual(p(None, local(2026, 12, 31, 6)), "hoje (30/12) e na madrugada (31/12)")
        self.assertEqual(p(local(2027, 1, 2, 8), local(2027, 1, 4, 8)), "entre 02/01 e 04/01")


class SugestaoTest(_Base):
    def test_vendaval_traz_mensagem_da_equipe(self):
        s = self.criar(categoria="Vendaval", nivel=2, inicio="2026-12-31T00:00", fim="2026-12-31T07:00")["sugestao"]
        self.assertEqual(s["campos"]["texto_sms"], VENTO["texto_sms"])
        self.assertTrue(s["validado"])
        self.assertIn("Não estacionar veículos debaixo de árvores", s["campos"]["recomendacoes"])

    def test_recomendacao_de_mobilizacao_vira_ponto_de_partida_com_ponto_de_apoio(self):
        RecomendacaoAlarme.objects.create(numero="1_2026", municipio="Nova Friburgo", data=dt.date(2026, 12, 30), hora=dt.time(20, 50), probabilidade="Alta", estacao="Alto Floresta", gatilho="I", chuva_1h_mm=46)
        p = PontoApoio.objects.create(municipio="Nova Friburgo", nome="Escola A")
        SireneProtocolo.objects.create(municipio="Nova Friburgo", nome="Alto Floresta 1", comunidades="Alto Floresta").pontos.set([p])
        s = self.client.get(URL, {"aberto": 1}).data["situacoes"][0]
        self.assertEqual((s["tipo"], s["campos"]["nivel"], s["campos"]["area"], s["alerta"]), ("recomendacao", 4, "Alto Floresta", None))
        a = self.criar(referencia={"tipo": s["tipo"], "id": s["id"], "titulo": s["titulo"]}, **s["campos"])
        self.assertEqual(a["sugestao"]["nome"], "Mobilização de sirene (Cell Broadcast)")
        self.assertIn("[ponto de apoio]", a["sugestao"]["campos"]["texto_sms"])
        self.assertEqual((a["pontos"][0]["ponto"], a["pontos"][0]["perto"]), ("Escola A", True))
        b = self.mudar(a, area_segura="Escola A")
        self.assertTrue(b["sugestao"]["campos"]["texto_sms"].endswith("procure o PTO APOIO Escola A"))
        self.assertEqual(self.client.get(URL, {"aberto": 1}).data["situacoes"][0]["alerta"], a["id"])
        avulso = {"categoria": "Deslizamentos", "nivel": 4, "municipios": ["Nova Friburgo"]}
        self.assertEqual(self.criar(**avulso, area="Alto Floresta")["sugestao"]["nome"], "Mobilização de sirene (Cell Broadcast)")
        self.assertEqual(self.criar(**avulso, area="Centro")["sugestao"]["nome"], "Área de risco sem sirene (Cell Broadcast)")

    def test_aviso_que_virou_alerta_sai_uma_vez_no_livro(self):
        av = AvisoMeteorologico.objects.create(
            numero=9, ano=2026, estado="emitido", vigencia_inicio=AGORA, vigencia_fim=AGORA + dt.timedelta(hours=30), regioes=["NORTE"], icones=["vento"], idap_enviado=True, idap_enviado_em=AGORA - dt.timedelta(minutes=5), emitido_em=AGORA,
        )
        s = next(x for x in self.client.get(URL, {"aberto": 1}).data["situacoes"] if x["tipo"] == "aviso")
        self.assertEqual(s["campos"]["categoria"], "Vendaval")
        a = self.criar(referencia={"tipo": "aviso", "id": str(av.id)}, **{**s["campos"], "sms": True})
        self.acao(a, "enviar", enviado_em="2026-12-30T21:05")
        self.assertEqual([e["chave"] for e in livro.envios_idap(AGORA - dt.timedelta(hours=1), AGORA)], [f"alerta:{a['id']}"])

    def test_mensagens_prontas_editaveis(self):
        m = self.client.get(f"{URL}modelos/").data["modelos"]
        self.assertEqual(len(m), len(alertas_modelos.MODELOS))
        r = self.client.patch(f"{URL}modelos/{m[0]['id']}/", {"texto_sms": "Oi {bairo}"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f"{URL}modelos/{m[0]['id']}/", {"texto_sms": "Oi {bairro}", "validado": True}, format="json")
        self.assertEqual((r.status_code, r.data["texto_sms"]), (200, "Oi {bairro}"))
        self.assertEqual(self.client.delete(f"{URL}modelos/{m[0]['id']}/").status_code, 204)
        self.assertEqual(AlertaModelo.objects.filter(ativo=True).count(), len(m) - 1)


class ConsultaTest(_Base):
    ITENS = [
        {"chave": "idap:1", "origem": "idap", "id_idap": "1", "em": "2026-12-19T18:00", "categoria": "Inundações", "severidade": "Muito alta", "nivel": 4, "sms": True, "dca": True, "municipios": ["Niterói"], "texto_sms": "abc"},
        {"chave": "idap:2", "origem": "idap", "id_idap": "2", "em": "2026-12-19T19:00", "categoria": "Vendaval", "severidade": "Moderada", "sms": True, "municipios": ["Niterói", "Maricá"]},
        {"chave": "idap:3", "origem": "idap", "id_idap": "3", "em": "2026-12-19T19:00", "categoria": "Vendaval", "severidade": "Moderada", "sms": True, "municipios": ["Niterói"], "orgao": "Defesa Civil de Niterói"},
        {"chave": "tg:1", "origem": "telegram", "em": "2026-12-19T19:01", "categoria": "Vendaval", "sms": True, "municipios": ["Niterói"]},
        {"chave": "", "origem": "idap", "em": "2026-12-19T19:01"},
    ]

    def test_importar_consultar_e_lista_do_dia(self):
        self.assertEqual(ai.importar(self.ITENS), {"novos": 4, "ja_no_painel": 0, "invalidos": 1})
        self.assertEqual(AlertaPopulacao.objects.count(), 0)
        ai.importar(self.ITENS, dry_run=False)
        self.assertEqual(ai.importar(self.ITENS, dry_run=False)["ja_no_painel"], 4)
        r = self.client.get(URL, {"municipio": "Niterói"}).data
        self.assertEqual((r["total"], r["contam"], r["fora"]), (3, 2, 1))  # o do Telegram aparece, mas não soma
        self.assertEqual(self.client.get(URL, {"orgao": "todos"}).data["contam"], 3)
        self.assertEqual(self.client.get(URL, {"canal": "dca"}).data["total"], 1)
        self.assertEqual(self.client.get(URL, {"q": "ABC"}).data["total"], 1)
        self.assertEqual(self.client.get(URL, {"de": "2026-13-01"}).status_code, 400)
        lista = self.client.get(f"{URL}lista/", {"data": "2026-12-19"}).data
        self.assertEqual(lista["texto"], "DEFESA CIVIL ALERTA (DCA/CBS) – 19/12/2026\n\nNÍVEL SEVERO: 01 alerta\n\nInundações: 01\n- Niterói: 01\n\nTotal do dia: 01\n\nFonte: CEMADEN-RJ")
        # dias com envio, para o Histórico da lista do dia e das mensagens
        h = self.client.get("/api/producao/historico/", {"tipo": "alertas_dca", "mes": "2026-12"}).data
        self.assertEqual((h["total"], h["itens"][0]["ref"], h["itens"][0]["titulo"]), (1, {"data": "2026-12-19"}, "1 envio"))
        self.assertIn("Inundações", h["itens"][0]["trecho"])
        self.assertEqual(self.client.get("/api/producao/historico/", {"tipo": "alertas", "busca": "niteroi"}).status_code, 200)
        pk = AlertaPopulacao.objects.get(chave_externa="idap:1").id
        self.mudar({"id": pk}, 409, area="x")
        self.assertEqual(self.client.get(f"{URL}{pk}/").status_code, 200)
        self.assertEqual(self.client.get(f"{URL}opcoes/").status_code, 200)

    def test_simulado_fica_fora_do_boletim_e_dos_totais(self):
        self.criar(categoria="Deslizamentos", municipios=["Petrópolis"], dca=True, simulado=True, enviado_em="2026-12-30T20:00")
        self.assertEqual(boletim.alertas(AGORA - dt.timedelta(hours=24), AGORA)[0]["dca"], "")
        self.assertEqual(self.client.get(URL).data["contam"], 0)


@override_settings(CONTATOS_CHAVE=Fernet.generate_key().decode())
class PontosApoioTest(_Base):
    DADOS = {"municipios": [{
        "municipio": "Areal", "fonte": "Protocolo", "respostas": [{"secao": "Plano", "pergunta": "Tem?", "resposta": "Sim"}],
        "pontos": [{"ref": "a", "nome": "Escola A", "lat": -22.23, "lon": -43.1, "capacidade": 80, "responsavel": "Fulana de Teste"}], "sirenes": [{"nome": "Gaby", "moradores": 150, "pontos": ["a"]}],
    }]}

    def test_importar_nao_passa_por_cima_e_cifra_o_responsavel(self):
        self.assertEqual(pontos_apoio.importar(self.DADOS)["sirenes"], 1)
        self.assertEqual(PontoApoio.objects.count(), 0)
        pontos_apoio.importar(self.DADOS, dry_run=False)
        self.assertEqual(pontos_apoio.importar(self.DADOS, dry_run=False)["pulados"], ["Areal"])
        p = PontoApoio.objects.get()
        self.assertNotIn("Fulana", p.dados)
        lista = self.client.get("/api/pontos-apoio/")
        self.assertNotIn("Fulana", str(lista.data))
        self.assertEqual((lista.data["sirenes"][0]["pontos"][0]["nome"], lista["Cache-Control"]), ("Escola A", "no-store, private"))
        self.assertEqual(self.client.get(f"/api/pontos-apoio/{p.id}/").data["responsavel"], "Fulana de Teste")
        prot = self.client.get("/api/protocolo-sirenes/").data["municipios"][0]
        self.assertEqual((prot["sirenes"], prot["com_ponto"]), (1, 1))
        r = self.client.patch(f"/api/protocolo-sirenes/{prot['id']}/", {"versao": prot["versao"], "observacao": "ok"}, format="json")
        self.assertEqual((r.status_code, ProtocoloMunicipio.objects.get().observacao), (200, "ok"))

    def test_incluir_editar_e_retirar(self):
        s = self.client.post("/api/sirenes-protocolo/", {"municipio": "Areal", "nome": "Gaby"}, format="json")
        self.assertEqual(s.status_code, 201, s.data)
        novo = {"municipio": "Areal", "nome": "Escola B", "lat": "-22,23", "lon": "-43,10", "responsavel": "Beltrana", "sirenes": [s.data["id"]]}
        r = self.client.post("/api/pontos-apoio/", novo, format="json")
        self.assertEqual((r.status_code, r.data["lat"], r.data["sirenes"][0]["nome"], r.data["responsavel"]), (201, -22.23, "Gaby", "Beltrana"))
        url = f"/api/pontos-apoio/{r.data['id']}/"
        self.assertEqual(self.client.patch(url, {"versao": 0, "nome": "X"}, format="json").status_code, 409)
        for ruim in ({"lat": -43.1, "lon": -22.2}, {"responsavel": "Beltrana (24) 99999-1234"}, {"nome": ""}, {"capacidade": "muita"}):
            self.assertEqual(self.client.patch(url, {"versao": 1, **ruim}, format="json").status_code, 400, ruim)
        e = self.client.patch(url, {"versao": 1, "responsavel": "Outra Pessoa", "capacidade": 90}, format="json")
        self.assertEqual((e.status_code, e.data["capacidade"]), (200, 90))
        self.assertEqual(e.data["historico"][-1]["campos"], ["capacidade", "responsavel"])
        self.assertNotIn("Pessoa", str(e.data["historico"]))
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.get("/api/pontos-apoio/").data["pontos"], [])
