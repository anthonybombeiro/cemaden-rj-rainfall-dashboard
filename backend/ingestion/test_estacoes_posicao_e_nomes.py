"""29/12/2026: posição exata do CEMADEN Nacional, nomes do Wunderground por bairro e linhas velhas do XML do INEA."""

from __future__ import annotations

import datetime as dt
import json
from unittest import mock

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from core.models import Source, Station
from ingestion.connectors import cemaden_rj_pluviometros as cem
from ingestion.connectors import inea
from ingestion.connectors.wunderground import STATIONS_RJ
from ingestion.wunderground_bairros import BAIRROS, nomes_de_exibicao


def _registro(idestacao, nome, tipo=1):
    return {"idestacao": idestacao, "nomeestacao": nome, "cidade": "ANGRA DOS REIS", "codibge": 3300100, "uf": "RJ", "tipoestacao": tipo,
            "ultimovalor": 0, "datahoraUltimovalor": "29/12/26 20:10"}


def _jsonp(*estacoes):
    return ("estacoes(" + json.dumps([{"estacao": list(estacoes)}]) + ");").encode("utf-8")


BANQUETA = {"idestacao": 3435, "latitude": -22.96894, "longitude": -44.28112, "codestacao": "330010016A"}
GEO = {"idestacao": 13756, "latitude": -23.01169, "longitude": -44.295751, "codestacao": "330010006G"}


class PosicaoCemadenTests(TestCase):
    def setUp(self):
        self.lista = [_registro(3435, "Banqueta"), _registro(13756, "Marinas (U)", 10)]
        self.arquivos = {"311": _jsonp(BANQUETA), "327mi": _jsonp(), "333": _jsonp(GEO)}
        self.baixados = []
        cem._tabela_cache.clear()
        self.addCleanup(cem._tabela_cache.clear)
        for alvo, novo in (("requests.get", self._get), ("_buscar_cod_estacao", lambda _id: None)):
            p = mock.patch.object(cem.requests, "get", side_effect=novo) if alvo == "requests.get" else mock.patch.object(cem, alvo, side_effect=novo)
            p.start()
            self.addCleanup(p.stop)

    def _get(self, url, **_kw):
        resp = mock.Mock()
        if "getJson2" in url:
            resp.json.return_value = self.lista
            return resp
        chave = url.rsplit("/", 1)[1].replace("_24.json", "")
        self.baixados.append(chave)
        corpo = self.arquivos[chave]
        if isinstance(corpo, Exception):
            raise corpo
        resp.content = corpo
        return resp

    def _rodar(self):
        cem._tabela_cache.clear()
        self.baixados.clear()
        estacoes = {e["external_id"]: e for e in cem.CemadenMcticConnector().fetch_stations()}
        fonte, _ = Source.objects.get_or_create(slug="cemaden_mctic", defaults={"name": "CEMADEN"})
        for e in estacoes.values():
            Station.objects.update_or_create(source=fonte, external_id=e["external_id"], defaults={k: v for k, v in e.items() if k != "external_id"})
        return estacoes

    def test_usa_a_posicao_do_mapa_interativo(self):
        e = self._rodar()
        self.assertEqual((e["3435"]["latitude"], e["3435"]["longitude"]), (-22.96894, -44.28112))
        self.assertEqual((e["13756"]["latitude"], e["13756"]["longitude"]), (-23.01169, -44.295751))
        self.assertIs(e["3435"]["raw_metadata"]["coordenadas_aproximadas"], False)
        self.assertEqual(e["3435"]["raw_metadata"]["cod_estacao"], "330010016A")

    def test_nao_baixa_de_novo_no_mesmo_dia_e_baixa_com_estacao_nova(self):
        self._rodar()
        e = self._rodar()
        self.assertEqual(self.baixados, [])
        self.assertEqual(e["3435"]["latitude"], -22.96894)
        self.lista.append(_registro(3436, "Enseada"))
        self.arquivos["311"] = _jsonp(BANQUETA, GEO, {"idestacao": 3436, "latitude": -22.987, "longitude": -44.32})
        e = self._rodar()
        self.assertEqual(self.baixados, ["311"])  # o 1º arquivo já completou a lista
        self.assertEqual(e["3436"]["latitude"], -22.987)

    def test_consulta_vencida_com_fonte_fora_do_ar_mantem_a_posicao(self):
        self._rodar()
        for st in Station.objects.all():
            st.raw_metadata["posicao_proxima_consulta"] = (timezone.now() - dt.timedelta(minutes=1)).isoformat()
            st.save()
        self.arquivos = {k: OSError("fora do ar") for k in self.arquivos}
        e = self._rodar()
        self.assertEqual(len(self.baixados), 3)
        self.assertEqual(e["3435"]["latitude"], -22.96894)
        self.assertIs(e["3435"]["raw_metadata"]["coordenadas_aproximadas"], False)
        # tenta de novo em ~1 h, não na rodada seguinte
        self._rodar()
        self.assertEqual(self.baixados, [])
        self.assertLess(e["3435"]["raw_metadata"]["posicao_proxima_consulta"], (timezone.now() + dt.timedelta(hours=2)).isoformat())

    def test_servidor_sem_resposta_nao_tenta_os_outros_arquivos(self):
        self.arquivos["311"] = cem.requests.ConnectTimeout("sem resposta")
        self._rodar()
        self.assertEqual(self.baixados, ["311"])

    def test_sem_posicao_ou_fora_do_estado_fica_no_centro_do_municipio(self):
        self.arquivos = {"311": _jsonp({**BANQUETA, "latitude": 0, "longitude": 0}), "327mi": OSError("x"), "333": _jsonp(GEO)}
        e = self._rodar()
        self.assertEqual((e["3435"]["latitude"], e["3435"]["longitude"]), cem._centroide_por_codibge(3300100))
        self.assertIs(e["3435"]["raw_metadata"]["coordenadas_aproximadas"], True)
        self.assertIs(e["13756"]["raw_metadata"]["coordenadas_aproximadas"], False)


