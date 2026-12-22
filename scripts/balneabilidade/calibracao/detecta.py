import sys, json, numpy as np
from PIL import Image
from scipy import ndimage

VERM=np.array([220,45,55]); VERDE=np.array([84,138,82])

def carregar(p): return np.asarray(Image.open(p).convert("RGB")).astype(int)

def moldura(a):
    escuro=(a.max(-1)<90)
    H,W=escuro.shape
    lin=[y for y in range(H) if escuro[y].sum()>0.6*W]
    col=[x for x in range(W) if escuro[:,x].sum()>0.6*H]
    return (min(col),max(col),min(lin),max(lin)) if lin and col else None

def ticks(a,m):
    x0,x1,y0,y1=m; escuro=(a.max(-1)<110)
    def agrupa(v):
        g=[];
        for i in v:
            if g and i-g[-1][-1]<=2: g[-1].append(i)
            else: g.append([i])
        return [round(sum(x)/len(x),1) for x in g]
    top=[x for x in range(x0+5,x1-5) if escuro[max(0,y0-9):y0-2,x].sum()>=4]
    bot=[x for x in range(x0+5,x1-5) if escuro[y1+3:y1+10,x].sum()>=4]
    esq=[y for y in range(y0+5,y1-5) if escuro[y,max(0,x0-9):x0-2].sum()>=4]
    dir_=[y for y in range(y0+5,y1-5) if escuro[y,x1+3:x1+10].sum()>=4]
    return dict(top=agrupa(top),bot=agrupa(bot),esq=agrupa(esq),dir=agrupa(dir_))

def pinos(a,m):
    x0,x1,y0,y1=m
    out=[]
    for nome,cor in (("impropria",VERM),("propria",VERDE)):
        d=np.sqrt(((a-cor)**2).sum(-1)); mask=d<45
        mask[:, :x0+2]=False; mask[:, x1-1:]=False; mask[:y0+2]=False; mask[y1-1:]=False
        lab,n=ndimage.label(mask)
        for i,sl in enumerate(ndimage.find_objects(lab),1):
            ys,xs=sl; h=ys.stop-ys.start; w=xs.stop-xs.start; area=(lab[sl]==i).sum()
            if area<60 or area>3000 or h<10 or w<8: continue
            # anel em volta: legenda tem fundo branco
            Y0=max(0,ys.start-6);Y1=min(a.shape[0],ys.stop+6);X0=max(0,xs.start-6);X1=min(a.shape[1],xs.stop+6)
            anel=a[Y0:Y1,X0:X1].reshape(-1,3); branco=((anel.min(-1)>245).mean())
            yy,xx=np.nonzero(lab[sl]==i); ponta_y=ys.start+yy.max(); ponta_x=xs.start+xx[yy==yy.max()].mean()
            out.append(dict(status=nome,x=round(float(ponta_x),1),y=int(ponta_y),area=int(area),h=h,w=w,branco=round(float(branco),2)))
    return out

if __name__=="__main__":
    for p in sys.argv[1:]:
        a=carregar(p); m=moldura(a)
        r=dict(arquivo=p.split("/")[-1],tam=[a.shape[1],a.shape[0]],moldura=m)
        if m: r["ticks"]=ticks(a,m); r["pinos"]=pinos(a,m)
        print(json.dumps(r))
