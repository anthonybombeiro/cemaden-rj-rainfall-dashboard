"""Briefing (dois por turno) e tendência (segunda e quinta): regras, dados que o painel sugere e ligação com o checklist do plantão.

O número é o da equipe e quem digita é o técnico; o painel só mostra o último usado e avisa se houver repetição. Nada é enviado daqui.
A sugestão vem do que o painel já tem (estações, previsão das REDECs, avisos e níveis de risco); o técnico confere e edita tudo.
Os textos e as artes são montados no front (`lib/briefing.ts`). Documentação: docs/briefing-e-tendencia.md."""

from __future__ import annotations

import datetime as dt
from collections import Counter

from django.db.models import Max, Min, Q
from django.utils import timezone

from core import informativos as inf
from core import plantao
from core.models import AvisoMauTempo, AvisoMeteorologico, Briefing, ItemPlantao, Previsao, PrevisaoDia, Reading, RiskAlert, Station, Tendencia

CODIGO = {"noite": "briefing_noite", "dia": "briefing_dia"}
PERIODO = {v: k for k, v in CODIGO.items()}
HORA = {"noite": dt.time(18, 0), "dia": dt.time(6, 0)}  # começo das 12 h cobertas, como na arte (18h às 06h | 06h às 18h)

# campo -> tamanho máximo
CAMPOS = {
    "atual_temperatura": 60, "atual_ventos": 80, "atual_umidade_max": 10, "atual_umidade_min": 10, "atual_texto": 600,
    "futuro_temperatura": 60, "futuro_ventos": 80, "futuro_chuvas": 100, "futuro_texto": 800,
    "aviso": 1500, "ressaca": 800, "severidade": 600, "incendio": 600, "hidrologico": 600, "deslizamento": 600,
}
# Mesmas redes da planilha de Tmax/Tmin da equipe: sensores amadores e municipais ficam de fora do extremo do estado.
FONTES_EXTREMOS = ("inmet", "redemet", "alerta_rio")
FAIXA_TEMP = (-5.0, 48.0)
JANELA_EXTREMOS = dt.timedelta(hours=12)
NIVEIS = (("muito_alto", "MUITO ALTO"), ("alto", "ALTO"), ("moderado", "MODERADO"))
DIAS_TENDENCIA = 4
MAX_DIAS_TENDENCIA = 5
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


def numeracao(codigo: str, data: dt.date, numero: int | None) -> dict:
    """Ajuda para quem digita: o maior número do ano fora deste produto e onde o número digitado já apareceu."""
    codigos = ("tendencia",) if codigo == "tendencia" else tuple(PERIODO)
    outros = {k: n for k, n in _usados(codigos, ano_de(codigo, data)).items() if k != (codigo, data)}
    iguais = sorted(dia_do_briefing(d, PERIODO.get(c, "")) for (c, d), n in outros.items() if n == numero)
    return {"ultimo": max(outros.values(), default=None), "repetido_em": iguais[-1].isoformat() if numero and iguais else None}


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
    if not p:
        return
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
    p.save()


# ---------------------------------------------------------------- limpeza do que chega da tela
def limpar_conteudo(dados) -> dict:
    dados = dados if isinstance(dados, dict) else {}
    return {c: str(dados.get(c) or "").strip()[:n] for c, n in CAMPOS.items()}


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
def _nomes(regioes) -> str:
    return inf.lista_pt([inf.nome_bonito(r) for r in inf._ordenar(regioes)])


def _numero_pt(v: float) -> str:
    return f"{v:.1f}".replace(".", ",").replace(",0", "")


