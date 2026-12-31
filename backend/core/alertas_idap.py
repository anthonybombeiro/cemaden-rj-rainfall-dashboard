"""Alertas à população pela Idap (pedido do usuário, 30/12/2026): vocabulário do portal, regras, mensagens prontas e textos.

- O painel prepara, aprova e registra. NÃO envia: o especialista entra na Idap (VPN e conta gov.br individual), copia os campos e envia.
- Regras do PLANCON 2026/2027 e da Portaria MIDR nº 2.458/2026: NM 2 e 3 sem TV e sem Defesa Civil Alerta (DCA, Cell Broadcast); NM 4 e 5 só com impacto em
  até 2 horas, área delimitada, ação de autoproteção na mensagem, aprovação e aviso à COMDEC e à REDEC; vigência de até 24 horas.
- `erros` impedem pedir a aprovação; `avisos` só alertam quem aprova. Registrar um envio que já saiu nunca é impedido.
- Mensagem pronta: `AlertaModelo`, com campos entre chaves. O que falta vira [colchete] e impede o pedido até ser completado.
Documentação: docs/alertas-idap.md."""

from __future__ import annotations

import datetime as dt
import re

from django.utils import timezone

from core import informativos as inf
from core.contatos import autonomos as _autonomos
from core.models import AlertaModelo, AlertaPopulacao, RecomendacaoAlarme, SireneProtocolo
from core.municipios import canonico_ou_original
from core.niveis_monitoramento import NIVEIS, VIGENCIA_MAX_H, municipios_redec

LIMITE_SMS, LIMITE_TV = 146, 62
# Opções do portal, na ordem em que aparecem lá (telas de 30/12/2026).
SEVERIDADES = ["Baixa", "Moderada", "Alta", "Muito alta"]
URGENCIAS = ["Passado", "Imediato", "Esperado", "Futuro"]
CONFIANCAS = ["Improvável", "Possível", "Provável", "Observado"]
ACOES = ["Abrigar-se", "Evacuar", "Preparar", "Executar", "Evitar", "Observar", "Retornar à normalidade", "Nenhuma Ação"]
CATEGORIAS = [  # as oito primeiras são as que o portal mostra; as demais ficam em "Mostrar todas"
    "Alagamentos", "Chuvas Intensas", "Deslizamentos", "Enxurradas", "Granizo", "Inundações", "Tornado", "Vendaval",
    "Baixa Umidade do Ar", "Incêndio Florestal", "Onda de Calor", "Onda de Frio", "Ressaca", "Tempestade de Raios", "Estiagem",
]
PRINCIPAIS = 8
LENTAS = {"Baixa Umidade do Ar", "Onda de Calor", "Onda de Frio", "Ressaca", "Estiagem"}  # evolução lenta: no máximo NM 3
GERA_DCA = {"Abrigar-se", "Evacuar", "Executar"}  # com severidade "Muito alta", a Idap marca o Cell Broadcast sozinha
# Preenchimento por nível (tabela "Como preencher a Idap" do Guia do plantão).
POR_NIVEL = {
    2: {"severidade": "Moderada", "urgencia": "Esperado", "confianca": "Provável", "acao": "Preparar", "sms": True, "tv": False, "dca": False},
    3: {"severidade": "Alta", "urgencia": "Esperado", "confianca": "Provável", "acao": "Preparar", "sms": True, "tv": False, "dca": False},
    4: {"severidade": "Muito alta", "urgencia": "Esperado", "confianca": "Observado", "acao": "Abrigar-se", "sms": True, "tv": False, "dca": True},
    5: {"severidade": "Muito alta", "urgencia": "Imediato", "confianca": "Observado", "acao": "Evacuar", "sms": True, "tv": False, "dca": True},
}
TIPO_DCA = {4: "Severo", 5: "Extremo"}
ANTECEDENCIAS = {"mais_2h": "Mais de 2 horas", "ate_2h": "Em até 2 horas", "em_curso": "Em curso"}
_AUTOPROTECAO = re.compile(r"abrig|evacu|saia|sair|retir|local seguro|ponto de apoio|pto\s*apoio|\bpa\b|dirij|desloque|procure|n[ãa]o atravesse|afaste", re.I)
_FALTA = re.compile(r"\[[^\]]+\]")
SEDEC = "SEDEC-RJ\nCEMADEN-RJ"
E = AlertaPopulacao.Estado
EDITAVEIS = {E.RASCUNHO, E.APROVACAO, E.DEVOLVIDO, E.APROVADO}
ENVIADOS = (E.ENVIADO, E.ENCERRADO)


