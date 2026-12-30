"""Panorama meteorológico: previsão de curto prazo (nowcasting) do estado, com cenário atual e cenário futuro.

Os horários fixos são 06 h (vale até as 18 h) e 18 h (vale até as 06 h); o meteorologista pode abrir outro horário quando precisar, com início e fim
livres. O painel sugere a partir das estações e da previsão do dia, com a origem de cada valor, mas não preenche: quem escolhe e valida é o
meteorologista. O briefing do mesmo horário copia o panorama validado.
- Cenário atual: o momento e o que acabou de acontecer (de manhã, a madrugada; no resto do dia, as últimas 3 h).
- Cenário futuro: do início ao fim da validade."""

from __future__ import annotations

import datetime as dt
from collections import Counter

from django.db.models import Max, Min, Q
from django.utils import timezone

from core import informativos as inf
from core.models import Previsao, PrevisaoDia, Reading, Station

# campo -> tamanho máximo (140: cabem sete regiões pelo nome; com mais, a frase vira "todas as regiões, exceto…")
CAMPOS = {
    "atual_temperatura": 60, "atual_ventos": 80, "atual_umidade_max": 10, "atual_umidade_min": 10, "atual_texto": 600,
    "atual_chuvas": 140, "futuro_temperatura": 140, "futuro_ventos": 80, "futuro_chuvas": 140, "futuro_texto": 800,
    "chamada": 60, "atual_icone": 40, "futuro_icone": 40,  # capa do briefing e imagem do tempo de cada cenário (as da previsão)
}
# imagem do tempo -> chamada da capa (de dia, à noite)
CHAMADAS = {
    "ceuClaro": ("Dia de sol e céu claro", "Noite de céu claro"),
    "ceuPoucasNuvens": ("Sol com poucas nuvens", "Noite com poucas nuvens"),
    "ceuParcialmenteNublado": ("Sol entre nuvens", "Noite parcialmente nublada"),
    "ceuParcialmenteNubladoChuva": ("Sol e pancadas de chuva", "Noite com pancadas de chuva"),
    "ceuParcialmenteNubladoChuvaRaios": ("Sol, pancadas de chuva e raios", "Noite com chuva e raios"),
    "ceuNublado": ("Dia nublado", "Noite nublada"),
    "ceuNubladoChuva": ("Dia nublado, com chuva", "Noite nublada, com chuva"),
    "ceuNubladoChuvaRaios": ("Dia de chuva com raios", "Noite de chuva com raios"),
    "ceuEncoberto": ("Céu encoberto", "Noite de céu encoberto"),
    "ceuEncobertoChuva": ("Céu encoberto e chuva", "Noite encoberta, com chuva"),
    "ceuEncobertoChuvaRaio": ("Céu encoberto, chuva e raios", "Noite de chuva com raios"),
}
CALOR_NA_CHAMADA = 37  # máxima a partir da qual a chamada do dia fala do calor
# Mesmas redes da planilha de Tmax/Tmin da equipe: sensores amadores e municipais ficam de fora do extremo do estado.
FONTES_EXTREMOS = ("inmet", "redemet", "alerta_rio")
FAIXA_TEMP = (-5.0, 48.0)
JANELA_EXTREMOS = dt.timedelta(hours=12)
JANELA_CHUVA_AGORA = dt.timedelta(minutes=90)
CHUVA_MINIMA_MM = 1.0  # menos que isso no período não é "registro significativo"
VALIDADE_MAX = dt.timedelta(hours=24)


def limpar_conteudo(dados) -> dict:
    dados = dados if isinstance(dados, dict) else {}
    limpo = {c: str(dados.get(c) or "").strip()[:n] for c, n in CAMPOS.items()}
    for c in ("atual_icone", "futuro_icone"):
        if limpo[c] not in CHAMADAS:
            limpo[c] = ""
    return limpo


def icone_dominante(icones) -> str:
    """Imagem do tempo mais frequente entre as REDECs; no empate, a mais severa (a mesma regra do mapa da previsão)."""
    def severidade(i: str) -> int:
        return (40 if "Raio" in i else 30 if "Chuva" in i else 0) + list(CHAMADAS).index(i)

    cont = Counter(i for i in icones if i in CHAMADAS)
    return max(cont, key=lambda i: (cont[i], severidade(i)), default="")


def sugerir_chamada(icone: str, noite: bool, tmax: int | None = None) -> str:
    """Frase curta da capa do briefing, sobre o cenário futuro."""
    if not icone:
        return ""
    if not noite and tmax is not None and tmax >= CALOR_NA_CHAMADA:
        return "Muito calor, chuva e raios" if "Raio" in icone else "Muito calor e pancadas de chuva" if "Chuva" in icone else "Dia de muito calor"
    return CHAMADAS[icone][noite]


