import json, math, os, re, sys, unicodedata, itertools, importlib.util
import numpy as np
BASE=sys.argv[1]  # pasta bal
spec=importlib.util.spec_from_file_location("c",f"{BASE}/catalogo_nomes.py"); c=importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
pinos=json.load(open(f"{BASE}/pdf/anot/pinos.json"))
praias=json.load(open(sys.argv[2],encoding="utf-8"))
GEO=json.load(open(f"{BASE}/geocache.json",encoding="utf-8")); GEO={k:v for k,v in GEO.items() if v}
def norm(s):
    s=unicodedata.normalize("NFD",s).encode("ascii","ignore").decode().lower()
    s=re.sub(r"\(.*?\)","",s); s=re.sub(r"^praia (d[aeo]s? )?","",s.strip()); s=re.sub(r"^(prainha|lagoa) (d[aeo]s? )?",r"\1 ",s)
    return re.sub(r"[^a-z0-9 ]","",s).strip()
idx={}
for p in praias: idx.setdefault(norm(p["m"]),[]).append(p)
def acha(nome,mun):
    k=norm(nome); cand=idx.get(norm(mun),[])
    ex=[p for p in cand if norm(p["n"])==k]
    if ex: return ex[0]
    par=[p for p in cand if k and (k in norm(p["n"]) or norm(p["n"]) in k) and len(norm(p["n"]))>=4]
    return par[0] if len(par)==1 else None
LAT0=-22.8; KX=math.cos(math.radians(LAT0))
def fit(P,W):
    # similaridade complexa w = a z + b ; z = x - i y
    Z=np.array([complex(x,-y) for x,y in P]); Wc=np.array([complex(lo*KX,la) for lo,la in W])
    A=np.vstack([Z,np.ones_like(Z)]).T; sol,*_=np.linalg.lstsq(A,Wc,rcond=None); return sol
def apl(sol,x,y):
    w=sol[0]*complex(x,-y)+sol[1]; return (w.real/KX, w.imag)