# ---------------------------------------------------------------- lugar
def autonomos(campo: str) -> set[str]:
    """Quem envia pela própria conta, como está na aba Contatos. Sem nenhum marcado lá (contatos ainda não carregados), vale a lista do PLANCON 2026/2027."""
    return _autonomos(campo) or {"Angra dos Reis", "Petrópolis", "Rio de Janeiro"}


def nao_autonomos(regiao: str) -> list[str]:
    """Municípios da região que não enviam o próprio SMS pela Idap."""
    fora = autonomos("autonomo_sms")
    return sorted((m for m, d in municipios_redec().items() if d["regiao"] == regiao and m not in fora), key=inf._sem_acento)


def regioes_inteiras(municipios) -> list[str]:
    ms = set(municipios)
    return [r for r in inf.ORDEM_TEXTO if (todos := nao_autonomos(r)) and set(todos) <= ms]


def para_quem(a: AlertaPopulacao) -> str:
    """"todos os municípios não autônomos da região Baixada Litorânea", "o município de Petrópolis" ou "os municípios de A, B e C"."""
    redec, fora = municipios_redec(), autonomos("autonomo_sms")
    rs = [r for r in a.regioes if r in inf.REGIOES] or (regioes_inteiras(a.municipios) if len(a.municipios) > 2 else [])
    rs = [r for r in rs if set(nao_autonomos(r)) <= set(a.municipios)]
    cobertos = {m for r in rs for m in nao_autonomos(r)}
    resto = sorted((m for m in a.municipios if m not in cobertos), key=inf._sem_acento)
    partes = []
    if rs:
        ha_autonomo = any(redec[m]["regiao"] in rs for m in fora if m in redec and m not in a.municipios)
        quais = "todos os municípios" + (" não autônomos" if ha_autonomo else "")
        validas = [r for r in inf.REGIOES if nao_autonomos(r)]
        nomes = [inf.nome_bonito(r) for r in inf._ordenar(rs)]
        partes.append(f"{quais} do estado" if len(rs) == len(validas) else f"{quais} da região {nomes[0]}" if len(rs) == 1 else f"{quais} das regiões {inf.lista_pt(nomes)}")
    if resto:
        partes.append(f"o município de {resto[0]}" if len(resto) == 1 else f"os municípios de {inf.lista_pt(resto)}")
    return " e ".join(partes)


# ---------------------------------------------------------------- tempo
def _dia(d: dt.date) -> str:
    return f"{d:%d/%m}"


def periodo(inicio: dt.datetime | None, fim: dt.datetime | None, agora: dt.datetime) -> str:
    """Como a equipe escreve: "hoje (30/12)", "na próxima madrugada (31/12)", "hoje (30/12) e amanhã (31/12)"."""
    ini, ate, hoje = timezone.localtime(inicio or agora), fim and timezone.localtime(fim), timezone.localdate(agora)
    nomes = {hoje: "hoje", hoje + dt.timedelta(days=1): "amanhã"}
    d1 = ini.date()
    d2 = ate.date() if ate else d1
    if ate and d2 > d1 and ate.time() == dt.time(0):  # termina à meia-noite: ainda é o dia anterior
        d2 -= dt.timedelta(days=1)
    nome = lambda d: f"{nomes[d]} ({_dia(d)})" if d in nomes else f"em {_dia(d)}"  # noqa: E731
    if d1 == d2:
        if ate and ini.hour < 6 and ate.hour <= 7:
            return f"na próxima madrugada ({_dia(d1)})" if d1 == hoje + dt.timedelta(days=1) else f"nesta madrugada ({_dia(d1)})" if d1 == hoje else f"na madrugada de {_dia(d1)}"
        return nome(d1)
    if d2 == d1 + dt.timedelta(days=1):
        if ate.hour <= 7:
            return f"{nome(d1)} e na madrugada ({_dia(d2)})"
        return f"{nome(d1)} e {nome(d2)}"
    return f"entre {nome(d1).replace('em ', '')} e {nome(d2).replace('em ', '')}"


def vigencia(a: AlertaPopulacao) -> str:
    """"00h00 de 31/12 até às 07h00 de 31/12", como na mensagem do grupo."""
    f = lambda d: f"{timezone.localtime(d):%Hh%M de %d/%m}"  # noqa: E731
    ini = f"{f(a.enviado_em)} (no envio)" if a.inicio_agora and a.enviado_em else "a partir do envio" if a.inicio_agora else f(a.inicio) if a.inicio else "[início]"
    return f"{ini} até às {f(a.fim) if a.fim else '[fim]'}"


