import datetime as dt
import json
import tempfile
from pathlib import Path
from unittest import mock

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from core import importacao_informativos as planilha
from core import importacao_textos_informativos as imp
from core import informativos as inf
from core.models import InformativoMeteorologico, InformativoRegiao
from scripts import separar_textos_informativos as sep
from scripts.comparar_informativos import comparar, decidir, previsao_do_texto

TEXTO = "CEMADEN-RJ\nINFORMATIVO METEOROLÓGICO n°{n}/2022\n📅 Data: 01/02/2022\n\nCENÁRIO ATUAL\n🌧 Núcleos de chuva fraca."
PENDENTE = {"ano": 2022, "numero": 14, "linhas": [{"regiao": "NORTE", "chuva_prevista": "fraca", "vento_previsto": "", "sms_enviado": False}], "datas_texto": [], "horas": []}


def hora(*a):
    return timezone.make_aware(dt.datetime(2022, *a))


def item(numero, situacao, planilha_em, quando=None):
    return {"ano": 2022, "numero": numero, "situacao": situacao, "planilha": planilha_em.isoformat(), "quando": (quando or planilha_em).isoformat(), "postado": (quando or planilha_em).isoformat(), "texto": TEXTO.format(n=numero)}


class ImportarTextosInformativosTest(TestCase):
    def setUp(self):
        linha = {"regiao": "NORTE", "chuva_prevista": "moderada", "vento_previsto": "", "sms_enviado": True}
        planilha.gravar({(2022, n): {"quando": hora(2, n, 10), "linhas": [linha]} for n in (1, 2, 3, 4, 5)})
        InformativoMeteorologico.objects.filter(numero=3).update(texto="texto que já estava")
        InformativoMeteorologico.objects.filter(numero=4).update(emitido_em=hora(6, 6, 6))
        arq = Path(tempfile.mkdtemp()) / "p.json"
        arq.write_text(json.dumps({"informativos": [], "pendentes": [PENDENTE], "revisao": []}), encoding="utf-8")
        p = mock.patch.object(planilha, "ARQUIVO", arq)
        p.start()
        self.addCleanup(p.stop)
        self.itens = [
            item(1, "texto", hora(2, 1, 10)),
            item(2, "data_corrigida", hora(2, 2, 10), hora(3, 2, 10)),
            item(3, "texto", hora(2, 3, 10)),
            item(4, "texto", hora(2, 4, 10)),
            item(14, "sem_data", hora(1, 20, 9)),
            item(90, "incluido", hora(4, 1, 8)),
            item(91, "texto", hora(4, 2, 8)),
        ]

    def obter(self, n):
        return InformativoMeteorologico.objects.get(ano=2022, numero=n)

    def test_simulacao_desfaz(self):
        r = imp.importar(self.itens, dry_run=True)
        self.assertEqual(r["gravados"], {"texto": 1, "data_corrigida": 1, "sem_data": 1, "incluido": 1})
        self.assertEqual((self.obter(1).texto, InformativoMeteorologico.objects.count()), ("", 5))

    def test_grava_e_nao_toca_no_que_mudou(self):
        r = imp.importar(self.itens)
        self.assertEqual(len(r["ignorados"]), 3)  # 3 já tinha texto, 4 mudou de data, 91 não existe
        um = self.obter(1)
        self.assertEqual((um.texto, um.emitido_em, um.regioes.get().sms_enviado), (TEXTO.format(n=1), hora(2, 1, 10), True))  # emoji inteiro, matriz intacta
        dois = self.obter(2)
        self.assertEqual((dois.emitido_em, dois.enviado_em), (hora(3, 2, 10), hora(3, 2, 10)))
        self.assertIn("data era 02/02/2022 10:00", dois.historico[-1]["detalhe"])
        self.assertEqual((self.obter(3).texto, self.obter(4).texto), ("texto que já estava", ""))
        self.assertEqual((self.obter(14).regioes.count(), self.obter(14).emitido_em), (1, hora(1, 20, 9)))
        self.assertEqual((self.obter(90).regioes.count(), self.obter(90).importado), (0, True))
        self.assertEqual(imp.importar(self.itens)["gravados"], {})  # repetível

    def test_fila_ja_completada_pela_equipe_recebe_so_o_texto(self):
        planilha.completar_pendente(2022, 14, hora(1, 20, 9, 4))
        self.assertEqual(imp.importar([item(14, "sem_data", hora(1, 20, 9))])["gravados"], {"sem_data": 1})
        self.assertEqual((self.obter(14).texto, self.obter(14).emitido_em), (TEXTO.format(n=14), hora(1, 20, 9, 4)))

    def test_fila_completada_com_outra_data_nao_muda(self):
        planilha.completar_pendente(2022, 14, hora(1, 21, 9))
        self.assertEqual(imp.importar([item(14, "sem_data", hora(1, 20, 9))])["gravados"], {})
        self.assertEqual(self.obter(14).texto, "")

    def test_numero_repetido_no_arquivo_fica_de_fora(self):
        r = imp.importar([self.itens[0], self.itens[0]])
        self.assertEqual((r["gravados"], self.obter(1).texto), ({}, ""))

    def test_rota_e_marca_na_lista(self):
        arq = Path(tempfile.mkdtemp()) / "t.json"
        c = APIClient()
        c.force_authenticate(User.objects.create_user("comum", password="x"))
        rota = "/api/admin/importar-textos-informativos/"
        with mock.patch.object(imp, "ARQUIVO", arq):
            self.assertEqual(c.post(rota, {}, format="json").status_code, 403)
            c.force_authenticate(User.objects.create_superuser("chefe", password="x"))
            self.assertEqual(c.post(rota, {}, format="json").status_code, 404)
            arq.write_text(json.dumps(self.itens), encoding="utf-8")
            self.assertEqual(c.post(rota, {}, format="json").json()["gravados"]["texto"], 1)
        lista = {i["numero"]: i["importacao"] for i in c.get("/api/informativos/?ano=2022").json()["informativos"]}
        self.assertEqual((lista[1], lista[2], lista[3], lista[90]), ("texto", "data_corrigida", "", "incluido"))


