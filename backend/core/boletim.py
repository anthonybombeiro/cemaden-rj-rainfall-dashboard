"""Boletim extraordinário (pedido do usuário, 30/12/2026): o que o painel reúne sozinho e as regras.

- Número, data e hora são automáticos. O número é o maior do ano mais 1 e fica reservado no rascunho; só existe um rascunho por vez.
- Cenário atual e futuro vêm do panorama validado que cobre a hora do boletim.
- Riscos: todos os de `briefing.RISCOS`; risco novo lá entra aqui sozinho.
- Chuva: 24 h (acima de 100 mm; de 50 a 100 mm) ou, à escolha, 1 h (acima de 40 mm). A meteorologia tira dado suspeito só deste boletim e valida.
- Sirenes e alertas saem de `sirenes()` e `alertas()`: são os dois pontos de troca quando os registros próprios existirem.
- Ordem e títulos: os do nº 43/2026, último do grupo do Telegram.
Ao marcar como enviado, tudo fica guardado como saiu. O texto é montado no front (`lib/boletim.ts`). Documentação: docs/boletim-extraordinario.md."""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

from django.db.models import Max, Q
from django.utils import timezone

from core import briefing, livro, panorama, plantao
from core import informativos as inf
from core.models import AlertEvent, BoletimExtraordinario, OcorrenciaPlantao, PanoramaMeteorologico, SireneAcaoTipo
from core.municipios import canonico_ou_original

# Último número usado antes de o painel numerar (boletim nº 43/2026, de 17/12/2026, no grupo do Telegram).
ULTIMO_FORA_DO_PAINEL = {2026: 43}
JANELA_ATIVIDADE = dt.timedelta(hours=24)  # alertas e sirenes: as 24 h até a hora do boletim
TITULO_RISCO = {
    "hidrologico": "Risco hidrológico", "deslizamento": "Risco de deslizamento", "severidade": "Severidade meteorológica", "incendio": "Risco de incêndio florestal",
}
MAX_TEXTO = 4000
MARCA_NIVEL = {"MUITO ALT": "🟣", "ALT": "🔴", "MODERAD": "🟠"}  # como no boletim da equipe, nas cores do painel
# modo -> (horas, [(rótulo, passa no limiar)]), da faixa maior para a menor
MODOS_CHUVA = {
    "24h": (24, [("Acima de 100 mm", lambda v: v > 100), ("Entre 50 e 100 mm", lambda v: 50 <= v <= 100)]),
    "1h": (1, [("Acima de 40 mm", lambda v: v > 40)]),
}


# ---------------------------------------------------------------- número
def proximo_numero(ano: int) -> int:
    maior = BoletimExtraordinario.objects.filter(ano=ano).aggregate(m=Max("numero"))["m"] or 0
    return max(maior, ULTIMO_FORA_DO_PAINEL.get(ano, 0)) + 1


def definir_hora(b: BoletimExtraordinario, quando: dt.datetime) -> None:
    """Data e hora do boletim. Se o rascunho vira o ano, o número recomeça."""
    b.referencia = quando.replace(second=0, microsecond=0)
    b.data = timezone.localdate(b.referencia)
    if b.ano != b.data.year:
        b.ano, b.numero = b.data.year, proximo_numero(b.data.year)


# ---------------------------------------------------------------- cenários
def cenarios(referencia: dt.datetime) -> dict | None:
    """O panorama validado mais recente que vale na hora do boletim."""
    p = PanoramaMeteorologico.objects.filter(inicio__lte=referencia, fim__gt=referencia).order_by("-inicio").first()
    return p and {
        "inicio": timezone.localtime(p.inicio).isoformat(), "fim": timezone.localtime(p.fim).isoformat(), "conteudo": panorama.limpar_conteudo(p.conteudo),
        "por": p.validado_por, "em": timezone.localtime(p.validado_em).isoformat(),
    }


# ---------------------------------------------------------------- chuva
def janela_chuva(b: BoletimExtraordinario) -> tuple[dt.datetime, dt.datetime]:
    fim = b.chuva_fim or b.referencia
    return fim - dt.timedelta(hours=MODOS_CHUVA[b.chuva_modo][0]), fim


def chuva(b: BoletimExtraordinario) -> tuple[list[dict], int]:
    """(faixas, estações com leitura no período: zero quer dizer rede parada, e não falta de chuva). Faixas com os municípios que passaram do limiar, um por linha (a estação de maior valor), com as mesmas estações e somas da aba Acumulados.
    Estação tirada deste boletim sai da conta, e entra a próxima do mesmo município, se também passar."""
    from api.meteorologia_views import _estacoes_rj, _totais_da_janela, nome_regiao, rotulo_fonte  # import tardio: evita ciclo no carregamento

    ini, fim = janela_chuva(b)
    fora = {x["station_id"] for x in b.fora}
    estacoes = _estacoes_rj()
    por: dict[str, dict] = {}
    totais = _totais_da_janela(estacoes, ini, fim)
    for sid, total in totais.items():
        e, valor = estacoes[sid], round(total, 1)
        if sid not in fora and valor > por.get(e["municipio"], {"valor": 0})["valor"]:
            por[e["municipio"]] = {
                "station_id": sid, "municipio": e["municipio"], "estacao": e["estacao"], "regiao": nome_regiao(e["regiao"]), "valor": valor, "fonte_rotulo": rotulo_fonte(e["fonte"], e["municipio"]),
            }
    itens = sorted(por.values(), key=lambda x: (-x["valor"], inf._sem_acento(x["municipio"])))
    return [{"rotulo": rotulo, "itens": [i for i in itens if passa(i["valor"])]} for rotulo, passa in MODOS_CHUVA[b.chuva_modo][1]], len(totais)