# ---------------------------------------------------------------- mensagens prontas
def modelos_da_categoria(categoria: str) -> list[AlertaModelo]:
    return list(AlertaModelo.objects.filter(categoria=categoria, ativo=True))


def escolher_modelo(a: AlertaPopulacao, modelos: list[AlertaModelo]) -> AlertaModelo | None:
    """O que a pessoa escolheu; senão, o do mesmo nível; senão, o de nível mais próximo. O de sirene vale quando o alerta nasceu de uma recomendação de
    mobilização ou quando, no Severo e no Extremo, a área escrita é atendida por uma sirene do protocolo."""
    escolhido = next((m for m in modelos if m.id == a.referencia.get("modelo")), None)
    if escolhido or not modelos:
        return escolhido
    sirene = a.referencia.get("tipo") == "recomendacao" or (
        (a.nivel or 0) >= 4 and any(m.com_sirene for m in modelos) and any(p["perto"] for p in pontos_de_apoio(a))
    )
    return min(modelos, key=lambda m: (m.com_sirene != sirene, abs(m.nivel - (a.nivel or 2)), m.ordem, m.id))


def preencher(texto: str, campos: dict[str, str]) -> str:
    """Troca {campo} pelo valor; sem valor, deixa [nome do campo] para a pessoa completar."""
    return re.sub(r"\{(\w+)\}", lambda m: campos.get(m.group(1)) or f"[{CAMPOS_MODELO.get(m.group(1), m.group(1))}]", texto or "")


CAMPOS_MODELO = {"hoje": "data de hoje", "amanha": "data de amanhã", "data": "data", "periodo": "período", "municipio": "município", "bairro": "bairro", "rio": "nome do rio", "ponto": "ponto de apoio"}


def campos_do_alerta(a: AlertaPopulacao, agora: dt.datetime) -> dict[str, str]:
    hoje = timezone.localdate(agora)
    ini = timezone.localdate(a.inicio) if a.inicio and not a.inicio_agora else hoje
    ms = a.municipios
    return {
        "hoje": _dia(hoje), "amanha": _dia(hoje + dt.timedelta(days=1)), "data": _dia(ini), "periodo": periodo(None if a.inicio_agora else a.inicio, a.fim, agora),
        "municipio": ms[0] if len(ms) == 1 else inf.lista_pt(sorted(ms, key=inf._sem_acento)) if 1 < len(ms) <= 3 else "", "bairro": a.area, "rio": str(a.referencia.get("rio") or ""), "ponto": a.area_segura,
    }


def sugestao(a: AlertaPopulacao, agora: dt.datetime) -> dict | None:
    """Painel azul: todos os campos que o painel preencheria com a mensagem pronta. Só vale o que a pessoa puser no alerta."""
    modelos = modelos_da_categoria(a.categoria)
    m = escolher_modelo(a, modelos)
    nivel = a.nivel or (m.nivel if m else None)
    base = dict(POR_NIVEL.get(nivel, {}))
    if m:
        campos = campos_do_alerta(a, agora)
        base.update({k: preencher(getattr(m, k), campos) for k in ("descricao", "recomendacoes", "texto_sms", "texto_tv")})
        if m.acao:
            base["acao"] = m.acao
        if not base.get("tv"):
            base["texto_tv"] = ""
    if not base:
        return None
    return {
        "nivel": nivel, "campos": base, "modelo": m and m.id, "nome": m.nome if m else "", "validado": bool(m and m.validado),
        "modelos": [{"id": x.id, "nome": x.nome, "nivel": x.nivel, "validado": x.validado} for x in modelos],
    }


def pontos_de_apoio(a: AlertaPopulacao) -> list[dict]:
    """Pontos de apoio das sirenes dos municípios do alerta (até 3): primeiro os da comunidade escrita na área."""
    if not 1 <= len(a.municipios) <= 3:
        return []
    chave = lambda t: re.sub(r"\W+", " ", inf._sem_acento(t)).strip().lower()  # noqa: E731
    area, out = chave(a.area), []
    for s in SireneProtocolo.objects.filter(municipio__in=a.municipios, ativa=True).prefetch_related("pontos"):
        nomes = [n for n in (chave(s.nome), *(chave(c) for c in re.split(r"[,;/]", s.comunidades))) if len(n) > 3]
        perto = bool(area) and any(n in area or area in n for n in nomes)
        out += [{"municipio": s.municipio, "sirene": s.nome, "ponto": p.nome, "endereco": p.endereco, "conferir": bool(p.conferir), "perto": perto} for p in s.pontos.all() if p.ativo]
    return sorted(out, key=lambda x: (not x["perto"], x["municipio"], inf._sem_acento(x["sirene"])))


