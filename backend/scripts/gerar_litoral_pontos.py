"""Gera backend/core/data/litoral_pontos.json (pontos de praia por município, para o alerta de ressaca) a partir de frontend/public/praias-rj.json.
Uso, na raiz do repositório: python backend/scripts/gerar_litoral_pontos.py frontend/public/praias-rj.json backend/core/data/litoral_pontos.json
Mesmo arredondamento do mapa das praias (lib/riscoPraias.ts): praias a menos de ~0,08° usam o mesmo ponto."""
import json, sys
PASSO = 0.08
entrada, saida = sys.argv[1], sys.argv[2]
praias = json.load(open(entrada, encoding="utf-8"))
por_mun = {}
for p in praias:
    m = por_mun.setdefault(p["m"], {"praias": 0, "pontos": {}})
    m["praias"] += 1
    k = (round(round(p["lat"] / PASSO) * PASSO, 2), round(round(p["lon"] / PASSO) * PASSO, 2))
    m["pontos"].setdefault(k, [round(p["lat"], 3), round(p["lon"], 3)])
out = {mun: {"praias": d["praias"], "pontos": list(d["pontos"].values())} for mun, d in sorted(por_mun.items())}
json.dump(out, open(saida, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "municípios,", sum(len(d["pontos"]) for d in out.values()), "pontos")
