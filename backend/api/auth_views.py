"""
Login/logout do painel via sessão do Django (cookie), não JWT — o frontend
é um site estático (Next.js `output: "export"`) servido do MESMO domínio
que a API em produção (cemadenrj.preserve.rio.br), então cookie de sessão
comum funciona sem a complexidade de token em localStorage (e sem o risco
de XSS roubar um token de lá). Ver settings.py: `DEFAULT_AUTHENTICATION_
CLASSES` = SessionAuthentication, `DEFAULT_PERMISSION_CLASSES` =
PermissaoPorArea (exige login para tudo e controla quem grava o quê).

O tipo de acesso e o que cada um grava ficam em api/permissoes.py. O
administrador reaproveita `is_superuser` do próprio Django: admin = `is_superuser=True` (também
consegue entrar no /admin/, que exige `is_staff`); os demais tipos são
usuários comuns (tipo em PerfilUsuario), só entram no painel via essas
views, não no /admin/. Contas são criadas pela ação `create_user` do
`/api/admin/run/` (ver admin_views.py) — sem HostGator, sem shell.

Fluxo CSRF: GET /auth/csrf/ garante o cookie `csrftoken` (chamado 1x pelo
frontend antes de mostrar a tela de login); POST /auth/login/ não exige
esse token (ainda não existe sessão pra "roubar" — é a troca de
usuário/senha por senha real que autentica, não o cookie); POST
/auth/logout/ exige (já é uma sessão autenticada, ação que muda estado) —
o frontend lê o cookie e manda de volta no header `X-CSRFToken`, padrão
documentado do próprio DRF pra SessionAuthentication + cliente JS.
"""

from __future__ import annotations

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.middleware.csrf import get_token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from api import permissoes
from core import convite_usuario as convite
from core.models import PerfilUsuario, UsuarioLog
from core.pontualidade_previsao import registrar_presenca


def _user_payload(request, user=None) -> dict:
    """`role`, `tipo` e `pode` são os que valem agora (o administrador pode estar agindo como outro tipo); `admin_real` é a conta de verdade."""
    user = user or request.user
    tipo = permissoes.tipo_efetivo(request)
    perfil = getattr(user, "perfil", None)
    return {
        "username": user.username,
        "role": "admin" if tipo == permissoes.ADMIN else "operador",
        "first_name": user.first_name,
        "email": user.email,
        "tipo": tipo,
        "perfil": permissoes.ROTULOS[tipo],
        "pode": permissoes.TIPOS[tipo],
        "ve_edicao": tipo in permissoes.VE_EDICAO,
        "admin_real": user.is_superuser,
        "trocar_senha": bool(perfil and perfil.trocar_senha),
    }


class CsrfView(APIView):
    """GET /api/auth/csrf/ — só garante o cookie `csrftoken` (chamado antes
    de mostrar a tela de login; o valor em si não importa pra este GET,
    só precisa existir pro POST de logout mais tarde)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response({"detail": "ok"})


class LoginView(APIView):
    """POST /api/auth/login/  {"username": ..., "password": ...}"""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        username = (request.data or {}).get("username", "")
        password = (request.data or {}).get("password", "")
        username = str(username).strip()  # espaço sobrando no começo/fim (copiar e colar, teclado do celular) não pode barrar o login
        user = authenticate(request, username=username, password=password)
        if user is None and username:
            # O login do Django diferencia maiúscula de minúscula ("Guijarro" ≠ "guijarro"): aceita a grafia diferente quando só existe UM usuário assim.
            from django.contrib.auth import get_user_model

            contas = get_user_model().objects
            candidatos = list(contas.filter(username__iexact=username)[:2])
            if not candidatos and "@" in username:  # também entra com o e-mail do cadastro
                candidatos = list(contas.filter(email__iexact=username)[:2])
            if len(candidatos) == 1:
                user = authenticate(request, username=candidatos[0].get_username(), password=password)
                if user is None and convite.ligado() and password == settings.SENHA_PADRAO_USUARIOS and candidatos[0].is_active and convite.pendente(candidatos[0]):
                    return Response({"detail": "Falta confirmar o cadastro. Abra o link que enviamos ao seu e-mail e crie a sua senha."}, status=403)
        if user is None or not user.is_active:
            return Response({"detail": "Usuário ou senha inválidos."}, status=401)
        login(request, user)
        registrar_presenca(user)
        return Response(_user_payload(request, user))


class ConfirmarCadastroView(APIView):
    """POST /api/auth/confirmar/ {"uid", "token"} — confere o link do convite e diz de quem é a conta.
    Com {"senha_provisoria", "nova_senha"}, confirma o cadastro, grava a senha escolhida e já entra."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        d = {k: str((request.data or {}).get(k) or "") for k in ("uid", "token", "senha_provisoria", "nova_senha")}
        u = convite.usuario_do_convite(d["uid"], d["token"])
        if u is None or not convite.ligado():
            return Response({"detail": "Este link não vale mais: ele venceu ou o cadastro já foi confirmado. Se você já criou a sua senha, é só entrar; se não, peça um novo convite ao administrador."}, status=410)
        if not d["senha_provisoria"] and not d["nova_senha"]:
            return Response({"nome": u.first_name, "username": u.username, "email": u.email, "perfil": permissoes.ROTULOS[permissoes.tipo_do_usuario(u)]})
        if d["senha_provisoria"].strip() != settings.SENHA_PADRAO_USUARIOS:
            return Response({"detail": "Senha provisória incorreta. Ela está no e-mail do convite."}, status=400)
        if len(d["nova_senha"]) < 8:
            return Response({"detail": "A nova senha precisa ter pelo menos 8 caracteres."}, status=400)
        if d["nova_senha"] in (settings.SENHA_PADRAO_USUARIOS, u.username, u.email):
            return Response({"detail": "Escolha uma senha diferente da provisória, do usuário e do e-mail."}, status=400)
        u.set_password(d["nova_senha"])
        u.save(update_fields=["password"])
        PerfilUsuario.objects.filter(usuario=u).update(trocar_senha=False)
        UsuarioLog.objects.create(acao="Confirmar cadastro", usuario=u.username, autor=u.username)
        login(request, u)
        registrar_presenca(u)
        return Response(_user_payload(request, type(u).objects.get(pk=u.pk)))


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        logout(request)
        return Response({"detail": "ok"})


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        registrar_presenca(request.user)
        return Response(_user_payload(request))


