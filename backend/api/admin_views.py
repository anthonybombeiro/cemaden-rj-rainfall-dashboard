"""
Endpoint de operações administrativas via HTTP — existe só porque o plano
compartilhado do HostGator não dá acesso a shell (confirmado: "Shell
access is not enabled on your account"), então não há como rodar
`python manage.py migrate`/`ingest` por SSH. Isso permite disparar essas
mesmas ações via um POST autenticado por segredo — chamado manualmente
uma vez para o setup inicial (migrate) e depois pelos Cron Jobs do cPanel
(curl) para a ingestão periódica.

Deliberadamente uma lista BRANCA fixa de ações (nunca comando arbitrário):
  - "migrate": roda as migrations do Django
  - "collectstatic": coleta arquivos estáticos (admin do Django)
  - "ingest": roda um conector específico (source obrigatório, tem que
    estar no REGISTRY de ingestion/connectors)
  - "sync_risk_alerts": roda ingestion/connectors/cemaden_rj_alertas.py
    (alertas oficiais de risco da Defesa Civil-RJ — não é um conector
    Station/Reading, por isso não está no REGISTRY normal)
  - "sync_avisos_mau_tempo": roda ingestion/connectors/marinha_avisos.py
    (avisos de mau tempo da Marinha/SMM para as áreas CHARLIE e DELTA —
    também fora do REGISTRY normal, mesmo motivo do sync_risk_alerts)
  - "sync_sirenes": roda ingestion/connectors/cemaden_rj_sirenes.py (as
    225 sirenes de alerta/alarme da CEMADEN-RJ, via API autenticada —
    também fora do REGISTRY normal, porque além de Station/Reading isso
    também cria/resolve AlertEvent de acionamento)
  - "delete_stations": apaga estações de UMA fonte cujo external_id
    bate com um filtro — usado pra limpar registros órfãos quando um
    conector muda o jeito de calcular o external_id (ex: cemaden_mctic já
    trocou duas vezes: chave sintética "cidade|nome" → código oficial
    tipo "330580216A" → id numérico do CEMADEN nacional; a cada troca as
    antigas ficam órfãs, nunca mais recebem leitura). Exige source +
    (external_id_contains e/ou external_id_regex) — nunca apaga a fonte
    inteira sem pelo menos um desses dois filtros.
  - "purge_readings": apaga leituras de UM tipo de UMA fonte a partir de
    um timestamp (ISO) — usado pra migração quando o SIGNIFICADO de um
    valor já armazenado muda (ex: 2026-09-23, Wunderground/Plugfield
    passaram de "total corrido do dia" pra "balde por intervalo" — as
    leituras de HOJE gravadas antes da mudança ficam contaminando a soma
    como se fossem baldes, gerando acumulado absurdo). Exige source +
    reading_type + since (formato "YYYY-MM-DDTHH:MM:SS", sempre UTC).
  - "create_user": cria (ou reseta a senha/papel de) uma conta de login do
    painel — necessário porque o painel inteiro passou a exigir login
    (2026-09-23) e o HostGator não dá shell pra rodar
    `createsuperuser`/`changepassword`. Exige username + password + role
    ("admin" ou "operador"); "admin" vira `is_superuser=True` (também
    entra no /admin/ do Django, que exige `is_staff`) e "operador" vira
    usuário comum (só entra no painel, não no /admin/). Rodar de novo com
    o mesmo username ATUALIZA a senha/papel em vez de duplicar conta.

Diagnósticos READ-ONLY (ex: custo de paginação de /api/stations/) NÃO
entram aqui — ficam em endpoints protegidos por sessão/`is_superuser`
normal (ver `StationViewSet.diagnostico` em `views.py`), não pelo segredo
compartilhado: evita precisar materializar o `ADMIN_TRIGGER_SECRET` de
produção (que só existe no `.env` do servidor) só pra rodar uma consulta.
"""

from __future__ import annotations

import io
import logging

from django.conf import settings
from django.core.management import call_command
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger("ingestion")

ACOES_PERMITIDAS = {
    "migrate",
    "collectstatic",
    "ingest",
    "sync_risk_alerts",
    "sync_avisos_mau_tempo",
    "sync_sirenes",
    "delete_stations",
    "purge_readings",
    "create_user",
    "normalize_municipios",
    "populate_sirene_ref",
    "analise_chuva_qc",
    "snapshot_precip",
    "analise_funcionamento",
    "analise_negativos",
    "cotas_hidro",
    "teste_dsat",
    "teste_redemet",
    "sync_floodhub",
    "sync_simcosta",
    "floodhub_pares",
    "floodhub_proximas",
    "auditoria_precip",
    "floodhub_validacao",
    "macae_portal",
    "importar_contatos",
}


