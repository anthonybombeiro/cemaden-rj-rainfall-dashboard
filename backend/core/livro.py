"""Livro de ocorrências (L.O.): linhas que o painel preenche sozinho no turno (07 h → 07 h), com as frases usadas nos e-mails reais da equipe
(docs/livro-ocorrencias-base-conhecimento.md, §3).

Cada linha: `chave` (estável, para guardar as correções do técnico), `texto` sem a hora e sem o ponto final, `hora` "HH:MM" (vazia = conferir),
`mostra_hora` (a hora entra no texto ou só ordena), `bloco` ("dia" 07h-19h | "noite" 19h-07h) e `nota` (aviso só para a tela).
O texto do e-mail é montado no front (`textoLivro` em lib/producaoMet.ts)."""

from __future__ import annotations

import datetime as dt
import re

from django.db.models import Q
from django.utils import timezone

from core import informativos as inf
from core import plantao
from core.contatos import autonomos
from core.niveis_monitoramento import municipios_redec
from core.models import AlertaPopulacao, AvisoMeteorologico, BoletimExtraordinario, InformativoEnvio, InformativoMeteorologico, InformativoRegiao, ItemPlantao, PendenciaTecnica, PerfilUsuario

BLOCOS = ("dia", "noite")
INICIO_NOITE = dt.time(19, 0)
FOLGA_IDAP = dt.timedelta(minutes=1)  # canais registrados juntos viram uma linha
FOLGA_SMS = dt.timedelta(minutes=10)  # SMS marcado região por região vira uma linha

# item do checklist -> (frase, a hora entra no texto); nos itens numerados, {n} = " n°615/2026" e {ig} = " postado no
# Instagram às 17h42 e" (vazios enquanto o técnico não digita)
FRASES_CHECKLIST = {
    "panorama": ("E-mail com o panorama do risco meteorológico, hidrológico e geológico e do SRAAS enviado", True),
    "previsao_enviar": ("Previsão para o dia seguinte enviada", True),
    "tendencia": ("Tendência meteorológica{n}{ig} enviada", True),
    "briefing_noite": ("Briefing das condições meteorológicas{n}{ig} enviado", True),
    "maxmin_obs": ("Coletados os dados de temperatura (Tmax/Tmin)", False),
    "acumulados_enviar": ("Tabela dos 10 maiores acumulados em 24 h enviada", True),
    "resumo_plantao": ("Resumo das condições observadas enviado", True),
    "briefing_dia": ("Briefing das condições meteorológicas{n}{ig} enviado", True),
}

# itens que todo turno tem no e-mail: se não foram marcados, o painel avisa antes do envio
OBRIGATORIOS = {
    "previsao_enviar": "Previsão para o dia seguinte não marcada no Plantão.",
    "maxmin_obs": "Temperaturas observadas (Tmax/Tmin) não marcadas no Plantão.",
    "resumo_plantao": "Resumo das condições observadas não marcado no Plantão.",
}


def hora_valida(valor) -> str:
    txt = str(valor or "")
    return txt if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", txt) else ""


CANAIS_ENVIO = ("Idap (SMS)", "Idap (SMS+TV)", "Cell Broadcast")  # iguais aos de lib/producaoMet.ts


def municipios_autonomos(campo: str = "autonomo_dca") -> list[str]:
    """Municípios que enviam pela própria conta: `autonomo_dca` no Cell Broadcast, `autonomo_sms` na Idap (listas separadas desde 29/12/2026).
    Editável em Produção → Contatos."""
    return sorted(autonomos(campo))


def nomes_dos_tecnicos() -> list[str]:
    """Nomes dos usuários ativos do tipo Técnico em Meteorologia, para escolher na lista em vez de digitar."""
    perfis = PerfilUsuario.objects.filter(tipo=PerfilUsuario.Tipo.TECNICO, usuario__is_active=True).select_related("usuario")
    return sorted({n for p in perfis if (n := p.usuario.get_full_name().strip())})


def limpar_envio(dados) -> dict | None:
    """Envio avulso (sem informativo nem aviso) de uma linha livre: {canal, assunto, regioes, municipios}. None se não for válido."""
    if not isinstance(dados, dict) or dados.get("canal") not in CANAIS_ENVIO:
        return None
    lista = lambda chave, validos: [x for x in dados.get(chave) or [] if x in validos] if isinstance(dados.get(chave), list) else []  # noqa: E731
    return {
        "canal": dados["canal"], "assunto": str(dados.get("assunto") or "").strip()[:120],
        "regioes": lista("regioes", inf.ORDEM_TEXTO), "municipios": lista("municipios", list(municipios_redec())),
    }


