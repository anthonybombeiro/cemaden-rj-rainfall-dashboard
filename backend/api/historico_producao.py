"""`GET /api/producao/historico/?tipo=&mes=AAAA-MM&busca=`: a mesma lista para todas as abas de Produção → Meteorologia e para o Telegram.

Sem busca, devolve o mês pedido (padrão: o atual). Com busca (número ou palavras), procura nos últimos 12 meses, ou em tudo nos briefings, nas
tendências, nas condições observadas e nos alertas à população, que têm os antigos, sem diferenciar acento nem maiúsculas; `ano` (opcional)
limita a busca a um ano. A comparação é feita aqui, e não no banco, porque parte do texto está em JSON e o MySQL o compara letra a letra. Só leitura."""

from __future__ import annotations

import datetime as dt
import re
import unicodedata

from django.db.models import Min
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local
from core import alertas_idap, briefing, difusao, plantao
from core.models import (
    AlertaPopulacao, AvisoMeteorologico, BoletimExtraordinario, Briefing, DifusaoTelegram, ItemPlantao, OcorrenciaPlantao, PanoramaMeteorologico, ResumoObservado, Tendencia,
)

MAXIMO = 100
TRECHO = 180


def _simples(texto: str) -> str:
    return unicodedata.normalize("NFKD", texto.lower()).encode("ascii", "ignore").decode()


def _textos(valor) -> list[str]:
    """Todos os textos de um JSON; nos mapas de risco, também o município (a chave)."""
    if isinstance(valor, dict):
        return [t for k, v in valor.items() for t in ([str(k)] if isinstance(v, str) and v in briefing.ORDEM_NIVEL else []) + _textos(v)]
    if isinstance(valor, list):
        return [t for v in valor for t in _textos(v)]
    return [valor] if isinstance(valor, str) else []


def _meia_noite(d: dt.date) -> dt.datetime:
    return timezone.make_aware(dt.datetime.combine(d, dt.time()))


def _item(chave: str, dia: dt.date, titulo: str, situacao: str, cor: str, por: str, em, trecho: str, ref: dict, textos=()) -> dict:
    """`cor`: ok, pendente ou neutro. `dia`: data mostrada na lista. `ref`: o que a tela precisa para abrir. `_busca` não sai na resposta."""
    trecho = " ".join((trecho or "").replace("*", "").split())
    return {
        "chave": chave, "dia": dia.isoformat(), "titulo": titulo, "situacao": situacao, "cor": cor, "por": por, "em": _local(em),
        "trecho": trecho[:TRECHO].rstrip() + "…" if len(trecho) > TRECHO else trecho, "ref": ref,
        "_busca": " ".join([titulo, dia.strftime("%d/%m/%Y"), por, trecho, *textos]),
    }


def _numero(n, ano) -> str:
    return f"nº {n}/{ano}" if n else "sem número"


def _produto(p) -> tuple[str, str]:
    if p.texto_original:
        return "Importado do Telegram", "neutro"
    return ("Enviado", "ok") if p.enviado_em else ("Não marcado como enviado", "pendente")


SO_NO_CHECKLIST = "Feito fora do painel: só há o número e a hora do checklist."


def _trecho_original(texto: str) -> str:
    """O começo do que interessa no texto importado: no briefing, o cenário futuro; na tendência, o que vem depois do título."""
    limpo = re.sub(r"[*_]", "", texto)
    for padrao in (r"CEN[ÁA]RIO FUTURO\s+(?:PANORAMA METEOROL[ÓO]GICO\s+)?", r"CEN[ÁA]RIO ATUAL\s+", r"PR[ÓO]XIMOS DIAS[^\n]*\n+"):
        if m := re.search(padrao, limpo, re.I):
            return limpo[m.end():]
    return limpo


def _briefings(ini: dt.date, fim: dt.date) -> list[dict]:
    nomes = {"dia": "Manhã (06h)", "noite": "Noite (18h)"}
    out, tem = [], set()
    for b in Briefing.objects.filter(data__gte=ini, data__lt=fim):
        tem.add((b.data, b.periodo))
        situacao, cor = _produto(b)
        validadas = ", ".join(sorted({p["por"] for p in b.partes.values() if p.get("por")}))
        trecho = _trecho_original(b.texto_original) if b.texto_original else (b.panorama or {}).get("conteudo", {}).get("futuro_texto") or (f"Validado por {validadas}" if validadas else "")
        out.append(_item(
            f"{b.data}-{b.periodo}", briefing.dia_do_briefing(b.data, b.periodo), f"Briefing {_numero(b.numero, b.ano)} · {nomes[b.periodo]}", situacao, cor,
            b.enviado_por or b.atualizado_por, b.enviado_em or b.atualizado_em, trecho, {"data": b.data.isoformat(), "periodo": b.periodo}, [b.texto_original, *_textos([b.partes, b.panorama])],
        ))
    for m in ItemPlantao.objects.filter(data__gte=ini, data__lt=fim, codigo__in=briefing.CODIGO.values()):
        periodo = "dia" if m.codigo == briefing.CODIGO["dia"] else "noite"
        if (m.data, periodo) not in tem:
            out.append(_item(
                f"{m.data}-{periodo}", briefing.dia_do_briefing(m.data, periodo), f"Briefing {_numero(m.numero, briefing.ano_de(m.codigo, m.data))} · {nomes[periodo]}",
                "Só no checklist", "neutro", m.feito_por, m.feito_em, SO_NO_CHECKLIST, {"data": m.data.isoformat(), "periodo": periodo},
            ))
    return sorted(out, key=lambda x: (x["ref"]["data"], x["ref"]["periodo"] == "dia"), reverse=True)