class AdminOpsView(APIView):
    """POST /api/admin/run/
    Headers: X-Admin-Secret: <ADMIN_TRIGGER_SECRET>
    Body: {"action": "migrate"} | {"action": "collectstatic"} |
          {"action": "ingest", "source": "inmet"}
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]

    def post(self, request):
        secret_esperado = getattr(settings, "ADMIN_TRIGGER_SECRET", "")
        secret_recebido = request.headers.get("X-Admin-Secret", "")
        if not secret_esperado or secret_recebido != secret_esperado:
            logger.warning("Tentativa de acionar /api/admin/run/ com segredo inválido/ausente.")
            return Response({"detail": "Não autorizado."}, status=401)

        action = (request.data or {}).get("action")
        if action not in ACOES_PERMITIDAS:
            return Response(
                {"detail": f"Ação inválida. Permitidas: {sorted(ACOES_PERMITIDAS)}"}, status=400
            )

        saida = io.StringIO()
        try:
            if action == "migrate":
                call_command("migrate", interactive=False, stdout=saida, stderr=saida)
            elif action == "collectstatic":
                call_command("collectstatic", interactive=False, verbosity=1, stdout=saida, stderr=saida)
            elif action == "ingest":
                from ingestion.connectors import REGISTRY, get_connector

                source = (request.data or {}).get("source")
                if source not in REGISTRY:
                    return Response(
                        {"detail": f"source inválido. Disponíveis: {sorted(REGISTRY)}"}, status=400
                    )
                resultado = get_connector(source).run()
                saida.write(resultado.summary())
                if source in ("niteroi", "cemaden_mctic"):  # carona (cron de 5 min): mantém as sirenes em dia se a linha dedicada for revertida
                    from .refresh_views import sincronizar_sirenes_se_vencido

                    sir = sincronizar_sirenes_se_vencido()
                    if sir is not None:
                        saida.write(f"\n  sirenes (carona): {sir}")
                if source == "niteroi":  # carona (cron de 5 min, 280 s): balneabilidade e águas interiores do INEA (a cada 3 h)
                    from ingestion import seirhi

                    try:
                        aguas = seirhi.sincronizar_se_vencido()
                    except Exception as exc:  # noqa: BLE001 - a carona nunca derruba a ingestão de Niterói
                        logger.exception("Falha na carona do SEIRHI")
                        aguas = f"falhou ({exc.__class__.__name__})"
                    if aguas is not None:
                        saida.write(f"\n  SEIRHI (carona): {aguas}")
                if source == "niteroi":  # carona: guarda as últimas leituras de raios da RINDAT para a barra do tempo do mapa
                    from ingestion import rindat_historico

                    try:
                        raios = rindat_historico.sincronizar()
                    except Exception as exc:  # noqa: BLE001 - a carona nunca derruba a ingestão de Niterói
                        logger.exception("Falha na carona da RINDAT")
                        raios = f"falhou ({exc.__class__.__name__})"
                    if raios is not None:
                        saida.write(f"\n  RINDAT (carona): {raios}")
                if source == "redemet":  # carona (cron de 15 min, 120 s): lê um lote da ANA em rodízio; não depende de cron próprio
                    from ingestion.connectors import ana_hidroweb

                    try:
                        saida.write("\n  ana (carona): " + ana_hidroweb.AnaHidroWebConnector().run().summary())
                    except Exception as exc:  # noqa: BLE001 - a carona nunca derruba a ingestão da REDEMET
                        logger.exception("Falha na carona da ANA")
                        saida.write(f"\n  ana (carona): falhou ({exc.__class__.__name__})")
                if source == "plugfield":  # carona (cron de 15 min): reconcilia baldes duplicados dos últimos 2 dias (no máximo 1x/30 min)
                    from core import limpeza_baldes

                    rec = limpeza_baldes.reconciliar_se_for_hora()
                    if rec is not None:
                        saida.write(f"\n  reconciliação de baldes: {rec}")
                if source in ("inea", "redemet"):  # carona (cron de 15 min): mantém o NM automático em dia (a cada 10 min no máximo)
                    from core import nm_automatico

                    nm = nm_automatico.sincronizar_se_vencido(10)
                    if nm is not None:
                        saida.write(f"\n  nm automático: {nm}")
                if source == "cemaden_mctic":  # carona (cron de 5 min, 120 s; o do INEA tem só 25 s, pouco para enviar e-mail): previsão atrasada e fechamento do plantão
                    from core import fechamento_plantao, pontualidade_previsao

                    for nome, robo in (("previsão", pontualidade_previsao), ("fechamento do plantão", fechamento_plantao)):
                        try:
                            feito = robo.verificar()
                            if feito is not None:
                                saida.write(f"\n  {nome}: {feito}")
                        except Exception as exc:  # noqa: BLE001 - a carona nunca derruba a ingestão
                            logger.exception("Falha na carona do robô: %s", nome)
                            saida.write(f"\n  {nome} (carona): falhou ({exc.__class__.__name__})")
                if source == "redemet":  # carona (cron de 15 min): grava a verificação Previsto × Observado de ontem (depois das 00h20 e de novo depois das 06h)
                    try:
                        from core import verificacao

                        vv = verificacao.gravar_ontem_se_pendente()
                        if vv is not None:
                            saida.write(f"\n  {vv}")
                    except Exception as exc:  # noqa: BLE001 - a carona nunca derruba a ingestão da REDEMET
                        logger.exception("Falha na carona da verificação")
                        saida.write(f"\n  verificação (carona): falhou ({exc.__class__.__name__})")
                if source == "inea":  # carona (cron de 15 min): atualiza o Google Flood Hub a cada 30 min
                    from ingestion import floodhub as floodhub_mod

                    fh = floodhub_mod.sync_se_vencido(30)
                    if fh is not None:
                        saida.write(f"\n  floodhub: {fh}")
                    from ingestion import simcosta as simcosta_mod

                    bo = simcosta_mod.sync_se_vencido(35)
                    if bo is not None:
                        saida.write(f"\n  boias SiMCosta: {bo}")
                for erro in resultado.errors:
                    saida.write(f"\n  - {erro}")
            elif action == "sync_risk_alerts":
                from ingestion.connectors import cemaden_rj_alertas

                resultado = cemaden_rj_alertas.sync()
                saida.write(resultado.summary())
                from core import nm_automatico

                nm = nm_automatico.sincronizar_se_vencido(0)  # os mapas de risco acabaram de mudar: aplica a automação do NM
                if nm is not None:
                    saida.write(f"\n  nm automático: {nm}")
            elif action == "sync_avisos_mau_tempo":
                from ingestion.connectors import marinha_avisos

                resultado = marinha_avisos.sync()
                saida.write(resultado.summary())
            elif action == "normalize_municipios":
                call_command("normalize_municipios", stdout=saida, stderr=saida)
            elif action == "populate_sirene_ref":
                call_command("populate_sirene_ref", stdout=saida, stderr=saida)
            elif action == "sync_sirenes":
                from ingestion.connectors import cemaden_rj_sirenes

                resultado = cemaden_rj_sirenes.sync()
                saida.write(resultado.summary())
            elif action == "delete_stations":
                import re as re_module

                from core.models import Station

                source = (request.data or {}).get("source")
                contains = (request.data or {}).get("external_id_contains")
                regex = (request.data or {}).get("external_id_regex")
                if not source or not (contains or regex):
                    return Response(
                        {
                            "detail": (
                                "delete_stations exige 'source' e pelo menos um de "
                                "'external_id_contains' / 'external_id_regex'."
                            )
                        },
                        status=400,
                    )
                # Filtra em Python, não em SQL: o MySQL 5.7 de produção não
                # tem REGEXP_LIKE (só chegou no 8.0.4+), que é o que o
                # Django gera por baixo de __regex/__iregex nesse servidor
                # — dá erro "(1305, 'FUNCTION ...REGEXP_LIKE does not
                # exist')" mesmo pedindo a variante case-sensitive. Buscar
                # os pares (id, external_id) e filtrar aqui evita depender
                # de qual dialeto de regex o banco tem disponível.
                candidatos = Station.objects.filter(source__slug=source).values_list("id", "external_id")
                padrao = re_module.compile(regex) if regex else None

                def _bate(external_id: str) -> bool:
                    # AND entre os filtros informados — igual ao .filter()
                    # encadeado que isso substitui: se os dois vierem, os
                    # dois precisam bater, não é OU.
                    if contains and contains not in external_id:
                        return False
                    if padrao and not padrao.search(external_id):
                        return False
                    return True

                ids_para_apagar = [pk for pk, external_id in candidatos if _bate(external_id)]
                apagadas, _ = Station.objects.filter(pk__in=ids_para_apagar).delete()
                saida.write(f"objetos apagados (estação + leituras em cascata): {apagadas}")
            elif action == "purge_readings":
                import datetime as dt_module

                from core.models import Reading

                source = (request.data or {}).get("source")
                reading_type = (request.data or {}).get("reading_type")
                since_str = (request.data or {}).get("since")
                if not source or not reading_type or not since_str:
                    return Response(
                        {"detail": "purge_readings exige 'source', 'reading_type' e 'since' (ISO, UTC)."},
                        status=400,
                    )
                try:
                    since = dt_module.datetime.fromisoformat(since_str).replace(tzinfo=dt_module.timezone.utc)
                except ValueError:
                    return Response({"detail": f"'since' inválido: {since_str!r}"}, status=400)
                apagadas, _ = Reading.objects.filter(
                    station__source__slug=source, reading_type=reading_type, timestamp__gte=since
                ).delete()
                saida.write(f"leituras apagadas: {apagadas}")
            elif action == "analise_chuva_qc":
                # SOMENTE LEITURA (03/10/2026): distribuição dos baldes de chuva
                # de uma fonte p/ calibrar os limites de core/qualidade.py.
                import datetime as dt_module
                import json as json_module
                import statistics
                from collections import defaultdict

                from django.utils import timezone

                from core.models import Reading

                source = (request.data or {}).get("source") or "cemaden_mctic"
                dias = int((request.data or {}).get("dias") or 30)
                desde = timezone.now() - dt_module.timedelta(days=dias)
                linhas = list(
                    Reading.objects.filter(
                        station__source__slug=source, reading_type="chuva_mm", timestamp__gte=desde
                    ).values_list("station_id", "station__municipality", "timestamp", "value")
                )
                valores = sorted(v for _, _, _, v in linhas)
                n = len(valores)

                def pct(q):
                    return valores[min(n - 1, int(q * n))] if n else None

                nao_zero = [v for v in valores if v > 0]
                rel = {
                    "leituras": n,
                    "periodo_dias": dias,
                    "estacoes": len({sid for sid, _, _, _ in linhas}),
                    "nao_zero": len(nao_zero),
                    "percentis_todos": {q: pct(q) for q in (0.5, 0.9, 0.99, 0.999)},
                    "percentis_chuva_nao_zero": {
                        q: (nao_zero[min(len(nao_zero) - 1, int(q * len(nao_zero)))] if nao_zero else None)
                        for q in (0.5, 0.9, 0.99, 0.999)
                    },
                    "maior": valores[-5:] if n else [],
                    "acima_de": {str(t): sum(1 for v in valores if v > t) for t in (5, 8, 10, 12, 15, 20, 30, 50)},
                }
                # Vizinhança: leituras >= 8 mm comparadas com a mediana das demais
                # estações do MESMO município e MESMO horário (arredondado a 10 min).
                por_mun_hora = defaultdict(list)
                for sid, mun, ts, v in linhas:
                    chave = (mun, ts.replace(minute=ts.minute - ts.minute % 10, second=0, microsecond=0))
                    por_mun_hora[chave].append((sid, v))
                isolados, com_apoio, sem_vizinha = [], 0, 0
                for sid, mun, ts, v in linhas:
                    if v < 8:
                        continue
                    chave = (mun, ts.replace(minute=ts.minute - ts.minute % 10, second=0, microsecond=0))
                    outras = [x for s2, x in por_mun_hora[chave] if s2 != sid]
                    if not outras:
                        sem_vizinha += 1
                    elif statistics.median(outras) >= 0.3 * v or max(outras) >= 0.5 * v:
                        com_apoio += 1
                    else:
                        isolados.append((sid, mun, ts.isoformat(), v, round(max(outras), 1)))
                rel["vizinhanca_ge_8mm"] = {
                    "total": sum(1 for *_, v in linhas if v >= 8),
                    "com_apoio_de_vizinha": com_apoio,
                    "sem_vizinha_no_horario": sem_vizinha,
                    "isoladas": len(isolados),
                    "amostra_isoladas(id,mun,ts,valor,max_vizinhas)": isolados[:15],
                }
                # Sensor travado: >= 6 leituras consecutivas iguais e > 0 numa estação.
                por_est = defaultdict(list)
                for sid, mun, ts, v in linhas:
                    por_est[sid].append((ts, v))
                travadas = []
                for sid, seq in por_est.items():
                    seq.sort()
                    run, ant = 0, None
                    for ts, v in seq:
                        if v > 0 and v == ant:
                            run += 1
                        else:
                            if run >= 5:
                                travadas.append((sid, ant, run + 1))
                            run = 0
                        ant = v
                    if run >= 5:
                        travadas.append((sid, ant, run + 1))
                rel["sequencias_iguais_ge_6"] = {"quantidade": len(travadas), "amostra(id,valor,tamanho)": travadas[:10]}
                saida.write(json_module.dumps(rel, ensure_ascii=False, default=str))
            elif action == "macae_portal":
                # SOMENTE LEITURA (05/11): lista TODAS as estações do portal de Macaé (internas e
                # weather.com) com tipo, online e hora da última leitura, p/ comparar com a nossa tabela.
                import json as json_module

                from ingestion.connectors import macae_ufrj as mu

                sessao = mu._login()
                feats = mu._buscar_geojson(sessao) if sessao else []
                linhas = []
                for f in feats:
                    pr = f.get("properties") or {}
                    inf = pr.get("estacao") or {}
                    ul = pr.get("ultimaLeitura") or {}
                    linhas.append({"id": inf.get("id"), "nome": inf.get("descricao"), "tipo": inf.get("tipo"),
                                   "online": inf.get("online"), "ativa": inf.get("ativa"),
                                   "pws": inf.get("weathercom_station_id"), "ultima": ul.get("datahora")})
                saida.write(json_module.dumps(linhas, ensure_ascii=False, default=str))
            elif action == "snapshot_precip":
                # SOMENTE LEITURA: nossos acumulados (os mesmos da tabela de
                # Precipitação) por estação de uma fonte, p/ comparar com o oficial.
                import json as json_module

                from api.views import StationViewSet
                from core.models import Reading, Station

                source = (request.data or {}).get("source")
                if not source:
                    return Response({"detail": "snapshot_precip exige 'source'."}, status=400)
                estacoes = list(Station.objects.filter(source__slug=source))
                calc = {e["id"]: e for e in StationViewSet()._calcular_precipitacao(estacoes, usar_oficiais=False)}
                linhas = []
                for st in estacoes:
                    c = calc.get(st.id) or {}
                    n = Reading.objects.filter(station=st, reading_type="chuva_mm").count()
                    linhas.append(
                        {
                            "id": st.id, "ext": st.external_id, "nome": st.name, "mun": st.municipality,
                            "atualizado": c.get("updated_at"), "n_leituras_chuva": n,
                            "agora": c.get("chuva_agora_mm"), "1h": c.get("acumulado_1h_mm"),
                            "24h": c.get("acumulado_24h_mm"), "96h": c.get("acumulado_96h_mm"),
                            "hoje": c.get("acumulado_hoje_mm"),
                        }
                    )
                saida.write(json_module.dumps(linhas, ensure_ascii=False, default=str))
            elif action == "analise_funcionamento":
                # SOMENTE LEITURA: funcionamento real das estações de uma fonte
                # (última leitura, cobertura nos últimos N dias, maior lacuna,
                # variáveis presentes).
                import datetime as dt_module
                import json as json_module
                from collections import defaultdict

                from django.db.models import Count
                from django.utils import timezone

                from core.models import Reading, Station

                source = (request.data or {}).get("source")
                dias = int((request.data or {}).get("dias") or 7)
                if not source:
                    return Response({"detail": "analise_funcionamento exige 'source'."}, status=400)
                agora = timezone.now()
                desde = agora - dt_module.timedelta(days=dias)
                estacoes = {st.id: st for st in Station.objects.filter(source__slug=source)}
                tipos = defaultdict(dict)
                for sid, rt, n in (
                    Reading.objects.filter(station_id__in=list(estacoes), timestamp__gte=desde)
                    .values_list("station_id", "reading_type")
                    .annotate(n=Count("id"))
                ):
                    tipos[sid][rt] = n
                ts_por = defaultdict(list)
                for sid, ts in Reading.objects.filter(
                    station_id__in=list(estacoes), timestamp__gte=desde, reading_type__in=["temperatura_c", "chuva_mm"]
                ).values_list("station_id", "timestamp"):
                    ts_por[sid].append(ts)
                linhas = []
                for sid, st in estacoes.items():
                    ts = sorted(set(ts_por.get(sid, [])))
                    gaps = [(b - a).total_seconds() / 60 for a, b in zip(ts, ts[1:])]
                    ultima = (
                        Reading.objects.filter(station_id=sid).order_by("-timestamp").values_list("timestamp", flat=True).first()
                    )
                    primeira = (
                        Reading.objects.filter(station_id=sid).order_by("timestamp").values_list("timestamp", flat=True).first()
                    )
                    mediana = sorted(gaps)[len(gaps) // 2] if gaps else None
                    linhas.append(
                        {
                            "id": sid, "ext": st.external_id, "nome": st.name, "mun": st.municipality,
                            "status": st.status, "primeira": primeira, "ultima": ultima,
                            "idade_ultima_h": round((agora - ultima).total_seconds() / 3600, 1) if ultima else None,
                            "instantes_%dd" % dias: len(ts),
                            "intervalo_mediano_min": round(mediana, 1) if mediana else None,
                            "maior_lacuna_h": round(max(gaps) / 60, 1) if gaps else None,
                            "tipos": tipos.get(sid, {}),
                            "codigo": (st.raw_metadata or {}).get("cod_estacao") or (st.raw_metadata or {}).get("codigo"),
                        }
                    )
                saida.write(json_module.dumps(linhas, ensure_ascii=False, default=str))
            elif action == "analise_negativos":
                # SOMENTE LEITURA: leituras de chuva negativas (valores-sentinela de
                # "sem dado") por fonte — contagem, valores mais comuns, estações e datas.
                import json as json_module
                from collections import Counter

                from core.models import Reading

                source = (request.data or {}).get("source")
                qs = Reading.objects.filter(reading_type="chuva_mm", value__lt=0)
                if source:
                    qs = qs.filter(station__source__slug=source)
                por_fonte = Counter()
                valores = Counter()
                por_estacao = Counter()
                datas = []
                for slug, nome, ts, v in qs.values_list("station__source__slug", "station__name", "timestamp", "value"):
                    por_fonte[slug] += 1
                    valores[round(v, 2)] += 1
                    por_estacao[nome] += 1
                    datas.append(ts)
                saida.write(
                    json_module.dumps(
                        {
                            "total": sum(por_fonte.values()),
                            "por_fonte": dict(por_fonte),
                            "valores_mais_comuns": valores.most_common(8),
                            "estacoes_mais_afetadas": por_estacao.most_common(8),
                            "primeira": min(datas) if datas else None,
                            "ultima": max(datas) if datas else None,
                        },
                        ensure_ascii=False,
                        default=str,
                    )
                )
            elif action == "cotas_hidro":
                # SOMENTE LEITURA: cotas e inventário das estações hidrológicas (nome opcional filtra).
                import json as json_module

                from core.models import Station

                filtro = ((request.data or {}).get("nome") or "").strip()
                qs = Station.objects.filter(cota__isnull=False).select_related("cota", "source")
                if filtro:
                    qs = qs.filter(name__icontains=filtro)
                linhas = [
                    {
                        "id": st.id, "nome": st.name, "fonte": st.source.slug, "mun": st.municipality,
                        "rio": st.rio_monitorado, "regiao_hidro": st.regiao_hidrografica, "bacia": st.bacia,
                        "atencao": st.cota.atencao_cm, "alerta": st.cota.alerta_cm,
                        "inundacao": st.cota.inundacao_cm, "extrema": st.cota.extrema_cm,
                        "cota_rio": st.cota.rio, "ref": st.cota.codigo_referencia, "obs": st.cota.observacao,
                        "atualizado_em": st.cota.atualizado_em,
                    }
                    for st in qs.order_by("name")
                ]
                saida.write(json_module.dumps(linhas, ensure_ascii=False, default=str))
            elif action == "teste_dsat":
                # SOMENTE LEITURA: tempo e erro de cada passo da consulta ao CPTEC/DSAT a partir do servidor.
                import json as json_module
                import time as time_module

                from . import dsat_imagery_views as dsat

                res = {}
                tipo = (request.data or {}).get("tipo") or "truecolor"
                produto, prefixo, _ = dsat.PRODUTOS[tipo]
                try:
                    t0 = time_module.time()
                    q = dsat._quadros(produto, prefixo, 6)
                    res["quadros"] = {"n": len(q), "ultimo": str(q[-1]) if q else None, "s": round(time_module.time() - t0, 1)}
                    if q:
                        t0 = time_module.time()
                        res["bounds"] = {"v": dsat._bounds(produto, prefixo, q[-1]), "s": round(time_module.time() - t0, 1)}
                except Exception as exc:  # noqa: BLE001
                    res["erro"] = f"{type(exc).__name__}: {exc}"
                saida.write(json_module.dumps(res, ensure_ascii=False, default=str))
            elif action == "teste_redemet":
                # SOMENTE LEITURA: GET na API-REDEMET (/produtos/...) com a chave do servidor (nunca exibida).
                import json as json_module

                import requests as requests_module
                from django.conf import settings as settings_module

                res = {}
                for caminho in ((request.data or {}).get("caminhos") or [])[:12]:
                    if not str(caminho).startswith("/produtos/"):
                        res[caminho] = "só /produtos/ é permitido"
                        continue
                    try:
                        r = requests_module.get(
                            "https://api-redemet.decea.mil.br" + caminho,
                            headers={"X-Api-Key": settings_module.REDEMET_API_KEY}, timeout=25,
                        )
                        res[caminho] = {"status": r.status_code, "corpo": r.text[:700]}
                    except Exception as exc:  # noqa: BLE001
                        res[caminho] = f"{type(exc).__name__}: {exc}"
                saida.write(json_module.dumps(res, ensure_ascii=False))
            elif action == "sync_simcosta":
                import json as json_module

                from ingestion import simcosta

                horas = int((request.data or {}).get("horas") or 26)
                saida.write(json_module.dumps(simcosta.sync(horas=min(max(horas, 1), 24 * 30)), ensure_ascii=False))
            elif action == "sync_floodhub":
                import json as json_module

                from ingestion import floodhub

                resumo = floodhub.sync(forcar_metadados=bool((request.data or {}).get("forcar")))
                saida.write(json_module.dumps(resumo, ensure_ascii=False))
            elif action == "floodhub_pares":
                # SOMENTE LEITURA: postos do Flood Hub casados com estações nossas (para revisão)
                import json as json_module

                from core.models import FloodHubGauge

                linhas = [
                    {
                        "gauge": g.gauge_id, "posto": g.site_name or g.river, "mun": g.municipio, "fonte": g.source,
                        "verificado": g.quality_verified, "estacao_id": g.estacao_id, "estacao": g.estacao.name,
                        "fonte_estacao": g.estacao.source.slug, "km": round(g.distancia_estacao_km or 0, 2),
                        "rio_estacao": g.estacao.rio_monitorado,
                    }
                    for g in FloodHubGauge.objects.filter(estacao__isnull=False).select_related("estacao", "estacao__source")
                ]
                saida.write(json_module.dumps(linhas, ensure_ascii=False))
            elif action == "floodhub_proximas":
                # SOMENTE LEITURA: estações hidrológicas nossas mais próximas de cada posto verificado do Flood Hub
                import json as json_module

                from core.models import FloodHubGauge, Station
                from ingestion.floodhub import _km

                raio = float((request.data or {}).get("raio") or 25)
                hidro = list(Station.objects.filter(cota__isnull=False).select_related("source"))
                saida_l = []
                for g in FloodHubGauge.objects.filter(quality_verified=True):
                    viz = sorted(
                        ((round(_km(g.latitude, g.longitude, s.latitude, s.longitude), 1), s) for s in hidro),
                        key=lambda t: t[0],
                    )
                    saida_l.append({
                        "gauge": g.gauge_id, "posto": g.site_name, "rio": g.river, "mun": g.municipio,
                        "lat": g.latitude, "lon": g.longitude,
                        "proximas": [
                            {"km": d, "id": s.id, "nome": s.name, "rio": s.rio_monitorado, "mun": s.municipality, "fonte": s.source.slug}
                            for d, s in viz if d <= raio
                        ][:4],
                    })
                saida.write(json_module.dumps(saida_l, ensure_ascii=False))
            elif action == "auditoria_precip":
                # SOMENTE LEITURA: coerência dos dados da tabela geral de Precipitação, por fonte
                import json as json_module
                from collections import defaultdict

                from core.models import Reading, Station
                from django.utils import timezone as tz

                from .views import StationViewSet

                vs = StationViewSet()
                est = list(
                    Station.objects.select_related("source")
                    .filter(readings__reading_type=Reading.ReadingType.CHUVA_MM)
                    .distinct()
                )
                oficial = {e["id"]: e for e in vs._calcular_precipitacao(est, usar_oficiais=True)}
                nosso = {e["id"]: e for e in vs._calcular_precipitacao(est, usar_oficiais=False)}
                agora = tz.now()
                por_fonte = defaultdict(lambda: defaultdict(int))
                exemplos = defaultdict(list)
                pares = ("5min", "10min", "15min", "30min", "1h", "2h", "3h", "4h", "6h", "12h", "24h", "36h", "48h", "72h", "96h", "168h")
                for sid, e in oficial.items():
                    f = e["source"]
                    m = por_fonte[f]
                    m["estacoes"] += 1
                    atraso_h = None if not e["updated_at"] else (agora - e["updated_at"]).total_seconds() / 3600
                    if atraso_h is None:
                        m["sem_leitura"] += 1
                    elif atraso_h > 1:
                        m["atrasada_1h"] += 1
                    if atraso_h is not None and atraso_h > 24:
                        m["atrasada_24h"] += 1
                    m["oficial_aplicado"] += int(bool(e.get("acumulados_oficiais")))
                    seq = [(k, e.get(f"acumulado_{k}_mm")) for k in pares]
                    ordem_ok = True
                    for (ka, va), (kb, vb) in zip(seq, seq[1:]):
                        if va is not None and vb is not None and va > vb + 0.05:
                            ordem_ok = False
                            m["janela_maior_que_seguinte"] += 1
                            if len(exemplos[f"{f}:janela"]) < 3:
                                exemplos[f"{f}:janela"].append(f"{e['name']}: {ka}={va} > {kb}={vb}")
                            break
                    for k, v in seq:
                        if v is not None and v < 0:
                            m["negativo"] += 1
                    h, d24, d96 = e.get("acumulado_1h_mm"), e.get("acumulado_24h_mm"), e.get("acumulado_96h_mm")
                    if d24 is not None and d24 > 250:
                        m["24h_acima_250mm"] += 1
                        if len(exemplos[f"{f}:24h>250"]) < 3:
                            exemplos[f"{f}:24h>250"].append(f"{e['name']}: {d24}")
                    if e.get("acumulado_hoje_mm") is not None and d24 is not None and e["acumulado_hoje_mm"] > d24 + 0.05:
                        m["hoje_maior_que_24h"] += 1
                    if e.get("acumulado_mes_mm") is not None and e.get("acumulado_hoje_mm") is not None and e["acumulado_mes_mm"] + 0.05 < e["acumulado_hoje_mm"]:
                        m["mes_menor_que_hoje"] += 1
                    n = nosso[sid]
                    for k in ("1h", "24h", "96h"):
                        a, b = e.get(f"acumulado_{k}_mm"), n.get(f"acumulado_{k}_mm")
                        if a is not None and b is not None and abs(a - b) > 2:
                            m[f"dif_oficial_vs_nosso_{k}_gt2mm"] += 1
                    if (e.get("updated_at") is None) != (n.get("updated_at") is None):
                        m["updated_divergente"] += 1
                # nomes repetidos entre fontes no mesmo município (possível duplicidade)
                saida.write(json_module.dumps({"por_fonte": {k: dict(v) for k, v in por_fonte.items()}, "exemplos": dict(exemplos), "total": len(oficial)}, ensure_ascii=False, default=str))
            elif action == "floodhub_validacao":
                # SOMENTE LEITURA: mesma conta da aba Flood Hub → Validação (por dia e estação casada)
                import json as json_module
                from types import SimpleNamespace

                from .floodhub_views import FloodHubValidacaoView

                dias = str((request.data or {}).get("dias") or 14)
                resp = FloodHubValidacaoView().get(SimpleNamespace(query_params={"dias": dias}))
                saida.write(json_module.dumps(resp.data, ensure_ascii=False, default=str))
            elif action == "importar_contatos":  # carga inicial dos contatos cifrados; simula por padrão e nunca devolve os dados
                import json as json_module

                from core.contatos import importar

                b = request.data
                saida.write(json_module.dumps(importar(b.get("dados") or {}, "importação", simular=b.get("simular") is not False, substituir=b.get("substituir") is True)))
            elif action == "create_user":
                from django.contrib.auth import get_user_model

                username = (request.data or {}).get("username")
                password = (request.data or {}).get("password")
                role = (request.data or {}).get("role")
                if not username or not password or role not in ("admin", "operador"):
                    return Response(
                        {"detail": "create_user exige 'username', 'password' e 'role' ('admin' ou 'operador')."},
                        status=400,
                    )
                User = get_user_model()
                is_admin = role == "admin"
                user, criado = User.objects.get_or_create(username=username)
                user.set_password(password)
                user.is_superuser = is_admin
                user.is_staff = is_admin
                user.is_active = True
                user.save()
                saida.write(f"usuário {'criado' if criado else 'atualizado'}: {username} (role={role})")
        except Exception as exc:  # noqa: BLE001
            logger.exception("Falha ao executar ação administrativa %r", action)
            return Response({"detail": f"Erro: {exc}", "saida": saida.getvalue()}, status=500)

        return Response({"ok": True, "action": action, "saida": saida.getvalue()})


class MigrateSuperuserView(APIView):
    """POST /api/admin/migrate/ — roda `migrate` para um superusuário logado
    (sessão + CSRF), sem depender do segredo `X-Admin-Secret`."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        saida = io.StringIO()
        call_command("migrate", interactive=False, stdout=saida, stderr=saida)
        return Response({"ok": True, "output": saida.getvalue()[-2000:]})