def limpar_ajustes(dados) -> dict:
    """Só o que a tela usa: {chave: {hora?, texto?, oculta?}}. Chave ausente = vale o que o painel preencheu."""
    out = {}
    for chave, a in list(dados.items())[:200] if isinstance(dados, dict) else []:
        if not isinstance(a, dict):
            continue
        limpo = {}
        if hora_valida(a.get("hora")):
            limpo["hora"] = a["hora"]
        if str(a.get("texto") or "").strip():
            limpo["texto"] = str(a["texto"]).strip()[:1000]
        if a.get("oculta"):
            limpo["oculta"] = True
        if limpo:
            out[str(chave)[:80]] = limpo
    return out


def _linha(chave: str, texto: str, em: dt.datetime, mostra_hora: bool = True, nota: str = "") -> dict:
    local = timezone.localtime(em)
    bloco = "dia" if plantao.INICIO_TURNO <= local.time() < INICIO_NOITE else "noite"
    return {"chave": chave, "texto": texto, "hora": f"{local:%H:%M}", "mostra_hora": mostra_hora, "bloco": bloco, "nota": nota}


def _agrupar(itens: list, quando, folga: dt.timedelta) -> list[list]:
    """Junta itens seguidos (já em ordem de hora) separados por no máximo `folga`."""
    grupos: list[list] = []
    for x in itens:
        if grupos and quando(x) - quando(grupos[-1][-1]) <= folga:
            grupos[-1].append(x)
        else:
            grupos.append([x])
    return grupos


def _frase_informativo(i: InformativoMeteorologico) -> str:
    base = f"Informativo meteorológico n°{i.numero}/{i.ano}"
    chuva = {r.regiao: r.chuva_prevista or r.chuva_atual for r in i.regioes.all() if r.chuva_prevista or r.chuva_atual}
    if not chuva:
        return f"{base} enviado"
    maior = inf.rotulo_intensidade(max(chuva.values(), key=inf.gravidade))
    # Intensidades diferentes entre as regiões: diz que é a máxima, para não atribuir a todas a chuva da pior.
    fenomeno = f"chuva {maior}" if len(set(chuva.values())) == 1 else f"chuva (intensidade máxima: {maior})"
    return f"{base} sobre {fenomeno} {inf.onde(chuva)}, enviado"


def _canais(canais: list[str]) -> str:
    """Vocabulário único: "Idap (SMS)", "Idap (SMS+TV)" e "Cell Broadcast" (DCA)."""
    cs = list(dict.fromkeys("TV" if c.lower().startswith("tv") else c for c in canais))
    idap = sorted((c for c in cs if c.upper() != "DCA"), key=lambda c: {"SMS": 0, "TV": 1}.get(c, 2))
    partes = ([f"Idap ({'+'.join(idap)})"] if idap else []) + (["Cell Broadcast"] if len(idap) < len(cs) else [])
    return " e ".join(partes)


def _municipios(nomes: list[str]) -> str:
    if not nomes:
        return ""
    return f" para {'o município' if len(nomes) == 1 else 'os municípios'} {inf.lista_pt(nomes)}"


def _linhas_idap(inicio: dt.datetime, fim: dt.datetime) -> list[dict]:
    return [_linha(e["chave"], e["texto"], e["em"], nota=e["nota"]) for e in envios_idap(inicio, fim)]


