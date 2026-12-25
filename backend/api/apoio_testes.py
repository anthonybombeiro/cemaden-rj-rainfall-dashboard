"""Apoio aos testes: usuário já com o tipo de acesso (sem tipo = Operador CEMADEN-RJ, que só grava o Nível de Monitoramento)."""
from __future__ import annotations

from django.contrib.auth import get_user_model

from core.models import PerfilUsuario


def criar_usuario(tipo: str, username: str, **campos):
    u = get_user_model().objects.create_user(username, **campos)
    PerfilUsuario.objects.create(usuario=u, tipo=tipo)
    return u
