"""Texto original dos informativos antigos (arquivo limpo, tirado do Telegram). Regras em `core/importacao_textos_informativos.py`.

    python manage.py importar_textos_informativos informativos_textos.json             # simulação: conta e desfaz
    python manage.py importar_textos_informativos informativos_textos.json --gravar    # grava no banco do ambiente atual"""

from __future__ import annotations

import json
from pathlib import Path

from django.core.management.base import BaseCommand

from core.importacao_textos_informativos import importar


class Command(BaseCommand):
    help = "Completa os informativos antigos com o texto original do Telegram."

    def add_arguments(self, parser):
        parser.add_argument("arquivo")
        parser.add_argument("--gravar", action="store_true", help="Sem esta opção apenas simula.")

    def handle(self, *args, arquivo, gravar, **opts):
        r = importar(json.loads(Path(arquivo).read_text(encoding="utf-8")), dry_run=not gravar)
        self.stdout.write(json.dumps(r, ensure_ascii=False, indent=1))
        self.stdout.write(self.style.SUCCESS("Gravado.") if gravar else self.style.WARNING("Simulação: nada foi gravado (use --gravar)."))
