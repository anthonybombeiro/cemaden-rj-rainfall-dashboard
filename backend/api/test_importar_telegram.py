import datetime as dt
import json
import os
import tempfile
from io import StringIO
from unittest import mock

from django.core.management import call_command

from api.test_meteorologia import Base, local
from core import briefing, importacao_telegram as imp
from core.models import Briefing, ItemPlantao, Tendencia

D = dt.date


def msg(quando, texto, **extra):
    return {"type": "message", "date_unixtime": str(int(quando.timestamp())), "from": "Fulano de Tal", "from_id": "user99", "text": texto, **extra}


def brie(numero, data, rodada, futuro="Céu claro.", rotulo="Rodada"):
    return f"*SEDEC-RJ*\n_CEMADEN-RJ_ \n\n\n\nBRIEFING DAS CONDIÇÕES METEOROLÓGICAS n° {numero}\nData: {data} \n{rotulo}: {rodada}\n\n*CENÁRIO ATUAL*\n\nSem chuva.\n\n*CENÁRIO FUTURO*\n\nPANORAMA METEOROLÓGICO\n\n{futuro}"


def tend(numero, resumo="Semana quente."):
    return f"SEDEC-RJ\nCEMADEN-RJ\n\n🌧 PREVISÃO E TENDÊNCIA METEOROLÓGICA PARA OS PRÓXIMOS DIAS Nº{numero}\u00a0  \n   \n{resumo}\n\n31/05 – Chuva fraca, de forma isolada, em todo o estado."


