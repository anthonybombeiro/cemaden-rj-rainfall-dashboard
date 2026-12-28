"""Convite do painel (25/12/2026): e-mail padrão de boas-vindas, para a pessoa confirmar que o cadastro é dela e criar a própria senha.

A conta convidada fica SEM senha utilizável até a confirmação: a senha padrão (`SENHA_PADRAO_USUARIOS`, só no .env) não abre o painel nem o /admin/.
Ela só vale na tela de confirmação, junto com o link pessoal do e-mail, que expira e deixa de valer depois de usado."""
from __future__ import annotations

from html import escape

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import EmailMultiAlternatives
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

ASSUNTO = "Confirme seu cadastro no Painel de Monitoramento do CEMADEN-RJ"


def ligado() -> bool:
    return bool(settings.SENHA_PADRAO_USUARIOS)


def pendente(u) -> bool:
    return not u.has_usable_password()


def link(u) -> str:
    # depois do "#" o navegador não manda ao servidor: o código não fica nos registros de acesso
    return f"{settings.SITE_URL}/#confirmar={urlsafe_base64_encode(force_bytes(u.pk))}.{default_token_generator.make_token(u)}"


def usuario_do_convite(uid: str, token: str):
    """Usuário dono do link, ou None se o link for inválido, vencido, já usado ou de conta desativada."""
    try:
        u = get_user_model().objects.filter(pk=int(force_str(urlsafe_base64_decode(uid)))).first()
    except (TypeError, ValueError, OverflowError):
        return None
    return u if u and u.is_active and pendente(u) and default_token_generator.check_token(u, token) else None


def mensagem(u, tipo: str) -> tuple[str, str]:
    """(texto, html) do e-mail."""
    nome, endereco, senha = u.first_name or u.username, link(u), settings.SENHA_PADRAO_USUARIOS
    dias = settings.PASSWORD_RESET_TIMEOUT // 86400
    texto = f"""Olá, {nome}!

Seja bem-vindo(a) ao Painel Integrado de Monitoramento do CEMADEN-RJ.

Foi criado um acesso ao painel com este e-mail. Para começar a usar, confirme que o cadastro é seu e crie a sua senha:

{endereco}

Seus dados de acesso
Usuário: {u.username}
Tipo de acesso: {tipo}
Senha provisória: {senha}

A senha provisória só serve para essa confirmação. Na mesma tela você cria a sua senha pessoal e, a partir daí, entra com o usuário ou com este e-mail.

O link vale por {dias} dias e só pode ser usado uma vez. Se ele vencer, peça um novo ao administrador do painel.

Não reconhece este cadastro? Ignore esta mensagem: sem a confirmação, o acesso não é liberado.

No celular, a tela de entrada tem um botão para instalar o painel como aplicativo.

Atenciosamente,
CEMADEN-RJ
Centro Estadual de Monitoramento e Alerta de Desastres Naturais
Secretaria de Estado de Defesa Civil

Mensagem automática do painel. Nunca pedimos a sua senha por e-mail, telefone ou WhatsApp.
"""
    linha = "".join(
        f'<tr><td style="padding:4px 16px 4px 0;color:#6b7280">{r}</td><td style="padding:4px 0;color:#111827"><b>{escape(v)}</b></td></tr>'
        for r, v in (("Usuário", u.username), ("Tipo de acesso", tipo), ("Senha provisória", senha))
    )
    p = '<p style="margin:0 0 16px">'
    html = f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{ASSUNTO}</title></head>
<body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px">
<tr><td style="background:#1f3864;border-radius:12px 12px 0 0;padding:20px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="{settings.SITE_URL}/icon-192.png" width="52" height="52" alt="CEMADEN-RJ" style="display:block"></td>
<td style="padding-left:14px;color:#ffffff"><b style="font-size:17px">Painel Integrado de Monitoramento</b><br><span style="font-size:13px;color:#d6e4f0">CEMADEN-RJ / SEDEC</span></td></tr></table></td></tr>
<tr><td style="padding:28px">
{p}Olá, <b>{escape(nome)}</b>!</p>
{p}Seja bem-vindo(a) ao Painel Integrado de Monitoramento do CEMADEN-RJ.</p>
{p}Foi criado um acesso ao painel com este e-mail. Para começar a usar, confirme que o cadastro é seu e crie a sua senha:</p>
<p style="margin:0 0 20px;text-align:center"><a href="{endereco}" style="display:inline-block;background:#1f4e79;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:8px">Confirmar cadastro e criar senha</a></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ebf1fa;border-radius:8px;margin:0 0 16px"><tr><td style="padding:12px 16px">
<b>Seus dados de acesso</b><table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:4px">{linha}</table></td></tr></table>
{p}A senha provisória só serve para essa confirmação. Na mesma tela você cria a sua senha pessoal e, a partir daí, entra com o usuário ou com este e-mail.</p>
{p}O link vale por {dias} dias e só pode ser usado uma vez. Se ele vencer, peça um novo ao administrador do painel.</p>
{p}<b>Não reconhece este cadastro?</b> Ignore esta mensagem: sem a confirmação, o acesso não é liberado.</p>
{p}No celular, a tela de entrada tem um botão para instalar o painel como aplicativo.</p>
<p style="margin:0">Atenciosamente,<br><b>CEMADEN-RJ</b><br>Centro Estadual de Monitoramento e Alerta de Desastres Naturais<br>Secretaria de Estado de Defesa Civil</p>
</td></tr>
<tr><td style="border-top:1px solid #e5e7eb;padding:16px 28px;font-size:12px;color:#6b7280">Se o botão não abrir, copie este endereço no navegador:<br><span style="word-break:break-all">{endereco}</span><br><br>Mensagem automática do painel. Nunca pedimos a sua senha por e-mail, telefone ou WhatsApp.</td></tr>
</table></td></tr></table></body></html>"""
    return texto, html


def enviar(u, tipo: str) -> str:
    """Envia o convite; devolve "" se saiu ou o motivo da falha (a conta já criada é mantida)."""
    if settings.EMAIL_BACKEND.endswith("smtp.EmailBackend") and not settings.EMAIL_HOST_PASSWORD:
        return "o envio de e-mail não está configurado no servidor"
    texto, html = mensagem(u, tipo)
    m = EmailMultiAlternatives(ASSUNTO, texto, settings.DEFAULT_FROM_EMAIL, [u.email])
    m.attach_alternative(html, "text/html")
    try:
        m.send(fail_silently=False)
    except Exception as e:  # noqa: BLE001 - qualquer falha de SMTP vira aviso ao administrador
        return f"o servidor de e-mail recusou ({type(e).__name__})"
    return ""
