"""Usuários do painel, só para administradores (23/12/2026): listar, criar, editar, ativar/desativar, redefinir senha e ver o registro.

O acesso a estas rotas é controlado em api/permissoes.py. Não há exclusão: desativar impede a entrada e preserva quem lançou o quê.
Com o convite ligado (core/convite_usuario.py), a conta nova recebe um e-mail para confirmar o cadastro e criar a senha.
Sem ele, ou ao redefinir, a senha provisória é gerada aqui, devolvida uma única vez e nunca registrada."""
from __future__ import annotations

import secrets

from django.contrib.auth import get_user_model
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from api.permissoes import ADMIN, AREAS, ROTULOS, TIPOS, tipo_do_usuario
from core import convite_usuario as convite
from core.models import PerfilUsuario, UsuarioLog

User = get_user_model()
ALFABETO = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _dados(u) -> dict:
    p = getattr(u, "perfil", None)
    return {"id": u.id, "username": u.username, "nome": u.first_name, "email": u.email, "tipo": tipo_do_usuario(u), "ativo": u.is_active,
            "ultimo_acesso": u.last_login, "trocar_senha": bool(p and p.trocar_senha), "aguardando_confirmacao": convite.pendente(u)}


def _senha() -> str:
    return "".join(secrets.choice(ALFABETO) for _ in range(12))


def _registrar(request, acao: str, u, detalhe: str = "") -> None:
    UsuarioLog.objects.create(acao=acao, usuario=u.username, detalhe=detalhe[:300], autor=request.user.get_username())


def _convidar(request, u) -> dict:
    erro = convite.enviar(u, ROTULOS[tipo_do_usuario(u)])
    _registrar(request, "Enviar convite", u, f"Falhou: {erro}" if erro else "E-mail enviado")
    return {"enviado": not erro, "erro": erro, "email": u.email}


def _validar(b: dict, atual=None) -> tuple[dict, list[str]]:
    erros = []
    d = {k: str(b.get(k) or "").strip() for k in ("nome", "email", "tipo")}
    d["ativo"] = b.get("ativo", True)
    # contas antigas não têm nome ou e-mail: o que já estava em branco pode continuar, para não impedir a troca do tipo
    if (not d["nome"] and (atual is None or atual.first_name)) or len(d["nome"]) > 150:
        erros.append("Informe o nome (até 150 letras).")
    try:
        if d["email"] or atual is None or atual.email:
            validate_email(d["email"])
    except ValidationError:
        erros.append("E-mail inválido.")
    outros = User.objects.exclude(pk=atual.pk) if atual else User.objects.all()
    if d["email"] and outros.filter(email__iexact=d["email"]).exists():
        erros.append("Já existe um usuário com este e-mail.")
    if d["tipo"] not in TIPOS:
        erros.append("Escolha o tipo de acesso.")
    if not isinstance(d["ativo"], bool):
        erros.append("Situação inválida.")
    if atual is None:
        d["username"] = str(b.get("username") or "").strip()
        try:
            UnicodeUsernameValidator()(d["username"])
            if len(d["username"]) > 150:
                raise ValidationError("")
        except ValidationError:
            erros.append("Usuário inválido: use letras, números e . _ - @ +, sem espaço.")
        if User.objects.filter(username__iexact=d["username"]).exists():
            erros.append("Já existe este nome de usuário.")
    return d, erros


def _aplicar_tipo(u, tipo: str, **perfil) -> None:
    u.is_superuser = u.is_staff = tipo == ADMIN
    u.save()
    PerfilUsuario.objects.update_or_create(usuario=u, defaults={"tipo": "" if tipo == ADMIN else tipo, **perfil})


def _sem_cache(dados: dict, status: int = 200) -> Response:
    r = Response(dados, status=status)
    r["Cache-Control"] = "no-store"
    return r


