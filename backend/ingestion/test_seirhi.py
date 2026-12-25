"""Coleta do SEIRHI (INEA): lê os pontos embutidos na página, não inventa classificação e preserva o arquivo bom nas falhas."""

from __future__ import annotations

import datetime as dt
import json
import tempfile
from pathlib import Path
from unittest import mock

import requests
from django.test import SimpleTestCase, override_settings

from ingestion import seirhi


def _praia(i=0, **k):
    return {
        "id": f"02RJ01CP{i:04d}", "nome": f"02RJ01CP{i:04d}", "praiaNome": "Forte · Cabo Frio", "municipio": "Cabo Frio", "rhId": "RH-VI",
        "x": 43.286052490899394, "y": 85.19002959603344, "estado": "propria", "houveAmostragem": True, "interditada": False,
        "ultimaColeta": "2026-12-21T00:00:00.000Z", "pctProprios12m": 0.8070175438596491, "boletins12m": 57, **k,
    }


def _agua(i=0, **k):
    hoje = seirhi._agora().date().isoformat()
    return {
        "id": f"rede-01RJ02SC{i:04d}", "codigo": f"SC{i}", "municipio": "Pinheiral", "corpoDagua": "Represa de Santa Cecília",
        "tipo": "Reservatório", "rhId": "RH-III", "lat": -22.482231, "lon": -43.839181, "ultimaColeta": hoje,
        "indices": [
            {"tipo": "NSF", "status": "nao_calculado", "valor": None, "faixa": None, "faltantes": ["Temperatura da água"]},
            {"tipo": "CCME", "status": "calculado", "valor": 71, "faixa": "Regular"},
        ],
        "parametros": [{"nome": "pH", "valor": 7.12, "unidade": ""}, {"nome": "Escherichia coli", "valor": 220.00000000000003, "unidade": "NMP/100mL"}],
        **k,
    }


def _pagina(pontos):
    """A página do Next.js manda o JSON como texto, cortado em blocos em qualquer posição."""
    dados = '20:["$","$L2b",null,{"nota":"a \\"b\\" [c"}]\n21:["$","$L2c",null,{"pontos":' + json.dumps(pontos, ensure_ascii=False) + ',"fim":[]}]\n'
    meio = len(dados) // 2
    blocos = "".join(f"<script>self.__next_f.push([1,{json.dumps(b)}])</script>" for b in (dados[:meio], dados[meio:]))
    return mock.Mock(text=f"<html><script>self.__next_f.push([0])</script>{blocos}</html>")


PRAIAS = [_praia(i) for i in range(200)]
AGUAS = [_agua(i) for i in range(250)]


class SeirhiTests(SimpleTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.pasta = Path(tmp.name)
        cfg = override_settings(SEIRHI_DIR=tmp.name)
        cfg.enable()
        self.addCleanup(cfg.disable)

    def _rodar(self, *respostas):
        with mock.patch("ingestion.seirhi.requests.get", side_effect=respostas) as get:
            return seirhi.sincronizar_se_vencido(), get.call_count

    def _ler(self, nome):
        return json.loads((self.pasta / nome).read_text(encoding="utf-8"))

    def _envelhecer(self, minutos):
        e = self._ler(seirhi.ESTADO)
        e["tentado_em"] = (seirhi._agora() - dt.timedelta(minutes=minutos)).isoformat()
        (self.pasta / seirhi.ESTADO).write_text(json.dumps(e), encoding="utf-8")

    def test_grava_praias_e_aguas_interiores(self):
        self.assertEqual(self._rodar(_pagina(PRAIAS), _pagina(AGUAS))[0], "praias: 200 pontos; águas interiores: 250 pontos")
        p = self._ler("balneabilidade-inea.json")["pontos"][0]
        self.assertEqual((p["praia"], p["municipio"], p["propria"], p["data"], p["proprias12m"]), ("Forte", "Cabo Frio", True, "21/12/2026", 81))
        # Copacabana: a posição do mapa do portal vira a coordenada do cadastro
        self.assertAlmostEqual(p["lat"], -22.982289, places=5)
        self.assertAlmostEqual(p["lon"], -43.188890, places=5)
        a = self._ler("aguas-interiores-inea.json")["pontos"][0]
        self.assertEqual((a["nsf"], a["ccme"]), (None, {"valor": 71, "faixa": "Regular"}))
        self.assertEqual(a["parametros"][1]["valor"], 220.0)
        self.assertEqual(self._ler(seirhi.ESTADO)["erros"], {})

    def test_ponto_sem_classificacao_nunca_vira_propria_ou_impropria(self):
        d = seirhi.montar_praias(PRAIAS + [
            _praia(900, estado="insuficiente", ultimaColeta=None, houveAmostragem=False, pctProprios12m=None),
            _praia(901, estado="em-revisao"),
            _praia(902, x=None),
        ])
        self.assertEqual([len(d["pontos"]), [s["codigo"] for s in d["sem_classificacao"]], d["ignorados"]], [200, ["02RJ01CP0900"], 2])
        self.assertNotIn("propria", d["sem_classificacao"][0])

    def test_aguas_com_coleta_antiga_entram_e_sem_coleta_so_conta(self):
        d = seirhi.montar_interiores(AGUAS + [_agua(900, ultimaColeta=""), _agua(901, ultimaColeta="2018-01-10")])
        self.assertEqual((len(d["pontos"]), d["pontos"][-1]["data"], d["sem_coleta"]), (251, "10/01/2018", 1))

    def test_falha_guarda_o_arquivo_bom_e_nao_atrapalha_a_outra_pagina(self):
        self._rodar(_pagina(PRAIAS), _pagina(AGUAS))
        for ruim in (requests.ConnectTimeout("x"), mock.Mock(text="<html>em manutenção</html>"), _pagina(PRAIAS[:10])):
            self._envelhecer(200)
            saida, _ = self._rodar(ruim, _pagina(AGUAS))
            self.assertIn("praias: falhou", saida)
            self.assertIn("águas interiores: 250 pontos", saida)
            self.assertEqual(len(self._ler("balneabilidade-inea.json")["pontos"]), 200)
            self.assertIn("praias", self._ler(seirhi.ESTADO)["erros"])

    def test_intervalo_entre_leituras(self):
        self._rodar(_pagina(PRAIAS), _pagina(AGUAS))
        self._envelhecer(100)
        self.assertEqual(self._rodar(), (None, 0))
        self._envelhecer(181)
        self._rodar(requests.ConnectTimeout("x"), requests.ConnectTimeout("x"))
        self._envelhecer(20)
        self.assertEqual(self._rodar(), (None, 0))
        self._envelhecer(31)
        self.assertEqual(self._rodar(_pagina(PRAIAS), _pagina(AGUAS))[1], 2)

    def test_desligado_fora_do_servidor(self):
        with override_settings(SEIRHI_DIR="/pasta/que/nao/existe"):
            self.assertEqual(self._rodar(), (None, 0))