class NomesWundergroundTests(SimpleTestCase):
    def test_nenhum_nome_repetido(self):
        nomes = nomes_de_exibicao(STATIONS_RJ)
        self.assertEqual(len(nomes), len(STATIONS_RJ))
        self.assertEqual(len(set(nomes.values())), len(nomes))
        self.assertLessEqual(set(BAIRROS), set(nomes))

    def test_formato(self):
        nomes = nomes_de_exibicao(STATIONS_RJ)
        self.assertEqual(nomes["IRIODE89"], "Rio de Janeiro – Copacabana")
        self.assertEqual(nomes["IRIODE90"], "Rio de Janeiro – Cidade Universitária (IRIODE90)")
        self.assertEqual(nomes["ICUNHA2"], "Cunha (ICUNHA2)")
        self.assertEqual(nomes["IAREAL7"], "Areal")


class XmlIneaLinhaVelhaTests(SimpleTestCase):
    def test_linha_velha_nao_vira_leitura(self):
        def estacao(nome, quando, chuva, nivel):
            return (f'<estacao id="1" tipo="Plu/Flu"><nome>{nome}</nome><data_hora>{quando:%d/%m/%Y %H:%M}</data_hora><dado_ultimo>{chuva}</dado_ultimo>'
                    f"<chuva_1h>SD</chuva_1h><chuva_4h>0.0</chuva_4h><chuva_24h>1.4</chuva_24h><chuva_96h>5.8</chuva_96h><chuva_30d>9</chuva_30d>"
                    f"<nivel_rio>{nivel}</nivel_rio></estacao>")

        agora = timezone.now().astimezone(inea.TZ_RJ)
        xml = "<estacoes>" + estacao("Paracambi", agora, "0.2", "0.73") + estacao("São Gonçalo", agora - dt.timedelta(days=80), "2.7", "2.10") + "</estacoes>"
        with mock.patch.object(inea, "_fetch_xml", return_value=xml):
            linhas = inea._fetch_leituras_xml()
        self.assertEqual((linhas["PARACAMBI"]["chuva_mm"], linhas["PARACAMBI"]["nivel_m"]), (0.2, 0.73))
        velha = linhas["SAO GONCALO"]
        self.assertTrue(velha["desatualizada"])
        self.assertIsNone(velha["data_hora"])
        self.assertIsNone(velha["nivel_m"])
