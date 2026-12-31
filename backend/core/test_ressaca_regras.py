"""Regras do alerta de ressaca (core/ressaca_regras.py): limiares de onda, avaliação, quando avisar sem repetir e texto.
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
    def test_limiares_da_onda(self):
        self.assertEqual([r.nivel(o) for o in (1.49, 1.5, 2.49, 2.5, None)], [r.BAIXO, r.ATENCAO, r.ATENCAO, r.ALTO, r.SEM_DADO])

    def test_vento_sozinho_nao_gera_alerta(self):  # Itaguaí, 31/12/2026: onda de 1,1 m e vento de 37,1 km/h
        a = r.avaliar("Itaguaí", 9, [serie([1.08], ventos=[80.0])])
        self.assertEqual((a.nivel, a.vento_max), (r.BAIXO, 80.0))
        self.assertEqual(r.decidir([a], {}, AGORA)[0], [])

    def test_motivo_diz_que_atencao_nao_e_ressaca(self):
        self.assertIn("Não é ressaca", r.motivo(r.avaliar("Arraial do Cabo", 7, [serie([1.64])])))
        self.assertIn("limite de ressaca", r.motivo(r.avaliar("Niterói", 24, [serie([2.5])])))
        self.assertIn("não gera alerta", r.motivo(r.avaliar("Araruama", 1, [serie([3.0])])))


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
    def test_so_o_nivel_alto_se_chama_ressaca(self):
        self.assertTrue(r.texto([av("Arraial do Cabo", r.ATENCAO, 1.6)], AGORA).startswith("⚠️ AVISO DE MAR AGITADO"))
        self.assertNotIn("RESSACA", r.texto([av("Arraial do Cabo", r.ATENCAO, 1.6)], AGORA).upper())
        self.assertTrue(r.texto([av("Niterói", r.ALTO, 2.6), av("Maricá", r.ATENCAO, 1.6)], AGORA).startswith("⚠️ ALERTA DE RESSACA"))

    def test_mensagem_em_portugues_com_numeros_brasileiros(self):
        a = r.Avaliacao("Rio de Janeiro", r.ALTO, 2.8, 13.0, 40.0, AGORA + dt.timedelta(hours=6), 57)
        b = r.Avaliacao("Maricá", r.ATENCAO, 1.7, 9.0, 20.0, AGORA + dt.timedelta(days=1, hours=2), 1)
        t = r.texto([a, b], AGORA, marinha=["aviso de ressaca 1234/2026 em vigor até 31/12 21h"], boia="Boia RJ-4, 08h: ondas de 1,2 m.")
        self.assertIn("🔴 Ressaca:", t)
        self.assertIn("• Rio de Janeiro: ondas até 2,8 m, período 13 s, vento até 40 km/h, pico hoje às 15h", t)
        self.assertIn("• Maricá: ondas até 1,7 m, período 9 s, pico amanhã às 11h", t)
        self.assertLess(t.index("Rio de Janeiro"), t.index("Maricá"))
        self.assertIn("Marinha: aviso de ressaca 1234/2026", t)
        self.assertLess(len(t), 1024)  # cabe numa mensagem do Telegram com folga


if __name__ == "__main__":
    unittest.main()