def msg(numero, quando, escrito=None, corpo=""):
    escrito = escrito or quando
    txt = f"INFORMATIVO METEOROLÓGICO n°{numero}/2022\nData: {escrito:%d/%m/%Y}\nHorário: {escrito:%H:%M}\n\nCENÁRIO ATUAL\nNúcleos de chuva fraca atuam na região Norte do estado.{corpo}"
    return {"type": "message", "date_unixtime": str(int(quando.timestamp())), "text": [{"type": "bold", "text": txt[:20]}, txt[20:]]}


class SepararTextosTest(TestCase):
    """Os casos encontrados na exportação real, com texto fictício."""

    def rodar(self, alvo, *msgs, fila=()):
        plan = {"informativos": [{"ano": 2022, "numero": n, "quando": q.isoformat()} for n, q in alvo.items()], "pendentes": [{"ano": 2022, "numero": n} for n in fila]}
        itens, duvidas = sep.classificar(plan, [list(msgs)])
        return {x["numero"]: x for x in itens}, {x["numero"]: x["motivo"] for x in duvidas}

    def test_correcao_logo_depois_e_numero_reusado(self):
        q = hora(2, 1, 10)
        itens, duvidas = self.rodar({1: q}, msg(1, hora(2, 1, 10, 2)), msg(1, hora(2, 1, 10, 9), corpo=" Corrigido."), msg(1, hora(2, 1, 20)))
        self.assertTrue(itens[1]["texto"].endswith("Corrigido."))
        self.assertEqual(duvidas, {1: "outra postagem com o mesmo número"})
        self.assertEqual((itens[1]["situacao"], itens[1]["postado"]), ("texto", hora(2, 1, 10, 9).isoformat()))

    def test_numero_trocado_achado_pela_hora(self):
        itens, _ = self.rodar({1: hora(2, 1, 10), 2: hora(2, 1, 16)}, msg(1, hora(2, 1, 10, 3)), msg(1, hora(2, 1, 16, 3)))
        self.assertEqual((itens[1]["situacao"], itens[2]["situacao"]), ("texto", "numero_trocado"))

    def test_data_errada_na_planilha_e_hora_que_nao_bate(self):
        itens, duvidas = self.rodar({1: hora(2, 1, 10), 2: hora(12, 5, 16), 3: hora(2, 9, 23)}, msg(1, hora(2, 1, 10, 3)), msg(2, hora(5, 12, 16, 4)), msg(3, hora(6, 1, 11)))
        self.assertEqual((itens[2]["situacao"], itens[2]["quando"]), ("data_corrigida", hora(5, 12, 16).isoformat()))
        self.assertIn(3, duvidas)

    def test_fora_da_planilha_so_na_sequencia(self):
        alvo = {8: hora(1, 9, 10), 11: hora(1, 12, 10), 80: hora(12, 1, 10)}
        certas = [msg(n, q) for n, q in alvo.items()]
        itens, duvidas = self.rodar(alvo, *certas, msg(9, hora(1, 10, 17)), msg(9, hora(2, 18, 7)), msg(14, hora(1, 5, 7)), msg(20, hora(3, 1, 12), hora(4, 1, 12)), msg(81, hora(12, 9, 9)), msg(15, hora(1, 20, 8)), fila=(14, 15))
        self.assertEqual((itens[9]["situacao"], itens[9]["quando"], itens[15]["situacao"]), ("incluido", hora(1, 10, 17).isoformat(), "sem_data"))
        self.assertEqual(set(duvidas), {9, 14, 20, 81})  # o 9 de fevereiro fica anotado

    def test_serie_de_petropolis_nao_entra(self):
        m = msg(2, hora(2, 18, 20))
        m["text"] = "INFORMATIVO METEOROLÓGICO PARA PETRÓPOLIS N02/2022\n" + m["text"][1]
        itens, duvidas = self.rodar({1: hora(2, 1, 10)}, msg(1, hora(2, 1, 10)), m, fila=(2,))
        self.assertEqual((list(itens), duvidas), ([1], {2: "sem mensagem correspondente no grupo"}))

    def test_texto_com_telefone_fica_de_fora(self):
        itens, duvidas = self.rodar({1: hora(2, 1, 10)}, msg(1, hora(2, 1, 10), corpo=" Ligue (21) 90000-0000."))
        self.assertEqual((itens, list(duvidas)), ({}, [1]))