class ImportarTelegramTest(Base):
    def ler(self, *mensagens):
        return imp.ler(list(mensagens))

    def test_le_so_briefings_e_tendencias_sem_remetente(self):
        produtos, duvidas = self.ler(
            msg(local(2025, 3, 25, 6, 42), brie("02/2025", "25/03/2025", "07h")),
            msg(local(2025, 5, 12, 19), ["*SEDEC-RJ*\n\n", {"type": "bold", "text": brie("096/2025", "12/05/2025", "19h às 07h", rotulo="Horário")}]),
            msg(local(2022, 5, 30, 17), tend("033/2022")),
            msg(local(2025, 5, 12, 20), "Pessoal, o briefing das condições meteorológicas n° 96/2025 já saiu?"),
            msg(local(2025, 11, 29, 9), brie("01/2025", "29/11/2025", "07h").replace("GICAS n°", "GICAS DO SIMULADO DE SIRENES n°")),
            msg(local(2022, 2, 20, 17), tend("9/2022").replace("OS PRÓXIMOS DIAS", "A CIDADE DE PETRÓPOLIS")),
            {"type": "service", "action": "join"},
        )
        self.assertEqual(duvidas, [])
        self.assertEqual([(p["tipo"], p["data"], p["periodo"], p["numero"], p["ano"]) for p in produtos], [
            ("tendencia", D(2022, 5, 30), "", 33, 2022), ("briefing", D(2025, 3, 24), "dia", 2, 2025), ("briefing", D(2025, 5, 12), "noite", 96, 2025),
        ])
        self.assertNotIn("Fulano", imp.para_json(produtos))
        self.assertIn("nº033/2022".upper()[1:], produtos[0]["texto"].upper())
        self.assertNotIn("\n\n\n", produtos[0]["texto"])
        self.assertEqual(imp.de_json(imp.para_json(produtos))[1]["enviado_em"], local(2025, 3, 25, 6, 42))

    def test_quando_o_texto_e_a_postagem_nao_batem_vale_a_postagem(self):
        produtos, duvidas = self.ler(
            msg(local(2026, 11, 5, 18, 28), brie("619/2026", "06/11/2026", "18h às 06h")),
            msg(local(2025, 10, 25, 7), brie("429/2025", "25/10/2025", "19h às 07h")),
        )
        self.assertEqual([(p["data"], p["periodo"]) for p in produtos], [(D(2025, 10, 24), "dia"), (D(2026, 11, 5), "noite")])
        self.assertEqual(len(duvidas), 2)
        self.assertIn("o texto diz 06/11/2026, noite; foi postado em 05/11/2026 18:28", duvidas[1]["problema"])

    def test_reenvio_correcao_e_numero_repetido(self):
        original = brie("130/2026", "06/03/2026", "19h às 07h")
        produtos, duvidas = self.ler(
            msg(local(2026, 3, 6, 19), original), msg(local(2026, 3, 19, 19, 59), original),  # reenviado 13 dias depois
            msg(local(2026, 5, 21, 7), brie("281/2026", "21/05/2026", "07h às 19h")), msg(local(2026, 5, 21, 19), brie("281/2026", "21/05/2026", "19h às 07h", "Chuva forte.")),
            msg(local(2026, 6, 1, 19), brie("300/2026", "01/06/2026", "19h às 07h", "Erado.")), msg(local(2026, 6, 1, 19, 30), brie("300/2026", "01/06/2026", "19h às 07h", "Certo.")),
        )
        self.assertEqual([(p["numero"], p["data"], p["periodo"]) for p in produtos], [(130, D(2026, 3, 6), "noite"), (281, D(2026, 5, 20), "dia"), (281, D(2026, 5, 21), "noite"), (300, D(2026, 6, 1), "noite")])
        self.assertIn("Certo.", produtos[-1]["texto"])
        self.assertEqual([d["problema"].split(":")[0].split(" do que")[0] for d in duvidas], ["reenvio", "número repetido", "corrige o que saiu em 01/06/2026 19"])
        self.assertEqual(imp.lacunas(produtos)["briefing 2026"][:2], [131, 132])

    def test_outro_produto_no_mesmo_turno_fica_junto(self):
        produtos, duvidas = self.ler(
            msg(local(2026, 8, 5, 16), brie("433/2026", "05/08/2026", "16h às 20h", "Vento à tarde.")), msg(local(2026, 8, 5, 19), brie("434/2026", "05/08/2026", "19h às 07h", "Noite calma.")),
            msg(local(2025, 2, 28, 11), tend("", "Carnaval com sol.").replace("Nº", "")), msg(local(2025, 2, 28, 17), tend("", "Março com frente fria.").replace("Nº", "").replace("31/05", "01/03")),
        )
        self.assertEqual([p["numero"] for p in produtos], [None, 434])
        self.assertIn("Carnaval com sol.", produtos[0]["texto"])
        self.assertLess(produtos[1]["texto"].index("Noite calma."), produtos[1]["texto"].index("postado em 05/08/2026, às 16:00"))
        self.assertIn("Vento à tarde.", produtos[1]["texto"])
        self.assertEqual(sum("guardado junto" in d["problema"] for d in duvidas), 2)

    def test_outro_grupo_so_completa_o_que_falta(self):
        base = self.ler(msg(local(2026, 1, 5, 17), tend("2/2026", "Oficial.")))[0]
        outros = self.ler(msg(local(2026, 1, 5, 15), tend("2/2026", "Rascunho.")), msg(local(2026, 1, 15, 16), tend("5/2026", "Rascunho da 5.")), msg(local(2026, 1, 15, 17), tend("5/2026", "Final da 5.")))[0]
        juntos, duvidas = imp.completar(base, outros)
        self.assertEqual([(p["numero"], "Oficial." in p["texto"] or "Final da 5." in p["texto"]) for p in juntos], [(2, True), (5, True)])
        self.assertEqual(duvidas, [])
        extras = self.ler(msg(local(2025, 12, 28, 10), tend("92/2025", "Rascunho de domingo, com frente fria, muita chuva e vento.")), msg(local(2025, 12, 29, 16), tend("92/2025", "Sol e calor.")), msg(local(2025, 12, 1, 16), tend("", "Solta.").replace("Nº", "")))[0]
        juntos, duvidas = imp.completar(base, extras)
        self.assertEqual([p["data"] for p in juntos], [D(2025, 12, 29), D(2026, 1, 5)])
        self.assertEqual(sorted(d["problema"].split(":")[0] for d in duvidas), ["ficou de fora", "rascunho"])
        self.assertEqual(self.ler(msg(local(2026, 11, 16, 21), "🎬 Abertura\n" + tend("5/2026")))[0], [])
        disputa = imp.completar(base, self.ler(msg(local(2026, 1, 5, 18), tend("3/2026")))[0])
        self.assertEqual((len(disputa[0]), len(disputa[1])), (1, 1))

    def test_varios_arquivos_o_principal_entra_inteiro(self):
        pasta = tempfile.mkdtemp()
        nota = "\n\nSigam o perfil @defesacivil_rj.\n\nterça - min Serrana e máxima Metropolitana\nQuarta - mín Serrana e máx Capital "
        arquivos = {
            "a.json": [msg(local(2025, 6, 12, 19), brie("161/2025", "12/06/2025", "19h às 07h")), msg(local(2025, 6, 13, 7), brie("161/2025", "13/06/2025", "07h às 19h", "Chuva.")), msg(local(2024, 9, 15, 21), tend("").replace("Nº", ""))],
            "b.json": [msg(local(2026, 6, 25, 16), tend("50/2026") + nota), msg(local(2026, 6, 29, 16), tend("").replace("Nº", ""))],
        }
        for nome, m in arquivos.items():
            with open(os.path.join(pasta, nome), "w", encoding="utf-8") as f:
                json.dump({"messages": m}, f)
        call_command("importar_telegram", *(os.path.join(pasta, n) for n in arquivos), "--gravar", "--relatorio", os.path.join(pasta, "r.csv"), stdout=StringIO())
        self.assertEqual(list(Briefing.objects.values_list("numero", flat=True)), [161, 161])
        self.assertEqual(list(Tendencia.objects.order_by("data").values_list("numero", flat=True)), [None, 50])
        self.assertTrue(Tendencia.objects.get(numero=50).texto_original.endswith("@defesacivil_rj."))

    def test_comando_grava_sem_tocar_no_que_existe(self):
        Briefing.objects.create(data=D(2026, 12, 29), periodo="noite", numero=727, ano=2026)
        ItemPlantao.objects.create(data=D(2026, 12, 28), codigo="briefing_noite", numero=700)
        pasta = tempfile.mkdtemp()
        arq = os.path.join(pasta, "result.json")
        with open(arq, "w", encoding="utf-8") as f:
            json.dump({"messages": [msg(local(2026, 12, 28, 18), brie("725/2026", "28/12/2026", "18h às 06h")), msg(local(2026, 12, 29, 18), brie("727/2026", "29/12/2026", "18h às 06h")), msg(local(2026, 10, 8, 16), tend("81/2026"))]}, f)

        def rodar(*args):
            saida = StringIO()
            call_command("importar_telegram", arq, *args, "--relatorio", os.path.join(pasta, "r.csv"), stdout=saida)
            return saida.getvalue()

        self.assertIn("checklist diz 700", rodar())
        self.assertEqual(Briefing.objects.count(), 1)
        limpo = os.path.join(pasta, "p.json")
        rodar("--gravar", "--json", limpo)
        rodar("--gravar")  # repetível
        self.assertEqual((Briefing.objects.count(), Tendencia.objects.count(), ItemPlantao.objects.count()), (2, 1, 1))
        self.assertEqual(Briefing.objects.get(numero=727).texto_original, "")
        with mock.patch.object(imp, "ARQUIVO", imp.Path(limpo)):
            self.assertEqual(imp.importar_do_arquivo(dry_run=True)["novos"], {"briefing": 0, "tendencia": 0})

    def test_importado_e_so_leitura_e_entra_no_historico(self):
        imp.importar(self.ler(msg(local(2025, 6, 10, 19), brie("150/2025", "10/06/2025", "19h às 07h", "Ressaca em Paraty.")), msg(local(2022, 5, 30, 17), tend("33/2022")))[0])
        chave = {"data": "2025-06-10", "periodo": "noite"}
        r = self.client.get("/api/briefings/", chave).json()
        self.assertIn("Ressaca em Paraty.", r["registro"]["texto_original"])
        self.assertNotIn("sugestao", r)
        self.assertEqual(self.client.post("/api/briefings/", {**chave, "numero": "9"}, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/briefings/envio/", {**chave, "enviado": False}, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/tendencias/", {"data": "2022-05-30", "resumo": "x"}, format="json").status_code, 400)
        briefing.do_checklist(D(2025, 6, 10), "briefing_noite", None)
        self.assertIsNotNone(Briefing.objects.get().enviado_em)
        h = self.client.get("/api/producao/historico/", {"tipo": "briefing", "busca": "paraty"}).json()
        self.assertEqual((h["primeiro"], h["itens"][0]["situacao"], h["itens"][0]["trecho"]), ("2025-06", "Importado do Telegram", "Ressaca em Paraty."))
        for ano, n in (("2025", 1), ("2026", 0)):
            self.assertEqual(self.client.get("/api/producao/historico/", {"tipo": "briefing", "busca": "paraty", "ano": ano}).json()["total"], n)
        t = self.client.get("/api/producao/historico/", {"tipo": "tendencia", "mes": "2022-05"}).json()
        self.assertTrue(t["itens"][0]["trecho"].startswith("Semana quente."))

    def test_rota_do_servidor_so_para_superusuario(self):
        self.assertIn(self.client.post("/api/admin/importar-telegram/", {}, format="json").status_code, (403, 404))