# ---------------------------------------------------------------- regras
def vai_gerar_dca(a: AlertaPopulacao) -> bool:
    return a.severidade == "Muito alta" and a.acao in GERA_DCA


def erros(a: AlertaPopulacao, agora: dt.datetime) -> list[str]:
    """O que impede pedir a aprovação: campo obrigatório da Idap vazio, texto que não cabe e o que a Portaria proíbe."""
    out = []
    faltam = [
        rotulo for rotulo, ok in (
            ("categoria", a.categoria), ("nível de monitoramento", a.nivel), ("severidade", a.severidade), ("urgência", a.urgencia), ("confiança", a.confianca),
            ("ação necessária", a.acao), ("início da vigência", a.inicio or a.inicio_agora), ("fim da vigência", a.fim), ("municípios", a.municipios),
            ("descrição", a.descricao.strip()), ("recomendações", a.recomendacoes.strip()), ("canal de envio", a.sms or a.tv or a.dca),
            ("mensagem do SMS", a.texto_sms.strip() or not (a.sms or a.dca)), ("mensagem da TV", a.texto_tv.strip() or not a.tv),
        ) if not ok
    ]
    if faltam:
        out.append(f"Falta preencher: {inf.lista_pt(faltam)}.")
    if any(_FALTA.search(t) for t in (a.descricao, a.recomendacoes, a.texto_sms, a.texto_tv)):
        out.append("Complete o que está entre colchetes nos textos.")
    if len(a.texto_sms) > LIMITE_SMS:
        out.append(f"A mensagem do SMS tem {len(a.texto_sms)} caracteres; a Idap aceita {LIMITE_SMS}.")
    if a.tv and len(a.texto_tv) > LIMITE_TV:
        out.append(f"A mensagem da TV tem {len(a.texto_tv)} caracteres; a Idap aceita {LIMITE_TV}.")
    ini = agora if a.inicio_agora else a.inicio
    if ini and a.fim:
        if a.fim <= ini:
            out.append("O fim da vigência precisa ser depois do início.")
        elif a.fim - ini > dt.timedelta(hours=VIGENCIA_MAX_H, minutes=1):
            out.append(f"A vigência passa de {VIGENCIA_MAX_H} horas. Reduza e atualize o alerta depois, se precisar.")
        if a.fim <= agora:
            out.append("A vigência já terminou.")
    if a.nivel is not None and a.nivel <= 3:
        if a.tv or a.dca:
            out.append(f"{NIVEIS[a.nivel]['sigla']} não pode sair por TV nem por Cell Broadcast (Portaria, art. 13).")
        elif vai_gerar_dca(a):
            out.append(f"Com severidade Muito alta e ação {a.acao}, a Idap marca o Cell Broadcast sozinha, e isso não vale para {NIVEIS[a.nivel]['sigla']}. Troque a severidade ou a ação.")
    if a.nivel is not None and a.nivel >= 4:
        if a.categoria in LENTAS:
            out.append(f"{a.categoria} evolui devagar: o máximo é NM 3 – Alto.")
        if a.criterios.get("antecedencia") == "mais_2h":
            out.append("Com impacto em mais de 2 horas, o máximo é NM 3 – Alto.")
    return out


def _datas_fora(a: AlertaPopulacao, agora: dt.datetime) -> list[str]:
    """Datas (dd/mm) escritas na mensagem que não caem na vigência: a mensagem pronta foi usada antes de mudar o horário."""
    ini, fim = timezone.localtime(a.inicio or a.enviado_em or agora).date(), timezone.localtime(a.fim).date()
    dias = {(ini + dt.timedelta(days=i)).strftime("%d/%m") for i in range(max(0, min((fim - ini).days, 31)) + 1)}
    return sorted(set(re.findall(r"\b\d{2}/\d{2}\b", f"{a.descricao} {a.texto_sms} {a.texto_tv}")) - dias)