class ImportarRecomendacoesSuperuserView(APIView):
    """POST /api/admin/importar-recomendacoes/ — importa a planilha de recomendações 2020-2026 (superusuário logado, sessão + CSRF).
    Corpo opcional `{"dry_run": true}` só conta. Idempotente: o que já existe é pulado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.importacao_recomendacoes import importar

        return Response({"ok": True, **importar(dry_run=bool(request.data.get("dry_run")))})


class ImportarInformativosSuperuserView(APIView):
    """POST /api/admin/importar-informativos/ — importa o histórico de informativos (planilha 2020-2026, já convertida em
    `core/data/informativos_planilha.json`). Superusuário logado, sessão + CSRF. Corpo opcional `{"dry_run": true}` só conta.
    Repetível: (ano, número) que já existe não é tocado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.importacao_informativos import importar_do_arquivo

        return Response({"ok": True, **importar_do_arquivo(dry_run=bool(request.data.get("dry_run")))})


class ImportarTextosInformativosSuperuserView(APIView):
    """POST /api/admin/importar-textos-informativos/ — texto original dos informativos antigos, já separado das conversas em
    `core/data/informativos_textos.json` (enviado só para a importação). Superusuário logado, sessão + CSRF. Corpo opcional `{"dry_run": true}`
    só conta. Repetível: informativo que já tem texto não é tocado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.importacao_textos_informativos import importar_do_arquivo

        try:
            return Response({"ok": True, **importar_do_arquivo(dry_run=bool(request.data.get("dry_run")))})
        except FileNotFoundError as exc:
            return Response({"detail": str(exc)}, status=404)


class ImportarTelegramSuperuserView(APIView):
    """POST /api/admin/importar-telegram/ — briefings e tendências antigos do grupo do Telegram, já separados das conversas em
    `core/data/telegram_produtos.json` (enviado só para a importação). Superusuário logado, sessão + CSRF. Corpo opcional `{"dry_run": true}` só conta.
    Repetível: turno que já tem registro não é tocado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.importacao_telegram import importar_do_arquivo

        try:
            return Response({"ok": True, **importar_do_arquivo(dry_run=bool(request.data.get("dry_run")))})
        except FileNotFoundError as exc:
            return Response({"detail": str(exc)}, status=404)