def validade(inicio, fim) -> tuple[dt.datetime, dt.datetime]:
    """Lê e confere o período; levanta ValueError com a mensagem para o usuário."""
    try:
        a, b = (dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) for x in (inicio, fim))
    except ValueError:
        raise ValueError("Informe o início e o fim do panorama.")
    a, b = (timezone.make_aware(x) if timezone.is_naive(x) else x for x in (a, b))
    if not dt.timedelta(0) < b - a <= VALIDADE_MAX:
        raise ValueError("O fim precisa ser depois do início, com no máximo 24 horas.")
    return a, b


def _acumulados(inicio: dt.datetime, fim: dt.datetime) -> tuple[list[tuple[float, str, str]], int]:
    """Maior chuva de cada município no período e a estação, da maior para a menor, e quantas estações tiveram leitura (zero: não dá para dizer que não
    choveu). São as mesmas estações da arte dos acumulados."""
    from api.meteorologia_views import _estacoes_rj, _totais_da_janela  # import tardio: evita ciclo no carregamento

    estacoes = _estacoes_rj()
    por: dict[str, tuple[float, str]] = {}
    totais = _totais_da_janela(estacoes, inicio, fim)
    for sid, mm in totais.items():
        m = estacoes[sid]["municipio"]
        por[m] = max(por.get(m, (0, "")), (mm, estacoes[sid]["estacao"]))
    return sorted(((v, m, estacao) for m, (v, estacao) in por.items() if v >= CHUVA_MINIMA_MM), key=lambda x: (-x[0], x[1])), len(totais)


def _nomes(regioes) -> str:
    return inf.lista_pt([inf.nome_bonito(r) for r in inf._ordenar(regioes)])


def _numero_pt(v: float) -> str:
    return f"{v:.1f}".replace(".", ",").replace(",0", "")


def extremos(inicio: dt.datetime, fim: dt.datetime) -> dict:
    """{tmax, tmin, umax, umin}: maior e menor temperatura e umidade do estado no período, nas redes da planilha de Tmax/Tmin. Cada um é
    (valor, REDEC, id da estação) ou None."""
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
        t, onde = x["reading_type"], (regioes[x["station_id"]], x["station_id"])
        if t in (R.TEMPERATURA_C, R.TEMPERATURA_MAX_C):
            maxs.append((x["mx"], *onde))
        if t in (R.TEMPERATURA_C, R.TEMPERATURA_MIN_C):
            mins.append((x["mn"], *onde))
        if t in (R.UMIDADE_PCT, R.UMIDADE_MAX_PCT):
            umax.append((x["mx"], *onde))
        if t in (R.UMIDADE_PCT, R.UMIDADE_MIN_PCT):
            umin.append((x["mn"], *onde))
    return {"tmax": max(maxs, default=None), "tmin": min(mins, default=None), "umax": max(umax, default=None), "umin": min(umin, default=None)}


def frase_chuva_agora(chuva: dict[str, dict]) -> str:
    """Frase do cenário atual a partir da maior chuva de 1 h de cada REDEC (`informativo_apoio.chuva_atual_por_redec`)."""
    if not chuva:
        return "No momento, não há registros significativos de chuva no estado."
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


def frase_chuva_passada(acumulados: list[tuple[float, str, str]], manha: bool) -> str:
    quando = "Durante a madrugada" if manha else "Nas últimas 3 horas"
    if not acumulados:
        return f"{quando}, não houve registro significativo de chuva."
    maiores = inf.lista_pt([f"{_numero_pt(mm)} mm em {m}" for mm, m, _ in acumulados[:3]])
    return f"{quando}, os maiores acumulados foram de {maiores}." if len(acumulados) > 1 else f"{quando}, o maior acumulado foi de {maiores}."


