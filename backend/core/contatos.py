"""Contatos das Defesas Civis municipais e das REDECs (28/12/2026): cifra, limpeza e importação.

Os dados pessoais são gravados cifrados (Fernet: AES-128 com autenticação). A chave fica só no `.env` do servidor (`CONTATOS_CHAVE`), fora do
banco e do repositório, que é público: uma cópia do banco sozinha não revela nada. Sem a chave não há como recuperar os dados; guarde uma cópia
dela em lugar seguro. Para trocar a chave, ponha a nova na frente, separada por vírgula: a antiga continua lendo e cada gravação já usa a nova."""
from __future__ import annotations

import json
import re

from django.conf import settings
from django.db import transaction

from core.models import ContatoLog, ContatoMunicipio, ContatoRedec
from core.niveis_monitoramento import municipios_redec

PRAZO_DIAS = 90  # conferência a cada 3 meses (pedido do usuário)
SEDES = {
    1: "Rio de Janeiro", 2: "Duque de Caxias", 3: "Niterói", 4: "Angra dos Reis", 5: "Barra Mansa", 6: "Miguel Pereira", 7: "Teresópolis",
    8: "Nova Friburgo", 9: "Cabo Frio", 10: "Campos dos Goytacazes", 11: "Itaperuna",
}
# campo → é lista? (os rótulos vão no registro de alterações)
PREFEITO = {"nome": False, "telefones": True, "emails": True, "gabinete": False, "telefones_gabinete": True, "endereco": False}
GESTOR = {"nome": False, "cargo": False, "telefones": True, "emails": True, "endereco": False}
COORDENADOR = {"nome": False, "posto": False, "telefones": True, "emails": True}
MAX_TEXTO, MAX_ITENS, MAX_GESTORES = 200, 10, 6
_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


class ContatosIndisponiveis(Exception):
    """Sem chave ou sem a biblioteca de cifra: nada é lido nem gravado (nunca em texto aberto)."""


def _cifra():
    chaves = [c.strip() for c in settings.CONTATOS_CHAVE.split(",") if c.strip()]
    if not chaves:
        raise ContatosIndisponiveis("A chave dos contatos não está configurada no servidor.")
    try:
        from cryptography.fernet import Fernet, MultiFernet
    except ImportError as exc:
        raise ContatosIndisponiveis("A biblioteca de criptografia não está instalada no servidor.") from exc
    try:
        return MultiFernet([Fernet(c) for c in chaves])
    except ValueError as exc:
        raise ContatosIndisponiveis("A chave dos contatos configurada no servidor é inválida.") from exc


def disponivel() -> bool:
    try:
        _cifra()
    except ContatosIndisponiveis:
        return False
    return True


def cifrar(dados: dict) -> str:
    return _cifra().encrypt(json.dumps(dados, ensure_ascii=False).encode()).decode()


def decifrar(texto: str) -> dict:
    from cryptography.fernet import InvalidToken

    cifra = _cifra()
    if not texto:
        return {}
    try:
        return json.loads(cifra.decrypt(texto.encode()))
    except InvalidToken as exc:
        raise ContatosIndisponiveis("Os contatos gravados não abrem com a chave configurada no servidor.") from exc


def autonomos(campo: str) -> set[str]:
    """Municípios autônomos em `campo` (autonomo_sms ou autonomo_dca)."""
    return set(ContatoMunicipio.objects.filter(**{campo: True}).values_list("municipio", flat=True))


def _limpar(bruto, campos: dict, onde: str, erros: list[str]) -> dict:
    if not isinstance(bruto, dict):
        erros.append(f"{onde}: dados inválidos.")
        return {}
    out = {}
    for campo, lista in campos.items():
        valor = bruto.get(campo) or ([] if lista else "")
        if isinstance(valor, list) != lista or not all(isinstance(v, str) for v in (valor if lista else [valor])):
            erros.append(f"{onde}: campo {campo} inválido.")
            continue
        itens = [" ".join(v.split()) for v in (valor if lista else [valor])]
        if any(len(v) > MAX_TEXTO for v in itens) or len(itens) > MAX_ITENS:
            erros.append(f"{onde}: use até {MAX_TEXTO} letras por campo e até {MAX_ITENS} itens por lista.")
        if campo == "emails" and any(v and not _EMAIL.fullmatch(v) for v in itens):
            erros.append(f"{onde}: há e-mail inválido.")
        if campo.startswith("telefones") and any(v and not re.search(r"\d{3}", v) for v in itens):
            erros.append(f"{onde}: há telefone sem número.")
        out[campo] = [v for v in itens if v] if lista else itens[0]
    return out