class ImportarLogSirenesSuperuserView(APIView):
    """POST /api/admin/importar-log-sirenes/ — histórico do Log das Ações do portal das sirenes (só consulta). Superusuário logado, sessão + CSRF.
    Corpo: {"de": "AAAA-MM-DD", "ate": "AAAA-MM-DD"}, até 31 dias por vez. Repetível: comando que já entrou não repete."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        try:
            de, ate = (dt.date.fromisoformat(str(request.data.get(k))) for k in ("de", "ate"))
        except ValueError:
            return Response({"detail": "Informe de e ate (AAAA-MM-DD)."}, status=400)
        if not 0 <= (ate - de).days < 31:
            return Response({"detail": "Escolha de 1 a 31 dias."}, status=400)
        from ingestion.connectors.cemaden_rj_sirenes_log import importar_historico

        try:
            return Response({"ok": True, **importar_historico(de, ate)})
        except Exception as exc:  # noqa: BLE001 - sem o texto do erro, que pode trazer endereço do portal
            return Response({"detail": f"Falha ao ler o portal ({type(exc).__name__}). O que já entrou ficou guardado."}, status=502)


class ImportarResumosSuperuserView(APIView):
    """POST /api/admin/importar-resumos/ — resumos das condições observadas antigos do grupo do Telegram, já separados das conversas em
    `core/data/telegram_resumos.json` (enviado só para a importação). Superusuário logado, sessão + CSRF. `{"dry_run": true}` só conta. Repetível."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.importacao_resumos import importar_do_arquivo

        try:
            return Response({"ok": True, **importar_do_arquivo(dry_run=bool(request.data.get("dry_run")))})
        except FileNotFoundError as exc:
            return Response({"detail": str(exc)}, status=404)