def valor_da_estacao(b: BoletimExtraordinario, station_id: int) -> dict | None:
    """{estacao, municipio, valor} na janela do boletim; None se a estação não é das que entram na conta."""
    from api.meteorologia_views import _estacoes_rj, _totais_da_janela

    e = _estacoes_rj().get(station_id)
    if not e:
        return None
    ini, fim = janela_chuva(b)
    return {"estacao": e["estacao"], "municipio": e["municipio"], "valor": round(_totais_da_janela({station_id: e}, ini, fim).get(station_id, 0.0), 1)}


# ---------------------------------------------------------------- sirenes e alertas (pontos de troca)
def sirenes(ini: dt.datetime, fim: dt.datetime) -> tuple[dict[str, str], str]:
    """({"toque": texto, "mobilizadas": texto}, nota da tela): uma linha por município, com a quantidade de sirenes. Teste de manutenção e retorno à
    normalidade não entram. Código do portal ainda sem nome confirmado aparece só na nota."""
    C = SireneAcaoTipo.Categoria
    # "outro" com nome próprio (2 = Retorno à normalidade) é código conhecido que não entra no boletim; só o de nome provisório vira aviso na tela
    categoria = {t.codigo: None if t.categoria == C.OUTRO and "nome a confirmar" not in t.nome else t.categoria for t in SireneAcaoTipo.objects.all()}
    por: dict[str, dict[str, set]] = {}
    eventos = AlertEvent.objects.filter(rule__name="Sirene de alarme tocando", triggered_at__lte=fim).filter(Q(resolved_at__isnull=True) | Q(resolved_at__gt=ini))
    for sid, municipio, valor in eventos.values_list("station_id", "station__municipality", "value"):
        por.setdefault(categoria.get(int(valor), C.OUTRO), {}).setdefault(canonico_ou_original(municipio), set()).add(sid)

    def linhas(cat: str) -> list[str]:
        return [f"{m}: {len(ids):02d} {'sirene' if len(ids) == 1 else 'sirenes'}" for m, ids in sorted(por.get(cat, {}).items(), key=lambda x: inf._sem_acento(x[0]))]

    nota = "Últimas 24 horas, pela leitura do painel. Teste, simulado e retorno à normalidade não entram."
    if C.OUTRO in por:
        nota += f" Fora do texto, código do portal ainda sem nome confirmado: {'; '.join(linhas(C.OUTRO))}."
    return {"toque": "\n".join(linhas(C.AVISO)), "mobilizadas": "\n".join(linhas(C.MOBILIZACAO))}, nota


def alertas(ini: dt.datetime, fim: dt.datetime) -> tuple[dict[str, str], str]:
    """({"idap": texto, "dca": texto}, nota da tela): SMS e TV pela Idap e Cell Broadcast registrados no painel no período: os de Produção → Alertas,
    os do informativo e do aviso, e os avulsos do livro de ocorrências. Simulado não entra."""
    itens = [(e["em"], e["texto"]) for e in livro.envios_idap(ini, fim) if not e["texto"].startswith("Simulado")]
    for o in OcorrenciaPlantao.objects.filter(data__gte=timezone.localdate(ini) - dt.timedelta(days=1), data__lte=timezone.localdate(fim)):
        for x in o.ocorrencias:
            hora = livro.hora_valida(x.get("hora")) if isinstance(x, dict) and x.get("envio") else ""
            if not hora:
                continue
            h = dt.time.fromisoformat(hora)
            dia = o.data + dt.timedelta(days=1) if h < plantao.INICIO_TURNO else o.data  # a madrugada é do dia seguinte ao começo do turno
            em = timezone.make_aware(dt.datetime.combine(dia, h))
            if ini <= em <= fim:
                itens.append((em, str(x.get("texto") or "")))
    por: dict[str, list[str]] = {"idap": [], "dca": []}
    for em, texto in sorted(itens, key=lambda x: x[0]):
        limpo = re.sub(r",? enviado$", "", texto.strip().rstrip("."))
        linha = f"- {limpo} ({timezone.localtime(em):%d/%m, %Hh%M})"
        if "Idap" in limpo:
            por["idap"].append(linha)
        if "Cell Broadcast" in limpo:
            por["dca"].append(linha)
    return {k: "\n".join(v) for k, v in por.items()}, "Entram aqui os envios das últimas 24 horas registrados em Alertas, no informativo, no aviso ou no livro de ocorrências. Confira se falta algum."


