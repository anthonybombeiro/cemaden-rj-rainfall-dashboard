"""Rios principais (BHO 6): cursos com área de drenagem >= 200 km² no recorte; nomes vindos dos trechos (quando houver o arquivo)."""
import json, sys, os, sqlite3, collections
import shapely
from shapely import wkt as W
from shapely.geometry import mapping
REC, OUT, TRECHO = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else "")
cursos = json.load(open(f"{REC}/cursos_200_bruto.json"))
nomes = {}
if TRECHO and os.path.exists(TRECHO):
    c = sqlite3.connect(f"file:{TRECHO}?mode=ro", uri=True)
    t = [r[0] for r in c.execute("select table_name from gpkg_contents")][0]
    cols = [r[1] for r in c.execute(f'pragma table_info("{t}")')]
    print(cols)
    col_curso = "cocursodag"; col_nome = next(x for x in ("noriocomp", "nooriginal", "nome") if x in cols)
    alvo = {x["c"] for x in cursos}
    cnt = collections.defaultdict(collections.Counter)
    q = f'select t.{col_curso}, t.{col_nome}, t.nucomptrec from "{t}" t join "rtree_{t}_geom" r on t.fid=r.id where r.maxx>=-46.9 and r.minx<=-40.7 and r.maxy>=-23.7 and r.miny<=-19.9'
    for cod, nome, comp in c.execute(q):
        if cod in alvo and nome:
            cnt[cod][nome.strip()] += comp or 1
    nomes = {k: v.most_common(1)[0][0] for k, v in cnt.items()}
    print("com nome", len(nomes), "de", len(alvo))
feats = []
from shapely.geometry import box
B = box(-46.9, -23.7, -40.7, -19.9)
cursos = [x for x in cursos if (x["c"][:3] in ("778", "779") or x["c"][:4] in ("7777", "7778", "7779")) and x["a"] >= 300]
for x in cursos:
    g = W.loads(x["wkt"]).intersection(B).simplify(0.004, preserve_topology=False)
    g = shapely.transform(g, lambda a: a.round(3))
    if g.is_empty: continue
    p = {"a": round(x["a"]), "c": x["c"]}
    if x["c"] in nomes: p["nome"] = nomes[x["c"]]
    feats.append({"type": "Feature", "properties": p, "geometry": mapping(g)})
s = json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":"))
open(f"{OUT}/rios-principais.geojson", "w", encoding="utf-8").write(s)
print(len(feats), f"{len(s)/1e6:.2f} MB")

# Nomes das ottobacias nível 4: rio do trecho com maior área a montante dentro dela (cobacia começa com o código).
if TRECHO and os.path.exists(TRECHO):
    o4p = f"{OUT}/otto4.geojson"
    o4 = json.load(open(o4p, encoding="utf-8"))
    cods = [f["properties"]["c"] for f in o4["features"]]
    melhor = {}
    q = f'select t.cobacia, t.noriocomp, t.nuareamont from "{t}" t join "rtree_{t}_geom" r on t.fid=r.id where r.maxx>=-46.9 and r.minx<=-40.7 and r.maxy>=-23.7 and r.miny<=-19.9 and t.nuareamont >= 50'
    for cob, nome, am in c.execute(q):
        for k in cods:
            if cob.startswith(k) and nome and nome.strip() and (k not in melhor or am > melhor[k][1]):
                melhor[k] = (nome.strip(), am)
    for f in o4["features"]:
        k = f["properties"]["c"]
        if k in melhor:
            rio = melhor[k][0]
            f["properties"]["rio"] = rio
            f["properties"]["nome"] = f"Bacia do {rio}" if int(k[-1]) % 2 == 0 else f"{rio} (área incremental)"
        print(k, f["properties"].get("nome"))
    json.dump(o4, open(o4p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
