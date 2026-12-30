"""Briefings e tendências antigos da exportação do Telegram Desktop (JSON). Regras em `core/importacao_telegram.py`.

    python manage.py importar_telegram result.json                          # simulação: conta, mostra as lacunas e grava o relatório de dúvidas
    python manage.py importar_telegram result.json --json produtos.json     # também grava o arquivo limpo, só com os produtos, para o servidor
    python manage.py importar_telegram result.json --gravar                 # grava no banco do ambiente atual
    python manage.py importar_telegram geral.json meteorologia.json         # dos arquivos seguintes entra só o que falta no primeiro

`--extras transcritos.json`: textos copiados à mão de uma arte, quando não há versão em texto."""

from __future__ import annotations

import csv
import json as js
from collections import Counter
from pathlib import Path

from django.core.management.base import BaseCommand

from core import importacao_telegram as imp


class Command(BaseCommand):
    help = "Importa briefings e tendências da exportação do Telegram Desktop."

    def add_arguments(self, parser):
        parser.add_argument("arquivos", nargs="+", help="O primeiro é o principal; dos outros entra só o que falta.")
        parser.add_argument("--gravar", action="store_true", help="Sem esta opção apenas simula.")
        parser.add_argument("--extras", help="JSON no formato do arquivo limpo, com o que foi transcrito à mão (texto que só existe na arte).")
        parser.add_argument("--json", help="Grava aqui só os produtos, sem remetente nem conversa.")
        parser.add_argument("--relatorio", default="importacao_telegram_duvidas.csv")

    def handle(self, *args, arquivos, gravar, extras=None, json=None, relatorio, **opts):
        produtos, duvidas = [], []
        for n, arquivo in enumerate(arquivos):
            lidos, problemas = imp.ler(js.loads(Path(arquivo).read_text(encoding="utf-8"))["messages"])
            if n == 0:  # o principal entra inteiro, inclusive sem número e com número repetido
                produtos, duvidas = lidos, problemas
                continue
            antes = len(produtos)
            produtos, disputas = imp.completar(produtos, lidos)
            entraram = {id(p) for p in produtos}
            nomes = {(imp._nome(p), imp.timezone.localtime(p["enviado_em"]).strftime("%d/%m/%Y %H:%M")) for p in lidos if id(p) in entraram}
            duvidas += [d for d in problemas if (d["produto"], d["data"]) in nomes] + disputas
            self.stdout.write(f"do arquivo {n + 1}: {len(produtos) - antes} que faltavam")
        if extras:
            antes = len(produtos)
            produtos, disputas = imp.completar(produtos, imp.de_json(Path(extras).read_text(encoding="utf-8")))
            duvidas += disputas
            self.stdout.write(f"transcritos à mão: {len(produtos) - antes}")
        for (tipo, ano), n in sorted(Counter((p["tipo"], p["ano"]) for p in produtos).items()):
            self.stdout.write(f"{tipo} {ano}: {n}")
        for ano, faltam in imp.lacunas(produtos).items():
            self.stdout.write(f"números que faltam em {ano}: {', '.join(map(str, faltam)) or 'nenhum'}")
        with open(relatorio, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, ["data", "produto", "problema"], delimiter=";")
            w.writeheader()
            w.writerows(duvidas)
        self.stdout.write(f"dúvidas: {len(duvidas)} (em {relatorio})")
        if json:
            Path(json).write_text(imp.para_json(produtos), encoding="utf-8")
            self.stdout.write(f"arquivo só com os produtos: {json}")
        r = imp.importar(produtos, dry_run=not gravar)
        self.stdout.write(js.dumps(r, ensure_ascii=False, indent=1))
        self.stdout.write(self.style.SUCCESS("Gravado.") if gravar else self.style.WARNING("Simulação: nada foi gravado (use --gravar)."))