def limpar_municipio(bruto) -> tuple[dict, list[str]]:
    """{prefeito, gestores} validado. Gestor totalmente em branco é descartado."""
    erros: list[str] = []
    if not isinstance(bruto, dict) or not isinstance(bruto.get("gestores", []), list):
        return {}, ["Dados inválidos."]
    prefeito = _limpar(bruto.get("prefeito") or {}, PREFEITO, "Prefeito", erros)
    gestores = [_limpar(g, GESTOR, f"Gestor {i}", erros) for i, g in enumerate(bruto.get("gestores", []), 1)]
    if len(gestores) > MAX_GESTORES:
        erros.append(f"Use até {MAX_GESTORES} gestores.")
    return {"prefeito": prefeito, "gestores": [g for g in gestores if any(g.values())]}, erros


def limpar_redec(bruto) -> tuple[dict, list[str]]:
    erros: list[str] = []
    return _limpar(bruto, COORDENADOR, "Coordenador", erros), erros


def campos_mudados(antes: dict, depois: dict) -> list[str]:
    """Nomes dos campos que mudaram, sem os valores."""
    if "gestores" not in depois:
        return [k for k in depois if (antes.get(k) or None) != (depois[k] or None)]
    p = antes.get("prefeito") or {}
    mudou = [f"prefeito: {k}" for k, v in depois["prefeito"].items() if (p.get(k) or None) != (v or None)]
    return mudou + (["gestores"] if (antes.get("gestores") or []) != depois["gestores"] else [])


def importar(bruto: dict, autor: str, simular: bool = True, substituir: bool = False) -> dict:
    """Carga inicial: {municipios: {nome: {prefeito, gestores, autonomo_sms}}, redecs: {id: coordenador}}. Quem já tem contato gravado é pulado,
    salvo `substituir`. A data de conferência fica vazia: dado importado não foi conferido por ninguém. Tudo ou nada."""
    muns, redecs = bruto.get("municipios") or {}, {int(k): v for k, v in (bruto.get("redecs") or {}).items()}
    erros = [f"Município desconhecido: {m}" for m in muns if m not in municipios_redec()] + [f"REDEC desconhecida: {r}" for r in redecs if r not in SEDES]
    prontos = []
    for modelo, chave, itens, limpar in ((ContatoMunicipio, "municipio", muns, limpar_municipio), (ContatoRedec, "redec", redecs, limpar_redec)):
        for alvo, d in itens.items():
            limpo, e = limpar(d)
            erros += [f"{alvo}: {x}" for x in e]
            prontos.append((modelo, {chave: alvo}, limpo, d))
    if erros:
        raise ValueError(" | ".join(erros))
    _cifra()
    feito = {"municipios": 0, "redecs": 0, "pulados": 0, "simulado": simular}
    with transaction.atomic():
        for modelo, filtro, limpo, d in prontos:
            obj = modelo.objects.filter(**filtro).first() or modelo(**filtro)
            if obj.dados and not substituir:
                feito["pulados"] += 1
                continue
            feito["municipios" if modelo is ContatoMunicipio else "redecs"] += 1
            if simular:
                continue
            obj.dados, obj.conferido_em, obj.conferido_por = cifrar(limpo), None, ""
            obj.versao += 1
            if isinstance(d.get("autonomo_sms"), bool):
                obj.autonomo_sms = d["autonomo_sms"]
            obj.save()
            ContatoLog.objects.create(alvo=str(obj), acao="Importar", autor=autor)
    return feito