class UsuariosView(APIView):
    """GET /api/usuarios/ — contas e últimos registros. POST — cria: {username, nome, email, tipo, ativo}; envia o convite ou, com ele desligado, devolve a senha provisória uma vez."""

    def get(self, request):
        return _sem_cache(
            {
                "eu": request.user.id,
                "tipos": ROTULOS,
                "areas": AREAS,
                "areas_do_tipo": TIPOS,
                "usuarios": [_dados(u) for u in User.objects.select_related("perfil").order_by("-is_active", "first_name", "username")],
                "log": list(UsuarioLog.objects.values("id", "acao", "usuario", "detalhe", "autor", "criado_em")[:100]),
            }
        )

    def post(self, request):
        d, erros = _validar(request.data)
        if erros:
            return Response({"erros": erros}, status=400)
        convidar = convite.ligado() and d["ativo"]
        senha = None if convidar else _senha()  # None = sem senha utilizável até a confirmação
        with transaction.atomic():
            u = User(username=d["username"], first_name=d["nome"], email=d["email"], is_active=d["ativo"])
            u.set_password(senha)
            _aplicar_tipo(u, d["tipo"], trocar_senha=True)
            _registrar(request, "Cadastrar", u, ROTULOS[d["tipo"]])
        u = User.objects.get(pk=u.pk)
        extra = {"convite": _convidar(request, u)} if convidar else {"senha_provisoria": senha}
        return _sem_cache({**_dados(u), **extra}, 201)


class UsuarioView(APIView):
    """PATCH /api/usuarios/<id>/ — {nome, email, tipo, ativo}."""

    def patch(self, request, pk: int):
        u = User.objects.select_related("perfil").filter(pk=pk).first()
        if u is None:
            return Response({"erros": ["Usuário não encontrado."]}, status=404)
        d, erros = _validar(request.data, atual=u)
        if not erros and u.pk == request.user.pk and (d["tipo"] != ADMIN or not d["ativo"]):
            erros.append("Você não pode tirar o próprio acesso de administrador nem desativar a própria conta.")
        if erros:
            return Response({"erros": erros}, status=400)
        antes = _dados(u)
        with transaction.atomic():
            u.first_name, u.email, u.is_active = d["nome"], d["email"], d["ativo"]
            _aplicar_tipo(u, d["tipo"])
            mudou = [k for k in ("nome", "email", "tipo", "ativo") if antes[k] != d[k]]
            if mudou:
                _registrar(request, "Editar", u, "Mudou: " + ", ".join(mudou))
        return Response(_dados(User.objects.get(pk=u.pk)))


class UsuarioSenhaView(APIView):
    """POST /api/usuarios/<id>/redefinir-senha/ — nova senha provisória, mostrada uma vez."""

    def post(self, request, pk: int):
        u = User.objects.filter(pk=pk).first()
        if u is None:
            return Response({"erros": ["Usuário não encontrado."]}, status=404)
        if u.pk == request.user.pk:
            return Response({"erros": ["Para a sua própria senha, use Meu Perfil."]}, status=400)
        senha = _senha()
        with transaction.atomic():
            u.set_password(senha)
            u.save(update_fields=["password"])
            PerfilUsuario.objects.update_or_create(usuario=u, defaults={"trocar_senha": True})
            _registrar(request, "Redefinir senha", u)
        return _sem_cache({"senha_provisoria": senha})


class UsuarioConviteView(APIView):
    """POST /api/usuarios/<id>/convite/ — reenvia o e-mail a quem ainda não confirmou o cadastro."""

    def post(self, request, pk: int):
        u = User.objects.select_related("perfil").filter(pk=pk).first()
        if u is None:
            return Response({"erros": ["Usuário não encontrado."]}, status=404)
        if not convite.ligado():
            return Response({"erros": ["O convite por e-mail não está configurado no servidor."]}, status=503)
        if not convite.pendente(u) or not u.is_active or not u.email:
            return Response({"erros": ["O convite só vale para conta ativa, com e-mail e ainda não confirmada."]}, status=400)
        return _sem_cache({"convite": _convidar(request, u)})
