"""Lê o Boletim Semanal de Balneabilidade do INEA (PDF com mapas) e gera balneabilidade-inea.json.

O boletim não traz tabela nem coordenadas: cada mapa mostra alfinetes verdes (própria) e vermelhos (imprópria).
O `catalogo.json` (calibrado uma vez, ver docs/balneabilidade-inea.md) guarda, para cada mapa, o tamanho da imagem,
a posição de cada alfinete, o ponto onde ler a cor e as coordenadas do ponto. Toda semana este script:
  1. acha o link do boletim na página do INEA e baixa o PDF; se não alcançar o INEA (caso do GitHub Actions desde
     22/12/2026), usa a cópia que o servidor do painel guarda (backend/ingestion/balneabilidade.py);
  2. reconhece cada mapa pela "impressão digital" (tamanho da imagem + posição dos alfinetes);
  3. lê a cor em cada ponto do catálogo. Cor que não for claramente verde ou vermelha = ponto não lido (nunca adivinha);
  4. pega a data da "Última Amostragem" escrita logo abaixo de cada mapa.
Se um mapa mudar de desenho (alfinetes em outro lugar), ele é descartado inteiro e aparece em `mapas_nao_lidos`.

Uso: python ler_boletim.py --saida pasta [--pdf arquivo.pdf] [--publicado pasta_com_json_anterior]
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import http.client
import json
import os
import re
import sys
import urllib.request

import numpy as np
import pymupdf
from scipy import ndimage

PAGINA = "https://www.inea.rj.gov.br/ar-agua-e-solo/balneabilidade-das-praias/"
# Cópia feita pelo servidor do painel: estado.json e boletim.pdf.
COPIA = os.environ.get("BALNEABILIDADE_COPIA", "https://cemadenrj.preserve.rio.br/balneabilidade")
MAX_DIAS_COPIA = 3  # sem o servidor falar com o INEA há mais que isso, a cópia não vale como boletim atual
UA = {"User-Agent": "Mozilla/5.0 (painel de monitoramento; leitura do boletim publico)"}
VERMELHO = np.array([220, 45, 55])
VERDE = np.array([84, 138, 82])
AQUI = os.path.dirname(os.path.abspath(__file__))


def baixar(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def achar_link_boletim() -> str:
    html = baixar(PAGINA).decode("utf-8", "ignore")
    links = re.findall(r'href="(https://www\.inea\.rj\.gov\.br/wp-content/uploads/[^"]*Boletim-de-Balneabilidade[^"]*\.pdf)"', html)
    if not links:
        raise RuntimeError("link do boletim não encontrado na página do INEA")
    return links[0]


def baixar_copia() -> tuple[str, bytes]:
    """(endereço original, PDF) da cópia do servidor do painel; erro se ela estiver velha ou incompleta."""
    estado = json.loads(baixar(f"{COPIA}/estado.json"))
    erro = estado.get("erro") or "nenhum"
    if not estado.get("verificado_em"):
        raise RuntimeError(f"o servidor do painel ainda não baixou o boletim (último erro: {erro})")
    idade = dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(estado["verificado_em"])
    if idade > dt.timedelta(days=MAX_DIAS_COPIA):
        raise RuntimeError(f"cópia velha: o servidor do painel não alcança o INEA há {idade.days} dias (último erro: {erro})")
    pdf = baixar(f"{COPIA}/boletim.pdf")
    if hashlib.sha256(pdf).hexdigest() != estado["sha256"]:
        raise RuntimeError("a cópia do boletim veio incompleta ou foi trocada durante o download")
    return estado["url"], pdf


def obter_boletim() -> tuple[str, bytes]:
    """Direto do INEA; se a rede falhar, pela cópia do servidor do painel."""
    try:
        url = achar_link_boletim()
        return url, baixar(url)
    except (OSError, http.client.HTTPException) as exc:  # sem conexão, tempo esgotado, erro HTTP ou download cortado
        print(f"INEA não respondeu daqui ({exc}); usando a cópia do servidor do painel.")
    try:
        return baixar_copia()
    except (OSError, http.client.HTTPException, ValueError, KeyError, RuntimeError) as exc:
        raise SystemExit(f"Boletim não obtido: INEA inacessível daqui e cópia do painel indisponível ({exc}).") from exc


def pinos(a: np.ndarray) -> list[dict]:
    """Alfinetes da imagem: componentes conexos perto do vermelho ou do verde do INEA; ponta = pixel mais baixo."""
    out = []
    for status, cor in (("impropria", VERMELHO), ("propria", VERDE)):
        mask = np.sqrt(((a - cor) ** 2).sum(-1)) < 45
        lab, _ = ndimage.label(mask)
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            ys, xs = sl
            h, w = ys.stop - ys.start, xs.stop - xs.start
            area = int((lab[sl] == i).sum())
            if area < 60 or area > 3000 or h < 10 or w < 8:
                continue
            yy, xx = np.nonzero(lab[sl] == i)
            py = ys.start + int(yy.max())
            out.append({"status": status, "x": float(xs.start + xx[yy == yy.max()].mean()), "y": py, "h": h})
    return out


def cor_em(a: np.ndarray, x: float, y: float) -> str | None:
    """Classifica a cor numa janela 5x5: maioria clara de verde ou de vermelho; senão None (não lido)."""
    x, y = int(round(x)), int(round(y))
    jan = a[max(0, y - 2): y + 3, max(0, x - 2): x + 3].reshape(-1, 3)
    if len(jan) == 0:
        return None
    dv = np.sqrt(((jan - VERMELHO) ** 2).sum(-1)) < 60
    dg = np.sqrt(((jan - VERDE) ** 2).sum(-1)) < 60
    if dv.sum() >= 8 and dg.sum() <= 2:
        return "impropria"
    if dg.sum() >= 8 and dv.sum() <= 2:
        return "propria"
    return None


def impressao_confere(det: list[dict], pontas: list[list[float]], tol: float = 4.0) -> float:
    """Fração das pontas do catálogo que têm um alfinete detectado a até `tol` px (qualquer cor)."""
    if not pontas:
        return 0.0
    ok = 0
    for px, py in pontas:
        if any(abs(d["x"] - px) <= tol and abs(d["y"] - py) <= tol for d in det):
            ok += 1
    return ok / len(pontas)


def imagens_do_pdf(doc: pymupdf.Document) -> list[dict]:
    """Mapas do boletim (ignora a moldura de fundo 1248x1872 e as páginas sem mapa), com a data abaixo de cada um."""
    res = []
    for pn, pag in enumerate(doc):
        linhas = []
        for b in pag.get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                t = "".join(s["text"] for s in ln["spans"]).strip()
                if t:
                    linhas.append((ln["bbox"], t))
        for x in pag.get_images(full=True):
            xref, w, h = x[0], x[2], x[3]
            if (w, h) == (1248, 1872) or w < 600:
                continue
            rects = pag.get_image_rects(xref)
            if not rects:
                continue
            r = rects[0]
            # A "Última Amostragem" de cada mapa é a primeira linha com data abaixo do topo da imagem
            # (algumas imagens têm margem preta e a linha fica por cima delas).
            data = None
            melhor = 1e9
            for bb, t in linhas:
                m = re.search(r"(\d{2}/\d{2}/\d{2,4})", t)
                if m and "Amostragem" in t and r.y0 + 10 < bb[1] < melhor:
                    melhor, data = bb[1], m.group(1)
            pix = pymupdf.Pixmap(doc, xref)
            if pix.n - pix.alpha > 3 or pix.alpha:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            a = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[..., :3].astype(int)
            res.append({"pagina": pn + 1, "y": r.y0, "tam": [pix.width, pix.height], "img": a, "data": data})
    return res


def ler(pdf: bytes, catalogo: dict) -> dict:
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    imgs = imagens_do_pdf(doc)
    for im in imgs:
        im["det"] = pinos(im["img"])
    pontos, nao_lidos, mapas_nao_lidos, usados = [], [], [], set()
    for chave, mapa in catalogo["mapas"].items():
        cands = [i for i, im in enumerate(imgs) if im["tam"] == mapa["tam"] and i not in usados]
        notas = sorted(((impressao_confere(imgs[i]["det"], mapa["pontas"]), i) for i in cands), reverse=True)
        if not notas or notas[0][0] < 0.8:
            mapas_nao_lidos.append({"mapa": chave, "titulo": mapa["titulo"], "motivo": "mapa não reconhecido (desenho mudou ou saiu do boletim)"})
            continue
        i = notas[0][1]
        usados.add(i)
        im = imgs[i]
        for p in mapa["pontos"]:
            st = cor_em(im["img"], *p["amostra"])
            if st is None:
                nao_lidos.append({"codigo": p["codigo"], "praia": p["praia"], "municipio": p["municipio"]})
                continue
            pontos.append({
                "codigo": p["codigo"], "praia": p["praia"], "municipio": p["municipio"], "lat": p["lat"], "lon": p["lon"],
                "propria": st == "propria", "data": im["data"] or "", "regiao": mapa["titulo"],
            })
    return {"pontos": pontos, "nao_lidos": nao_lidos, "mapas_nao_lidos": mapas_nao_lidos, "mapas_no_pdf": len(imgs)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", required=True)
    ap.add_argument("--pdf")
    ap.add_argument("--publicado", help="pasta com o balneabilidade-inea.json já publicado (pula se o boletim for o mesmo)")
    args = ap.parse_args()
    catalogo = json.load(open(os.path.join(AQUI, "catalogo.json"), encoding="utf-8"))
    if args.pdf:
        url, pdf = args.pdf, open(args.pdf, "rb").read()
    else:
        url, pdf = obter_boletim()
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    modificado = (doc.metadata or {}).get("modDate", "")
    if args.publicado:
        try:
            ant = json.load(open(os.path.join(args.publicado, "balneabilidade-inea.json"), encoding="utf-8"))
            if ant.get("url") == url and ant.get("pdf_modificado") == modificado:
                print("Boletim já publicado; nada a fazer.")
                return 0
        except (OSError, ValueError):
            pass
    r = ler(pdf, catalogo)
    datas = sorted({p["data"] for p in r["pontos"] if p["data"]}, key=lambda d: (d[-2:], d[3:5], d[:2]))
    saida = {
        "boletim": f"Boletim Semanal de Balneabilidade do INEA (amostras até {datas[-1]})" if datas else "Boletim Semanal de Balneabilidade do INEA",
        "url": url,
        "pdf_modificado": modificado,
        "lido_em": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "fonte": "INEA — Boletim Semanal de Balneabilidade do Estado do RJ (leitura automática dos mapas; coordenadas aproximadas)",
        **r,
    }
    os.makedirs(args.saida, exist_ok=True)
    with open(os.path.join(args.saida, "balneabilidade-inea.json"), "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False, separators=(",", ":"))
    print(f"pontos lidos: {len(r['pontos'])} | não lidos: {len(r['nao_lidos'])} | mapas não reconhecidos: {len(r['mapas_nao_lidos'])}")
    if not r["pontos"]:
        print("Nenhum ponto lido: não publicar.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