def sugerir(inicio: dt.datetime, fim: dt.datetime, agora: dt.datetime | None = None) -> dict:
    """O que o painel sabe, para o meteorologista usar ou não: {"conteudo": valor de cada campo, "origem": de onde veio cada um (estação e município, para
    reconhecer a que está fora do padrão), "chuva": a chuva de agora por REDEC (None: panorama de outro horário ou sem leitura), "faltas": o que ele precisa completar}."""
    from core.informativo_apoio import chuva_atual_cacheada

    agora = agora or timezone.now()
    ini, ate = timezone.localtime(inicio), timezone.localtime(fim - dt.timedelta(minutes=1))
    manha = ini.hour < 12
    c = dict.fromkeys(CAMPOS, "")
    origem: dict[str, str] = {}
    chuva: dict[str, dict] | None = None
    faltas = ["ventos do cenário atual"]

    ref = min(agora, inicio + dt.timedelta(hours=2))
    ex = extremos(ref - JANELA_EXTREMOS, ref)
    temp = ex["tmin"] if manha else ex["tmax"]
    medidos = {"atual_temperatura": temp, "atual_umidade_max": ex["umax"], "atual_umidade_min": ex["umin"]}
    nomes = {s["id"]: f"{s['name']} ({s['municipality']}), {s['source__name']}" for s in Station.objects.filter(id__in=[x[2] for x in medidos.values() if x]).values("id", "name", "municipality", "source__name")}
    origem.update({campo: f"{nomes[x[2]]}, últimas 12 h" for campo, x in medidos.items() if x})
    if temp:
        c["atual_temperatura"] = f"{_numero_pt(temp[0])}°C {inf.nome_bonito(temp[1])}"
    else:
        faltas.append("temperatura registrada")
    if ex["umax"] is not None:
        c["atual_umidade_max"], c["atual_umidade_min"] = f"{ex['umax'][0]:.0f}%", f"{ex['umin'][0]:.0f}%"
    else:
        faltas.append("umidade registrada")
    desde = ini.replace(hour=0, minute=0, second=0, microsecond=0) if manha else inicio - dt.timedelta(hours=3)
    if agora >= inicio - dt.timedelta(hours=1):
        # sem nenhuma leitura no período (rede parada), não se afirma que não choveu
        frases = []
        acumulados, com_leitura = _acumulados(desde, min(agora, inicio))
        if com_leitura:
            frases.append(frase_chuva_passada(acumulados, manha))
            origem["atual_texto"] = "; ".join(f"{estacao} ({m}): {_numero_pt(mm)} mm" for mm, m, estacao in acumulados[:3]) or f"Nenhuma das {com_leitura} estações com leitura chegou a {_numero_pt(CHUVA_MINIMA_MM)} mm"
        else:
            faltas.append("chuva registrada antes do panorama")
        if agora - inicio <= dt.timedelta(hours=4):  # a chuva "de agora" não serve para um panorama de outro horário
            medindo = _acumulados(agora - JANELA_CHUVA_AGORA, agora)[1]
            maior = None
            if medindo:
                chuva = chuva_atual_cacheada()
                maior = next((r for r in ("Muito forte", "Forte", "Moderada", "Fraca") if any(x["rotulo"] == r for x in chuva.values())), None)
                frases.append(frase_chuva_agora(chuva))
                c["atual_chuvas"] = f"Chuva {maior.lower()} {inf.onde([r for r, x in chuva.items() if x['rotulo'] == maior])}" if maior else "Sem chuva significativa"
                origem["atual_chuvas"] = "; ".join(f"{x['estacao']} ({x['municipio']}): {_numero_pt(x['max_1h_mm'])} mm em 1 h" for x in chuva.values() if x["rotulo"] == maior) or f"Nenhuma das {medindo} estações com leitura agora marca chuva"
            else:
                faltas.append("chuva de agora")
            # O painel não mede nuvens: usa a imagem prevista para o dia, com ou sem chuva conforme o que está sendo medido.
            previsto = icone_dominante(Previsao.objects.filter(data=ini.date()).values_list("icone", flat=True)).split("Chuva")[0]
            c["atual_icone"] = (f"{previsto if previsto in ('ceuParcialmenteNublado', 'ceuEncoberto') else 'ceuNublado'}Chuva") if maior else previsto if medindo else ""
            origem["atual_icone"] = f"Previsão de {ini:%d/%m} e a chuva medida agora; o painel não mede nuvens"
        c["atual_texto"] = " ".join(frases)[: CAMPOS["atual_texto"]]
    else:
        faltas.append("chuva do cenário atual")

    # Validade que vira a noite: a mínima da madrugada seguinte. No mesmo dia: a máxima da tarde.
    alvo = ate.date()
    vira = alvo != ini.date()
    prev = list(Previsao.objects.filter(data=alvo))
    if prev:
        campo = "temperatura_minima" if vira else "temperatura_maxima"
        valor = (min if vira else max)(getattr(p, campo) for p in prev)
        origem.update(dict.fromkeys(("futuro_temperatura", "futuro_ventos", "futuro_chuvas", "futuro_icone"), f"Previsão de {alvo:%d/%m}, por região"))
        origem["chamada"] = "Tirada da imagem do cenário futuro"
        c["futuro_temperatura"] = f"{valor}°C {_nomes(p.regiao for p in prev if getattr(p, campo) == valor)}"
        c["futuro_ventos"] = frase_ventos(prev)
        c["futuro_icone"] = icone_dominante(p.icone for p in prev)
        c["chamada"] = sugerir_chamada(c["futuro_icone"], vira, None if vira else valor)
        com_chuva = [p for p in prev if "Chuva" in p.icone]
        raios = any("Raio" in p.icone for p in com_chuva)
        c["futuro_chuvas"] = f"Chuva{' com raios' if raios else ''} {inf.onde(p.regiao for p in com_chuva)}" if com_chuva else "Sem chuva significativa"
    else:
        faltas.append(f"previsão de {alvo:%d/%m} (ainda não cadastrada)")
    geral = PrevisaoDia.objects.filter(data=alvo).first()
    c["futuro_texto"] = geral.texto_geral if geral else ""
    if c["futuro_texto"]:
        origem["futuro_texto"] = f"Texto geral da previsão de {alvo:%d/%m}"
    else:
        faltas.append("texto do cenário futuro")
    conteudo = limpar_conteudo(c)
    return {"conteudo": conteudo, "origem": {k: v for k, v in origem.items() if conteudo[k]}, "chuva": chuva, "faltas": faltas}
