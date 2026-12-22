# Ferramenta de calibração (rodar a partir da pasta de trabalho com pdf/, georef.json e catalogo_nomes.py). Ver docs/balneabilidade-inea.md.
import json,sys,re,unicodedata,importlib.util,numpy as np
import os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec=importlib.util.spec_from_file_location("lb",f"{R}/ler_boletim.py"); lb=importlib.util.module_from_spec(spec); spec.loader.exec_module(lb)
spec=importlib.util.spec_from_file_location("c","catalogo_nomes.py"); c=importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
geo=json.load(open("georef.json",encoding="utf-8")); pin=json.load(open("pdf/anot/pinos.json"))
TIT={"p04_100":"Paraty","p04_478":"Angra dos Reis","p05_087":"Mangaratiba (Conceição de Jacareí)","p05_466":"Mangaratiba e Itaguaí",
 "p06_047":"Rio de Janeiro: Zona Sudoeste","p06_388":"Rio de Janeiro: Zona Sul","p07_058":"Rio de Janeiro: Ilha do Governador e Ramos","p07_448":"Rio de Janeiro: Paquetá",
 "p08_075":"Maricá","p08_381":"Niterói","p09_086":"Saquarema","p09_467":"Araruama","p10_086":"Iguaba Grande e São Pedro da Aldeia","p10_482":"Arraial do Cabo",
 "p11_029":"Cabo Frio","p11_393":"Armação dos Búzios","p12_090":"Cabo Frio (Unamar)","p12_452":"Casimiro de Abreu (Barra de São João)","p13_058":"Rio das Ostras",
 "p13_462":"Macaé e Carapebus","p14_059":"Campos dos Goytacazes","p14_462":"São João da Barra","p15_095":"São Francisco de Itabapoana"}
def slug(s): s=unicodedata.normalize("NFD",s).encode("ascii","ignore").decode().lower(); return re.sub(r"[^a-z0-9]+","-",s).strip("-")
doc=lb.pymupdf.open("pdf/boletim.pdf"); imgs=lb.imagens_do_pdf(doc)
chave={f"p{im['pagina']:02d}_{int(im['y']):03d}":im for im in imgs}
print(sorted(chave)==sorted(c.CAT), [k for k in chave if k not in c.CAT])
cat={"fonte":"INEA, Boletim Semanal de Balneabilidade (calibrado com o boletim de 18/12/2026)","mapas":{}}
usados={}
for m in c.CAT:
    im=chave[m]; det=lb.pinos(im["img"]); g=geo[m]
    pontos=[]
    for it in g["itens"]:
        if it["idx"] is None:
            tx,ty=it["tip"]; ax,ay=it["amostra"]
            if lb.cor_em(im["img"],ax,ay) is None: ax,ay=tx,ty-5
        else:
            tx,ty=it["tip"]; ax,ay=tx,ty-5
        assert lb.cor_em(im["img"],ax,ay) is not None,(m,it)
        base=f"{slug(it['mun'])}-{slug(it['nome'])}"; usados[base]=usados.get(base,0)+1
        pontos.append({"codigo":f"{base}-{usados[base]}","praia":it["nome"],"municipio":it["mun"],"lat":round(it["lat"],5),"lon":round(it["lon"],5),"amostra":[round(ax,1),round(ay,1)]})
    cat["mapas"][m]={"titulo":TIT[m],"tam":im["tam"],"metodo_georref":g.get("metodo","ajuste por praias conhecidas"),"pontas":[[round(d["x"],1),d["y"]] for d in det],"pontos":pontos}
json.dump(cat,open(f"{R}/catalogo.json","w",encoding="utf-8"),ensure_ascii=False,indent=1)
print(sum(len(v["pontos"]) for v in cat["mapas"].values()),"pontos")
