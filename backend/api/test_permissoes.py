"""Tipos de acesso no sistema inteiro: cada tipo grava só nas suas áreas, todos leem, e nenhuma rota de gravação fica sem classificação."""
from __future__ import annotations

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase
from rest_framework.permissions import SAFE_METHODS
from rest_framework.test import APITestCase

from api import permissoes as pm
from api.urls import urlpatterns
from core.models import PerfilUsuario

User = get_user_model()
SENHA = "senha-de-teste-9"
# Uma rota de gravação por área (corpo vazio: quem pode passa da permissão e recebe 400/404; quem não pode recebe 403).
GRAVA = {
    "nivel": [("post", "/api/monitoramento/registrar/")],
    "meteorologia": [
        ("post", "/api/previsoes/"), ("delete", "/api/previsoes/999/"), ("put", "/api/previsoes/texto-geral/"), ("put", "/api/sistemas-atuantes/"),
        ("patch", "/api/avisos-meteorologicos/999/"), ("post", "/api/avisos-meteorologicos/999/emitir/"), ("post", "/api/plantao/checklist/"),
        ("post", "/api/plantao/livro/"), ("post", "/api/plantao/livro/enviar/"), ("patch", "/api/informativos/999/"), ("post", "/api/informativos/999/enviar/"),
        ("post", "/api/informativos/999/envios/"), ("post", "/api/informativos/importacao-revisao/"),
        ("post", "/api/panoramas/"), ("post", "/api/briefings/"), ("post", "/api/briefings/met/"), ("post", "/api/briefings/envio/"),
        ("post", "/api/tendencias/"), ("post", "/api/tendencias/envio/"),
        ("patch", "/api/boletins/999/"), ("post", "/api/boletins/999/enviar/"),
    ],
    "geologia": [("post", "/api/recomendacoes/"), ("patch", "/api/recomendacoes/999/"), ("post", "/api/acionamentos-municipio/"), ("post", "/api/briefings/geo/"),
                 ("post", "/api/pontos-apoio/"), ("patch", "/api/pontos-apoio/999/"), ("post", "/api/sirenes-protocolo/"), ("patch", "/api/protocolo-sirenes/999/")],
    "hidrologia": [("post", "/api/notas-hidrologicas/"), ("post", "/api/briefings/hidro/")],
    "alertas": [
        ("post", "/api/alertas/"), ("patch", "/api/alertas/999/"), ("delete", "/api/alertas/999/"), ("post", "/api/alertas/999/pedir/"), ("post", "/api/alertas/999/enviar/"),
        ("post", "/api/alertas/modelos/"), ("patch", "/api/alertas/modelos/99999/"),
    ],
    "estacoes": [("post", "/api/suspensoes/"), ("post", "/api/suspensoes/999/reativar/")],
    "contatos": [("patch", "/api/contatos/municipios/99999/"), ("post", "/api/contatos/redecs/99/")],
    "administracao": [("post", "/api/usuarios/"), ("get", "/api/usuarios/"), ("get", "/api/avisos-risco/telegram/"), ("get", "/api/telegram/destinos/"), ("get", "/api/telegram/encontrar/"), ("post", "/api/admin/migrate/")],
}
AVISOS = {"aviso_hidrologico": ("avisos", "hidrologico"), "aviso_geologico": ("avisos", "geologico"), "aviso_meteorologico": ("boletins", "meteorologico"), "aviso_incendio": ("boletins", "incendio")}


class RotasClassificadasTest(SimpleTestCase):
    def test_toda_rota_que_grava_tem_area(self):
        sem = []
        for u in urlpatterns:
            cls = getattr(u.callback, "view_class", None) or getattr(u.callback, "cls", None)
            acoes = getattr(u.callback, "actions", None)
            metodos = acoes.keys() if acoes else [m for m in ("post", "put", "patch", "delete") if hasattr(cls, m)]
            if any(m.upper() not in SAFE_METHODS for m in metodos) and pm.area_da_rota(u.name) is None:
                sem.append(u.name)
        self.assertEqual(sem, [])

    def test_nomes_e_areas_existem(self):
        nomes = {u.name for u in urlpatterns}
        self.assertEqual((set(pm.ROTAS) | pm.SO_ADMIN_LE | pm.LIVRES) - nomes, set())
        self.assertEqual(set(pm.ROTAS.values()) - set(pm.AREAS), {"aviso_*", "telegram_*", "alertas_*"})
        self.assertEqual({a for t in pm.TIPOS.values() for a in t}, set(pm.AREAS))
        self.assertEqual(set(pm.TIPOS), set(pm.ROTULOS))