def avisos(a: AlertaPopulacao, agora: dt.datetime) -> list[str]:
    """O que quem aprova precisa saber. Não impede."""
    out = []
    c = a.criterios
    if (a.nivel or 0) >= 4 and not a.simulado:
        nome = NIVEIS[a.nivel]["nome"]
        faltam = [rotulo for rotulo, ok in (
            ("quando chega o impacto", c.get("antecedencia")), ("o gatilho ou fenômeno observado", str(c.get("gatilho") or "").strip()), ("a população exposta", c.get("populacao_exposta")),
        ) if not ok]
        if faltam:
            out.append(f"Para o {nome}, informe também {inf.lista_pt(faltam)}.")
        if not a.area.strip():
            out.append(f"Sem área delimitada: o {nome} pede o polígono da área de risco, e não o município inteiro.")
        if a.texto_sms and not _AUTOPROTECAO.search(a.texto_sms):
            out.append(f"A mensagem não diz o que a pessoa deve fazer. O {nome} pede uma ação clara, como abrigar-se ou ir ao ponto de apoio.")
        if not (c.get("comdec_em") and c.get("redec_em")) and not (a.nivel == 5 and str(c.get("aviso_motivo") or "").strip()):
            out.append("Falta o horário do aviso à COMDEC e à REDEC" + (" (no Extremo, pode ser junto com o envio, com o motivo)." if a.nivel == 5 else "."))
        if a.dca and not vai_gerar_dca(a):
            out.append("Com esta severidade e esta ação, a Idap não marca o Cell Broadcast sozinha. Confira no portal.")
    esperado = POR_NIVEL.get(a.nivel or 0)
    if esperado and a.severidade and a.severidade != esperado["severidade"]:
        out.append(f"Para {NIVEIS[a.nivel]['sigla']}, o plano usa severidade {esperado['severidade']}.")
    if vai_gerar_dca(a) and not a.dca and (a.nivel or 0) >= 4:
        out.append("Com severidade Muito alta e esta ação, a Idap marca o Cell Broadcast sozinha. Marque também aqui.")
    for campo, canal, usado in (("autonomo_sms", "SMS", a.sms), ("autonomo_dca", "Cell Broadcast", a.dca)):
        proprios = sorted(set(a.municipios) & autonomos(campo)) if usado else []
        if proprios:
            out.append(f"{inf.lista_pt(proprios)} {'envia' if len(proprios) == 1 else 'enviam'} {canal} pela própria conta. Combine com o município antes.")
    if a.fim and (fora := _datas_fora(a, agora)):
        out.append(f"A mensagem fala em {inf.lista_pt(fora)}, fora da vigência. Confira a data no texto.")
    if a.fim and a.estado in ENVIADOS and a.estado != E.ENCERRADO and a.fim < agora and a.origem == AlertaPopulacao.Origem.PAINEL:
        out.append("A vigência já terminou. Encerre o registro.")
    return out


# ---------------------------------------------------------------- textos
def canais(a: AlertaPopulacao) -> list[str]:
    return [n for n, v in (("SMS", a.sms), ("TV", a.tv), ("Cell Broadcast", a.dca)) if v] + ([a.outros_canais] if a.outros_canais else [])


def frase_canais(a: AlertaPopulacao) -> str:
    """Vocabulário do livro: "Idap (SMS+TV) e Cell Broadcast"."""
    idap = [n for n, v in (("SMS", a.sms), ("TV", a.tv)) if v] + ([a.outros_canais] if a.outros_canais else [])
    return " e ".join(([f"Idap ({'+'.join(idap)})"] if idap else []) + (["Cell Broadcast"] if a.dca else []))


def _marcadores(texto: str) -> str:
    return "\n".join(f"* {linha.strip().lstrip('*-• ').strip()}" for linha in texto.splitlines() if linha.strip())


