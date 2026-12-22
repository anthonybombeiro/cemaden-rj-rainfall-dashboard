import json, sys, time, re, os, importlib.util, urllib.request, urllib.parse
BASE=sys.argv[1]
spec=importlib.util.spec_from_file_location("c",f"{BASE}/catalogo_nomes.py"); c=importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
cache_p=f"{BASE}/geocache.json"; cache=json.load(open(cache_p,encoding="utf-8")) if os.path.exists(cache_p) else {}
nomes=set()
for m,(mun,ns) in c.CAT.items():
    for n in ns:
        if n!="LEG": nomes.add(tuple((n.split("|")+[mun])[:2]))
for m,es in c.EXTRA.items():
    for e in es: nomes.add(tuple((e[0].split("|")+[c.CAT[m][0]])[:2]))
def q(texto):
    url="https://nominatim.openstreetmap.org/search?"+urllib.parse.urlencode(dict(q=texto,format="json",limit=3,countrycodes="br"))
    r=urllib.request.Request(url,headers={"User-Agent":"painel-monitoramento-geocoder/1.0"})
    time.sleep(1.2); return json.load(urllib.request.urlopen(r,timeout=30))
for nome,mun in sorted(nomes):
    k=f"{nome}|{mun}"
    if k in cache: continue
    base=re.sub(r"\s*\(.*?\)","",nome).strip(); par=re.search(r"\((.*?)\)",nome)
    tent=[]
    if base.lower().startswith("lagoa"): tent.append(f"{base}, {mun}, RJ")
    tent+= [f"Praia {('de '+base) if not base.lower().startswith(('praia','prainha')) else base}, {mun}, RJ", f"Praia do {base}, {mun}, RJ", f"Praia da {base}, {mun}, RJ", f"{base}, {mun}, RJ"]
    if par: tent.insert(0,f"Praia {base}, {par.group(1)}, {mun}, RJ")
    res=None
    for t in tent:
        try: rs=q(t)
        except Exception as e: print("erro",t,e); continue
        rs=[x for x in rs if -23.5<float(x["lat"])<-20.7 and -45<float(x["lon"])<-40.8]
        if rs: res=dict(lat=float(rs[0]["lat"]),lon=float(rs[0]["lon"]),consulta=t,tipo=rs[0].get("type"),nome=rs[0].get("display_name","")[:90]); break
    cache[k]=res; print(k,"->",res and (res["consulta"],res["tipo"],res["lat"],res["lon"]))
    json.dump(cache,open(cache_p,"w",encoding="utf-8"),ensure_ascii=False,indent=0)
