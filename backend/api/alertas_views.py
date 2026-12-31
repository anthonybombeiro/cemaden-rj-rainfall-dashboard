"""Alertas à população pela Idap: preparo, aprovação, registro do envio, consulta e mensagens prontas. Regras em `core/alertas_idap.py`."""

from __future__ import annotations

import datetime as dt
import re
from collections import Counter

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from rest_framework.views import APIView

from api.meteorologia_views import _local, _usuario
from api.permissoes import pode
from core import alertas_idap as ai
from core import informativos as inf
from core.contatos import autonomos
from core.livro import hora_valida
from core.models import AlertaModelo, AlertaPopulacao
from core.niveis_monitoramento import NIVEIS, municipios_redec

E, Origem = AlertaPopulacao.Estado, AlertaPopulacao.Origem
POR_PAGINA = 50
MAX_PLANILHA = 5000
SO_REGISTRO = {"comdec_em", "redec_em", "aviso_motivo"}  # aviso ao município: anotado depois da aprovação sem voltar a rascunho
TEXTOS = {"area": 300, "area_segura": 300, "descricao": 3000, "recomendacoes": 3000, "texto_sms": 300, "texto_tv": 120, "observacao": 300}
OPCOES = {"categoria": ai.CATEGORIAS, "severidade": ai.SEVERIDADES, "urgencia": ai.URGENCIAS, "confianca": ai.CONFIANCAS, "acao": ai.ACOES}


def _erro(texto: str, status: int = 400) -> Response:
    return Response({"detail": texto}, status=status)


def _data_hora(valor, rotulo: str) -> dt.datetime | None:
    if not valor:
        return None
    try:
        d = parse_datetime(str(valor).replace(" ", "T"))
    except ValueError:
        d = None
    if d is None:
        raise ValueError(f"{rotulo}: data ou hora inválida.")
    return timezone.make_aware(d) if timezone.is_naive(d) else d


def _resumo(a: AlertaPopulacao) -> dict:
    return {
        "id": a.id, "estado": a.estado, "estado_rotulo": a.get_estado_display(), "origem": a.origem, "origem_rotulo": a.get_origem_display(), "orgao": a.orgao or "CEMADEN-RJ",
        "categoria": a.categoria, "nivel": a.nivel, "severidade": a.severidade, "canais": ai.canais(a), "municipios": a.municipios, "para_quem": ai.para_quem(a) if a.municipios else "", "area": a.area,
        "inicio": _local(a.inicio), "fim": _local(a.fim), "enviado_em": _local(a.enviado_em), "enviado_por": a.enviado_por, "id_idap": a.id_idap, "texto_sms": a.texto_sms, "texto_tv": a.texto_tv,
        "simulado": a.simulado, "criado_por": a.criado_por, "atualizado_em": _local(a.atualizado_em), "tipo_dca": ai.TIPO_DCA.get(a.nivel or 0, "") if a.dca else "",
    }


def _corpo(a: AlertaPopulacao, request) -> dict:
    agora = timezone.now()
    editavel = a.estado in ai.EDITAVEIS and a.origem == Origem.PAINEL
    corpo = {
        **_resumo(a), "versao": a.versao, "editavel": editavel, "pode_aprovar": pode(request, "alertas_aprovar"),
        "urgencia": a.urgencia, "confianca": a.confianca, "acao": a.acao, "inicio_agora": a.inicio_agora, "regioes": a.regioes, "area_segura": a.area_segura, "descricao": a.descricao,
        "recomendacoes": a.recomendacoes, "sms": a.sms, "tv": a.tv, "dca": a.dca, "criterios": a.criterios, "referencia": a.referencia, "observacao": a.observacao,
        "anterior": a.anterior_id, "aprovado_por": a.aprovado_por, "aprovado_em": _local(a.aprovado_em), "aprovado_via": a.aprovado_via,
        "encerrado_em": _local(a.encerrado_em), "encerrado_por": a.encerrado_por, "historico": a.historico,
    }
    if a.origem == Origem.PAINEL:
        corpo.update({
            "erros": ai.erros(a, agora) if editavel else [], "avisos": ai.avisos(a, agora), "gera_dca": ai.vai_gerar_dca(a), "sugestao": ai.sugestao(a, agora) if editavel else None,
            "pontos": ai.pontos_de_apoio(a), "texto_aprovacao": ai.texto_aprovacao(a), "texto_enviado": ai.texto_enviado(a), "copia": ai.copia_para_idap(a), "frase_livro": ai.frase_livro(a),
        })
    return corpo


