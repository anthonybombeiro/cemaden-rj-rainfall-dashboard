"""E-mail do Livro de ocorrências: o texto da tela em duas versões, texto puro (igual ao que se copia) e HTML com o logotipo do CEMADEN-RJ acima da
assinatura. A imagem vai dentro da mensagem (cid), para aparecer sem o leitor precisar liberar imagens externas."""
from __future__ import annotations

import re
from email.mime.image import MIMEImage
from html import escape
from pathlib import Path

from django.conf import settings
from django.core.mail import EmailMultiAlternatives

# Logotipo padrão do painel (public/logo-cemadenrj.png) sobre o fundo escuro do cabeçalho: o nome é branco e sumiria no fundo claro do e-mail.
LOGO = Path(__file__).resolve().parent / "data" / "assinatura-cemadenrj.png"
LOGO_CID = "assinatura-cemadenrj"
# Marca que a assinatura do Admin pode trazer; vira o nome de quem está logado e envia (na tela: `textoLivro`, em producaoMet.ts).
MARCA_NOME = re.compile(r"<\s*nome d[oa] t[ée]cnic[oa]\s*>", re.IGNORECASE)


def separar_assinatura(texto: str, modelo: str) -> tuple[list[str], list[str]]:
    """(linhas do corpo, linhas da assinatura). A assinatura só é reconhecida se o texto terminar com o modelo do Admin, com qualquer nome no lugar da
    marca; senão volta vazia e o texto inteiro é corpo."""
    linhas = [l.rstrip() for l in texto.strip().splitlines()]
    esperado = [".+".join(re.escape(p) for p in MARCA_NOME.split(l.rstrip())) for l in modelo.strip().splitlines()]
    n = len(esperado)
    if not n or len(linhas) < n or not all(re.fullmatch(e, l) for e, l in zip(esperado, linhas[-n:])):
        return linhas, []
    return linhas[:-n], linhas[-n:]


def assinar(texto: str, modelo: str, nome: str) -> str:
    """O texto com a assinatura do Admin no nome de quem envia. A tela já manda assim; aqui vale para a tela deixada aberta por outra pessoa no mesmo
    computador, em que o login mudou e o texto não."""
    corpo, assinatura = separar_assinatura(texto, modelo)
    if not assinatura:
        return texto
    return "\n".join(corpo + [MARCA_NOME.sub(lambda _: nome, l.rstrip()) for l in modelo.strip().splitlines()])


def html_livro(corpo: list[str], assinatura: list[str]) -> str:
    partes, itens = [], []

    def fechar_lista():
        if itens:
            partes.append('<ul style="margin:4px 0 4px 0;padding-left:28px">' + "".join(f"<li>{i}</li>" for i in itens) + "</ul>")
            itens.clear()

    for l in corpo:
        if l.startswith("- "):
            itens.append(escape(l[2:]))
            continue
        fechar_lista()
        partes.append(f"<div>{escape(l) or '&nbsp;'}</div>")
    fechar_lista()
    if assinatura:
        partes.append(
            f'<div style="margin-top:8px"><img src="cid:{LOGO_CID}" width="260" height="74" alt="CEMADEN-RJ" '
            'style="display:block;border:0;border-radius:6px;margin-bottom:6px"></div>'
            + "".join(f'<div style="color:#444444">{escape(l) or "&nbsp;"}</div>' for l in assinatura)
        )
    return (
        '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"></head><body>'
        '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#111111">' + "".join(partes) + "</div></body></html>"
    )


def mensagem_livro(assunto: str, texto: str, destinatarios: list[str], modelo_assinatura: str) -> EmailMultiAlternatives:
    corpo, assinatura = separar_assinatura(texto, modelo_assinatura)
    m = EmailMultiAlternatives(assunto, texto, settings.DEFAULT_FROM_EMAIL, destinatarios)
    m.attach_alternative(html_livro(corpo, assinatura), "text/html")
    if assinatura:
        m.mixed_subtype = "related"
        logo = MIMEImage(LOGO.read_bytes(), "png")
        logo.add_header("Content-ID", f"<{LOGO_CID}>")
        logo.add_header("Content-Disposition", "inline", filename=LOGO.name)
        m.attach(logo)
    return m
