"""Resumos das condições observadas antigos, da exportação do Telegram Desktop (JSON). Regras em `core/importacao_resumos.py`.

    python manage.py importar_resumos result.json                        # simulação: conta por ano e lista as dúvidas
    python manage.py importar_resumos result.json --json resumos.json    # também grava o arquivo limpo, só com os resumos, para o servidor
    python manage.py importar_resumos result.json --gravar               # grava no banco do ambiente atual"""

from __future__ import annotations

import json as js
from collections import Counter
from pathlib import Path

from django.core.management.base import BaseCommand

from core import importacao_resumos as imp


class Command(BaseCommand):
    help = "Importa os resumos das condições observadas da exportação do Telegram Desktop."

    def add_arguments(self, parser):
        parser.add_argument("arquivo")
        parser.add_argument("--gravar", action="store_true", help="Sem esta opção apenas simula.")
        parser.add_argument("--json", help="Grava aqui só os resumos, sem remetente nem conversa.")

    def handle(self, *args, arquivo, gravar, json=None, **opts):
        resumos, duvidas = imp.ler(js.loads(Path(arquivo).read_text(encoding="utf-8"))["messages"])
        for ano, n in sorted(Counter(r["dia"].year for r in resumos).items()):
            self.stdout.write(f"{ano}: {n}")
        self.stdout.write(f"dúvidas: {len(duvidas)}")
        for d in duvidas:
            self.stdout.write(f"  {d['data']}: {d['problema']}")
        if json:
            Path(json).write_text(imp.para_json(resumos), encoding="utf-8")
        r = imp.importar(resumos, dry_run=not gravar)
        self.stdout.write(f"novos: {r['novos']}; já no painel: {len(r['ja_no_painel'])}")
        self.stdout.write("Gravado." if gravar else "Simulação: nada foi gravado (use --gravar).")