def texto_aprovacao(a: AlertaPopulacao) -> str:
    """Mensagem do grupo de aprovação, no modelo da equipe, com os campos da Idap que antes eram deduzidos."""
    simulado = "SIMULADO - " if a.simulado else ""
    nivel = f"{NIVEIS[a.nivel]['sigla']} - {NIVEIS[a.nivel]['nome']}" if a.nivel else ""
    c = a.criterios
    linhas = [
        SEDEC, f"{simulado}ALERTA VIA IDAP", f"Envio de {inf.lista_pt(canais(a))} para {para_quem(a)}.", f"- Tipo: {a.categoria}",
        f"- Nível: {nivel}\n- Severidade: {a.severidade}\n- Urgência: {a.urgencia}\n- Confiança: {a.confianca}\n- Ação necessária: {a.acao}", f"- Vigência: {vigencia(a)}",
    ]
    if a.area:
        linhas.append(f"- Área: {a.area}")
    if a.area_segura:
        linhas.append(f"- Ponto de apoio: {a.area_segura}")
    if (a.nivel or 0) >= 4:
        aviso = " | ".join(f"{n} avisada às {str(c[k]).replace(':', 'h')}" for n, k in (("COMDEC", "comdec_em"), ("REDEC", "redec_em")) if c.get(k))
        partes = [f"Impacto: {ANTECEDENCIAS[c['antecedencia']].lower()}" if c.get("antecedencia") in ANTECEDENCIAS else "", f"Gatilho: {c['gatilho']}" if c.get("gatilho") else "", aviso]
        linhas += [f"- {p}" for p in partes if p]
    linhas += [f"- Descrição do Alerta: {a.descricao.strip()}", f"- Recomendações à população:\n{_marcadores(a.recomendacoes)}"]
    if a.sms or a.dca:
        linhas.append(f"- Mensagem {inf.lista_pt([n for n, v in (('SMS', a.sms), ('Cell Broadcast', a.dca)) if v])}: {a.texto_sms.strip()}")
    if a.tv:
        linhas.append(f"- Mensagem TV: {a.texto_tv.strip()}")
    return "\n\n".join(linhas)


def texto_enviado(a: AlertaPopulacao) -> str:
    """Aviso ao grupo depois do envio. Cell Broadcast tem o modelo próprio da equipe; SMS e TV usam o do alerta via Idap."""
    em = timezone.localtime(a.enviado_em) if a.enviado_em else None
    quando = f"{em:%d/%m/%Y - %H:%M}" if em else "[horário do envio]"
    simulado = "SIMULADO - " if a.simulado else ""
    if a.dca:
        ms = "\n".join(sorted(a.municipios, key=inf._sem_acento))
        return "\n\n".join([
            SEDEC, f"{simulado}ENVIO DE DEFESA CIVIL ALERTA (CELL BROADCAST)", f"Data/horário: {quando}", f"Tipo: {TIPO_DCA.get(a.nivel or 0, 'Severo').upper()}", f"Categoria: {a.categoria}",
            f"{'Município' if len(a.municipios) == 1 else 'Municípios'}:\n{ms}", f"Polígono de risco: {a.area or 'todo o município'}", f"Descrição: {a.descricao.strip()}",
            f"Mensagem: {a.texto_sms.strip()}", "Fonte: CEMADEN-RJ",
        ])
    partes = [
        SEDEC, f"{simulado}ALERTA VIA IDAP ENVIADO", f"Data/horário: {quando}", f"Envio de {inf.lista_pt(canais(a))} para {para_quem(a)}.", f"- Tipo: {a.categoria}", f"- Vigência: {vigencia(a)}",
        f"- Mensagem SMS: {a.texto_sms.strip()}" if a.sms else "", f"- Mensagem TV: {a.texto_tv.strip()}" if a.tv else "", "Fonte: CEMADEN-RJ",
    ]
    return "\n\n".join(p for p in partes if p)


def copia_para_idap(a: AlertaPopulacao) -> list[dict]:
    """Campos na ordem do portal. `copiar` = texto para colar; os demais são de marcar na tela."""
    f = lambda d: f"{timezone.localtime(d):%d/%m/%Y %H:%M}" if d else ""  # noqa: E731
    linhas = [
        ("Categoria", a.categoria, False), ("Severidade", a.severidade, False), ("Urgência", a.urgencia, False), ("Confiança", a.confianca, False), ("Ação necessária", a.acao, False),
        ("Início", 'Marcar "Agora"' if a.inicio_agora else f(a.inicio), False), ("Fim", f(a.fim), False), ("Localização", "Mapa (polígono)" if a.area else "Município", False),
        ("Municípios", ", ".join(sorted(a.municipios, key=inf._sem_acento)), True), ("Área", a.area, True), ("Área segura", a.area_segura or "Não informar", bool(a.area_segura)),
        ("Descrição do Alerta", a.descricao.strip(), True), ("Recomendações à população", _marcadores(a.recomendacoes), True),
        ("SMS e Cell Broadcast" if a.dca else "SMS", a.texto_sms.strip(), True), ("TV por assinatura", a.texto_tv.strip() if a.tv else "", True),
    ]
    return [{"campo": c, "valor": v, "copiar": k} for c, v, k in linhas if v]


def frase_livro(a: AlertaPopulacao) -> str:
    simulado = "Simulado: " if a.simulado else ""
    onde = para_quem(a) + (f" ({a.area})" if a.area else "")
    return f"{simulado}{frase_canais(a)} de {a.categoria.lower()} para {onde}, enviado"


