"""Briefing (06 h e 18 h) e tendência (segunda e quinta): regras, dados que o painel sugere e ligação com o checklist do plantão.

O briefing reúne o que está valendo nas 12 h seguintes: o panorama do meteorologista (`core/panorama.py`), ressaca, avisos meteorológicos, riscos de
moderado para cima (mapa e texto) e o que o hidrólogo e o geólogo preveem para as próximas horas. Cada área confere e valida a sua parte (`AREAS`);
enquanto não valida, vale o que o painel sugere no momento. Ao marcar como enviado, tudo fica guardado como saiu.
O número continua a sequência da equipe e é gerado pelo painel (`proximo_numero`; pedido do usuário, 30/12/2026); o técnico pode corrigir, e repetição é
avisada. Nada é enviado daqui.
Os textos e as artes são montados no front (`lib/briefing.ts`). Documentação: docs/briefing-e-tendencia.md."""

from __future__ import annotations

import datetime as dt
import re
from collections import Counter

from django.utils import timezone

from core import informativos as inf
from core import panorama, plantao
from core.models import AvisoMauTempo, AvisoMeteorologico, Briefing, ItemPlantao, PanoramaMeteorologico, Previsao, PrevisaoDia, RiskAlert, Tendencia

CODIGO = {"noite": "briefing_noite", "dia": "briefing_dia"}
PERIODO = {v: k for k, v in CODIGO.items()}
HORA = {"noite": dt.time(18, 0), "dia": dt.time(6, 0)}  # começo das 12 h cobertas (18h às 06h | 06h às 18h)

# Quem valida o quê. campo -> tamanho máximo (os 92 municípios juntos têm cerca de 1.200 letras)
AREAS = {
    "met": {"ressaca": 1000, "aviso": 1500, "incendio": 700, "severidade": 700},
    "hidro": {"hidrologico": 2000, "hidro_previsao": 800, "transbordo": 4000},
    "geo": {"deslizamento": 2000, "geo_previsao": 800},
}
# campo do texto -> tipo do risco (mapa) em RiskAlert
RISCOS = {"incendio": "incendio", "severidade": "meteorologico", "hidrologico": "hidrologico", "deslizamento": "geologico"}
AREA_DO_RISCO = {campo: area for area, campos in AREAS.items() for campo in campos if campo in RISCOS}
NIVEIS = (("muito_alto", "MUITO ALTO"), ("alto", "ALTO"), ("moderado", "MODERADO"))
ORDEM_NIVEL = {n: i for i, n in enumerate(("muito_baixo", "baixo", "moderado", "alto", "muito_alto"))}
DIAS_TENDENCIA = 4
MAX_DIAS_TENDENCIA = 5
DIAS_DA_TENDENCIA = (0, 3)  # segunda e quinta
MAX_SEM_REGISTRO = 6  # com mais produtos que isso fora do painel, não dá para supor o número
ICONES = {i.value for i in Previsao.Icone}


# ---------------------------------------------------------------- datas e número
def dia_do_briefing(data: dt.date, periodo: str) -> dt.date:
    """Dia civil em que o briefing sai: o da manhã pertence ao turno que começou na véspera."""
    return data + dt.timedelta(days=1) if periodo == "dia" else data


def ano_de(codigo: str, data: dt.date) -> int:
    return dia_do_briefing(data, PERIODO.get(codigo, "")).year


def limpar_numero(valor) -> int | None:
    """Aceita vazio ou de 1 a 99999; levanta ValueError com a mensagem para o usuário."""
    txt = str(valor if valor is not None else "").strip()
    if not txt:
        return None
    if not (txt.isascii() and txt.isdigit() and 0 < int(txt[:7]) <= 99999):
        raise ValueError("Número inválido.")
    return int(txt)


