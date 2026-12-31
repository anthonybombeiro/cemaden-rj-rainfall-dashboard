"""Pontos de apoio e protocolo das sirenes (SRAAS), pedido do usuário em 30/12/2026: ver, editar e acrescentar na aba Geologia.

Os anexos municipais do protocolo não são públicos: entram por `manage.py importar_pontos_apoio`, com o arquivo fora do repositório. O nome do responsável
pela abertura fica cifrado (`core/contatos.py`) e nunca vai para o histórico nem para log. Telefone não entra. Documentação: docs/alertas-idap.md."""

from __future__ import annotations

import re

from django.db import transaction
from django.utils import timezone

from core import contatos as ct
from core.models import PontoApoio, ProtocoloMunicipio, SireneProtocolo
from core.municipios import canonico_ou_original
from core.niveis_monitoramento import municipios_redec

LIMITES_RJ = (-23.5, -20.6, -45.0, -40.8)  # sul, norte, oeste, leste
_TELEFONE = re.compile(r"\(?\d{2}\)?[\s.-]*9?\d{4}[\s.-]?\d{4}|\b9?\d{4}-\d{4}\b")


def anotar(o, acao: str, campos: list[str], por: str) -> None:
    o.historico = [*o.historico, {"acao": acao, "campos": campos, "por": por, "em": timezone.localtime().isoformat()}][-50:]


def _texto(dados: dict, campo: str, maximo: int) -> str:
    t = " ".join(str(dados[campo] or "").split())
    if len(t) > maximo:
        raise ValueError(f"Texto longo demais (máximo de {maximo} caracteres).")
    return t


def _inteiro(valor, rotulo: str):
    if valor in (None, ""):
        return None
    try:
        n = int(valor)
    except (TypeError, ValueError):
        raise ValueError(f"{rotulo}: informe um número.")
    if not 0 <= n <= 1_000_000:
        raise ValueError(f"{rotulo}: número fora do esperado.")
    return n


def _municipio(dados: dict) -> str:
    m = canonico_ou_original(str(dados.get("municipio") or ""))
    if m not in municipios_redec():
        raise ValueError("Escolha o município.")
    return m


def _aplicar(o, novos: dict) -> list[str]:
    mudou = [c for c, v in novos.items() if getattr(o, c) != v]
    for c in mudou:
        setattr(o, c, novos[c])
    return mudou


def _fechar(o, mudou: list[str], por: str) -> None:
    if o.pk and not mudou:
        return
    anotar(o, "Alterado" if o.pk else "Incluído", mudou if o.pk else [], por)
    o.versao += 1
    o.atualizado_por = por
    o.save()


def gravar_ponto(p: PontoApoio, dados: dict, por: str) -> None:
    novos = {}
    if "municipio" in dados or not p.pk:
        novos["municipio"] = _municipio(dados)
    for campo, maximo in (("nome", 160), ("endereco", 250), ("capacidade_nota", 80), ("conferir", 300), ("observacao", 300)):
        if campo in dados:
            novos[campo] = _texto(dados, campo, maximo)
    if "capacidade" in dados:
        novos["capacidade"] = _inteiro(dados["capacidade"], "Capacidade")
    if "lat" in dados or "lon" in dados:
        novos["lat"], novos["lon"] = coordenada(dados.get("lat"), dados.get("lon"))
    if not novos.get("nome", p.nome):
        raise ValueError("Informe o nome do ponto de apoio.")
    municipio = novos.get("municipio", p.municipio)
    mudou = _aplicar(p, novos)
    if "responsavel" in dados:
        nome = _texto(dados, "responsavel", 200)
        if _TELEFONE.search(nome):
            raise ValueError("Escreva só o nome do responsável. O telefone fica na aba Contatos.")
        try:
            if nome != ct.decifrar(p.dados).get("responsavel", ""):
                p.dados = ct.cifrar({"responsavel": nome}) if nome else ""
                mudou.append("responsavel")
        except ct.ContatosIndisponiveis as e:
            raise ValueError(str(e))
    sirenes = None
    if isinstance(dados.get("sirenes"), list):
        sirenes = set(SireneProtocolo.objects.filter(id__in=[i for i in dados["sirenes"] if isinstance(i, int)], municipio=municipio).values_list("id", flat=True))
        if not p.pk or sirenes != set(p.sirenes.values_list("id", flat=True)):
            mudou.append("sirenes")
    _fechar(p, mudou, por)
    if sirenes is not None:
        p.sirenes.set(sirenes)