def km(a,b): return math.hypot((a[0]-b[0])*111.32*KX,(a[1]-b[1])*110.57)
def dms(g,m): return -(g+m/60)
def grade(m,W,H):
    T,B,L,R=30,H-30,30,W-30
    G={
     "p08_075":[("lon",156,T,dms(43,0)),("lon",148,B,dms(43,0)),("lon",695,T,dms(42,50)),("lon",686,B,dms(42,50)),("lat",L,223,dms(22,55)),("lat",R,240,dms(22,55)),("lat",L,514,dms(23,0)),("lat",R,532,dms(23,0))],
     "p09_086":[("lon",555,T,dms(42,32)),("lon",547,B,dms(42,32)),("lat",L,52,dms(22,54)),("lat",R,70,dms(22,54)),("lat",L,343,dms(22,56)),("lat",R,360,dms(22,56))],
     "p12_090":[("lat",296,T,dms(22,40)),("lat",285,B,dms(22,40)),("lat",756,T,dms(22,36)),("lat",746,B,dms(22,36)),("lon",L,298,dms(42,0)),("lon",R,318,dms(42,0))],
     "p14_059":[("lon",424,T,dms(41,4)),("lon",408,B,dms(41,4)),("lon",832,T,dms(41,2)),("lon",814,B,dms(41,2)),("lat",L,216,dms(22,2)),("lat",R,244,dms(22,2)),("lat",L,654,dms(22,4)),("lat",R,676,dms(22,4))],
     "p06_047":[("lon",333,T,dms(43,30)),("lon",326,B,dms(43,30)),("lon",1005,T,dms(43,20)),("lon",998,B,dms(43,20)),("lat",L,236,dms(23,0)),("lat",R,250,dms(23,0)),("lat",L,600,dms(23,5)),("lat",R,612,dms(23,5))],
     "p06_388":[("lon",140,T,dms(43,16)),("lon",129,B,dms(43,16)),("lon",463,T,dms(43,14)),("lon",452,B,dms(43,14)),("lon",786,T,dms(43,12)),("lon",775,B,dms(43,12)),("lon",1109,T,dms(43,10)),("lon",1097,B,dms(43,10)),("lat",L,197,dms(22,56)),("lat",L,544,dms(22,58)),("lat",L,892,dms(23,0))],
     "p07_448":[("lat",242,T,dms(22,46)),("lat",231,B,dms(22,46)),("lat",913,T,dms(22,45)),("lat",902,B,dms(22,45)),("lon",L,122,dms(43,7)),("lon",R,135,dms(43,7)),("lon",L,744,dms(43,6)),("lon",R,757,dms(43,6))],
     "p08_381":[("lon",112,T,dms(43,8)),("lon",98,B,dms(43,8)),("lon",830,T,dms(43,4)),("lon",816,B,dms(43,4)),("lat",L,46,dms(22,54)),("lat",R,62,dms(22,54)),("lat",L,434,dms(22,56)),("lat",R,450,dms(22,56)),("lat",L,822,dms(22,58)),("lat",R,838,dms(22,58))],
     "p10_086":[("lon",238,T,dms(42,12.5)),("lon",226,B,dms(42,12.5)),("lon",519,T,dms(42,10)),("lon",506,B,dms(42,10)),("lon",799,T,dms(42,7.5)),("lon",787,B,dms(42,7.5)),("lat",L,255,dms(22,50)),("lat",R,274,dms(22,50)),("lat",L,558,dms(22,52.5)),("lat",R,576,dms(22,52.5))],
     "p10_482":[("lon",59,T,dms(42,12)),("lon",50,B,dms(42,12)),("lon",329,T,dms(42,8)),("lon",319,B,dms(42,8)),("lon",598,T,dms(42,4)),("lon",588,B,dms(42,4)),("lon",868,T,dms(42,0)),("lon",858,B,dms(42,0)),("lat",L,127,dms(22,54)),("lat",R,144,dms(22,54)),("lat",L,272,dms(22,56)),("lat",R,290,dms(22,56)),("lat",L,418,dms(22,58)),("lat",R,436,dms(22,58))],
     "p11_029":[("lon",320,T,dms(42,2)),("lon",308,B,dms(42,2)),("lon",664,T,dms(42,0)),("lon",650,B,dms(42,0)),("lat",L,194,dms(22,52)),("lat",R,212,dms(22,52)),("lat",L,565,dms(22,54)),("lat",R,583,dms(22,54))],
     "p11_393":[("lon",414,103,dms(41,56)),("lon",400,750,dms(41,56)),("lon",819,103,dms(41,52)),("lon",805,750,dms(41,52)),("lat",105,201,dms(22,44)),("lat",995,220,dms(22,44)),("lat",105,637,dms(22,48)),("lat",995,656,dms(22,48))],
     "p14_462":[("lat",77,28,dms(21,44)),("lat",60,585,dms(21,44)),("lat",514,28,dms(21,40)),("lat",497,585,dms(21,40)),("lat",948,28,dms(21,36)),("lat",934,585,dms(21,36)),("lon",35,42,dms(41,4)),("lon",958,66,dms(41,4)),("lon",35,450,dms(41,0)),("lon",958,474,dms(41,0))],
     "p15_095":[("lat",299,28,dms(21,32)),("lat",285,585,dms(21,32)),("lat",736,28,dms(21,28)),("lat",722,585,dms(21,28)),("lon",35,234,dms(41,4)),("lon",958,257,dms(41,4))],
     # Barra de São João: norte para a direita, escala 200 m = 76 px; linha -22°36' na borda esquerda (x=43); Prainha (pino 0) ancorada no cemitério da Prainha (OSM)
     "p12_452":[("rot",2.63,90),("lat",43,100,dms(22,36)),("lat",43,500,dms(22,36)),("lon",132,271,-41.9897769)],
     # Conceição de Jacareí: norte para cima, escala 200 m = 187 px; praia (pino 3, meio da praia) = média das referências
     "p05_087":[("rot",1.07,0),("pt",512,339,-44.1635,-23.0327)],
    }
    if m not in G: return None
    if os.environ.get("SO_ORIG") and m not in ("p05_087","p08_075","p09_086","p12_090","p12_452","p14_059"): return None
    A=[];b=[]
    for k in G[m]:
        if k[0]=="lon": A.append([k[1],k[2],1,0]); b.append(k[3]*KX)
        elif k[0]=="lat": A.append([-k[2],k[1],0,1]); b.append(k[3])
        elif k[0]=="pt": A+= [[k[1],k[2],1,0],[-k[2],k[1],0,1]]; b+=[k[3]*KX,k[4]]
        elif k[0]=="rot":
            sc=k[1]/110570; th=math.radians(k[2]); W_=1e4
            A+= [[W_,0,0,0],[0,W_,0,0]]; b+=[W_*sc*math.cos(th),W_*sc*math.sin(th)]
    x,*_=np.linalg.lstsq(np.array(A,float),np.array(b,float),rcond=None)
    return np.array([complex(x[0],x[1]),complex(x[2],x[3])])