def lista_do_dia(data: dt.date, agora: dt.datetime) -> dict:
    """Lista do dia do Defesa Civil Alerta: {texto, total}. Conta só o que o CEMADEN-RJ enviou por Cell Broadcast no dia, sem simulado."""
    ini = timezone.make_aware(dt.datetime.combine(data, dt.time()))
    todos = list(AlertaPopulacao.objects.filter(dca=True, simulado=False, orgao="", estado__in=ENVIADOS, enviado_em__gte=ini, enviado_em__lt=ini + dt.timedelta(days=1)).order_by("enviado_em", "id"))
    blocos = [f"DEFESA CIVIL ALERTA (DCA/CBS) – {data:%d/%m/%Y}", f"Atualizado às {timezone.localtime(agora):%Hh%M}" if data == timezone.localdate(agora) else ""]
    for nivel in (5, 4):
        do_nivel = [a for a in todos if (a.nivel == 5) == (nivel == 5)]
        if not do_nivel:
            continue
        linhas = [f"NÍVEL {TIPO_DCA[nivel].upper()}: {len(do_nivel):02d} {'alerta' if len(do_nivel) == 1 else 'alertas'}"]
        for cat in sorted({a.categoria for a in do_nivel}, key=lambda c: (-sum(x.categoria == c for x in do_nivel), c)):
            da_cat = [a for a in do_nivel if a.categoria == cat]
            conta: dict[str, int] = {}
            for a in da_cat:
                for m in a.municipios:
                    conta[m] = conta.get(m, 0) + 1
            linhas.append(f"\n{cat}: {len(da_cat):02d}")
            linhas += [f"- {m}: {n:02d}" for m, n in sorted(conta.items(), key=lambda x: (-x[1], inf._sem_acento(x[0])))]
        blocos.append("\n".join(linhas))
    if not todos:
        blocos.append("Nenhum envio registrado.")
    else:
        blocos.append(f"Total do dia: {len(todos):02d}")
    return {"texto": "\n\n".join(b for b in [*blocos, "Fonte: CEMADEN-RJ"] if b), "total": len(todos)}


# ---------------------------------------------------------------- o que o painel vê agora
def situacoes(agora: dt.datetime) -> list[dict]:
    """Pontos de partida para um alerta novo, do mais urgente ao menos: recomendação de mobilização das últimas 6 horas, risco alto ou muito alto e aviso
    meteorológico em vigor. `alerta` = id do alerta que já nasceu dali. Nada é criado sozinho."""
    from core import briefing
    from core.models import AvisoMeteorologico

    usados: dict[tuple, int] = {}
    for pk, ref in AlertaPopulacao.objects.filter(origem=AlertaPopulacao.Origem.PAINEL, criado_em__gte=agora - dt.timedelta(days=3)).exclude(estado=E.CANCELADO).values_list("id", "referencia"):
        if ref.get("tipo"):
            usados[(ref["tipo"], str(ref.get("id")))] = pk
    out = []

    def item(tipo: str, ident, titulo: str, detalhe: str, campos: dict) -> None:
        out.append({"tipo": tipo, "id": str(ident), "titulo": titulo, "detalhe": detalhe, "campos": campos, "alerta": usados.get((tipo, str(ident)))})

    desde = timezone.localtime(agora - dt.timedelta(hours=6))
    fora = autonomos("autonomo_sms")
    for r in RecomendacaoAlarme.objects.filter(data__gte=desde.date()).order_by("-data", "-hora"):
        em = timezone.make_aware(dt.datetime.combine(r.data, r.hora))
        if not desde <= em <= agora + dt.timedelta(minutes=30):
            continue
        municipio = canonico_ou_original(r.municipio)
        chuva = ", ".join(f"{v:g} mm em {rot}".replace(".", ",") for v, rot in ((r.chuva_1h_mm, "1 h"), (r.chuva_24h_mm, "24 h"), (r.chuva_96h_mm, "96 h")) if v)
        item("recomendacao", r.id, f"Mobilização de sirene recomendada em {municipio}", " · ".join(x for x in (r.estacao, chuva, f"às {r.hora:%Hh%M}") if x), {
            "categoria": "Deslizamentos", "nivel": 4, "municipios": [municipio] if municipio in municipios_redec() else [], "area": r.estacao[:300], "inicio_agora": True,
            "fim": agora + dt.timedelta(hours=6), "criterios": {"antecedencia": "ate_2h", "gatilho": f"Gatilho {r.gatilho or 'atingido'}" + (f" ({chuva})" if chuva else "")},
        })
    riscos = briefing.riscos_do_painel()
    for campo, categoria, rotulo in (("deslizamento", "Deslizamentos", "deslizamento"), ("hidrologico", "Inundações", "inundação")):
        for nivel_risco, nome in (("muito_alto", "muito alto"), ("alto", "alto")):
            ms = sorted((m for m, n in riscos.get(campo, {}).get("mapa", {}).items() if n == nivel_risco and m not in fora), key=inf._sem_acento)
            if ms:
                item("risco", f"{campo}:{nivel_risco}:{timezone.localdate(agora)}", f"Risco {nome} de {rotulo}", f"{len(ms)} {'município' if len(ms) == 1 else 'municípios'}: {inf.lista_pt(ms)}", {
                    "categoria": categoria, "nivel": 3, "municipios": ms, "inicio_agora": True, "fim": agora + dt.timedelta(hours=24),
                })
    for av in AvisoMeteorologico.objects.filter(estado="emitido", vigencia_fim__gt=agora).order_by("vigencia_inicio"):
        ms = av.idap_municipios or sorted({m for r in (av.regioes or inf.ORDEM_TEXTO) for m in nao_autonomos(r)}, key=inf._sem_acento)
        icones = set(av.icones)
        categoria = "Chuvas Intensas" if "chuva" in icones or not icones else "Vendaval" if "vento" in icones else "Onda de Calor"
        inicio = max(av.vigencia_inicio, agora)
        item("aviso", av.id, f"Aviso meteorológico nº {av.numero:02d}/{av.ano} em vigor", f"{inf.objeto(av.regioes)[0].upper() + inf.objeto(av.regioes)[1:] if av.regioes else 'Todo o estado'}, até {timezone.localtime(av.vigencia_fim):%Hh%M de %d/%m}" + (". SMS já marcado como enviado no aviso." if av.idap_enviado else ""), {
            "categoria": categoria, "nivel": 2, "regioes": av.regioes or [], "municipios": ms, "inicio": inicio, "inicio_agora": av.vigencia_inicio <= agora,
            "fim": min(av.vigencia_fim, inicio + dt.timedelta(hours=VIGENCIA_MAX_H)), "texto_sms": av.sms_texto,
        })
    return out