def _tendencias(ini, fim) -> list[dict]:
    out, tem = [], set()
    for t in Tendencia.objects.filter(data__gte=ini, data__lt=fim):
        tem.add(t.data)
        situacao, cor = _produto(t)
        out.append(_item(
            str(t.data), t.data, f"Tendência {_numero(t.numero, t.ano)}", situacao, cor, t.enviado_por or t.atualizado_por, t.enviado_em or t.atualizado_em,
            _trecho_original(t.texto_original) if t.texto_original else t.resumo, {"data": t.data.isoformat()}, [t.texto_original, *_textos(t.dias)],
        ))
    for m in ItemPlantao.objects.filter(data__gte=ini, data__lt=fim, codigo="tendencia"):
        if m.data not in tem:
            out.append(_item(str(m.data), m.data, f"Tendência {_numero(m.numero, m.data.year)}", "Só no checklist", "neutro", m.feito_por, m.feito_em, SO_NO_CHECKLIST, {"data": m.data.isoformat()}))
    return sorted(out, key=lambda x: x["dia"], reverse=True)


def _boletins(ini, fim) -> list[dict]:
    out = []
    for b in BoletimExtraordinario.objects.filter(data__gte=ini, data__lt=fim):
        situacao, cor = _produto(b) if b.enviado_em else ("Rascunho", "pendente")
        c = b.conteudo or {}
        textos = [s["texto"] for s in c.get("secoes", []) if s["texto"]]
        municipios = [i["municipio"] for f in c.get("chuva", {}).get("faixas", []) for i in f["itens"]]
        cenario = (c.get("panorama") or {}).get("conteudo", {})
        trecho = _trecho_original(b.texto_original) if b.texto_original else cenario.get("futuro_texto") or cenario.get("atual_texto") or " ".join(textos)
        out.append(_item(
            str(b.pk), b.data, f"Boletim {_numero(b.numero, b.ano)} · {timezone.localtime(b.referencia):%Hh%M}", situacao, cor, b.enviado_por or b.atualizado_por,
            b.enviado_em or b.atualizado_em, trecho, {"id": b.pk, "data": b.data.isoformat()}, [b.texto_original, *textos, *municipios, *_textos(cenario)],
        ))
    return out


def _panoramas(ini, fim) -> list[dict]:
    out = []
    for p in PanoramaMeteorologico.objects.filter(inicio__gte=_meia_noite(ini), inicio__lt=_meia_noite(fim)):
        i, f = timezone.localtime(p.inicio), timezone.localtime(p.fim)
        out.append(_item(
            p.inicio.isoformat(), i.date(), f"Panorama das {i:%Hh%M} às {f:%Hh%M}".replace("h00", "h"), "Validado", "ok", p.validado_por, p.validado_em,
            p.conteudo.get("futuro_texto") or p.conteudo.get("atual_texto") or "", {"inicio": _local(p.inicio), "fim": _local(p.fim)}, _textos(p.conteudo),
        ))
    return out


def _resumos(ini, fim) -> list[dict]:
    um = dt.timedelta(days=1)  # o resumo sai na manhã seguinte ao começo do turno
    out, tem = [], set()
    for r in ResumoObservado.objects.filter(data__gte=ini - um, data__lt=fim - um):
        tem.add(r.data)
        out.append(_item(
            str(r.data), r.data + um, "Resumo das condições observadas", *(("Importado do Telegram", "neutro") if r.importado else ("Enviado", "ok") if r.enviado_em else ("Salvo, sem envio", "pendente")),
            r.enviado_por or r.atualizado_por, r.enviado_em or r.atualizado_em, r.texto, {"data": (r.data + um).isoformat()}, [r.texto_enviado],
        ))
    for m in ItemPlantao.objects.filter(data__gte=ini - um, data__lt=fim - um, codigo="resumo_plantao"):
        if m.data not in tem:
            out.append(_item(str(m.data), m.data + um, "Resumo das condições observadas", "Só no checklist", "neutro", m.feito_por, m.feito_em, "Feito fora do painel: só há a hora do checklist.", {"data": (m.data + um).isoformat()}))
    return sorted(out, key=lambda x: x["dia"], reverse=True)