def coordenada(lat, lon) -> tuple:
    if lat in (None, "") and lon in (None, ""):
        return None, None
    try:
        la, lo = float(str(lat).replace(",", ".")), float(str(lon).replace(",", "."))
    except ValueError:
        raise ValueError("Coordenada inválida. Use graus decimais, como -22,5123 e -43,1812.")
    sul, norte, oeste, leste = LIMITES_RJ
    if not (sul <= la <= norte and oeste <= lo <= leste):
        raise ValueError("A coordenada está fora do estado. Confira se a latitude e a longitude não estão trocadas.")
    return round(la, 6), round(lo, 6)


def gravar_sirene(s: SireneProtocolo, dados: dict, por: str) -> None:
    novos = {}
    if "municipio" in dados or not s.pk:
        novos["municipio"] = _municipio(dados)
    for campo, maximo in (("nome", 120), ("comunidades", 500), ("moradores_nota", 80), ("rota_sinalizada", 20), ("conferir", 300)):
        if campo in dados:
            novos[campo] = _texto(dados, campo, maximo)
    if "moradores" in dados:
        novos["moradores"] = _inteiro(dados["moradores"], "Moradores")
    nome, municipio = novos.get("nome", s.nome), novos.get("municipio", s.municipio)
    if not nome:
        raise ValueError("Informe o nome da sirene.")
    if SireneProtocolo.objects.filter(municipio=municipio, nome=nome).exclude(pk=s.pk).exists():
        raise ValueError("Já existe uma sirene com este nome no município.")
    mudou = _aplicar(s, novos)
    pontos = None
    if isinstance(dados.get("pontos"), list):
        pontos = set(PontoApoio.objects.filter(id__in=[i for i in dados["pontos"] if isinstance(i, int)], municipio=municipio, ativo=True).values_list("id", flat=True))
        if not s.pk or pontos != set(s.pontos.filter(ativo=True).values_list("id", flat=True)):
            mudou.append("pontos")
    _fechar(s, mudou, por)
    if pontos is not None:
        s.pontos.set(pontos)


def gravar_protocolo(p: ProtocoloMunicipio, dados: dict, por: str) -> None:
    novos = {}
    if isinstance(dados.get("respostas"), list):
        novos["respostas"] = [
            {"secao": str(r.get("secao") or "")[:80], "pergunta": str(r.get("pergunta") or "").strip()[:300], "resposta": str(r.get("resposta") or "").strip()[:3000]}
            for r in dados["respostas"][:60] if isinstance(r, dict) and str(r.get("pergunta") or "").strip()
        ]
    if "observacao" in dados:
        novos["observacao"] = str(dados["observacao"] or "").strip()[:3000]
    _fechar(p, _aplicar(p, novos), por)


def importar(dados: dict, dry_run: bool = True) -> dict:
    """{municipios: [{municipio, fonte, respostas, pontos: [{ref, nome, endereco, lat, lon, capacidade, capacidade_nota, responsavel, conferir}],
    sirenes: [{nome, comunidades, moradores, moradores_nota, rota_sinalizada, conferir, pontos: [ref]}]}]}. Município que já tem sirenes no painel é pulado:
    a importação nunca passa por cima do que alguém editou."""
    out = {"municipios": 0, "pontos": 0, "sirenes": 0, "pulados": [], "sem_responsavel": 0}
    with transaction.atomic():
        for m in dados["municipios"]:
            nome = canonico_ou_original(m["municipio"])
            if SireneProtocolo.objects.filter(municipio=nome).exists() or PontoApoio.objects.filter(municipio=nome).exists():
                out["pulados"].append(nome)
                continue
            out["municipios"] += 1
            fonte = str(m.get("fonte") or "")[:120]
            por_ref = {}
            for p in m["pontos"]:
                cifrado = ""
                if p.get("responsavel"):
                    if ct.disponivel():
                        cifrado = ct.cifrar({"responsavel": p["responsavel"]})
                    else:
                        out["sem_responsavel"] += 1
                campos = {c: p.get(c) or "" for c in ("nome", "endereco", "capacidade_nota", "conferir")}
                por_ref[p["ref"]] = PontoApoio.objects.create(municipio=nome, lat=p.get("lat"), lon=p.get("lon"), capacidade=p.get("capacidade"), dados=cifrado, fonte=fonte, versao=1, **campos)
                out["pontos"] += 1
            for s in m["sirenes"]:
                campos = {c: s.get(c) or "" for c in ("nome", "comunidades", "moradores_nota", "rota_sinalizada", "conferir")}
                o = SireneProtocolo.objects.create(municipio=nome, moradores=s.get("moradores"), fonte=fonte, versao=1, **campos)
                o.pontos.set([por_ref[r] for r in s["pontos"]])
                out["sirenes"] += 1
            ProtocoloMunicipio.objects.get_or_create(municipio=nome, defaults={"respostas": m.get("respostas") or [], "fonte": fonte, "versao": 1})
        if dry_run:
            transaction.set_rollback(True)
    return out