class ImportarBoletinsSuperuserView(APIView):
    """POST /api/admin/importar-boletins/ — boletins extraordinários antigos do grupo do Telegram, já separados das conversas em
    `core/data/telegram_boletins.json` (enviado só para a importação). Superusuário logado, sessão + CSRF. `{"dry_run": true}` só conta. Repetível."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from core.boletim import importar_do_arquivo

        try:
            return Response({"ok": True, **importar_do_arquivo(dry_run=bool(request.data.get("dry_run")))})
        except FileNotFoundError as exc:
            return Response({"detail": str(exc)}, status=404)


class ImportarAvisosMeteorologicosSuperuserView(APIView):
    """POST /api/admin/importar-avisos-meteorologicos/ — grava os avisos meteorológicos de 2026 já emitidos (artes do Drive) nos números
    reais e corrige a numeração (rascunho/cancelado que ocupa número importado). Superusuário logado, sessão + CSRF.
    Corpo opcional `{"dry_run": true}` só simula (desfaz no fim). Repetível: aviso já importado não é tocado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        dry = bool(request.data.get("dry_run"))
        ano = request.data.get("ano")
        if ano in (2024, 2025, "2024", "2025"):  # histórico de anos anteriores (artes do Drive)
            from core.importacao_avisos_historico import importar_historico

            return Response({"ok": True, **importar_historico(int(ano), dry_run=dry)})
        from core.importacao_avisos import importar

        return Response({"ok": True, **importar(dry_run=dry)})