def _usados(codigos: tuple[str, ...], ano: int) -> dict[tuple[str, dt.date], int]:
    """{(item, turno): número} do ano, juntando o que foi digitado no checklist e o que está nos produtos (inclusive rascunhos)."""
    periodo = {"data__gte": dt.date(ano - 1, 12, 31), "data__lte": dt.date(ano, 12, 31), "numero__isnull": False}
    out = {(c, d): n for c, d, n in ItemPlantao.objects.filter(codigo__in=codigos, **periodo).values_list("codigo", "data", "numero")}
    if "tendencia" in codigos:
        out.update({("tendencia", d): n for d, n in Tendencia.objects.filter(**periodo).values_list("data", "numero")})
    else:
        out.update({(CODIGO[p], d): n for p, d, n in Briefing.objects.filter(**periodo).values_list("periodo", "data", "numero")})
    return {k: n for k, n in out.items() if ano_de(*k) == ano}


def _outros(codigo: str, data: dt.date) -> dict[tuple[str, dt.date], int]:
    """Os números do ano na mesma sequência, fora o deste produto. Os dois briefings do dia seguem uma só."""
    codigos = ("tendencia",) if codigo == "tendencia" else tuple(PERIODO)
    return {k: n for k, n in _usados(codigos, ano_de(codigo, data)).items() if k != (codigo, data)}


def _posicao(chave: tuple[str, dt.date]) -> tuple[dt.date, int]:
    """Ordem em que os produtos saem: no mesmo dia, o briefing das 06 h vem antes do das 18 h."""
    codigo, data = chave
    return dia_do_briefing(data, PERIODO.get(codigo, "")), int(codigo == "briefing_noite")


def _sem_registro(codigo: str, depois_de: tuple[dt.date, int], ate: tuple[dt.date, int]) -> list[dict]:
    """O que deveria ter saído entre dois produtos e não está no painel: dois briefings por dia; tendência às segundas e quintas."""
    dias = [depois_de[0] + dt.timedelta(days=i) for i in range((ate[0] - depois_de[0]).days + 1)]
    if codigo == "tendencia":  # a última segunda ou quinta do intervalo é a desta, mesmo que saia um dia depois
        return [{"data": d.isoformat(), "periodo": ""} for d in dias[1:] if d.weekday() in DIAS_DA_TENDENCIA][:-1]
    return [{"data": d.isoformat(), "periodo": p} for d in dias for v, p in enumerate(("dia", "noite")) if depois_de < (d, v) < ate]


def proximo_numero(codigo: str, data: dt.date, outros: dict | None = None) -> dict:
    """O número deste produto, contado a partir do último que saiu antes dele no ano. `sem_registro`: o que ficou fora do painel no intervalo e entrou na
    conta. `numero` vem None quando não dá para saber: intervalo longo demais ou número já usado em um produto mais novo."""
    outros = _outros(codigo, data) if outros is None else outros
    aqui = _posicao((codigo, data))
    ultimo = max((k for k in outros if _posicao(k) < aqui), key=_posicao, default=None)
    # sem nenhum no ano, conta desde a virada: o briefing das 06 h de 1º de janeiro é o nº 1
    desde = _posicao(ultimo) if ultimo else (dt.date(ano_de(codigo, data) - 1, 12, 31), 1)
    faltam = _sem_registro(codigo, desde, aqui)
    numero = (outros[ultimo] if ultimo else 0) + 1 + len(faltam)
    if len(faltam) > MAX_SEM_REGISTRO or numero in outros.values():
        return {"numero": None, "anterior": None, "sem_registro": []}
    return {"numero": numero, "anterior": ultimo and {"numero": outros[ultimo], "data": desde[0].isoformat(), "periodo": PERIODO.get(ultimo[0], "")}, "sem_registro": faltam}


def numeracao(codigo: str, data: dt.date, numero: int | None) -> dict:
    """O número que o painel dá a este produto, o maior do ano fora dele e onde o número gravado já apareceu."""
    outros = _outros(codigo, data)
    iguais = sorted(_posicao(k)[0] for k, n in outros.items() if n == numero)
    return {"ultimo": max(outros.values(), default=None), "repetido_em": iguais[-1].isoformat() if numero and iguais else None, "proximo": proximo_numero(codigo, data, outros)}