def _enviados_estado():
    """Envios do CEMADEN-RJ, sem os simulados."""
    return AlertaPopulacao.objects.filter(estado__in=alertas_idap.ENVIADOS, orgao="", simulado=False, enviado_em__isnull=False)


def _dias_de_alerta(consulta, ini, fim) -> list[dict]:
    """Um item por dia com envio: quantos, de que tipo e para onde."""
    dias: dict[dt.date, list] = {}
    for em, cat, ms, sms, tv in consulta.filter(enviado_em__gte=_meia_noite(ini), enviado_em__lt=_meia_noite(fim)).values_list("enviado_em", "categoria", "municipios", "texto_sms", "texto_tv"):
        dias.setdefault(timezone.localtime(em).date(), []).append((cat or "Sem categoria", ms or [], sms, tv))
    out = []
    for dia, v in sorted(dias.items(), reverse=True):
        cats = [c for c, *_ in v]
        resumo = ", ".join(f"{c} ({cats.count(c)})" for c in dict.fromkeys(cats))
        municipios = list(dict.fromkeys(m for _, ms, *_ in v for m in ms))
        out.append(_item(
            str(dia), dia, f"{len(v)} {'envio' if len(v) == 1 else 'envios'}", "Enviado", "ok", "", None, f"{resumo}. {', '.join(municipios)}", {"data": dia.isoformat()},
            [*municipios, *(t for _, _, sms, tv in v for t in (sms, tv) if t)],
        ))
    return out


def _alertas(ini, fim) -> list[dict]:
    return _dias_de_alerta(_enviados_estado(), ini, fim)


def _alertas_dca(ini, fim) -> list[dict]:
    return _dias_de_alerta(_enviados_estado().filter(dca=True), ini, fim)


def _plantoes(ini, fim) -> list[dict]:
    dias: dict[dt.date, list[ItemPlantao]] = {}
    for m in ItemPlantao.objects.filter(data__gte=ini, data__lt=fim).order_by("feito_em"):
        dias.setdefault(m.data, []).append(m)
    out = []
    for dia, marcas in dias.items():
        itens = [i for i in plantao.itens_do_turno(dia) if not i["condicional"]]
        feitos = {m.codigo for m in marcas}
        faltam = [i["titulo"] for i in itens if i["codigo"] not in feitos]
        aberto = dia == plantao.turno_de()
        out.append(_item(
            str(dia), dia, "Plantão 07h → 07h", f"{len(itens) - len(faltam)} de {len(itens)} feitos" + (" (em andamento)" if aberto else ""),
            "ok" if not faltam else "neutro" if aberto else "pendente", ", ".join(dict.fromkeys(m.feito_por for m in marcas if m.feito_por)), None,
            "" if aberto or not faltam else "Sem marca: " + "; ".join(faltam), {"data": dia.isoformat()},
        ))
    return sorted(out, key=lambda x: x["dia"], reverse=True)


def _livros(ini, fim) -> list[dict]:
    return [
        _item(
            str(o.data), o.data, "Livro de ocorrências", "Enviado por e-mail" if o.enviado_em else "Salvo, sem envio pelo painel", "ok" if o.enviado_em else "neutro",
            " e ".join(dict.fromkeys(n for n in (o.operador, o.operador_noite) if n)) or o.atualizado_por, o.enviado_em or o.atualizado_em,
            o.texto_enviado or o.texto, {"data": o.data.isoformat()}, [o.texto],
        )
        for o in OcorrenciaPlantao.objects.filter(data__gte=ini, data__lt=fim)
    ]


def _acumulados(ini, fim) -> list[dict]:
    """A tabela não é guardada: o painel a recalcula com as leituras. O histórico são os dias em que a equipe marcou a tabela no checklist."""
    por_dia: dict[dt.date, ItemPlantao] = {}
    um = dt.timedelta(days=1)  # a tabela sai às 06 h do dia seguinte ao começo do turno
    for m in ItemPlantao.objects.filter(data__gte=ini - um, data__lt=fim - um, codigo__in=["acumulados_criar", "acumulados_enviar"]):
        if m.data not in por_dia or m.codigo == "acumulados_enviar":
            por_dia[m.data] = m
    return [
        _item(
            str(d + um), d + um, "Acumulados em 24 h, até as 06h", *(("Enviado", "ok") if m.codigo == "acumulados_enviar" else ("Tabela criada", "neutro")),
            m.feito_por, m.feito_em, "", {"data": (d + um).isoformat()},
        )
        for d, m in sorted(por_dia.items(), reverse=True)
    ]