class LimparBaldesDuplicadosSuperuserView(APIView):
    """POST /api/admin/limpar-baldes-duplicados/ `{"fonte": "plugfield", "dry_run": true, "desde": "2026-11-01"}` — apaga os baldes de chuva duplicados na
    virada do dia (ver `core/limpeza_baldes.py`). Superusuário logado (sessão + CSRF). `dry_run` (padrão: true) só lista o que seria apagado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        from core import limpeza_baldes

        dados = request.data or {}
        try:
            desde = dt.date.fromisoformat(dados["desde"]) if dados.get("desde") else None
            return Response({"ok": True, **limpeza_baldes.limpar(str(dados.get("fonte", "")), dry_run=dados.get("dry_run", True) is not False, desde=desde, modo=str(dados.get("modo", "virada")), external_id=(str(dados["external_id"]) if dados.get("external_id") else None))})
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)


class AuditoriaChuvaSuperuserView(APIView):
    """POST /api/admin/auditoria-chuva/ (superusuário, só leitura) — `{"acao": "estacoes", "fonte": "inea"}` ou
    `{"acao": "amostra", "station_id": 123, "horas": 24, "campos": ["acc1hr", ...], "ate": "ISO"}`. Ver `core/auditoria_chuva.py`."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        from core import auditoria_chuva

        dados = request.data or {}
        acao = dados.get("acao")
        try:
            if acao == "estacoes":
                return Response({"estacoes": auditoria_chuva.estacoes(str(dados.get("fonte", "")))})
            if acao == "amostra":
                ate = dt.datetime.fromisoformat(dados["ate"]) if dados.get("ate") else None
                return Response(
                    auditoria_chuva.amostra(int(dados["station_id"]), int(dados.get("horas", 24)), dados.get("campos") or None, ate)
                )
            if acao == "sirenes_importar":
                # {"station_id": N | "offset": 0, "limite": 2, "desde": "2026-10-04", "ate": "2026-12-17", "aplicar": false}
                import time

                from core import sirenes_historico
                from core.models import Station

                desde, ate = dt.date.fromisoformat(dados["desde"]), dt.date.fromisoformat(dados["ate"])
                todas = [
                    s for s in Station.objects.select_related("source").filter(source__slug="cemaden_rj_sirenes").order_by("id")
                    if (s.raw_metadata or {}).get("tem_pluviometro")
                ]
                if dados.get("station_id"):
                    estacoes = [s for s in todas if s.id == int(dados["station_id"])]
                else:
                    off, lim = int(dados.get("offset", 0)), min(int(dados.get("limite", 2)), 5)
                    estacoes = todas[off:off + lim]
                if dados.get("restaurar_sem_fechamento") is True:
                    return Response({"estacoes": [sirenes_historico.restaurar_dias_sem_fechamento(st, desde, ate) for st in estacoes]})
                if dados.get("restaurar") is True:
                    return Response({"estacoes": [sirenes_historico.restaurar(st, desde, ate) for st in estacoes]})
                inicio, saida = time.monotonic(), []
                for st in estacoes:
                    if time.monotonic() - inicio > 60:
                        saida.append({"estacao": st.id, "pulada": "tempo esgotado nesta chamada"})
                        continue
                    try:
                        saida.append(sirenes_historico.importar(st, desde, ate, aplicar=dados.get("aplicar") is True))
                    except Exception as exc:  # noqa: BLE001
                        saida.append({"estacao": st.id, "nome": st.name, "erro": str(exc)[:300]})
                return Response({"estacoes": saida, "total_com_pluviometro": len(todas)})
            if acao == "sirenes_periodo":
                return Response(auditoria_chuva.sirenes_periodo(dados.get("params") or {}))
            if acao == "wunderground_viradas":
                desde = dt.datetime.fromisoformat(dados["desde"])
                return Response(auditoria_chuva.wunderground_viradas(desde, aplicar=dados.get("aplicar") is True))
            if acao == "chuva_repetida":
                # {"fonte": "cemaden_mctic", "desde": "2026-12-18", "offset": 0, "limite": 20, "aplicar": false, "desfazer": false}
                from core import limpeza_chuva_repetida

                return Response(limpeza_chuva_repetida.em_lote(
                    str(dados.get("fonte", "")), dt.date.fromisoformat(dados["desde"]), max(0, int(dados.get("offset", 0))),
                    min(max(1, int(dados.get("limite", 20))), 50), aplicar=dados.get("aplicar") is True, voltar=dados.get("desfazer") is True,
                ))
            if acao == "fechar_dias":
                # {"fonte": "cemaden_mctic", "desde": "2026-12-01", "ate": "2026-12-16", "offset": 0, "limite": 5, "aplicar": false}
                # ou {"station_id": N, ...}. Dias em ordem (a forma de cada dia usa o dia anterior já ajustado).
                import time

                from core.models import Station
                from core.reconciliacao_chuva import EXTRATORES_PAYLOAD, fechar_dia

                desde, ate = dt.date.fromisoformat(dados["desde"]), dt.date.fromisoformat(dados["ate"])
                aplicar = dados.get("aplicar") is True
                if dados.get("station_id"):
                    estacoes = list(Station.objects.select_related("source").filter(pk=int(dados["station_id"])))
                else:
                    fonte = str(dados.get("fonte", ""))
                    if fonte not in EXTRATORES_PAYLOAD:
                        return Response({"detail": f"fonte sem acumulados oficiais por leitura: use {sorted(EXTRATORES_PAYLOAD)}"}, status=400)
                    off, lim = int(dados.get("offset", 0)), min(int(dados.get("limite", 5)), 50)
                    estacoes = list(Station.objects.select_related("source").filter(source__slug=fonte).order_by("id")[off:off + lim])
                inicio, saida = time.monotonic(), []
                for st in estacoes:
                    if time.monotonic() - inicio > 85:
                        saida.append({"estacao": st.id, "pulada": "tempo esgotado nesta chamada"})
                        continue
                    dias, d = [], desde
                    while d <= ate:
                        r = fechar_dia(st, d, aplicar=aplicar)
                        dias.append(r or {"data": str(d), "sem_retrato": True})
                        d += dt.timedelta(days=1)
                    saida.append({"estacao": st.id, "nome": st.name, "dias": dias})
                return Response({"aplicado": aplicar, "estacoes": saida})
        except (KeyError, ValueError) as exc:
            return Response({"detail": str(exc)}, status=400)
        return Response({"detail": "acao deve ser 'estacoes', 'amostra', 'fechar_dias' ou 'chuva_repetida'."}, status=400)