def numerar_item(item: ItemPlantao) -> None:
    """Marcado no checklist sem número: recebe o da sequência, se não houver dúvida. Com produto fora do painel no intervalo, fica para a pessoa conferir."""
    p = produto(item.codigo, item.data)
    if item.numero or (p and (p.numero or p.texto_original)):
        return
    proximo = proximo_numero(item.codigo, item.data)
    if proximo["numero"] and not proximo["sem_registro"]:
        item.numero = proximo["numero"]
        item.save(update_fields=["numero"])


# ---------------------------------------------------------------- checklist
def produto(codigo: str, data: dt.date) -> Briefing | Tendencia | None:
    if codigo == "tendencia":
        return Tendencia.objects.filter(data=data).first()
    if codigo in PERIODO:
        return Briefing.objects.filter(data=data, periodo=PERIODO[codigo]).first()
    return None


def do_checklist(data: dt.date, codigo: str, item: ItemPlantao | None, numero_digitado: bool = False) -> None:
    """O técnico mexeu no checklist: o produto acompanha (marcado = enviado; o número digitado lá, mesmo apagado, vale aqui)."""
    p = produto(codigo, data)
    if not p or p.texto_original:  # o importado do Telegram fica como saiu
        return
    if isinstance(p, Briefing):
        if not item:
            _voltar_ao_vivo(p)
        elif not p.enviado_em:
            guardar_como_saiu(p)
    p.enviado_em, p.enviado_por = (item.feito_em, item.feito_por) if item else (None, "")
    if item and (item.numero or numero_digitado):
        p.numero = item.numero
    elif item and p.numero:  # marcado pelo checklist sem número: aproveita o que já está no produto
        item.numero = p.numero
        item.save(update_fields=["numero"])
    p.save()


def para_o_checklist(p: Briefing | Tendencia, codigo: str) -> None:
    """O número do produto já enviado foi corrigido: o item do checklist (e a linha do livro) acompanha."""
    if p.enviado_em:
        ItemPlantao.objects.filter(data=p.data, codigo=codigo).update(numero=p.numero)


def marcar_envio(p: Briefing | Tendencia, codigo: str, enviado: bool, usuario: str) -> None:
    """Marca o item do checklist (a hora de uma marca já feita não muda) e copia a marca para o produto."""
    if enviado:
        item, criado = ItemPlantao.objects.get_or_create(data=p.data, codigo=codigo, defaults={"feito_por": usuario, "feito_em": timezone.now(), "numero": p.numero})
        if not criado:
            item.numero = p.numero
            item.save(update_fields=["numero"])
        p.enviado_em, p.enviado_por = item.feito_em, item.feito_por
    else:
        ItemPlantao.objects.filter(data=p.data, codigo=codigo).delete()
        p.enviado_em, p.enviado_por = None, ""
        if isinstance(p, Briefing):
            _voltar_ao_vivo(p)
    p.save()


def guardar_como_saiu(p: Briefing, tela_panorama=None, tela_partes=None) -> None:
    """Copia para o briefing o panorama e as partes que ninguém validou (sem nome), como estavam na tela ou, sem a tela, como o painel sugere agora."""
    if not p.panorama:
        atual = panorama_do_briefing(p.data, p.periodo)
        if isinstance(tela_panorama, dict) and not atual["validado"]:
            atual["conteudo"] = panorama.limpar_conteudo(tela_panorama)
        p.panorama = atual
    telas = tela_partes if isinstance(tela_partes, dict) else {}
    faltam = [a for a in AREAS if a not in p.partes]
    sugestao = sugerir_briefing(p.data, p.periodo) if any(a not in telas for a in faltam) else {}
    p.partes = {**p.partes, **{a: {**limpar_parte(a, telas.get(a) or sugestao.get(a)), "por": "", "em": None} for a in faltam}}


def _voltar_ao_vivo(p: Briefing) -> None:
    """Desfeito o envio, o que ninguém validou volta a acompanhar o painel."""
    p.panorama = None
    p.partes = {a: x for a, x in p.partes.items() if x.get("por")}