def _anotar(a: AlertaPopulacao, acao: str, request, nota: str = "") -> None:
    a.historico = [*a.historico, {"acao": acao, "por": _usuario(request), "em": _local(timezone.now()), "nota": nota[:300]}][-100:]


def aplicar(a: AlertaPopulacao, dados: dict) -> list[str]:
    """Grava no objeto só os campos que vieram. Devolve os nomes dos que mudaram. `ValueError` se algum valor não existe na Idap."""
    antes = {c: getattr(a, c) for c in (*TEXTOS, *OPCOES, "nivel", "inicio", "inicio_agora", "fim", "regioes", "municipios", "sms", "tv", "dca", "simulado", "criterios", "referencia")}
    for campo, maximo in TEXTOS.items():
        if campo in dados:
            texto = str(dados[campo] or "")
            if campo not in ("descricao", "recomendacoes"):
                texto = " ".join(texto.split())
            if len(texto) > maximo:
                raise ValueError(f"Texto longo demais (máximo de {maximo} caracteres).")
            setattr(a, campo, texto)
    for campo, opcoes in OPCOES.items():
        if campo in dados:
            valor = str(dados[campo] or "")
            if valor and valor not in opcoes:
                raise ValueError(f"Opção desconhecida: {valor}.")
            setattr(a, campo, valor)
    if "nivel" in dados:
        if dados["nivel"] not in (None, *ai.POR_NIVEL):
            raise ValueError("O alerta à população vai do NM 2 ao NM 5.")
        a.nivel = dados["nivel"]
    for campo in ("sms", "tv", "dca", "simulado", "inicio_agora"):
        if campo in dados:
            setattr(a, campo, bool(dados[campo]))
    for campo, rotulo in (("inicio", "Início"), ("fim", "Fim")):
        if campo in dados:
            setattr(a, campo, _data_hora(dados[campo], rotulo))
    if a.inicio_agora:
        a.inicio = None
    if "municipios" in dados:
        validos = municipios_redec()
        a.municipios = sorted({m for m in dados["municipios"] or [] if m in validos}, key=inf._sem_acento)
    if "regioes" in dados:
        a.regioes = [r for r in inf.ORDEM_TEXTO if r in (dados["regioes"] or [])]
    if isinstance(dados.get("criterios"), dict):
        c = dados["criterios"]
        a.criterios = {
            "antecedencia": c.get("antecedencia") if c.get("antecedencia") in ai.ANTECEDENCIAS else "", "gatilho": str(c.get("gatilho") or "").strip()[:300], "populacao_exposta": bool(c.get("populacao_exposta")),
            "comdec_em": hora_valida(c.get("comdec_em")), "redec_em": hora_valida(c.get("redec_em")), "aviso_motivo": str(c.get("aviso_motivo") or "").strip()[:300],
        }
    ref = dict(a.referencia)
    if "modelo" in dados:
        ref["modelo"] = dados["modelo"] if isinstance(dados["modelo"], int) else None
    if "rio" in dados:
        ref["rio"] = str(dados["rio"] or "").strip()[:80]
    if "categoria" in dados and a.categoria != antes["categoria"] and "modelo" not in dados:
        ref.pop("modelo", None)
    a.referencia = ref
    return [c for c, v in antes.items() if getattr(a, c) != v]


class _Alerta(APIView):
    def alterar(self, request, pk: int, mudar, versao=None):
        with transaction.atomic():
            a = AlertaPopulacao.objects.select_for_update().filter(pk=pk).first()
            if not a:
                return _erro("Alerta não encontrado.", 404)
            if a.origem != Origem.PAINEL:
                return _erro("Este alerta veio das planilhas de controle ou do Telegram e fica como está.", 409)
            if versao is not None and versao != a.versao:
                return _erro("Outra pessoa alterou este alerta. Abra de novo para ver como ficou.", 409)
            try:
                resposta = mudar(a)
            except ValueError as e:
                return _erro(str(e))
            except PermissionError as e:
                return _erro(str(e), 403)
            if isinstance(resposta, Response):
                return resposta
            a.versao += 1
            a.atualizado_por = _usuario(request)
            a.save()
        return Response(_corpo(a, request))