def _avisos(ini, fim) -> list[dict]:
    cores = {"emitido": "ok", "rascunho": "pendente", "cancelado": "neutro"}
    out = []
    for a in AvisoMeteorologico.objects.filter(vigencia_inicio__gte=_meia_noite(ini), vigencia_inicio__lt=_meia_noite(fim)).order_by("-vigencia_inicio", "-id"):
        i, f = timezone.localtime(a.vigencia_inicio), timezone.localtime(a.vigencia_fim)
        out.append(_item(
            str(a.pk), i.date(), f"Aviso nº {a.numero}/{a.ano}", a.get_estado_display(), cores[a.estado], a.emitido_por or a.criado_por, a.emitido_em or a.criado_em,
            f"{i:%d/%m %Hh%M} a {f:%d/%m %Hh%M}. {a.texto}", {"id": a.pk}, [a.texto, a.sms_texto, a.motivo_cancelamento, *_textos(a.regioes)],
        ))
    return out


def _envios(ini, fim) -> list[dict]:
    cores = {"divulgado": "ok", "revisao": "pendente", "aprovado": "pendente", "descartado": "neutro"}
    out = []
    for d in DifusaoTelegram.objects.filter(criado_em__gte=_meia_noite(ini), criado_em__lt=_meia_noite(fim)):
        grupos = [e.get("nome", "") for e in d.entregas if e.get("ok")]
        tipo = difusao.TIPOS.get(d.tipo)
        out.append(_item(
            str(d.pk), timezone.localdate(d.criado_em), d.titulo, "Enviado" if d.estado == "divulgado" else d.get_estado_display(), cores[d.estado], d.criado_por, d.criado_em,
            f"{tipo.rotulo if tipo else d.tipo} · {'chegou a ' + ', '.join(dict.fromkeys(grupos)) if grupos else 'não chegou a nenhum grupo'}",
            {"id": d.pk} if d.imagens else {}, [d.legenda],
        ))
    return out


TIPOS = {
    "plantao": _plantoes, "panorama": _panoramas, "briefing": _briefings, "tendencia": _tendencias, "boletim": _boletins, "acumulados": _acumulados, "aviso": _avisos, "livro": _livros,
    "telegram": _envios, "resumo": _resumos,
    "alertas": _alertas, "alertas_dca": _alertas_dca,
}


# têm registros de anos anteriores: a busca vai até o começo
ANTIGOS = {"briefing": Briefing, "tendencia": Tendencia, "boletim": BoletimExtraordinario, "resumo": ResumoObservado}


def _mes_seguinte(d: dt.date) -> dt.date:
    return (d.replace(day=1) + dt.timedelta(days=32)).replace(day=1)


class HistoricoProducaoView(APIView):
    def get(self, request):
        tipo = request.query_params.get("tipo") or ""
        buscar = TIPOS.get(tipo)
        if not buscar:
            return Response({"detail": "Tipo inválido."}, status=400)
        atual = timezone.localdate().replace(day=1)
        try:
            mes = dt.date.fromisoformat(f"{request.query_params['mes']}-01") if request.query_params.get("mes") else atual
        except ValueError:
            return Response({"detail": "mes deve ser AAAA-MM"}, status=400)
        palavras = _simples(request.query_params.get("busca") or "").split()[:8]
        # até o fim do mês que vem: o turno do último dia do mês sai no dia 1º, e há aviso com início marcado para depois
        primeiro = ANTIGOS[tipo].objects.aggregate(d=Min("data"))["d"] if tipo in ANTIGOS else None
        if tipo in ("alertas", "alertas_dca"):
            em = _enviados_estado().filter(**({"dca": True} if tipo == "alertas_dca" else {})).aggregate(d=Min("enviado_em"))["d"]
            primeiro = em and timezone.localtime(em).date()
        ini, fim = (min(primeiro or atual, atual.replace(year=atual.year - 1)), _mes_seguinte(_mes_seguinte(atual))) if palavras else (mes, _mes_seguinte(mes))
        itens = buscar(ini, fim)
        if palavras and (ano := request.query_params.get("ano") or "").isdigit():
            itens = [i for i in itens if i["dia"][:4] == ano]
        if palavras:
            itens = [i for i in itens if all(p in _simples(i["_busca"]) for p in palavras)]
        return Response({
            "mes": mes.strftime("%Y-%m"), "primeiro": primeiro and primeiro.strftime("%Y-%m"), "total": len(itens), "itens": [{k: v for k, v in i.items() if k != "_busca"} for i in itens[:MAXIMO]],
        })