saida={}; rel=[]; RS={}
RANSAC_OK=json.load(open(f'{BASE}/ransac_sol.json')) if os.path.exists(f'{BASE}/ransac_sol.json') else {}
RANSAC_OK={k:np.array([complex(*v[0]),complex(*v[1])]) for k,v in RANSAC_OK.items()}
for m,(mun,nomes) in c.CAT.items():
    ps=pinos[m]["pinos"]; itens=[]
    for i,(q,nome) in enumerate(zip(ps,nomes)):
        if nome=="LEG": continue
        nm,mu=(nome.split("|")+[mun])[:2]
        amo=c.AMOSTRA.get(m,{}).get(i,(q["x"],q["y"]-round(0.55*q["h"])))
        itens.append(dict(nome=nm,mun=mu,tip=(q["x"],q["y"]),amostra=amo,idx=i))
    for e in c.EXTRA.get(m,[]):
        nm,mu=(e[0].split("|")+[mun])[:2]; itens.append(dict(nome=nm,mun=mu,tip=(e[1],e[2]),amostra=(e[3],e[4]),idx=None))
    cps=[]
    for it in itens:
        pr=acha(it["nome"],it["mun"])
        if pr: cps.append((it["tip"],(pr["lon"],pr["lat"]),it["nome"]))
        g=GEO.get(f'{it["nome"]}|{it["mun"]}')
        if g and (not pr or km((g["lon"],g["lat"]),(pr["lon"],pr["lat"]))>0.3): cps.append((it["tip"],(g["lon"],g["lat"]),it["nome"]+"*"))
    # robusto: tenta pares e fica com o melhor consenso
    melhor=None
    TOL=1.0
    sg=grade(m,*pinos[m]["tam"])
    if sg is not None and m in RANSAC_OK:
        sr=RANSAC_OK[m]; dif=[km(apl(sg,*it["tip"]),apl(sr,*it["tip"])) for it in itens]
        print("COMPARA",m,f"grade x ajuste: media {np.mean(dif):.2f} km, max {max(dif):.2f} km, escala grade {abs(sg[0])*110570:.1f} ajuste {abs(sr[0])*110570:.1f} m/px")
    if sg is not None:
        res=[(cp[2],round(km(apl(sg,*cp[0]),cp[1]),2)) for cp in cps]
        for it in itens: it["lon"],it["lat"]=apl(sg,*it["tip"]); it["dist_ref_km"]=None
        saida[m]=dict(mun=mun,tam=pinos[m]["tam"],escala_m_px=round(abs(sg[0])*110570,1),itens=itens,metodo="grade")
        rel.append((m,mun,"GRADE",f"{abs(sg[0])*110570:.1f} m/px",res)); continue
    distintos={}
    for cp in cps: distintos.setdefault(cp[1],cp)
    base=list(distintos.values())
    for a,b in itertools.combinations(base,2):
        if km(a[1],b[1])<0.3: continue
        sol=fit([a[0],b[0]],[a[1],b[1]])
        inl=[cp for cp in cps if km(apl(sol,*cp[0]),cp[1])<TOL]
        esc=abs(sol[0])*110570
        if not (2<esc<120): continue
        nd=len({cp[2].rstrip("*") for cp in inl})
        if not melhor or nd>melhor[2] or (nd==melhor[2] and len(inl)>len(melhor[1])): melhor=(sol,inl,nd)
    if not melhor or melhor[2]<3:
        rel.append((m,mun,"SEM GEORREF",len(cps),len(itens),[it["nome"] for it in itens if not acha(it["nome"],it["mun"])])); continue
    sol=fit([cp[0] for cp in melhor[1]],[cp[1] for cp in melhor[1]])
    RS[m]=[[sol[0].real,sol[0].imag],[sol[1].real,sol[1].imag]]
    res=[km(apl(sol,*cp[0]),cp[1]) for cp in melhor[1]]
    escala=abs(sol[0])*110.57*1000  # metros por pixel
    for it in itens: it["lon"],it["lat"]=apl(sol,*it["tip"])
    saida[m]=dict(mun=mun,tam=pinos[m]["tam"],escala_m_px=round(escala,1),itens=itens)
    for it in itens:
        refs=[cp[1] for cp in cps if cp[2].rstrip("*")==it["nome"] and cp[0]==it["tip"]]
        it["dist_ref_km"]=round(min(km((it["lon"],it["lat"]),r) for r in refs),2) if refs else None
    fora=sorted({cp[2] for cp in cps}-{cp[2] for cp in melhor[1]})
    rel.append((m,mun,f"cp {len(melhor[1])}/{len(cps)} nomes {melhor[2]} resid_med {np.median(res):.2f} km max {max(res):.2f} km, {escala:.1f} m/px", "fora:",fora))
for r in rel: print(*r)
json.dump(RS,open(f"{BASE}/ransac_sol_novo.json","w")) if not RANSAC_OK else None
json.dump(saida,open(f"{BASE}/georef.json","w",encoding="utf-8"),ensure_ascii=False,indent=0)