# ---------------------------------------------------------------- histórico das planilhas
def importar(itens: list[dict], dry_run: bool = True) -> dict:
    """Alertas antigos (planilhas da equipe e grupo do Telegram): {chave, origem, id_idap, orgao, em, categoria, nivel, severidade, sms, tv, dca, outros, municipios, area,
    descricao, texto_sms, texto_tv, observacao, simulado}. `orgao` vazio = CEMADEN-RJ. Repetir não duplica."""
    ja = set(AlertaPopulacao.objects.exclude(chave_externa=None).values_list("chave_externa", flat=True))
    novos, repetidos, invalidos = [], 0, 0
    for i in itens:
        chave = str(i.get("chave") or "")[:60]
        if not chave or not i.get("em") or i.get("origem") not in ("idap", "dca", "telegram"):
            invalidos += 1
            continue
        if chave in ja:
            repetidos += 1
            continue
        ja.add(chave)
        em = dt.datetime.fromisoformat(i["em"])
        ms = [canonico_ou_original(m) for m in i.get("municipios") or []]
        novos.append(AlertaPopulacao(
            estado=E.ENVIADO, origem=i["origem"], chave_externa=chave, id_idap=str(i.get("id_idap") or "")[:20], orgao=str(i.get("orgao") or "")[:120],
            enviado_em=timezone.make_aware(em) if timezone.is_naive(em) else em, categoria=str(i.get("categoria") or "")[:60], nivel=i.get("nivel"), severidade=str(i.get("severidade") or "")[:20],
            sms=bool(i.get("sms")), tv=bool(i.get("tv")), dca=bool(i.get("dca")), outros_canais=str(i.get("outros") or "")[:80], municipios=ms, municipios_busca=f"|{'|'.join(ms)}|" if ms else "",
            area=str(i.get("area") or "")[:300], descricao=str(i.get("descricao") or ""), texto_sms=str(i.get("texto_sms") or "")[:300], texto_tv=str(i.get("texto_tv") or "")[:120],
            observacao=str(i.get("observacao") or "")[:300], simulado=bool(i.get("simulado")),
        ))
    if not dry_run:
        AlertaPopulacao.objects.bulk_create(novos, batch_size=500)
    return {"novos": len(novos), "ja_no_painel": repetidos, "invalidos": invalidos}