class AlertasView(APIView):
    """`GET /api/alertas/?aberto=1`: os que ainda não saíram e os enviados que seguem em vigor. Sem `aberto`: consulta por período (`de`, `ate`), `municipio`, `canal`
    (sms|tv|dca), `categoria`, `nivel`, `orgao` (estado|todos|municipios), `q` (texto) e `pagina`, com os totais. `planilha=1`: as linhas todas, até 5.000.
    `POST`: novo rascunho; aceita os campos do alerta, `referencia` {tipo, id, titulo} e `enviado_em` para registrar um envio que já saiu."""

    def get(self, request):
        if request.query_params.get("aberto"):
            agora = timezone.now()
            q = AlertaPopulacao.objects.filter(origem=Origem.PAINEL).filter(
                Q(estado__in=[E.RASCUNHO, E.APROVACAO, E.DEVOLVIDO, E.APROVADO]) | Q(estado=E.ENVIADO, enviado_em__gte=agora - dt.timedelta(days=2))
            )
            ordem = [E.APROVACAO, E.APROVADO, E.DEVOLVIDO, E.RASCUNHO, E.ENVIADO]
            itens = sorted(q, key=lambda a: (ordem.index(a.estado), -(a.enviado_em or a.criado_em).timestamp()))
            return Response({"itens": [{**_resumo(a), "vencido": bool(a.fim and a.fim < agora)} for a in itens], "situacoes": self._situacoes(agora), "pode_aprovar": pode(request, "alertas_aprovar")})
        try:
            return Response(self._consulta(request.query_params))
        except ValueError as e:
            return _erro(str(e))

    def _situacoes(self, agora) -> list[dict]:
        out = ai.situacoes(agora)
        for s in out:
            s["campos"] = {k: _local(v) if isinstance(v, dt.datetime) else v for k, v in s["campos"].items()}
        return out

    def _consulta(self, p) -> dict:
        hoje = timezone.localdate()
        try:
            de = dt.date.fromisoformat(p["de"]) if p.get("de") else dt.date(hoje.year, 1, 1)
            ate = dt.date.fromisoformat(p["ate"]) if p.get("ate") else hoje
            pagina = max(1, int(p.get("pagina") or 1))
        except ValueError:
            raise ValueError("Período inválido.")
        if ate < de:
            raise ValueError("O fim do período precisa ser depois do começo.")
        meia_noite = lambda d: timezone.make_aware(dt.datetime.combine(d, dt.time()))  # noqa: E731
        q = AlertaPopulacao.objects.filter(estado__in=ai.ENVIADOS, enviado_em__gte=meia_noite(de), enviado_em__lt=meia_noite(ate + dt.timedelta(days=1)))
        orgao = p.get("orgao") or "estado"
        if orgao != "todos":
            q = q.filter(orgao="") if orgao == "estado" else q.exclude(orgao="")
        if p.get("municipio"):
            q = q.filter(municipios_busca__contains=f"|{p['municipio']}|")
        if p.get("canal") in ("sms", "tv", "dca"):
            q = q.filter(**{p["canal"]: True})
        if p.get("categoria"):
            q = q.filter(categoria=p["categoria"])
        if str(p.get("nivel") or "").isdigit():
            q = q.filter(nivel=int(p["nivel"]))
        if (p.get("q") or "").strip():
            termo = p["q"].strip()
            q = q.filter(Q(texto_sms__icontains=termo) | Q(texto_tv__icontains=termo) | Q(descricao__icontains=termo) | Q(area__icontains=termo) | Q(id_idap=termo))
        q = q.order_by("-enviado_em", "-id")
        # O que veio só do Telegram pode repetir um envio da planilha: aparece na lista, fora dos totais.
        contam = q.filter(simulado=False).exclude(origem=Origem.TELEGRAM)
        meses, categorias, municipios, canais, niveis = Counter(), Counter(), Counter(), Counter(), Counter()
        for em, cat, ms, sms, tv, dca, nivel, sev in contam.values_list("enviado_em", "categoria", "municipios", "sms", "tv", "dca", "nivel", "severidade"):
            meses[f"{timezone.localtime(em):%Y-%m}"] += 1
            categorias[cat or "Sem categoria"] += 1
            municipios.update(ms)
            canais.update(n for n, v in (("SMS", sms), ("TV", tv), ("Cell Broadcast", dca)) if v)
            niveis[f"{NIVEIS[nivel]['sigla']} - {NIVEIS[nivel]['nome']}" if nivel is not None else f"Severidade {sev.lower()}" if sev else "Sem nível"] += 1
        total = q.count()
        planilha = bool(p.get("planilha"))
        fatia = q[:MAX_PLANILHA] if planilha else q[(pagina - 1) * POR_PAGINA : pagina * POR_PAGINA]
        lista = lambda c, n=None: [{"nome": k, "total": v} for k, v in c.most_common(n)]  # noqa: E731
        return {
            "de": de.isoformat(), "ate": ate.isoformat(), "total": total, "contam": sum(meses.values()), "fora": total - sum(meses.values()), "pagina": pagina, "paginas": max(1, -(-total // POR_PAGINA)),
            "itens": [_resumo(a) for a in fatia], "cortado": planilha and total > MAX_PLANILHA,
            "totais": {"meses": [{"nome": k, "total": v} for k, v in sorted(meses.items())], "categorias": lista(categorias), "municipios": lista(municipios, 20), "canais": lista(canais), "niveis": lista(niveis)},
        }

    def post(self, request):
        dados = request.data if isinstance(request.data, dict) else {}
        ref = dados.get("referencia") if isinstance(dados.get("referencia"), dict) else {}
        a = AlertaPopulacao(criado_por=_usuario(request), atualizado_por=_usuario(request))
        a.referencia = {"tipo": str(ref.get("tipo") or "")[:20], "id": str(ref.get("id") or "")[:60], "titulo": str(ref.get("titulo") or "")[:200]} if ref else {}
        try:
            aplicar(a, dados)
            if dados.get("enviado_em"):
                _registrar_envio(a, dados, request)
        except ValueError as e:
            return _erro(str(e))
        _anotar(a, "Envio registrado" if a.enviado_em else "Criado", request, a.referencia.get("titulo", ""))
        a.save()
        return Response(_corpo(a, request), status=201)


def _registrar_envio(a: AlertaPopulacao, dados: dict, request) -> None:
    """Marca como enviado. Nunca impede por causa do conteúdo: o alerta já saiu. Só exige o mínimo para o registro servir."""
    faltam = [n for n, v in (("a categoria", a.categoria), ("os municípios", a.municipios), ("o canal", a.sms or a.tv or a.dca)) if not v]
    if faltam:
        raise ValueError(f"Para registrar o envio, informe {inf.lista_pt(faltam)}.")
    em = _data_hora(dados.get("enviado_em"), "Horário do envio") or timezone.now()
    if em > timezone.now() + dt.timedelta(minutes=5):
        raise ValueError("O horário do envio não pode ser no futuro.")
    ident = re.sub(r"\D", "", str(dados.get("id_idap") or ""))[:20]
    outro = ident and AlertaPopulacao.objects.filter(id_idap=ident).exclude(pk=a.pk).exists()
    if outro:
        raise ValueError(f"O alerta {ident} da Idap já está registrado.")
    a.estado, a.enviado_em, a.enviado_por, a.id_idap = E.ENVIADO, em, _usuario(request), ident


class AlertaView(_Alerta):
    """`GET`, `PATCH` e `DELETE /api/alertas/<id>/`. PATCH grava só os campos que vierem; mudar um alerta que aguarda aprovação ou já aprovado volta a rascunho.
    DELETE só descarta rascunho que nunca foi enviado para aprovação; os outros são cancelados, com o registro guardado."""

    def get(self, request, pk):
        a = AlertaPopulacao.objects.filter(pk=pk).first()
        return Response(_corpo(a, request)) if a else _erro("Alerta não encontrado.", 404)

    def patch(self, request, pk):
        dados = request.data if isinstance(request.data, dict) else {}

        def mudar(a):
            if a.estado not in ai.EDITAVEIS:
                return _erro("Este alerta já foi enviado. Desfaça o envio para corrigir o registro.", 409)
            antes = a.criterios
            mudou = set(aplicar(a, dados)) - {"observacao", "referencia"}
            if all(antes.get(k) == v or not (antes.get(k) or v) for k, v in a.criterios.items() if k not in SO_REGISTRO):
                mudou -= {"criterios"}
            if mudou and a.estado != E.RASCUNHO:
                if a.estado in (E.APROVACAO, E.APROVADO):
                    _anotar(a, "Alterado: volta a rascunho", request)
                a.estado, a.aprovado_por, a.aprovado_em, a.aprovado_via = E.RASCUNHO, "", None, ""
            return None

        return self.alterar(request, pk, mudar, dados.get("versao"))

    def delete(self, request, pk):
        def descartar(a):
            if a.estado != E.RASCUNHO or any(h["acao"] != "Criado" for h in a.historico):
                return _erro("Só dá para descartar um rascunho que não passou por aprovação. Use Cancelar.", 409)
            a.delete()
            return Response(status=204)

        return self.alterar(request, pk, descartar)


class AlertaAcaoView(_Alerta):
    """`POST /api/alertas/<id>/<acao>/`: `pedir` (aprovação), `aprovar` {via: "painel" | "grupo", por}, `devolver` {motivo}, `enviar` {enviado_em, id_idap},
    `desfazer` (envio), `encerrar`, `cancelar` {motivo}, `duplicar` {municipios} e `atualizar` (novo alerta ligado a este, como a atualização CAP da Idap)."""

    ACOES = ("pedir", "aprovar", "devolver", "enviar", "desfazer", "encerrar", "cancelar", "duplicar", "atualizar")

    def post(self, request, pk, acao):
        if acao not in self.ACOES:
            return _erro("Ação inválida.", 404)
        if acao not in ("aprovar", "devolver") and not pode(request, "alertas"):
            return _erro("O seu tipo de acesso não permite fazer esta alteração.", 403)
        dados = request.data if isinstance(request.data, dict) else {}
        if acao in ("duplicar", "atualizar"):
            return self._copia(request, pk, dados, acao)
        return self.alterar(request, pk, lambda a: getattr(self, f"_{acao}")(a, dados, request), dados.get("versao"))

    def _exigir(self, a, *estados):
        if a.estado not in estados:
            raise ValueError(f"Não dá para fazer isso agora: o alerta está como “{a.get_estado_display()}”.")

    def _sem_erros(self, a):
        problemas = ai.erros(a, timezone.now())
        if problemas:
            raise ValueError(" ".join(problemas))

    def _pedir(self, a, dados, request):
        self._exigir(a, E.RASCUNHO, E.DEVOLVIDO)
        self._sem_erros(a)
        a.estado = E.APROVACAO
        _anotar(a, "Aprovação pedida", request)

    def _aprovar(self, a, dados, request):
        """No painel, só quem pode aprovar. Pelo grupo do Telegram, quem prepara registra quem aprovou."""
        grupo = dados.get("via") == "grupo" and pode(request, "alertas")
        if not grupo and not pode(request, "alertas_aprovar"):
            raise PermissionError("Só a direção ou o oficial de ligação aprova pelo painel. Se a aprovação veio pelo grupo do Telegram, registre quem aprovou.")
        self._exigir(a, E.APROVACAO, *((E.RASCUNHO, E.DEVOLVIDO) if grupo else ()))
        self._sem_erros(a)
        por = " ".join(str(dados.get("por") or "").split())[:150] if grupo else _usuario(request)
        if not por:
            raise ValueError("Informe quem aprovou no grupo.")
        a.estado, a.aprovado_por, a.aprovado_em, a.aprovado_via = E.APROVADO, por, timezone.now(), "grupo" if grupo else "painel"
        _anotar(a, "Aprovado pelo grupo do Telegram" if grupo else "Aprovado", request, f"por {por}" if grupo else "")

    def _devolver(self, a, dados, request):
        if not pode(request, "alertas_aprovar"):
            raise PermissionError("Só a direção ou o oficial de ligação devolve o alerta.")
        self._exigir(a, E.APROVACAO, E.APROVADO)
        motivo = str(dados.get("motivo") or "").strip()
        if not motivo:
            raise ValueError("Diga o que precisa ser corrigido.")
        a.estado, a.aprovado_por, a.aprovado_em, a.aprovado_via = E.DEVOLVIDO, "", None, ""
        _anotar(a, "Devolvido", request, motivo)

    def _enviar(self, a, dados, request):
        self._exigir(a, *ai.EDITAVEIS)
        sem_aprovacao = a.estado != E.APROVADO
        _registrar_envio(a, dados, request)
        _anotar(a, "Envio registrado", request, "Registrado sem aprovação no painel." if sem_aprovacao else "")

    def _desfazer(self, a, dados, request):
        self._exigir(a, E.ENVIADO, E.ENCERRADO)
        a.estado = E.APROVADO if a.aprovado_em else E.RASCUNHO
        a.enviado_em, a.enviado_por, a.id_idap, a.encerrado_em, a.encerrado_por = None, "", "", None, ""
        _anotar(a, "Envio desfeito no registro", request)

    def _encerrar(self, a, dados, request):
        self._exigir(a, E.ENVIADO)
        a.estado, a.encerrado_em, a.encerrado_por = E.ENCERRADO, timezone.now(), _usuario(request)
        _anotar(a, "Encerrado", request)

    def _cancelar(self, a, dados, request):
        self._exigir(a, *ai.EDITAVEIS)
        a.estado = E.CANCELADO
        _anotar(a, "Cancelado", request, str(dados.get("motivo") or "").strip())

    def _copia(self, request, pk, dados, acao):
        a = AlertaPopulacao.objects.filter(pk=pk, origem=Origem.PAINEL).first()
        if not a:
            return _erro("Alerta não encontrado.", 404)
        if acao == "atualizar" and a.estado != E.ENVIADO:
            return _erro("Só dá para atualizar um alerta enviado e ainda não encerrado.", 409)
        campos = ("nivel", "categoria", "severidade", "urgencia", "confianca", "acao", "inicio", "inicio_agora", "fim", "descricao", "recomendacoes", "sms", "tv", "dca", "texto_sms", "texto_tv", "simulado")
        novo = AlertaPopulacao(**{c: getattr(a, c) for c in campos}, criado_por=_usuario(request), atualizado_por=_usuario(request))
        if acao == "atualizar":
            novo.regioes, novo.municipios, novo.area, novo.area_segura, novo.criterios, novo.referencia, novo.anterior = a.regioes, a.municipios, a.area, a.area_segura, a.criterios, a.referencia, a
            novo.inicio, novo.inicio_agora = None, True
        else:  # outro município: a área, o ponto de apoio e o aviso à COMDEC são de cada um
            novo.criterios = {**a.criterios, "comdec_em": "", "redec_em": ""}
            novo.referencia = {k: v for k, v in a.referencia.items() if k == "modelo"}
            if dados.get("municipios"):
                aplicar(novo, {"municipios": dados["municipios"]})
        _anotar(novo, "Criado", request, f"{'Atualização' if acao == 'atualizar' else 'Cópia'} do alerta de {timezone.localtime(a.enviado_em or a.criado_em):%d/%m %Hh%M}")
        novo.save()
        return Response(_corpo(novo, request), status=201)


class AlertasOpcoesView(APIView):
    """`GET /api/alertas/opcoes/`: listas do portal, municípios por região, autonomia e o preenchimento por nível."""

    def get(self, request):
        sms, dca = autonomos("autonomo_sms"), autonomos("autonomo_dca")
        return Response({
            "categorias": ai.CATEGORIAS, "principais": ai.PRINCIPAIS, "severidades": ai.SEVERIDADES, "urgencias": ai.URGENCIAS, "confiancas": ai.CONFIANCAS, "acoes": ai.ACOES, "lentas": sorted(ai.LENTAS),
            "niveis": [{"nivel": n, "sigla": NIVEIS[n]["sigla"], "nome": NIVEIS[n]["nome"], "cor": NIVEIS[n]["cor"], **v} for n, v in ai.POR_NIVEL.items()],
            "antecedencias": [{"valor": k, "rotulo": v} for k, v in ai.ANTECEDENCIAS.items()], "limite_sms": ai.LIMITE_SMS, "limite_tv": ai.LIMITE_TV,
            "regioes": [{"regiao": r, "nome": inf.nome_bonito(r)} for r in inf.ORDEM_TEXTO],
            "municipios": [{"nome": m, "regiao": d["regiao"], "autonomo_sms": m in sms, "autonomo_dca": m in dca} for m, d in sorted(municipios_redec().items(), key=lambda x: inf._sem_acento(x[0]))],
            "pode_aprovar": pode(request, "alertas_aprovar"), "campos_modelo": ai.CAMPOS_MODELO,
        })


class AlertasListaView(APIView):
    """`GET /api/alertas/lista/?data=AAAA-MM-DD`: a lista do dia do Defesa Civil Alerta, pronta para copiar."""

    def get(self, request):
        try:
            data = dt.date.fromisoformat(request.query_params["data"]) if request.query_params.get("data") else timezone.localdate()
        except ValueError:
            return _erro("data deve ser AAAA-MM-DD")
        return Response({"data": data.isoformat(), **ai.lista_do_dia(data, timezone.now())})


def _modelo(m: AlertaModelo) -> dict:
    campos = ("id", "nome", "categoria", "nivel", "acao", "descricao", "recomendacoes", "texto_sms", "texto_tv", "com_sirene", "validado", "atualizado_por")
    return {**{c: getattr(m, c) for c in campos}, "atualizado_em": _local(m.atualizado_em)}


def _gravar_modelo(m: AlertaModelo, dados: dict, request) -> None:
    for campo, maximo in (("nome", 80), ("descricao", 3000), ("recomendacoes", 3000), ("texto_sms", 300), ("texto_tv", 120)):
        if campo in dados:
            texto = str(dados[campo] or "").strip()
            if len(texto) > maximo:
                raise ValueError(f"Texto longo demais (máximo de {maximo} caracteres).")
            setattr(m, campo, texto)
    for campo in ("categoria", "acao"):
        if campo in dados:
            if dados[campo] and dados[campo] not in OPCOES[campo]:
                raise ValueError(f"Opção desconhecida: {dados[campo]}.")
            setattr(m, campo, dados[campo] or "")
    if "nivel" in dados:
        if dados["nivel"] not in ai.POR_NIVEL:
            raise ValueError("O nível vai do NM 2 ao NM 5.")
        m.nivel = dados["nivel"]
    for campo in ("com_sirene", "validado"):
        if campo in dados:
            setattr(m, campo, bool(dados[campo]))
    if not m.nome or not m.categoria:
        raise ValueError("Informe o nome e a categoria da mensagem.")
    desconhecidos = {c for t in (m.descricao, m.recomendacoes, m.texto_sms, m.texto_tv) for c in re.findall(r"\{(\w*)\}", t)} - set(ai.CAMPOS_MODELO)
    if desconhecidos:
        raise ValueError(f"Campo desconhecido entre chaves: {', '.join(sorted(desconhecidos))}.")
    m.atualizado_por = _usuario(request)
    m.save()


class AlertaModelosView(APIView):
    """`GET` e `POST /api/alertas/modelos/`: mensagens prontas."""

    def get(self, request):
        return Response({"modelos": [_modelo(m) for m in AlertaModelo.objects.filter(ativo=True)], "campos": ai.CAMPOS_MODELO})

    def post(self, request):
        m = AlertaModelo(ordem=AlertaModelo.objects.count())
        try:
            _gravar_modelo(m, request.data if isinstance(request.data, dict) else {}, request)
        except ValueError as e:
            return _erro(str(e))
        return Response(_modelo(m), status=201)


class AlertaModeloView(APIView):
    """`PATCH` e `DELETE /api/alertas/modelos/<id>/`. DELETE só tira da lista."""

    def patch(self, request, pk):
        m = AlertaModelo.objects.filter(pk=pk, ativo=True).first()
        if not m:
            return _erro("Mensagem não encontrada.", 404)
        try:
            _gravar_modelo(m, request.data if isinstance(request.data, dict) else {}, request)
        except ValueError as e:
            return _erro(str(e))
        return Response(_modelo(m))

    def delete(self, request, pk):
        AlertaModelo.objects.filter(pk=pk).update(ativo=False, atualizado_por=_usuario(request))
        return Response(status=204)
