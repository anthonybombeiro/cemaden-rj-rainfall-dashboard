"""Regras do alerta de ressaca (core/ressaca_regras.py): limiares iguais aos do mapa das praias, avaliação, quando avisar sem repetir e texto.
Python puro: roda com `python manage.py test core.test_ressaca_regras` ou `python -m unittest core.test_ressaca_regras`."""

from __future__ import annotations

import datetime as dt
import unittest

from core import ressaca_regras as r

AGORA = dt.datetime(2026, 12, 30, 9, 0)


def serie(ondas, ventos=None, periodos=None):
    n = len(ondas)
    return r.Serie([AGORA + dt.timedelta(hours=i) for i in range(n)], ondas, periodos or [10.0] * n, ventos or [10.0] * n)


class NivelTest(unittest.TestCase):
    def test_limiares_iguais_aos_do_mapa(self):
        self.assertEqual(r.nivel(1.49, 36.9), r.BAIXO)
        self.assertEqual(r.nivel(1.5, None), r.ATENCAO)
        self.assertEqual(r.nivel(1.0, 37.0), r.ATENCAO)
        self.assertEqual(r.nivel(2.49, 80.0), r.ATENCAO)
        self.assertEqual(r.nivel(2.5, None), r.ALTO)
        self.assertEqual(r.nivel(None, 60.0), r.SEM_DADO)


class AvaliarTest(unittest.TestCase):
    def test_pior_caso_entre_os_pontos_e_hora_do_pico(self):
        a = r.avaliar("Niterói", 24, [serie([1.0, 1.2, 1.1]), serie([1.4, 2.6, 2.0], periodos=[9.0, 13.0, 12.0])])
        self.assertEqual(a.nivel, r.ALTO)
        self.assertEqual(a.onda_max, 2.6)
        self.assertEqual(a.periodo, 13.0)
        self.assertEqual(a.pico, AGORA + dt.timedelta(hours=1))
        self.assertEqual(a.praias, 24)

    def test_sem_onda_fica_sem_dado(self):
        self.assertEqual(r.avaliar("Macaé", 6, [serie([None, None])]).nivel, r.SEM_DADO)


def av(mun, nivel, onda=2.0):
    return r.Avaliacao(mun, nivel, onda, 10.0, 20.0, AGORA, 5)


class DecidirTest(unittest.TestCase):
    def test_abre_novo_e_ordena_alto_primeiro(self):
        novos, enc = r.decidir([av("Maricá", r.ATENCAO, 1.8), av("Rio de Janeiro", r.ALTO, 2.8), av("Paraty", r.BAIXO, 0.5)], {}, AGORA)
        self.assertEqual([a.municipio for a in novos], ["Rio de Janeiro", "Maricá"])
        self.assertEqual(enc, [])

    def test_nao_repete_o_mesmo_nivel_dentro_da_validade(self):
        abertos = {"Niterói": r.Aberto(r.ATENCAO, AGORA - dt.timedelta(hours=3))}
        self.assertEqual(r.decidir([av("Niterói", r.ATENCAO)], abertos, AGORA)[0], [])

    def test_avisa_de_novo_quando_o_nivel_sobe(self):
        abertos = {"Niterói": r.Aberto(r.ATENCAO, AGORA - dt.timedelta(hours=3))}
        self.assertEqual([a.municipio for a in r.decidir([av("Niterói", r.ALTO, 2.7)], abertos, AGORA)[0]], ["Niterói"])

    def test_nivel_menor_que_o_avisado_nao_sai(self):
        abertos = {"Niterói": r.Aberto(r.ALTO, AGORA - dt.timedelta(hours=3))}
        self.assertEqual(r.decidir([av("Niterói", r.ATENCAO)], abertos, AGORA)[0], [])

    def test_lembrete_depois_da_validade(self):
        abertos = {"Niterói": r.Aberto(r.ALTO, AGORA - r.VALIDADE)}
        self.assertEqual(len(r.decidir([av("Niterói", r.ALTO)], abertos, AGORA)[0]), 1)

    def test_encerra_quando_volta_ao_calmo_mas_nao_sem_previsao(self):
        abertos = {"Niterói": r.Aberto(r.ALTO, AGORA), "Macaé": r.Aberto(r.ATENCAO, AGORA)}
        novos, enc = r.decidir([av("Niterói", r.BAIXO, 1.0), av("Macaé", r.SEM_DADO, None)], abertos, AGORA)
        self.assertEqual((novos, enc), ([], ["Niterói"]))

    def test_lagoas_e_fundo_de_baia_ficam_fora(self):
        self.assertEqual(r.decidir([av("Araruama", r.ALTO, 3.0), av("São Gonçalo", r.ALTO, 3.0)], {}, AGORA)[0], [])


class TextoTest(unittest.TestCase):
    def test_mensagem_em_portugues_com_numeros_brasileiros(self):
        a = r.Avaliacao("Rio de Janeiro", r.ALTO, 2.8, 13.0, 40.0, AGORA + dt.timedelta(hours=6), 57)
        b = r.Avaliacao("Maricá", r.ATENCAO, 1.7, 9.0, 20.0, AGORA + dt.timedelta(days=1, hours=2), 1)
        t = r.texto([a, b], AGORA, marinha=["aviso de ressaca 1234/2026 em vigor até 31/12 21h"], boia="Boia RJ-4, 08h: ondas de 1,2 m.")
        self.assertIn("🔴 Ressaca / risco alto:", t)
        self.assertIn("• Rio de Janeiro: ondas até 2,8 m, período 13 s, vento até 40 km/h, pico hoje às 15h", t)
        self.assertIn("• Maricá: ondas até 1,7 m, período 9 s, pico amanhã às 11h", t)
        self.assertLess(t.index("Rio de Janeiro"), t.index("Maricá"))
        self.assertIn("Marinha: aviso de ressaca 1234/2026", t)
        self.assertLess(len(t), 1024)  # cabe numa mensagem do Telegram com folga


if __name__ == "__main__":
    unittest.main()
