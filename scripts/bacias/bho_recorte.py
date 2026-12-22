"""Recorta a BHO 6 (ANA) para o Sudeste do RJ: ottobacias nível 6 e cursos d'água (área de drenagem >= limite). Saída GeoJSON simplificada."""
import json, sqlite3, struct, sys
from shapely import wkb
from shapely.geometry import mapping, box

BHO = "C:/Users/antho/dados-geo/bho6"
SAIDA = "C:/Users/antho/dados-geo/recorte"
BBOX = (-46.9, -23.7, -40.7, -19.9)  # lon_min, lat_min, lon_max, lat_max (Paraíba do Sul, Itabapoana e litoral do RJ)

def geom_gpkg(b):
    # cabeçalho GPKG: 'GP', versão, flags, srs_id(4) e envelope conforme flags
    flags = b[3]
    env = (flags >> 1) & 7
    n = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env]
    return wkb.loads(bytes(b[8 + n:]))

def consulta(arquivo, tabela, extra_cols, filtro=""):
    c = sqlite3.connect(f"file:{arquivo}?mode=ro", uri=True)
    q = f'''select t.geom, {extra_cols} from "{tabela}" t join "rtree_{tabela}_geom" r on t.fid = r.id
            where r.maxx >= ? and r.minx <= ? and r.maxy >= ? and r.miny <= ? {filtro}'''
    return c.execute(q, (BBOX[0], BBOX[2], BBOX[1], BBOX[3]))

modo = sys.argv[1]
if modo == "otto":
    feats = []
    for g, cod, area in consulta(f"{BHO}/geoft_bho_ach_otto_nivel_06.gpkg", "geoft_bho_ach_otto_nivel_06", "t.wts_cd_pfafstetterbasin, t.wts_gm_area"):
        feats.append((cod, geom_gpkg(g), area))
    print("ottobacias", len(feats))
    json.dump([{"c": c, "wkt": g.wkt} for c, g, a in feats], open(f"{SAIDA}/otto6_bruto.json", "w"))
elif modo == "rios":
    lim = float(sys.argv[2])
    feats = []
    for g, cod, area, ordem, desag in consulta(f"{BHO}/geoft_bho_curso_dagua.gpkg", "geoft_bho_curso_dagua", "t.cocursodag, t.nuareabacc, t.nuordemcda, t.cocdadesag", f"and t.nuareabacc >= {lim}"):
        feats.append({"c": cod, "a": area, "o": ordem, "d": desag, "wkt": geom_gpkg(g).wkt})
    print("cursos", len(feats))
    json.dump(feats, open(f"{SAIDA}/cursos_{int(lim)}_bruto.json", "w"))
