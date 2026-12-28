from core.municipios import normalizar_para_canonico


def corrigir_municipios(Station, AlertRule, RiskAlert, aplicar=True):
    """Unifica os nomes já gravados nos 92 canônicos. Devolve
    (alterados, invalidos) — invalidos = {nome: [tabelas]} que não mapeiam."""
    alterados = 0
    invalidos = {}

    def trata(model, campo, tabela):
        nonlocal alterados
        for nome in set(model.objects.exclude(**{campo: ""}).values_list(campo, flat=True)):
            canonico = normalizar_para_canonico(nome)
            if canonico is None:
                invalidos.setdefault(nome, []).append(tabela)
                continue
            if canonico == nome:
                continue
            if aplicar:
                if model is RiskAlert:
                    # unique (tipo, redec, municipio): se já existe a linha
                    # canônica, a variante é lixo duplicado -> apaga.
                    for ra in model.objects.filter(**{campo: nome}):
                        if model.objects.filter(tipo=ra.tipo, redec=ra.redec, municipio=canonico).exclude(pk=ra.pk).exists():  # MySQL ignora acento: sem o exclude, acharia a própria linha
                            ra.delete()
                        else:
                            model.objects.filter(pk=ra.pk).update(municipio=canonico)
                            alterados += 1
                    continue
                alterados += model.objects.filter(**{campo: nome}).update(**{campo: canonico})
            else:
                alterados += model.objects.filter(**{campo: nome}).count()

    trata(Station, "municipality", "Station")
    trata(AlertRule, "municipality", "AlertRule")
    trata(RiskAlert, "municipio", "RiskAlert")
    return alterados, invalidos


# Grafias que o painel usava até 25/12/2026 -> nome oficial (IBGE).
RENOMEADOS = {
    "Cachoeira de Macacu": "Cachoeiras de Macacu", "Laje de Muriaé": "Laje do Muriaé", "Varre-Saí": "Varre-Sai",
    "Campo Dos Goytacazes": "Campos dos Goytacazes", "Jacarepaguá": "Rio de Janeiro",
    "Juiz De Fora": "Juiz de Fora", "Patrocínio Do Muriaé": "Patrocínio do Muriaé", "Passa-Vinte": "Passa Vinte",
}


def renomear_municipios(aplicar=True):
    """Troca as grafias antigas de `RENOMEADOS` em todas as tabelas que guardam nome de município, inclusive nos históricos (as telas filtram pelo
    nome). Textos já redigidos e o conteúdo bruto das fontes não mudam. Pode rodar mais de uma vez. Devolve {tabela: linhas}."""
    from django.apps import apps
    from django.db import models, transaction

    feito = {}
    with transaction.atomic():
        for model in apps.get_app_config("core").get_models():
            n = 0
            campos = {f.name: f for f in model._meta.concrete_fields if f.name in ("municipio", "municipality", "municipios", "idap_municipios")}
            for campo, f in campos.items():
                if isinstance(f, models.JSONField):
                    for pk, nomes in list(model.objects.exclude(**{campo: []}).values_list("pk", campo)):
                        novos = [RENOMEADOS.get(x, x) for x in nomes] if isinstance(nomes, list) else nomes
                        if novos != nomes:
                            n += 1
                            if aplicar:
                                model.objects.filter(pk=pk).update(**{campo: novos})
                    continue
                # Comparação em Python: o MySQL trata "Saí" e "Sai" (e maiúsculas) como iguais.
                linhas = [(pk, nome) for pk, nome in model.objects.exclude(**{campo: ""}).values_list("pk", campo)]
                for antigo, oficial in RENOMEADOS.items():
                    pks = [pk for pk, nome in linhas if nome == antigo]
                    n += len(pks)
                    if not (aplicar and pks):
                        continue
                    if f.unique:  # uma linha por município: vale a antiga, que tem o histórico; a nova só existe se foi criada durante a troca
                        model.objects.filter(pk__in=[pk for pk, nome in linhas if nome == oficial]).delete()
                    for i in range(0, len(pks), 500):
                        model.objects.filter(pk__in=pks[i : i + 500]).update(**{campo: oficial})
            if n:
                feito[model.__name__] = n
    return feito
