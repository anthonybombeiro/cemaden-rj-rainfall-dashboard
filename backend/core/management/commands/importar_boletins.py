"""Boletins extraordinários antigos do Telegram: `python manage.py importar_boletins boletins.json [--gravar]`. Formato em `core/boletim.py` (importar)."""

import json
from pathlib import Path

from django.core.management.base import BaseCommand

from core import boletim


class Command(BaseCommand):
    help = "Importa boletins extraordinários antigos. Sem --gravar, só conta."

    def add_arguments(self, parser):
        parser.add_argument("arquivo")
        parser.add_argument("--gravar", action="store_true")

    def handle(self, *args, arquivo, gravar, **opts):
        r = boletim.importar(json.loads(Path(arquivo).read_text(encoding="utf-8-sig")), dry_run=not gravar)
        self.stdout.write(f"novos: {r['novos']}; já no painel ou vazios: {r['ja_no_painel']}")
        self.stdout.write(self.style.SUCCESS("Gravado.") if gravar else self.style.WARNING("Simulação: nada foi gravado (use --gravar)."))
