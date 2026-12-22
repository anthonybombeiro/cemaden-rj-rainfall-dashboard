import sys, json, os
sys.path.insert(0, os.path.dirname(__file__))
from detecta import carregar, pinos
from PIL import Image, ImageDraw, ImageFont
saida=sys.argv[1]; os.makedirs(saida,exist_ok=True)
res={}
f=ImageFont.truetype("arialbd.ttf",15)
for p in sys.argv[2:]:
    a=carregar(p); H,W=a.shape[:2]
    ps=pinos(a,(0,W-1,0,H-1))
    ps.sort(key=lambda q:(q["y"],q["x"]))
    nome=os.path.basename(p)[:-4]; res[nome]=dict(tam=[W,H],pinos=ps)
    im=Image.open(p).convert("RGB"); d=ImageDraw.Draw(im)
    for i,q in enumerate(ps):
        x,y=q["x"],q["y"]; d.ellipse([x-3,y-3,x+3,y+3],outline=(0,0,255),width=2)
        t=str(i); d.rectangle([x+6,y-30,x+6+11*len(t)+4,y-12],fill=(255,255,0)); d.text((x+8,y-30),t,fill=(0,0,0),font=f)
    im.save(f"{saida}/{nome}.jpg",quality=80)
json.dump(res,open(f"{saida}/pinos.json","w"),indent=0)
print({k:len(v["pinos"]) for k,v in res.items()}, sum(len(v["pinos"]) for v in res.values()))
