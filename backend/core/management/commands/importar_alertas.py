"""`python manage.py importar_alertas arquivo.json [--gravar]`. O arquivo fica fora do repositório, que é público. Formato em `core/alertas_idap.py` (importar)."""

import json
from pathlib import Path

from django.core.management.base import BaseCommand

from core import alertas_idap


class Command(BaseCommand):
    help = "Importa Alertas antigos. Sem --gravar, só conta."

    def add_arguments(self, parser):
        parser.add_argument("arquivo")
        parser.add_argument("--gravar", action="store_true")

    def handle(self, *args, arquivo, gravar, **opts):
        r = alertas_idap.importar(json.loads(Path(arquivo).read_text(encoding="utf-8-sig")), dry_run=not gravar)
        self.stdout.write("; ".join(f"{k}: {v}" for k, v in r.items()))
        self.stdout.write(self.style.SUCCESS("Gravado.") if gravar else self.style.WARNING("Simulação: nada foi gravado (use --gravar)."))
