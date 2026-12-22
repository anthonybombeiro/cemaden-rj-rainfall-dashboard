"""Gera as camadas de bacias para o painel (frontend/public/geo/). Fontes: INEA (WFS INDE) e ANA BHO 6."""
import json, sys, re, collections
import shapely
from shapely.geometry import shape, mapping
from shapely import wkt as W

CAP = sys.argv[1]; REC = sys.argv[2]; OUT = sys.argv[3]

def arred(g, nd=4):
    return shapely.set_precision(g, 10 ** -nd) if False else shapely.transform(g, lambda c: c.round(nd))

def salva(nome, feats):
    fc = {"type": "FeatureCollection", "features": feats}
    s = json.dumps(fc, ensure_ascii=False, separators=(",", ":"))
    open(f"{OUT}/{nome}", "w", encoding="utf-8").write(s)
    print(nome, len(feats), f"{len(s)/1e6:.2f} MB")

def feat(g, props):
    return {"type": "Feature", "properties": props, "geometry": mapping(g)}

CONSERTO = [("Para\ufffdba", "Paraíba"), ("Ba\ufffda", "Baía"), ("Maca\ufffd", "Macaé"), ("S\ufffdo", "São"), ("Contribuintes \ufffd ", "Contribuintes à "),
            ("Jacrepagu\ufffd", "Jacarepaguá"), ("Jacarepagu\ufffd", "Jacarepaguá"), ("Muria\ufffd", "Muriaé"), ("M\ufffddio", "Médio"), ("Pira\ufffd", "Piraí"),
            ("Itacuruss\ufffd", "Itacurussá"), ("Mar\ufffdtimas", "Marítimas"), ("Contribuintes so ", "Contribuintes ao "), ("Jacrepaguá", "Jacarepaguá")]
def nome_ok(s):
    s = (s or "").strip()
    for a, b in CONSERTO: s = s.replace(a, b)
    return s

def limpa(g, tol):
    g = shapely.make_valid(g).buffer(0)
    g = g.simplify(tol, preserve_topology=True)
    return arred(g)

# 1) Regiões hidrográficas (INEA, 2024)
rh = json.load(open(f"{CAP}/rh.json", encoding="utf-8", errors="replace"))
fs = []
for f in rh["features"]:
    p = f["properties"]
    fs.append(feat(limpa(shape(f["geometry"]), 0.002), {"rh": p["rh"].replace("RH-", "RH "), "nome": nome_ok(p["nome_rh"]), "area_km2": round(p["areakm2"])}))
salva("rh-inea.geojson", fs)

# 2) Bacias do RJ (INEA 1:50 mil) agrupadas pelo nome da bacia
bac = json.load(open(f"{CAP}/bacias_hidrograficas_50k.json", encoding="utf-8", errors="replace"))
grupos = collections.defaultdict(list)
for f in bac["features"]:
    p = f["properties"]
    n = nome_ok(p.get("bacias")) or nome_ok(p.get("sub_bacias"))
    if not n: continue
    grupos[n].append(shapely.make_valid(shape(f["geometry"])))
fs = []
for n, gs in sorted(grupos.items()):
    g = limpa(shapely.union_all(gs), 0.002)
    fs.append(feat(g, {"nome": n, "area_km2": round(sum(x.area for x in gs) * 111 * 103)}))  # área aproximada só para ordenar
salva("bacias-rj-inea.geojson", fs)
print(sorted(grupos))

# 3) Ottobacias nível 6 (ANA BHO 6): base do cálculo da área a montante, feito no navegador
otto = json.load(open(f"{REC}/otto6_bruto.json"))
fs = []
for x in otto:
    g = limpa(W.loads(x["wkt"]), 0.003)
    if g.is_empty: continue
    fs.append(feat(g, {"c": x["c"]}))
salva("otto6.geojson", fs)

# 4) Bacias além do RJ: ottobacias nível 4 (prefixo de 4 dígitos)
g4 = collections.defaultdict(list)
for x in otto:
    g4[x["c"][:4]].append(W.loads(x["wkt"]))
fs = []
for c, gs in sorted(g4.items()):
    g = limpa(shapely.union_all(gs), 0.004)
    fs.append(feat(g, {"c": c}))
salva("otto4.geojson", fs)