# ---------------------------------------------------------------- seções de texto
ATIVIDADES = {
    "idap": "Alerta via Idap", "dca": "Defesa Civil Alerta (DCA/Cell Broadcast)", "toque": "Toque de aviso de chuva", "mobilizadas": "Sirenes mobilizadas",
}


def _com_marca(texto: str) -> str:
    """"Risco ALTO: Piraí." → "🔴 Risco Alto: Piraí." Abaixo de um nível mais alto, "todo o estado" vira "demais municípios"."""
    linhas = []
    for linha in texto.splitlines():
        rotulo, sep, resto = linha.partition(":")
        if linhas:
            resto = resto.replace("todo o estado", "demais municípios")
        marca = next((m for nivel, m in MARCA_NIVEL.items() if nivel in rotulo), "")
        linhas.append(f"{marca} {rotulo.title()}{sep}{resto}" if marca else linha)
    return "\n".join(linhas)


def secoes(b: BoletimExtraordinario) -> list[dict]:
    """Partes de texto, na ordem do boletim: `texto` é o que sai; `painel`, o que o painel sugere agora; `editado`, se alguém mudou."""
    riscos = briefing.riscos_do_painel()
    ini = b.referencia - JANELA_ATIVIDADE
    ordem = [*(c for c in TITULO_RISCO if c in riscos), *(c for c in riscos if c not in TITULO_RISCO)]
    partes = [("risco", c, TITULO_RISCO.get(c, c.replace("_", " ").capitalize()), _com_marca(riscos[c]["texto"]), "", riscos[c]["mapa"]) for c in ordem]
    enviados, nota_alertas = alertas(ini, b.referencia)
    acionadas, nota_sirenes = sirenes(ini, b.referencia)
    atividade = {**{c: (t, nota_alertas) for c, t in enviados.items()}, **{c: (t, nota_sirenes) for c, t in acionadas.items()}}
    partes += [("atividade", c, titulo, *atividade[c], None) for c, titulo in ATIVIDADES.items()]
    return [
        {"grupo": g, "campo": c, "titulo": t, "painel": sugerido, "texto": b.textos.get(c, sugerido), "editado": c in b.textos, "nota": nota, "mapa": mapa}
        for g, c, t, sugerido, nota, mapa in partes
    ]


def campos_de_texto() -> set[str]:
    return {*briefing.RISCOS, *ATIVIDADES}


# ---------------------------------------------------------------- o boletim inteiro
def montar(b: BoletimExtraordinario) -> dict:
    """{panorama, secoes, chuva}: o que saiu, se já foi enviado; senão, o que o painel tem agora."""
    if b.conteudo:
        return b.conteudo
    ini, fim = janela_chuva(b)
    agora, com_leitura = chuva(b)
    v = b.chuva_validada or None
    return {
        "panorama": cenarios(b.referencia), "secoes": secoes(b),
        "chuva": {
            "modo": b.chuva_modo, "inicio": timezone.localtime(ini).isoformat(), "fim": timezone.localtime(fim).isoformat(), "faixas": v["faixas"] if v else agora, "fora": b.fora,
            "validada": v and {"por": v["por"], "em": v["em"]}, "com_leitura": com_leitura, "mudou": bool(v and v["faixas"] != agora),  # leitura que chegou ou foi corrigida depois
        },
    }


ARQUIVO = Path(__file__).resolve().parent / "data" / "telegram_boletins.json"  # só existe durante a importação; não vai para o repositório


def importar_do_arquivo(dry_run: bool = False) -> dict:
    """Usado no servidor: o arquivo é enviado só para a importação e apagado depois."""
    if not ARQUIVO.exists():
        raise FileNotFoundError("Falta o arquivo core/data/telegram_boletins.json.")
    return importar(json.loads(ARQUIVO.read_text(encoding="utf-8-sig")), dry_run)


def importar(itens: list[dict], dry_run: bool = False) -> dict:
    """Boletins antigos do grupo do Telegram, já separados das conversas: [{numero, ano, data AAAA-MM-DD, hora HH:MM, texto}]. Ficam como saíram, só para
    consulta. Repetível: o mesmo dia e hora com o mesmo número não entra duas vezes."""
    existentes = set(BoletimExtraordinario.objects.exclude(texto_original="").values_list("numero", "referencia"))
    novos = []
    for i in itens:
        # postagem: é a única hora que todos têm (o texto traz a sua, às vezes com erro)
        quando = timezone.make_aware(dt.datetime.fromisoformat(f"{i['data']}T{i['hora']}"))
        numero = int(i.get("numero") or 0) or None  # o arquivo traz o número como texto
        if (numero, quando) in existentes or not str(i["texto"]).strip():
            continue
        existentes.add((numero, quando))
        novos.append(BoletimExtraordinario(
            numero=numero, ano=int(i.get("ano") or quando.year), data=quando.date(), referencia=quando, texto_original=i["texto"], enviado_em=quando,
            enviado_por="Grupo do Telegram", criado_por="Grupo do Telegram", atualizado_por="Grupo do Telegram",
        ))
    if not dry_run:
        BoletimExtraordinario.objects.bulk_create(novos, batch_size=100)
    return {"novos": len(novos), "ja_no_painel": len(itens) - len(novos)}
