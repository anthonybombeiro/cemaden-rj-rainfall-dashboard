"""Escala do dia: quem está de serviço (pedido do usuário, 31/12/2026; modelo enviado por ele em 02/01/2027). Quem preenche é o Operador CEMADEN-RJ.

Um registro por data, que vale das 07 h às 07 h do dia seguinte, como o plantão. Sem registro, o formulário já abre com a equipe do último plantão da mesma turma
(pedido dele em 02/01/2027; exceção à regra de abrir em branco), e só vale depois de salvo. Os nomes são escolhidos entre os usuários cadastrados no painel.
Eles ficam no banco, atrás do login: nunca no repositório, que é público. Documentação: docs/escala-do-dia.md."""

from __future__ import annotations

import datetime as dt

from django.contrib.auth import get_user_model
from django.utils import timezone

from core import plantao
from core.models import EscalaDia

TIPO = "escala"  # tipo de mensagem em core/difusao.py
DIA, NOITE = "07h às 19h", "19h às 07h"
CAMPOS = {  # na ordem da mensagem
    "operador_dia": f"Operador ({DIA})", "operador_noite": f"Operador ({NOITE})",
    "meteorologista": "Meteorologista", "hidrologo": "Hidrólogo", "geologo": "Geólogo",
    "tecnico_dia": f"Téc. Meteorologia ({DIA})", "tecnico_noite": f"Téc. Meteorologia ({NOITE})",
}
MAX_NOME = 120
ADIANTE = 31  # dias à frente que já podem ser preenchidos
ANTERIORES = 8  # escalas oferecidas para copiar
CICLO = 4  # a mesma turma volta a cada 4 dias (suposição tirada dos exemplos, a confirmar com o usuário)
CICLOS = 7  # quantas voltas para trás procurar a turma
PRAZO = dt.time(7, 30)  # a partir desta hora, avisa que a escala do dia não foi feita
SEM_NOME = "a definir"
SEMANA = ("Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado", "Domingo")
MESES = ("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro")


def ler_dia(txt) -> dt.date:
    """Sem data, a escala que está valendo agora (antes das 07 h, ainda a de ontem)."""
    if not txt:
        return plantao.turno_de()
    try:
        return dt.date.fromisoformat(str(txt))
    except ValueError:
        raise ValueError("dia deve ser AAAA-MM-DD")


def conferir_dia(dia: dt.date) -> None:
    if dia > timezone.localdate() + dt.timedelta(days=ADIANTE):
        raise ValueError(f"A escala pode ser feita com até {ADIANTE} dias de antecedência.")


def cadastrados() -> list[dict[str, str]]:
    """Usuários ativos e com nome, com o tipo de acesso, para escolher na lista."""
    from api.permissoes import tipo_do_usuario  # aqui dentro: api importa core

    nomes = {}
    for u in get_user_model().objects.filter(is_active=True).select_related("perfil"):
        nome = " ".join(u.get_full_name().split())
        if nome and len(nome) <= MAX_NOME:
            nomes.setdefault(nome, tipo_do_usuario(u))
    return [{"nome": n, "tipo": nomes[n]} for n in sorted(nomes, key=str.casefold)]


def nomes_de(e: EscalaDia) -> dict[str, str]:
    return {c: getattr(e, c) for c in CAMPOS}


def so_validos(nomes: dict[str, str], validos: set[str]) -> dict[str, str]:
    """Quem saiu do cadastro não volta ao copiar uma escala antiga."""
    return {c: n if n in validos else "" for c, n in nomes.items()}


def da_mesma_turma(dia: dt.date) -> EscalaDia | None:
    """O último plantão da mesma turma: 4 dias antes ou, sem registro, 8, 12…"""
    return EscalaDia.objects.filter(data__in=[dia - dt.timedelta(days=CICLO * i) for i in range(1, CICLOS + 1)]).order_by("-data").first()


def atrasada() -> bool:
    """A escala que vale agora ainda não foi salva e já passou das 7h30."""
    dia = plantao.turno_de()
    limite = timezone.make_aware(dt.datetime.combine(dia, PRAZO))
    return timezone.now() >= limite and not EscalaDia.objects.filter(data=dia).exists()


def limpar_nomes(dados, validos: set[str]) -> dict[str, str]:
    if not isinstance(dados, dict):
        raise ValueError("Informe os nomes da escala.")
    nomes = {c: " ".join(str(dados.get(c) or "").split()) for c in CAMPOS}
    if not any(nomes.values()):
        raise ValueError("Preencha pelo menos um nome antes de salvar ou enviar.")
    for c, nome in nomes.items():
        if len(nome) > MAX_NOME:
            raise ValueError(f"{CAMPOS[c]}: o nome passa de {MAX_NOME} letras.")
        if nome and nome not in validos:
            raise ValueError(f"{CAMPOS[c]}: {nome} não está entre os usuários cadastrados no painel.")
    return nomes


def faltam(nomes: dict[str, str]) -> list[str]:
    return [rotulo for c, rotulo in CAMPOS.items() if not nomes.get(c)]


def data_por_extenso(dia: dt.date) -> str:
    return f"{SEMANA[dia.weekday()]}, {dia.day:02d} de {MESES[dia.month - 1]} de {dia.year}."


def mensagem(dia: dt.date, nomes: dict[str, str]) -> str:
    """No modelo da equipe. A mesma montagem está em frontend/src/lib/escala.ts (`mensagemEscala`)."""
    n = {c: nomes.get(c) or SEM_NOME for c in CAMPOS}
    return "\n".join([
        data_por_extenso(dia), "",
        f"Operador: {n['operador_dia']}  {DIA}", f"Operador: {n['operador_noite']}  {NOITE}", "",
        f"Meteorologista: {n['meteorologista']}", f"Hidrólogo: {n['hidrologo']}", f"Geólogo: {n['geologo']}", "",
        "Téc. Meteorologia:", "", f"{n['tecnico_dia']}  {DIA}", f"{n['tecnico_noite']}  {NOITE}",
    ])