class AgirComoView(APIView):
    """POST /api/auth/agir-como/ {"tipo": "geologo"} — o administrador passa a usar o painel com as permissões de outro tipo, só na sessão dele;
    {"tipo": ""} volta a administrador. O que ele gravar continua no nome dele."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        tipo = (request.data or {}).get("tipo") or ""
        if tipo and tipo not in permissoes.TIPOS:
            return Response({"detail": "Tipo de acesso desconhecido."}, status=400)
        if tipo in ("", permissoes.ADMIN):
            request.session.pop("agir_como", None)
        else:
            request.session["agir_como"] = tipo
        return Response(_user_payload(request))


class ProfileUpdateView(APIView):
    """PATCH /api/auth/profile/  {"first_name": ...} — "Meu Perfil" (pedido
    do usuário, 2026-09-23, modelo copiado do SIGPLAN-SEDEC): só o nome é
    editável pelo próprio usuário; e-mail fica de fora de propósito (nem
    tem campo pra isso aqui — quem precisar trocar e-mail de um usuário
    troca direto no /admin/, igual ao aviso "só pode ser alterado por um
    administrador" da referência)."""

    permission_classes = [IsAuthenticated]

    def patch(self, request):
        first_name = (request.data or {}).get("first_name")
        if first_name is not None:
            request.user.first_name = str(first_name).strip()
            request.user.save(update_fields=["first_name"])
        return Response(_user_payload(request))


class ChangePasswordView(APIView):
    """POST /api/auth/change-password/  {"current_password", "new_password"}
    Exige a senha ATUAL (não basta estar logado) — mesmo padrão da tela
    "Meu Perfil" do SIGPLAN-SEDEC. `update_session_auth_hash` evita que
    trocar a própria senha derrube a sessão atual (Django invalida sessões
    cujo hash de senha não bate mais — sem isso o usuário seria deslogado
    no mesmo instante em que troca a senha)."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        current_password = (request.data or {}).get("current_password", "")
        new_password = (request.data or {}).get("new_password", "")
        if not current_password or not new_password:
            return Response({"detail": "Informe a senha atual e a nova senha."}, status=400)
        if not request.user.check_password(current_password):
            return Response({"detail": "Senha atual incorreta."}, status=400)
        if len(new_password) < 8:
            return Response({"detail": "A nova senha precisa ter pelo menos 8 caracteres."}, status=400)
        if convite.ligado() and new_password == settings.SENHA_PADRAO_USUARIOS:
            return Response({"detail": "Escolha uma senha diferente da senha provisória."}, status=400)
        request.user.set_password(new_password)
        request.user.save(update_fields=["password"])
        PerfilUsuario.objects.filter(usuario=request.user).update(trocar_senha=False)
        update_session_auth_hash(request, request.user)
        return Response({"detail": "ok"})