def envios_idap(inicio: dt.datetime, fim: dt.datetime) -> list[dict]:
    """[{chave, texto, em, nota}]: SMS, TV e Cell Broadcast registrados nos alertas, nos informativos e nos avisos. Também usado pelo boletim extraordinário.
    O aviso que virou alerta no painel sai uma vez só, pela linha do alerta."""
    from core import alertas_idap  # import tardio: alertas_idap usa os contatos e os modelos

    def _envio(chave: str, texto: str, em: dt.datetime, nota: str = "") -> dict:
        return {"chave": chave, "texto": texto, "em": em, "nota": nota}

    alertas = list(AlertaPopulacao.objects.filter(origem="painel", estado__in=alertas_idap.ENVIADOS, enviado_em__gte=inicio, enviado_em__lt=fim).order_by("enviado_em", "id"))
    out = [_envio(f"alerta:{a.id}", alertas_idap.frase_livro(a), a.enviado_em) for a in alertas]
    dos_alertas = {str(a.referencia.get("id")) for a in alertas if a.referencia.get("tipo") == "aviso"}
    por_alvo: dict[tuple, list[InformativoEnvio]] = {}
    for e in InformativoEnvio.objects.filter(tipo="idap", enviado_em__gte=inicio, enviado_em__lt=fim).select_related("informativo").order_by("enviado_em", "id"):
        por_alvo.setdefault((e.informativo_id, tuple(sorted(e.regioes))), []).append(e)
    cobertas: dict[int, set] = {}  # regiões com SMS já registrado na validação da Idap: a marca "SMS enviado" delas não repete a linha
    for (inf_id, regioes), envios in por_alvo.items():
        if any(e.canal.upper() == "SMS" for e in envios):
            cobertas.setdefault(inf_id, set()).update(regioes or inf.REGIOES)
        para = f" para {inf.objeto(regioes)}" if regioes else ""
        for g in _agrupar(envios, lambda e: e.enviado_em, FOLGA_IDAP):
            i = g[0].informativo
            nota = "" if all(e.validado_em for e in g) else "Envio ainda não validado no informativo."
            out.append(_envio(f"idap:{g[0].id}", f"{_canais([e.canal for e in g])} do informativo n°{i.numero}/{i.ano}{para}, enviado", g[0].enviado_em, nota=nota))

    por_inf: dict[int, list[InformativoRegiao]] = {}
    for r in InformativoRegiao.objects.filter(sms_enviado=True, sms_enviado_em__gte=inicio, sms_enviado_em__lt=fim).select_related("informativo").order_by("sms_enviado_em", "id"):
        if r.regiao not in cobertas.get(r.informativo_id, ()):
            por_inf.setdefault(r.informativo_id, []).append(r)
    for regs in por_inf.values():
        for g in _agrupar(regs, lambda r: r.sms_enviado_em, FOLGA_SMS):
            i = g[0].informativo
            out.append(_envio(f"sms:{g[0].id}", f"Idap (SMS) do informativo n°{i.numero}/{i.ano} para {inf.objeto(r.regiao for r in g)}, enviado", g[0].sms_enviado_em))

    # Pela hora do envio na Idap, não pela da emissão: o SMS pode sair no turno seguinte ao do aviso.
    for a in AvisoMeteorologico.objects.filter(idap_enviado=True, idap_enviado_em__gte=inicio, idap_enviado_em__lt=fim):
        if str(a.id) in dos_alertas:
            continue
        out.append(_envio(f"aviso-idap:{a.id}", f"Idap (SMS+TV) do aviso n°{a.numero}/{a.ano}{_municipios(a.idap_municipios)}, enviado", a.idap_enviado_em))
    return out


def _ano_do_numero(m: ItemPlantao) -> int:
    """Ano do dia em que o item sai: o briefing da manhã de 1º de janeiro pertence ao turno de 31/12, mas já é do ano novo."""
    return (m.data + dt.timedelta(days=1) if m.codigo == "briefing_dia" else m.data).year


def pendencias_do_turno(data: dt.date) -> list[dict]:
    """O que conferir antes de enviar: itens obrigatórios sem marca e número de briefing/tendência vazio ou já usado no ano. Só avisa, não impede."""
    marcas = {m.codigo: m for m in ItemPlantao.objects.filter(data=data)}
    out = [{"chave": f"item:{c}", "tipo": "falta", "texto": t} for c, t in OBRIGATORIOS.items() if c not in marcas]
    nomes = {i["codigo"]: i["titulo"] for i in plantao.ITENS}
    for codigo in sorted(plantao.NUMERADOS & marcas.keys(), key=plantao.ITENS_ORDEM.get):
        m = marcas[codigo]
        texto = ""
        if not m.numero:
            texto = f"{nomes[codigo]}: sem número."
        else:
            serie = [codigo] if codigo == "tendencia" else ["briefing_noite", "briefing_dia"]  # os dois briefings do dia seguem a mesma sequência
            iguais = ItemPlantao.objects.filter(codigo__in=serie, numero=m.numero).exclude(pk=m.pk).order_by("-data")
            outro = next((x for x in iguais if _ano_do_numero(x) == _ano_do_numero(m)), None)
            if outro:
                texto = f"{nomes[codigo]}: o n°{m.numero} já foi usado no plantão de {outro.data:%d/%m} ({nomes[outro.codigo]})."
        if texto:
            out.append({"chave": f"item:{codigo}", "tipo": "numero", "texto": texto})
    return out