class CompararTest(TestCase):
    """A comparação com o que está salvo, feita antes da carga."""

    def linha(self, previsao, salvas, texto="", quando=None):
        q = hora(2, 1, 10).isoformat()
        p = {"ano": 2022, "numero": 1, "importado": True, "estado": "enviado", "emitido_em": q, "texto": texto, "regioes": [{"regiao": r, "chuva_prevista": c} for r, c in salvas.items()]}
        x = {"ano": 2022, "numero": 1, "situacao": "texto", "quando": (quando or hora(2, 1, 10)).isoformat(), "texto": f"INFORMATIVO\n\nPREVISÃO PARA AS PRÓXIMAS 06 HORAS\n{previsao}"}
        return comparar([p], [x])[0]

    def test_regioes_e_chuva(self):
        salvas = {"NORTE": "moderada_forte", "SERRANA I": "fraca", "SERRANA II": "fraca"}
        certo = "⛈️ Pancadas de chuva moderada a forte, com raios, na região Norte.\n🌧 Chuva fraca nas regiões Serrana I e II."
        self.assertEqual(self.linha(certo, salvas)["regioes"], "iguais")
        r = self.linha(certo, {**salvas, "CAPITAL": "fraca"})
        self.assertEqual((r["regioes"], r["detalhe"]), ("regiões diferentes", "Capital: painel fraca, texto não consta"))
        r = self.linha(certo, {**salvas, "NORTE": "moderada_ocasion_forte"})
        self.assertEqual((r["regioes"], r["detalhe"]), ("só o vocabulário", "Norte: painel moderada a ocasionalmente forte, texto moderada a forte"))
        self.assertEqual(self.linha("Permanece a condição anterior.", salvas)["regioes"], "texto fora do modelo: conferir à mão")

    def test_grafias_dos_textos_reais(self):
        ler = lambda t: previsao_do_texto("PREVISÃO PARA AS PRÓXIMAS 06 HORAS\n" + t)  # noqa: E731
        onze = set(inf.REGIOES)
        self.assertEqual(ler("Pancadas de chuva moderada, ocasionalmente forte, nas regiões Costa  Verde e Noroestes."), {"COSTA VERDE": "moderada_ocasion_forte", "NOROESTE": "moderada_ocasion_forte"})
        self.assertEqual(ler("Chuva fraca nas regiões Sul I e Sul lI."), {"SUL I": "fraca", "SUL II": "fraca"})
        self.assertEqual(ler("Chuva moderada na região Sul lI."), {"SUL II": "moderada"})
        for t in ("em todo estado", "em todas regiões", "nas regiões: todas", "em todo o estado"):
            self.assertEqual(set(ler(f"Chuva moderada a forte {t}.")), onze)
        self.assertEqual(ler("Chuva moderada a forte. Todas as regiões."), dict.fromkeys(onze, "moderada_forte"))
        r = ler("Chuva forte na região Capital.\nChuva fraca nas demais regiões, exceto Norte e Noroeste.")
        self.assertEqual((set(r), r["CAPITAL"]), (onze - {"NORTE", "NOROESTE"}, "forte"))

    def test_texto_salvo_e_data(self):
        self.assertIn("receberia", self.linha("Chuva fraca na região Norte.", {})["texto"])
        self.assertIn("DIFERENTE", self.linha("Chuva fraca na região Norte.", {}, texto="outro texto")["texto"])
        self.assertIn("→ 05/03/2022 10:00", self.linha("Chuva fraca na região Norte.", {}, quando=hora(3, 5, 10))["data"])

    def test_carga_nao_troca_anotacao_da_equipe(self):
        planilha.gravar({(2022, 1): {"quando": hora(2, 1, 10), "linhas": []}})
        InformativoMeteorologico.objects.update(observacao="Conferido pela equipe")
        imp.importar([item(1, "texto", hora(2, 1, 10))])
        i = InformativoMeteorologico.objects.get()
        self.assertEqual((i.observacao, i.texto), ("Conferido pela equipe", TEXTO.format(n=1)))

    def test_vale_o_telegram_nas_regioes(self):
        linha = {"vento_previsto": "forte", "sms_enviado": True}
        antes = {"NORTE": "fraca", "CAPITAL": "moderada_forte"}
        planilha.gravar({(2022, n): {"quando": hora(2, n, 10), "linhas": [{"regiao": r, "chuva_prevista": c, **linha} for r, c in antes.items()]} for n in (1, 2, 3)})
        salvos = [{"ano": 2022, "numero": n, "importado": True, "regioes": [{"regiao": r, "chuva_prevista": c} for r, c in antes.items()]} for n in (1, 2, 3)]
        itens = [item(n, "texto", hora(2, n, 10)) for n in (1, 2, 3)]
        previsao = "PREVISÃO PARA AS PRÓXIMAS 06 HORAS\nChuva fraca nas regiões Norte e Noroeste."
        itens[0]["texto"] = itens[2]["texto"] = previsao
        itens[1]["texto"] = "PREVISÃO PARA AS PRÓXIMAS 06 HORAS\nChuva moderada a ocasionalmente forte na região Capital.\nChuva fraca na região Norte."
        d = decidir(salvos, itens, {(2022, 3)})
        self.assertEqual(["regioes" in x for x in d], [True, False, False])  # o 2 só muda o vocabulário; o 3 foi mantido
        imp.importar(itens)  # painel que já recebeu os textos: a segunda carga só troca as regiões
        self.assertEqual(imp.importar(d)["gravados"], {"regioes_corrigidas": 1})
        i = InformativoMeteorologico.objects.get(numero=1)
        self.assertEqual({r.regiao: r.chuva_prevista for r in i.regioes.all()}, {"NORTE": "fraca", "NOROESTE": "fraca", "CAPITAL": ""})
        self.assertTrue(i.regioes.get(regiao="CAPITAL").sms_enviado)
        self.assertEqual(i.historico[-1]["detalhe"], "na planilha era Capital: moderada a forte; Noroeste: não constava")
        self.assertEqual(imp.situacao(i), "texto")
        self.assertEqual(imp.importar(d)["gravados"], {})

    def test_regioes_mexidas_no_painel_nao_mudam(self):
        planilha.gravar({(2022, 1): {"quando": hora(2, 1, 10), "linhas": [{"regiao": "NORTE", "chuva_prevista": "forte", "vento_previsto": "", "sms_enviado": False}]}})
        r = imp.importar([{**item(1, "texto", hora(2, 1, 10)), "regioes": {"CAPITAL": "fraca"}, "regioes_antes": {"NORTE": "fraca"}}])
        self.assertEqual((r["gravados"], len(r["ignorados"])), ({"texto": 1}, 1))
        self.assertEqual(InformativoRegiao.objects.get().chuva_prevista, "forte")