class AnaDiagnosticoSuperuserView(APIView):
    """POST /api/admin/ana/ — diagnóstico da API HidroWebService da ANA (superusuário logado, sessão + CSRF).
    Corpo: {"acao": "inventario"} lista as estações do RJ que entrariam (e as descartadas, por motivo);
           {"acao": "serie", "codigo": "58880001"} devolve os primeiros itens BRUTOS da série adotada (serve para conferir o
           nome dos parâmetros, o fuso e a unidade). Só a ação "ingerir" grava (um lote do rodízio, igual à carona do cron). Credenciais: ANA_HIDRO_IDENTIFICADOR/SENHA no .env."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        from ingestion.connectors import ana_hidroweb as ana

        acao = (request.data or {}).get("acao")
        try:
            con = ana.AnaHidroWebConnector()
            if acao == "inventario":
                itens = con.cliente.inventario(con.uf)
                aceitas = {e["external_id"]: e for e in (ana.estacao_de_inventario(i) for i in itens) if e}
                return Response(
                    {
                        "ok": True,
                        "total_inventario": len(itens),
                        "entram": len(aceitas),
                        "estacoes": [
                            {"codigo": c, "nome": e["name"], "municipio": e["municipality"], "tipo": e["station_type"], "operadora": e["raw_metadata"].get("operadora"), "bacia": e["raw_metadata"].get("bacia")}
                            for c, e in sorted(aceitas.items())
                        ],
                        "campos_do_inventario": sorted(itens[0].keys()) if itens else [],
                    }
                )
            if acao == "inventario_bruto":
                itens = con.cliente.inventario(con.uf)
                campos = ["codigoestacao", "Estacao_Nome", "Tipo_Estacao", "Operando", "Tipo_Estacao_Telemetrica", "Data_Periodo_Telemetrica_Inicio", "Data_Periodo_Telemetrica_Fim", "Operadora_Sigla", "Responsavel_Sigla", "Municipio_Nome", "Rio_Nome", "Bacia_Nome", "Latitude", "Longitude", "Data_Ultima_Atualizacao", "Tipo_Estacao_Pluviometro", "Tipo_Estacao_Registrador_Chuva", "Tipo_Estacao_Registrador_Nivel", "Tipo_Estacao_Escala", "Tipo_Estacao_Desc_Liquida"]
                return Response({"ok": True, "total": len(itens), "linhas": [[i.get(c) for c in campos] for i in itens], "campos": campos})
            if acao == "serie":
                codigo = str((request.data or {}).get("codigo") or "").strip()
                if not codigo:
                    return Response({"detail": "Informe o código da estação."}, status=400)
                itens = con.cliente.serie_adotada(codigo, dt.datetime.now(con.fuso).date(), (request.data or {}).get("intervalo") or "HORA_6")
                return Response({"ok": True, "codigo": codigo, "quantidade": len(itens), "primeiros": itens[:5], "ultimos": itens[-3:], "agora_utc": dt.datetime.now(dt.timezone.utc).isoformat()})
            if acao == "ingerir":  # grava no banco: um lote do rodízio (mesmo que a carona do cron)
                resultado = con.run()
                return Response({"ok": True, "resumo": resultado.summary(), "erros": resultado.errors[:10]})
            return Response({"detail": "acao deve ser 'inventario', 'serie' ou 'ingerir'."}, status=400)
        except ana.AnaErro as exc:
            return Response({"ok": False, "detail": str(exc)}, status=502)


class BoiasHistoricoSuperuserView(APIView):
    """POST /api/admin/boias/historico/ — carga do histórico de uma boia do SiMCosta (superusuário logado, sessão + CSRF).
    Corpo: `{"boia": "RJ-4", "inicio": "2025-12-01", "meses": 3}` (no máximo 4 meses por chamada, para caber no tempo do
    servidor). Repetível: o que já está gravado e igual à fonte não é tocado."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        from django.utils import timezone

        from ingestion import simcosta

        codigo = str(request.data.get("boia", "RJ-4")).upper()
        if codigo not in simcosta.BOIAS:
            return Response({"detail": "boia desconhecida"}, status=400)
        try:
            inicio = dt.datetime.fromisoformat(str(request.data.get("inicio"))).replace(tzinfo=dt.timezone.utc)
            meses = min(max(int(request.data.get("meses", 1)), 1), 4)
        except (TypeError, ValueError):
            return Response({"detail": "inicio (AAAA-MM-DD) e meses (1 a 4) obrigatórios"}, status=400)
        fim = inicio
        for _ in range(meses):
            fim = (fim.replace(day=1) + dt.timedelta(days=32)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        fim = min(fim, timezone.now())
        try:
            r = simcosta.carregar_historico(codigo, inicio, fim)
        except Exception as exc:  # noqa: BLE001
            return Response({"ok": False, "detail": f"{exc.__class__.__name__}: {exc}"}, status=502)
        return Response({"ok": True, "boia": codigo, "de": inicio, "ate": fim, **r})


class IneaPreencherSuperuserView(APIView):
    """POST /api/admin/inea/preencher/ — preenche lacunas do INEA pelas páginas das estações (superusuário, sessão + CSRF).
    Corpo: `{"inicio": "2026-12-22T10:00", "fim": "2026-12-22T22:15", "aplicar": false, "offset": 0, "limite": 10}` (horas
    de Brasília; janela de no máximo 10 dias, o que a página guarda). Nunca troca nem duplica leitura já gravada."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import datetime as dt

        from core.reconciliacao_chuva import TZ
        from ingestion import inea_preenchimento

        try:
            inicio = dt.datetime.fromisoformat(str(request.data.get("inicio"))).replace(tzinfo=TZ).astimezone(dt.timezone.utc)
            fim = dt.datetime.fromisoformat(str(request.data.get("fim"))).replace(tzinfo=TZ).astimezone(dt.timezone.utc)
            offset = max(int(request.data.get("offset", 0)), 0)
            limite = min(max(int(request.data.get("limite", 10)), 1), 25)
        except (TypeError, ValueError):
            return Response({"detail": "inicio e fim (AAAA-MM-DDTHH:MM, Brasília) obrigatórios"}, status=400)
        if not (dt.timedelta(0) < fim - inicio <= dt.timedelta(days=10)):
            return Response({"detail": "janela inválida (até 10 dias)"}, status=400)
        aplicar = bool(request.data.get("aplicar", False))
        r = inea_preenchimento.preencher(inicio, fim, aplicar=aplicar, offset=offset, limite=limite)
        return Response({"ok": True, **r})


class SyncAvisosMauTempoSuperuserView(APIView):
    """POST /api/admin/sync-avisos-mau-tempo/ — sessão + CSRF, sem precisar
    do segredo. Existe só pra testar/disparar manualmente pela sessão do
    painel (o Cron Job de produção continua chamando /api/admin/run/ com
    X-Admin-Secret, igual os outros sync_*) — ver
    ingestion/connectors/marinha_avisos.py."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        from ingestion.connectors import marinha_avisos

        resultado = marinha_avisos.sync()
        return Response({"ok": True, "output": resultado.summary(), "erros": resultado.errors})


class PopulateSireneRefSuperuserView(APIView):
    """POST /api/admin/populate-sirene-ref/ — mesma ideia da MigrateSuperuserView
    acima (sessão + CSRF, sem precisar do segredo X-Admin-Secret): preenche o
    campo REF das sirenes sem pluviômetro próprio (ver management command
    populate_sirene_ref). Idempotente — não sobrescreve REF já definido
    manualmente, então é seguro rodar de novo depois de cadastrar sirenes novas."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        saida = io.StringIO()
        call_command("populate_sirene_ref", stdout=saida, stderr=saida)
        return Response({"ok": True, "output": saida.getvalue()[-4000:]})


class NormalizarMunicipiosSuperuserView(APIView):
    """POST /api/admin/normalizar-municipios/ {"simular": true|false} — sessão + CSRF. Passa os nomes de município já gravados para os oficiais
    (management command normalize_municipios). Simula por padrão; pode rodar mais de uma vez."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        simular = (request.data or {}).get("simular", True) is not False
        saida = io.StringIO()
        call_command("normalize_municipios", dry_run=simular, stdout=saida, stderr=saida)
        return Response({"ok": True, "simulado": simular, "output": saida.getvalue()[-4000:]})


class SetRiscoSireneSuperuserView(APIView):
    """POST /api/admin/set-risco-sirene/ — sessão + CSRF, sem precisar do segredo.
    Preenche risco_sirene em massa pras sirenes AINDA EM BRANCO (não sobrescreve
    quem já foi classificado manualmente). Body opcional: {"valor": "geo"} (padrão)."""

    VALORES_VALIDOS = {"geo", "hidro", "geo_hidro"}

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        valor = (request.data or {}).get("valor", "geo")
        if valor not in self.VALORES_VALIDOS:
            return Response({"detail": f"valor inválido. Permitidos: {sorted(self.VALORES_VALIDOS)}"}, status=400)
        saida = io.StringIO()
        call_command("set_risco_sirene_padrao", valor=valor, stdout=saida, stderr=saida)
        return Response({"ok": True, "output": saida.getvalue()})


class FixSirenesChuvaSobrepostaSuperuserView(APIView):
    """POST /api/admin/fix-sirenes-chuva-sobreposta/ — sessão + CSRF, sem
    precisar do segredo. Roda o management command de mesmo nome (ver seu
    docstring): remove leituras de chuva (sirenes com pluviômetro) que
    ficaram sobrepostas por causa de `tempo1` ser janela deslizante, não
    bucket de verdade. Por padrão SÓ SIMULA (dry-run) — body
    {"aplicar": true} pra remover de fato."""

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        aplicar = bool((request.data or {}).get("aplicar", False))
        saida = io.StringIO()
        kwargs = {"aplicar": True} if aplicar else {}
        call_command("fix_sirenes_chuva_sobreposta", stdout=saida, stderr=saida, **kwargs)
        return Response({"ok": True, "aplicado": aplicar, "output": saida.getvalue()})


class EnvCheckView(APIView):
    """GET /api/admin/env-check/ — só superusuário. Diz SE segredos estão
    configurados (booleanos/tamanho), nunca o valor."""

    def get(self, request):
        if not request.user.is_superuser:
            return Response({"detail": "Apenas administradores."}, status=403)
        import os

        from django.conf import settings as dj

        arq = dj.BASE_DIR / ".env.local"
        info = {"env_local_existe": arq.exists(), "env_local_legivel": os.access(arq, os.R_OK) if arq.exists() else False}
        if info["env_local_legivel"]:
            try:
                linhas = arq.read_text(encoding="utf-8", errors="replace").splitlines()
                info["env_local_chaves"] = [l.split("=", 1)[0] for l in linhas if "=" in l]
                info["env_local_bytes"] = arq.stat().st_size
            except Exception as exc:  # noqa: BLE001
                info["env_local_erro"] = str(exc)
        token = getattr(dj, "INMET_API_TOKEN", "")
        info["settings_inmet_token_configurado"] = bool(token)
        info["settings_inmet_token_tamanho"] = len(token)
        info["os_environ_tem_token"] = bool(os.environ.get("INMET_API_TOKEN"))
        try:
            import dotenv

            info["dotenv_versao"] = getattr(dotenv, "__version__", "?")
            vals = dotenv.dotenv_values(arq)
            info["dotenv_values"] = {k: (len(v) if v is not None else None) for k, v in vals.items()}
            info["dotenv_load_retorno"] = dotenv.load_dotenv(arq, override=False)
            info["apos_load_env_tem_token"] = bool(os.environ.get("INMET_API_TOKEN"))
        except Exception as exc:  # noqa: BLE001
            info["dotenv_erro"] = str(exc)
        return Response(info)