def _linhas_checklist(data: dt.date, inicio: dt.datetime, fim: dt.datetime) -> list[dict]:
    prazos = {i["codigo"]: i["prazo"] for i in plantao.itens_do_turno(data)}
    out = []
    for m in ItemPlantao.objects.filter(data=data, codigo__in=FRASES_CHECKLIST):
        frase, mostra = FRASES_CHECKLIST[m.codigo]
        chave = f"item:{m.codigo}"
        prazo = prazos.get(m.codigo) or inicio
        frase = frase.replace("{n}", f" n°{m.numero}/{_ano_do_numero(m)}" if m.numero else "")
        postado = "postada" if frase.endswith("enviada") else "postado"
        frase = frase.replace("{ig}", f" {postado} no Instagram às {m.instagram_hora.replace(':', 'h')} e" if m.instagram_hora else "")
        sem_numero = "Sem número: digite no item do Plantão." if m.codigo in plantao.NUMERADOS and not m.numero else ""
        if inicio <= m.feito_em < fim:
            out.append(_linha(chave, frase, m.feito_em, mostra, sem_numero))
        else:  # marcado fora do turno: a hora do clique não é a do envio; o técnico informa
            linha = _linha(chave, frase, prazo, mostra, " ".join(x for x in ("Marcado fora do turno: confira a hora." if mostra else "", sem_numero) if x))
            out.append({**linha, "hora": ""})
    return out


def linhas_do_turno(data: dt.date) -> list[dict]:
    """Linhas automáticas do turno que começou em `data`, em ordem de hora (as sem hora no fim de cada bloco)."""
    inicio, fim = plantao.janela_do_turno(data)
    linhas = [
        _linha(f"informativo:{i.id}", _frase_informativo(i), i.enviado_em)
        for i in InformativoMeteorologico.objects.filter(estado="enviado", enviado_em__gte=inicio, enviado_em__lt=fim).prefetch_related("regioes")
    ]
    linhas += [
        _linha(f"aviso:{a.id}", f"Aviso meteorológico n°{a.numero}/{a.ano} para {inf.objeto(a.regioes) if a.regioes else 'todo o estado'}, enviado", a.emitido_em)
        for a in AvisoMeteorologico.objects.filter(estado="emitido", emitido_em__gte=inicio, emitido_em__lt=fim)
    ]
    linhas += [
        _linha(f"boletim:{b.id}", f"Boletim extraordinário n°{b.numero}/{b.ano} enviado", b.enviado_em)
        for b in BoletimExtraordinario.objects.filter(enviado_em__gte=inicio, enviado_em__lt=fim, texto_original="")
    ]
    linhas += _linhas_idap(inicio, fim) + _linhas_checklist(data, inicio, fim)

    def ordem(x: dict) -> tuple:
        h, m = (int(p) for p in x["hora"].split(":")) if x["hora"] else (0, 0)
        return BLOCOS.index(x["bloco"]), not x["hora"], (h * 60 + m - plantao.INICIO_TURNO.hour * 60) % 1440, x["chave"]

    return sorted(linhas, key=ordem)


def pendencia_dict(p: PendenciaTecnica, fim: dt.datetime | None = None) -> dict:
    """`fim` = fim do turno mostrado: resolvida depois dele, ainda estava em aberto naquele turno."""
    resolvida = p.resolvida_em if p.resolvida_em and (fim is None or p.resolvida_em < fim) else None
    return {
        "id": p.id, "categoria_rotulo": p.get_categoria_display(), "descricao": p.descricao, "desde": p.desde.isoformat(), "criada_por": p.criada_por,
        "resolvida": {"em": timezone.localtime(resolvida).isoformat(), "por": p.resolvida_por, "solucao": p.solucao} if resolvida else None,
    }


def pendencias_tecnicas(data: dt.date) -> list[dict]:
    """Pendências que valem no turno: registradas até ele e ainda abertas, ou resolvidas durante ele (o livro informa a solução uma vez)."""
    inicio, fim = plantao.janela_do_turno(data)
    qs = PendenciaTecnica.objects.filter(Q(resolvida_em__isnull=True) | Q(resolvida_em__gte=inicio), turno__lte=data).order_by("desde", "id")
    return [pendencia_dict(p, fim) for p in qs]