def extremos(inicio: dt.datetime, fim: dt.datetime) -> dict:
    """Maior e menor temperatura (com a REDEC) e umidade do estado no período, nas redes da planilha de Tmax/Tmin."""
    from core.verificacao import mapa_regioes  # import tardio: evita ciclo no carregamento
    from core.suspensoes import ids_suspensos

    regioes = mapa_regioes()
    fora = ids_suspensos("temperatura", fim) | ids_suspensos("umidade", fim)
    ids = [i for i in Station.objects.filter(source__slug__in=FONTES_EXTREMOS, id__in=list(regioes)).values_list("id", flat=True) if i not in fora]
    R = Reading.ReadingType
    # A faixa plausível vale leitura a leitura: um pico com defeito não pode descartar a estação inteira.
    temperatura = Q(reading_type__in=[R.TEMPERATURA_C, R.TEMPERATURA_MAX_C, R.TEMPERATURA_MIN_C], value__gte=FAIXA_TEMP[0], value__lte=FAIXA_TEMP[1])
    umidade = Q(reading_type__in=[R.UMIDADE_PCT, R.UMIDADE_MAX_PCT, R.UMIDADE_MIN_PCT], value__gt=0, value__lte=100)
    linhas = (
        Reading.objects.filter(temperatura | umidade, station_id__in=ids, timestamp__gte=inicio, timestamp__lte=fim)
        .exclude(qualidade__qualidade__in=["invalido", "suspeito"])
        .values("station_id", "reading_type").annotate(mx=Max("value"), mn=Min("value"))
    )
    maxs, mins, umax, umin = [], [], [], []
    for x in linhas:
        t, reg = x["reading_type"], regioes[x["station_id"]]
        if t in (R.TEMPERATURA_C, R.TEMPERATURA_MAX_C):
            maxs.append((x["mx"], reg))
        if t in (R.TEMPERATURA_C, R.TEMPERATURA_MIN_C):
            mins.append((x["mn"], reg))
        if t in (R.UMIDADE_PCT, R.UMIDADE_MAX_PCT):
            umax.append(x["mx"])
        if t in (R.UMIDADE_PCT, R.UMIDADE_MIN_PCT):
            umin.append(x["mn"])
    return {"tmax": max(maxs, default=None), "tmin": min(mins, default=None), "umax": max(umax, default=None), "umin": min(umin, default=None)}


def frase_chuva_agora(chuva: dict[str, dict]) -> str:
    """Frase do cenário atual a partir da maior chuva de 1 h de cada REDEC (`informativo_apoio.chuva_atual_por_redec`)."""
    if not chuva:
        return "Não há registros significativos de chuva no estado."
    por: dict[str, list[str]] = {}
    for regiao, c in chuva.items():
        por.setdefault(c["rotulo"].lower(), []).append(regiao)
    partes = [f"chuva {r} {inf.onde(por[r])}" for r in ("muito forte", "forte", "moderada", "fraca") if r in por]
    return f"No momento, há registros de {inf.lista_pt(partes)}."


def frase_ventos(previsoes: list[Previsao]) -> str:
    """"SE-NE fracos a moderados": classes de vento das REDECs e a direção que aparece em 4 ou mais delas."""
    faixa = {"Fraco": (0, 0), "Fraco/Moderado": (0, 1), "Moderado": (1, 1), "Moderado/Forte": (1, 2), "Forte": (2, 2)}
    fs = [faixa[p.vento_velocidade] for p in previsoes if p.vento_velocidade in faixa]
    if not fs:
        return ""
    nome = ("fracos", "moderados", "fortes")
    lo, hi = min(f[0] for f in fs), max(f[1] for f in fs)
    vento = nome[lo] if lo == hi else f"{nome[lo]} a {nome[hi]}"
    direcoes = Counter(p.vento_direcao.strip().upper().replace("/", "-") for p in previsoes if p.vento_direcao.strip())
    direcao, n = direcoes.most_common(1)[0] if direcoes else ("", 0)
    return f"{direcao} {vento}" if n >= 4 else vento.capitalize()


def frase_riscos(tipo: str, rotulo: str = "Risco") -> str:
    """Uma linha por nível, de MODERADO para cima ("Risco ALTO: Barra Mansa e Quatis"). Em alto e muito alto valem os municípios, mais as REDECs
    nesse nível que não têm município listado; em moderado, só as REDECs (a fonte não lista município)."""
    por: dict[str, list[tuple[str, str]]] = {}
    for redec, municipio, risco in RiskAlert.objects.filter(tipo=tipo, risco__in=[n for n, _ in NIVEIS]).values_list("redec", "municipio", "risco"):
        por.setdefault(risco, []).append((redec.strip().upper(), municipio))
    linhas = []
    for nivel, nome in NIVEIS:
        municipios = sorted((r, m) for r, m in por.get(nivel, []) if m) if nivel != "moderado" else []
        cobertas = {r for r, _ in municipios}
        redecs = {r for r, m in por.get(nivel, []) if not m and r not in cobertas}
        nomes = sorted(m for _, m in municipios) + [inf.nome_bonito(r) for r in inf._ordenar(redecs)]
        if nomes:
            linhas.append(f"{rotulo} {nome}: {'todo o estado' if len(redecs) == len(inf.REGIOES) else inf.lista_pt(nomes)}")
    return "\n".join(linhas)