class PermissoesTest(APITestCase):
    def setUp(self):
        self.adm = User.objects.create_superuser("chefe", "c@x.org", SENHA)
        self.u = User.objects.create_user("pessoa", "p@x.org", SENHA)

    def conferir(self, areas):
        for area, rotas in GRAVA.items():
            if area == "administracao" and area in areas:
                rotas = rotas[1:3]  # não roda a migração no teste
            for metodo, url in rotas:
                r = getattr(self.client, metodo)(url, {}, format="json")
                self.assertEqual(r.status_code != 403, area in areas, (area, metodo, url, r.status_code))
        for area, (rota, tipo) in AVISOS.items():
            r = self.client.post(f"/api/avisos-risco/{rota}/", {"tipo": tipo}, format="json")
            self.assertEqual(r.status_code, 400 if area in areas else 403, (area, r.data))
        for url in ("/api/recomendacoes/", "/api/previsoes/", "/api/avisos-risco/", "/api/notas-hidrologicas/", "/api/plantao/checklist/", "/api/monitoramento/niveis/", "/api/suspensoes/"):
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_cada_tipo_grava_so_nas_suas_areas(self):
        for tipo in ("", *PerfilUsuario.Tipo.values):
            with self.subTest(tipo=tipo or "conta antiga"):
                PerfilUsuario.objects.update_or_create(usuario=self.u, defaults={"tipo": tipo})
                self.client.logout()
                self.client.login(username="pessoa", password=SENHA)
                eu = self.client.get("/api/auth/me/").data
                self.assertEqual((eu["tipo"], eu["role"], eu["admin_real"]), (tipo or "operador", "operador", False))
                self.conferir(eu["pode"])
                self.assertEqual(self.client.patch("/api/auth/profile/", {"first_name": "Ana"}, format="json").status_code, 200)  # a própria conta, sempre
                self.assertEqual(self.client.post("/api/auth/agir-como/", {"tipo": "administrador"}, format="json").status_code, 403)

    def test_regras_pedidas(self):
        t = pm.TIPOS
        for especialista in ("geologo", "hidrologo", "meteorologista"):
            self.assertIn("nivel", t[especialista])
        self.assertEqual((t["avancado"], t["ligacao"], t["operador"]), ([], ["alertas_aprovar"], ["nivel", "estacoes", "contatos"]))
        self.assertEqual({"geologia", "aviso_geologico"} - set(t["geologo"]), set())
        self.assertEqual({"hidrologia", "aviso_hidrologico"} - set(t["hidrologo"]), set())
        self.assertEqual({"meteorologia", "aviso_meteorologico", "aviso_incendio"} - set(t["meteorologista"]), set())
        self.assertEqual(set(t["administrador"]) - set(t["tecnico"]), {"administracao", "alertas_aprovar"})
        for tipo in ("geologo", "hidrologo", "meteorologista", "tecnico", "operador"):
            self.assertIn("estacoes", t[tipo])
        self.assertEqual([k for k, v in t.items() if "administracao" in v], ["administrador"])

    def test_administrador_age_como_outro_tipo_e_volta(self):
        self.client.login(username="chefe", password=SENHA)
        self.conferir(pm.AREAS)
        r = self.client.post("/api/auth/agir-como/", {"tipo": "hidrologo"}, format="json").data
        self.assertEqual((r["tipo"], r["role"], r["admin_real"]), ("hidrologo", "operador", True))
        self.conferir(pm.TIPOS["hidrologo"])
        self.adm.refresh_from_db()
        self.assertTrue(self.adm.is_superuser)
        self.assertEqual(self.client.post("/api/auth/agir-como/", {"tipo": "xis"}, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/auth/agir-como/", {"tipo": ""}, format="json").data["role"], "admin")
        self.assertEqual(self.client.get("/api/usuarios/").status_code, 200)

    def test_sem_login_nada(self):
        self.assertEqual(self.client.get("/api/previsoes/").status_code, 403)
        self.assertEqual(self.client.post("/api/previsoes/", {}, format="json").status_code, 403)