# ---------------------------------------------------------------- limpeza do que chega da tela
def limpar_parte(area: str, dados) -> dict:
    """{"conteudo": {campo: texto}, "mapas": {campo: {município: nível}}} só com o que é da área."""
    dados = dados if isinstance(dados, dict) else {}
    textos = dados.get("conteudo") if isinstance(dados.get("conteudo"), dict) else {}
    mapas = dados.get("mapas") if isinstance(dados.get("mapas"), dict) else {}
    return {
        "conteudo": {c: str(textos.get(c) or "").strip()[:n] for c, n in AREAS[area].items()},
        "mapas": {
            c: {str(m)[:60]: n for m, n in list(mapas[c].items())[:100] if isinstance(n, str) and n in ORDEM_NIVEL}
            for c in AREAS[area] if c in RISCOS and isinstance(mapas.get(c), dict)
        },
    }


def _grau(valor) -> int | None:
    if valor in (None, ""):
        return None
    try:
        n = int(valor)
    except (TypeError, ValueError):
        raise ValueError("Temperatura inválida.")
    if not -10 <= n <= 50:
        raise ValueError("Temperatura fora da faixa de -10 a 50 °C.")
    return n


def limpar_dias(lista) -> list[dict]:
    """Dias da tendência, seguidos e em ordem; levanta ValueError com a mensagem para o usuário."""
    if not isinstance(lista, list) or not 1 <= len(lista) <= MAX_DIAS_TENDENCIA:
        raise ValueError(f"A tendência precisa ter de 1 a {MAX_DIAS_TENDENCIA} dias.")
    out: list[dict] = []
    for d in lista:
        d = d if isinstance(d, dict) else {}
        try:
            data = dt.date.fromisoformat(str(d.get("data") or ""))
        except ValueError:
            raise ValueError("Dia da tendência deve ser AAAA-MM-DD.")
        if out and data != dt.date.fromisoformat(out[-1]["data"]) + dt.timedelta(days=1):
            raise ValueError("Os dias da tendência precisam ser seguidos.")
        tmax, tmin = _grau(d.get("tmax")), _grau(d.get("tmin"))
        if tmax is not None and tmin is not None and tmin > tmax:
            raise ValueError(f"Em {data:%d/%m} a mínima está maior que a máxima.")
        icone = d.get("icone") if d.get("icone") in ICONES else ""
        out.append({"data": data.isoformat(), "texto": str(d.get("texto") or "").strip()[:500], "tmax": tmax, "tmin": tmin, "icone": icone})
    return out


# ---------------------------------------------------------------- sugestões
def janela(data: dt.date, periodo: str) -> tuple[dt.datetime, dt.datetime]:
    """As 12 h que o briefing cobre."""
    inicio = timezone.make_aware(dt.datetime.combine(dia_do_briefing(data, periodo), HORA[periodo]))
    return inicio, inicio + dt.timedelta(hours=12)


def _quando(d: dt.datetime) -> str:
    return f"{timezone.localtime(d):%d/%m/%Y às %Hh%M}"


def _texto_avisos(inicio: dt.datetime, fim: dt.datetime) -> str:
    return "\n\n".join(
        f"Aviso meteorológico n° {a.numero:02d}/{a.ano}\n{a.texto.replace('**', '').strip()}\nInício: {_quando(a.vigencia_inicio)}. Fim: {_quando(a.vigencia_fim)}."
        for a in AvisoMeteorologico.objects.filter(estado="emitido", vigencia_inicio__lt=fim, vigencia_fim__gt=inicio).order_by("ano", "numero")
    )


_HORA_Z = re.compile(r"\b(\d{2})(\d{2})(\d{2})Z\b")


def _de_hora_z(grupo: re.Match, emitido: dt.datetime) -> dt.datetime | None:
    """"291800Z" (dia, hora e minuto UTC) → data completa: o primeiro dia 29 a partir da emissão (aceita até 1 dia antes dela)."""
    dia, hora, minuto = (int(x) for x in grupo.groups())
    base = (emitido - dt.timedelta(days=1)).astimezone(dt.timezone.utc)
    for i in range(32):
        d = base.date() + dt.timedelta(days=i)
        if d.day == dia:
            try:
                return dt.datetime(d.year, d.month, d.day, hora, minuto, tzinfo=dt.timezone.utc)
            except ValueError:
                return None
    return None


