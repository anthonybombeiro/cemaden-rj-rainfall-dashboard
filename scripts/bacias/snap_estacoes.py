"""Liga cada estação hidrológica ao trecho de drenagem da BHO 6 (ANA) onde ela está: código Otto (cobacia) e área a montante."""
import json, sqlite3, sys, unicodedata
from shapely import wkb
from shapely.geometry import Point
EST, RIOS, TRECHO, SAIDA = sys.argv[1:5]
T = "geoft_bho_trecho_drenagem"
def norm(s):
    s = unicodedata.normalize("NFD", (s or "").lower()); s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    for p in ("rio ", "ribeirao ", "corrego ", "canal "): s = s.replace(p, "")
    return s.strip()
def geom(b):
    env = (b[3] >> 1) & 7; n = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env]; return wkb.loads(bytes(b[8 + n:]))
rios = {e["id"]: e for e in json.load(open(RIOS, encoding="utf-8"))["estacoes"]}
c = sqlite3.connect(f"file:{TRECHO}?mode=ro", uri=True)
out = {}; log = []
for linha in open(EST):
    if not linha.strip(): continue
    i, la, lo = linha.split(","); i = int(i); la = float(la); lo = float(lo)
    p = Point(lo, la); R = 0.03
    cands = []
    for g, cob, am, nome in c.execute(f'select t.geom, t.cobacia, t.nuareamont, t.noriocomp from "{T}" t join "rtree_{T}_geom" r on t.fid=r.id where r.maxx>=? and r.minx<=? and r.maxy>=? and r.miny<=?', (lo - R, lo + R, la - R, la + R)):
        if am is None or am < 2: continue
        d = geom(g).distance(p) * 111000
        cands.append((d, am, cob, nome or ""))
    if not cands: log.append((i, "sem trecho")); continue
    rio = norm(rios.get(i, {}).get("rio"))
    mesmo = [x for x in cands if rio and rio != "a definir" and norm(x[3]) == rio and x[0] <= 3000]
    if mesmo:
        esc = min(mesmo, key=lambda x: x[0]); modo = "nome"
    else:
        dmin = min(x[0] for x in cands)
        perto = [x for x in cands if x[0] <= dmin + 300]
        esc = max(perto, key=lambda x: x[1]); modo = "perto"
    out[i] = [esc[2], round(esc[1]), esc[3], round(esc[0])]
    log.append((i, rios.get(i, {}).get("name"), rios.get(i, {}).get("rio"), modo, esc[3], round(esc[1]), round(esc[0])))
json.dump(out, open(SAIDA, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
for l in log: print(ascii(l))