def _avisos(inicio: dt.datetime, fim: dt.datetime) -> str:
    def quando(d: dt.datetime) -> str:
        return f"{timezone.localtime(d):%d/%m/%Y às %Hh%M}"

    return "\n\n".join(
        f"Aviso meteorológico n° {a.numero:02d}/{a.ano}\n{a.texto.replace('**', '').strip()}\nInício: {quando(a.vigencia_inicio)}. Fim: {quando(a.vigencia_fim)}."
        for a in AvisoMeteorologico.objects.filter(estado="emitido", vigencia_inicio__lt=fim, vigencia_fim__gt=inicio).order_by("ano", "numero")
    )


def sugerir_briefing(data: dt.date, periodo: str, agora: dt.datetime | None = None) -> dict:
    """{"conteudo": campos preenchidos com o que o painel sabe, "faltas": o que o técnico precisa completar}."""
    from core.informativo_apoio import chuva_atual_cacheada

    agora = agora or timezone.now()
    inicio = timezone.make_aware(dt.datetime.combine(dia_do_briefing(data, periodo), HORA[periodo]))
    fim = inicio + dt.timedelta(hours=12)
    c = dict.fromkeys(CAMPOS, "")
    faltas = ["ventos do cenário atual"]

    ref = min(agora, inicio + dt.timedelta(hours=2))
    ex = extremos(ref - JANELA_EXTREMOS, ref)
    temp = ex["tmax"] if periodo == "noite" else ex["tmin"]
    if temp:
        c["atual_temperatura"] = f"{_numero_pt(temp[0])}°C {inf.nome_bonito(temp[1])}"
    else:
        faltas.append("temperatura registrada")
    if ex["umax"] is not None:
        c["atual_umidade_max"], c["atual_umidade_min"] = f"{ex['umax']:.0f}%", f"{ex['umin']:.0f}%"
    else:
        faltas.append("umidade registrada")
    if abs(agora - inicio) <= dt.timedelta(hours=4):  # a chuva medida é a de agora: não serve para um briefing de outro horário
        c["atual_texto"] = frase_chuva_agora(chuva_atual_cacheada())
    else:
        faltas.append("chuva do cenário atual")

    # Noite (18h às 06h) e manhã (06h às 18h) olham o dia seguinte ao do turno: a mínima da madrugada e a máxima da tarde.
    alvo = data + dt.timedelta(days=1)
    prev = list(Previsao.objects.filter(data=alvo))
    if prev:
        campo = "temperatura_minima" if periodo == "noite" else "temperatura_maxima"
        valor = (min if periodo == "noite" else max)(getattr(p, campo) for p in prev)
        c["futuro_temperatura"] = f"{valor}°C {_nomes(p.regiao for p in prev if getattr(p, campo) == valor)}"
        c["futuro_ventos"] = frase_ventos(prev)
        com_chuva = [p for p in prev if "Chuva" in p.icone]
        raios = any("Raio" in p.icone for p in com_chuva)
        c["futuro_chuvas"] = f"Chuva{' com raios' if raios else ''} {inf.onde(p.regiao for p in com_chuva)}"[:CAMPOS["futuro_chuvas"]] if com_chuva else "Sem chuva significativa"
    else:
        faltas.append(f"previsão de {alvo:%d/%m} (ainda não cadastrada)")
    geral = PrevisaoDia.objects.filter(data=alvo).first()
    c["futuro_texto"] = geral.texto_geral if geral else ""
    if not c["futuro_texto"]:
        faltas.append("texto do cenário futuro")

    c["aviso"] = _avisos(inicio, fim)
    ressacas = AvisoMauTempo.objects.filter(categoria="ressaca", afeta_rj=True, valido_ate__gt=min(agora, inicio), emitido_em__lt=fim).order_by("emitido_em")
    c["ressaca"] = "\n\n".join(f"{a.descricao.strip()}\nVálido até {timezone.localtime(a.valido_ate):%d/%m/%Y às %Hh%M}." for a in ressacas)
    c["severidade"] = frase_riscos("meteorologico", "Nível")
    c["incendio"] = frase_riscos("incendio")
    c["hidrologico"] = frase_riscos("hidrologico")
    c["deslizamento"] = frase_riscos("geologico")
    return {"conteudo": limpar_conteudo(c), "faltas": faltas}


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