def inicio_da_ressaca(a: AvisoMauTempo) -> dt.datetime | None:
    """Começo da ressaca, do "A PARTIR DE DDHHMMZ" do boletim; sem isso, vale desde a emissão."""
    m = re.search(r"A PARTIR D[EAO]S?\s+(\d{2})(\d{2})(\d{2})Z", a.descricao.upper())
    return (_de_hora_z(m, a.emitido_em) if m and a.emitido_em else None) or a.emitido_em


def _texto_ressaca(inicio: dt.datetime, fim: dt.datetime) -> str:
    """Avisos de ressaca da Marinha que valem em algum momento das 12 h: entram em todos os briefings, do primeiro que alcança o começo ao último
    antes do fim."""
    blocos = []
    for a in AvisoMauTempo.objects.filter(categoria="ressaca", afeta_rj=True, valido_ate__gt=inicio).order_by("emitido_em"):
        comeca = inicio_da_ressaca(a)
        if comeca and comeca >= fim:
            continue

        def local(m: re.Match) -> str:
            d = _de_hora_z(m, a.emitido_em) if a.emitido_em else None
            return f"{timezone.localtime(d):%d/%m às %Hh%M}" if d else m.group(0)

        periodo = f"de {_quando(comeca)} até {_quando(a.valido_ate)}" if comeca else f"até {_quando(a.valido_ate)}"
        blocos.append(f"A Marinha do Brasil emitiu o aviso de ressaca n° {a.numero_externo}, válido {periodo}.\n{_HORA_Z.sub(local, a.descricao.strip())}")
    return "\n\n".join(blocos)


# ---------------------------------------------------------------- riscos: mapa e texto
def riscos_do_painel() -> dict[str, dict]:
    """campo → {"mapa": {município: nível}, "texto"}. Incêndio e severidade só existem por REDEC (o município herda); a geologia vem por município; a
    hidrologia, por REDEC, com os municípios que estão em alto ou muito alto."""
    from core.niveis_monitoramento import municipios_redec

    regiao_de = {m: i["regiao"].strip().upper() for m, i in municipios_redec().items()}
    por_tipo: dict[str, tuple[dict, dict]] = {t: ({}, {}) for t in RISCOS.values()}
    for tipo, redec, municipio, risco in RiskAlert.objects.filter(tipo__in=por_tipo).values_list("tipo", "redec", "municipio", "risco"):
        redecs, municipios = por_tipo[tipo]
        if municipio:
            municipios[municipio] = risco
        else:
            redecs[redec.strip().upper()] = risco
    out = {}
    for campo, tipo in RISCOS.items():
        redecs, municipios = por_tipo[tipo]
        com_lista = {regiao_de[m] for m in municipios if m in regiao_de}
        mapa = {}
        for m, regiao in regiao_de.items():
            nivel = municipios.get(m) or redecs.get(regiao)
            # REDEC em alto por causa de alguns municípios: os outros não herdam o nível (a fonte não diz qual é o deles)
            if not nivel or m not in municipios and regiao in com_lista and ORDEM_NIVEL[nivel] > ORDEM_NIVEL["moderado"]:
                continue
            mapa[m] = nivel
        out[campo] = {"mapa": mapa, "texto": _frase_risco(redecs, municipios, regiao_de, "Severidade" if campo == "severidade" else "Risco")}
    return out


def _frase_risco(redecs: dict, municipios: dict, regiao_de: dict, rotulo: str) -> str:
    """Uma linha por nível, de MODERADO para cima ("Risco ALTO: Barra Mansa e Quatis"): todos os municípios que a fonte lista nesse nível, mais as REDECs do
    nível que não têm nenhum município listado nele."""
    linhas = []
    for nivel, nome in NIVEIS:
        ms = sorted((m for m, n in municipios.items() if n == nivel), key=inf._sem_acento)
        cobertas = {regiao_de.get(m) for m in ms}
        rs = [r for r, n in redecs.items() if n == nivel and r not in cobertas]
        partes = []
        if ms:
            partes.append(inf.lista_pt(ms))
        if len(rs) >= len(inf.REGIOES):
            partes.append("todo o estado")
        elif rs:
            partes.append(("região " if len(rs) == 1 else "regiões ") + panorama._nomes(rs))
        if partes:
            if rotulo == "Severidade":  # concorda com o rótulo: "Severidade ALTA"
                nome = nome.replace("ALTO", "ALTA").replace("MODERADO", "MODERADA")
            linhas.append(f"{rotulo} {nome}: {'; '.join(partes)}.")
    return "\n".join(linhas)


def _texto_transbordo(agora: dt.datetime) -> str:
    """Estações com leitura recente na cota de transbordo ou acima, uma por linha."""
    from core import nowcasting_hidrologia as nh

    linhas = []
    for i in nh.gerar(agora=agora)["informes"]:
        local = i["municipio"] + (f"/{i['uf']}" if i["uf"] != "RJ" else "")
        for e in i["estacoes"]:
            if nh.RANK[e["classe"]] >= nh.RANK["transbordo"]:
                cota = f", cota de transbordo {nh._fm(e['transbordo_m'])} m" if e["transbordo_m"] else ""
                tendencia = f", {nh.TENDENCIA_TXT[e['tendencia']]}" if e["tendencia"] else ""
                estacao = "" if e["name"] == i["municipio"] else f" (estação {e['name']})"
                linhas.append(f"{e['rio']} em {local}{estacao}: {nh._fm(e['atual_m'])} m{cota}{tendencia}.")
    return "\n".join(linhas)


def sugerir_briefing(data: dt.date, periodo: str, agora: dt.datetime | None = None) -> dict[str, dict]:
    """área → {"conteudo", "mapas"} com o que o painel tem agora para as 12 h do briefing."""
    agora = agora or timezone.now()
    inicio, fim = janela(data, periodo)
    riscos = riscos_do_painel()
    textos = {
        "ressaca": _texto_ressaca(inicio, fim), "aviso": _texto_avisos(inicio, fim), "transbordo": _texto_transbordo(agora) if agora < fim else "",
        **{c: r["texto"] for c, r in riscos.items()},
    }
    mapas = {c: r["mapa"] for c, r in riscos.items()}
    return {a: limpar_parte(a, {"conteudo": textos, "mapas": mapas}) for a in AREAS}


def panorama_do_briefing(data: dt.date, periodo: str) -> dict:
    """O panorama do mesmo horário, se o meteorologista já validou. Sem isso vem vazio: a sugestão do painel só entra pela mão dele (pedido do usuário,
    30/12/2026)."""
    inicio, fim = janela(data, periodo)
    p = PanoramaMeteorologico.objects.filter(inicio=inicio).first()
    if p:
        return {"conteudo": panorama.limpar_conteudo(p.conteudo), "validado": {"por": p.validado_por, "em": p.validado_em.isoformat()}}
    return {"conteudo": panorama.limpar_conteudo({}), "validado": None}


def sugerir_tendencia(data: dt.date) -> dict:
    """Próximos 4 dias: faixa de temperatura (menor mínima e maior máxima das REDECs), ícone mais comum e texto geral, onde já há previsão."""
    dias, sem_previsao = [], []
    for i in range(1, DIAS_TENDENCIA + 1):
        d = data + dt.timedelta(days=i)
        prev = list(Previsao.objects.filter(data=d))
        icones = Counter(p.icone for p in prev if p.icone)
        geral = PrevisaoDia.objects.filter(data=d).first()
        if not prev:
            sem_previsao.append(d.isoformat())
        dias.append(
            {
                "data": d.isoformat(), "texto": (geral.texto_geral if geral else "")[:500],
                "tmax": max((p.temperatura_maxima for p in prev), default=None), "tmin": min((p.temperatura_minima for p in prev), default=None),
                "icone": max(icones, key=lambda k: (icones[k], "Raio" in k, "Chuva" in k)) if icones else "",
            }
        )
    return {"dias": dias, "resumo": "", "sem_previsao": sem_previsao}
