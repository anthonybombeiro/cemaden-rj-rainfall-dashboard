from django.db import models
from django.utils import timezone


class Source(models.Model):
    """Uma fonte externa de dados (INMET, CEMADEN nacional, Alerta Rio, ...)."""

    slug = models.SlugField(unique=True, help_text="Identificador usado pelo conector (ex: 'inmet').")
    name = models.CharField(max_length=120)
    website = models.URLField(blank=True)
    description = models.TextField(blank=True)
    enabled = models.BooleanField(default=True)
    last_ingested_at = models.DateTimeField(null=True, blank=True)
    last_ingest_error = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Station(models.Model):
    class StationType(models.TextChoices):
        PLUVIOMETRICA = "pluviometrica", "Pluviométrica (chuva)"
        HIDROLOGICA = "hidrologica", "Hidrológica (nível de rio)"
        METEOROLOGICA = "meteorologica", "Meteorológica (completa)"
        MARE = "mare", "Maré/Oceanográfica"
        SIRENE = "sirene", "Sirene/Alarme"
        OUTRO = "outro", "Outro"

    class Status(models.TextChoices):
        ATIVA = "ativa", "Ativa"
        INATIVA = "inativa", "Inativa"
        DESCONHECIDO = "desconhecido", "Desconhecido"

    source = models.ForeignKey(Source, on_delete=models.CASCADE, related_name="stations")
    external_id = models.CharField(
        max_length=64, help_text="Código da estação na fonte original (ex: código INMET 'A652')."
    )
    name = models.CharField(max_length=200)
    municipality = models.CharField(max_length=120, blank=True)
    # Inventário hidrometeorológico (INEA/ANA) — preenchido pelo carregamento
    # de referência (core/hidro_ref.py); ver [[hidrologico-cotas-e-inventario]].
    ana_codigo_plu = models.CharField("Código ANA (plu)", max_length=20, blank=True)
    ana_codigo_flu = models.CharField("Código ANA (flu)", max_length=20, blank=True)
    rio_monitorado = models.CharField(max_length=120, blank=True)
    regiao_hidrografica = models.CharField(max_length=120, blank=True)
    bacia = models.CharField(max_length=120, blank=True)
    station_type = models.CharField(max_length=20, choices=StationType.choices, default=StationType.OUTRO)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DESCONHECIDO)
    latitude = models.FloatField()
    longitude = models.FloatField()
    altitude_m = models.FloatField(null=True, blank=True)
    raw_metadata = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    # Campos específicos de sirene (2026-09-29, pedido do usuário) — só fazem
    # sentido pra station_type=SIRENE, mas ficam direto na Station (mesmo
    # padrão dos campos de inventário hidro acima) pra não precisar de mais
    # uma tabela 1-pra-1. Ficam em branco/nulos pras demais estações.
    class TipoSirene(models.TextChoices):
        EAA = "EAA", "Simples (EAA)"
        EAA_P = "EAA+P", "Com pluviômetro (EAA+P)"
        EAA_H = "EAA+H", "Com estação hidrológica (EAA+H)"
        EAA_M = "EAA+M", "Com estação meteorológica (EAA+M)"

    class RiscoSirene(models.TextChoices):
        GEO = "geo", "Geológico"
        HIDRO = "hidro", "Hidrológico"
        GEO_HIDRO = "geo_hidro", "Geológico + Hidrológico"

    tipo_sirene = models.CharField(
        "Tipo de sirene", max_length=10, choices=TipoSirene.choices, blank=True,
        help_text="EAA/EAA+P são derivados automaticamente (tem ou não pluviômetro); EAA+H/EAA+M são atribuídos manualmente quando essas sirenes existirem.",
    )
    risco_sirene = models.CharField(
        "Tipo de risco (sirene)", max_length=10, choices=RiscoSirene.choices, blank=True,
        help_text="Não vem de nenhuma fonte automática — classificação manual por sirene.",
    )
    sirene_ref = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="sirenes_referenciadas",
        verbose_name="Estação de referência (REF)",
        help_text="Estação com pluviômetro usada pra calcular os gatilhos desta sirene quando ela não tem pluviômetro próprio. "
        "Pré-preenchida automaticamente com a estação pluviométrica mais próxima dentro de 2km (ver management command "
        "populate_sirene_ref) — editável aqui manualmente.",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["source", "external_id"], name="unique_station_per_source")
        ]
        indexes = [models.Index(fields=["latitude", "longitude"])]
        ordering = ["name"]

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipality = canonico_ou_original(self.municipality)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.source.slug}/{self.external_id})"


class Reading(models.Model):
    class ReadingType(models.TextChoices):
        CHUVA_MM = "chuva_mm", "Chuva acumulada (mm)"
        NIVEL_M = "nivel_m", "Nível do rio (m)"
        TEMPERATURA_C = "temperatura_c", "Temperatura (°C)"
        UMIDADE_PCT = "umidade_pct", "Umidade relativa (%)"
        VENTO_MS = "vento_ms", "Vento (m/s)"
        VENTO_RAJADA_MS = "vento_rajada_ms", "Rajada de vento (m/s)"
        VENTO_DIR_GRAUS = "vento_dir_graus", "Direção do vento (graus)"
        MARE_M = "mare_m", "Maré (m)"
        VAZAO_M3S = "vazao_m3s", "Vazão (m³/s)"
        # Extras meteorológicos (2026-09-25). max/min vêm da FONTE (INMET: extremo da
        # hora; Plugfield: extremo do dia até agora; Alerta Rio: min/max informados).
        TEMPERATURA_MAX_C = "temperatura_max_c", "Temperatura máxima (°C)"
        TEMPERATURA_MIN_C = "temperatura_min_c", "Temperatura mínima (°C)"
        UMIDADE_MAX_PCT = "umidade_max_pct", "Umidade máxima (%)"
        UMIDADE_MIN_PCT = "umidade_min_pct", "Umidade mínima (%)"
        PRESSAO_HPA = "pressao_hpa", "Pressão na estação (hPa)"
        PRESSAO_NM_HPA = "pressao_nm_hpa", "Pressão ao nível do mar (hPa)"
        PONTO_ORVALHO_C = "ponto_orvalho_c", "Ponto de orvalho (°C)"
        RADIACAO_WM2 = "radiacao_wm2", "Radiação solar (W/m²)"
        UV_INDICE = "uv_indice", "Índice UV"
        SENSACAO_TERMICA_C = "sensacao_termica_c", "Sensação térmica (°C)"

    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="readings")
    reading_type = models.CharField(max_length=20, choices=ReadingType.choices)
    value = models.FloatField()
    timestamp = models.DateTimeField(help_text="Sempre em UTC.")
    raw_payload = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["station", "reading_type", "timestamp"], name="unique_reading_per_station_type_time"
            )
        ]
        indexes = [models.Index(fields=["station", "reading_type", "-timestamp"])]
        ordering = ["-timestamp"]

    def __str__(self):
        return f"{self.station.name} · {self.get_reading_type_display()} = {self.value} @ {self.timestamp:%Y-%m-%d %H:%M}"


class AlertRule(models.Model):
    class Comparison(models.TextChoices):
        GTE = "gte", "Maior ou igual a"
        LTE = "lte", "Menor ou igual a"

    class Severity(models.TextChoices):
        ATENCAO = "atencao", "Atenção"
        ALERTA = "alerta", "Alerta"
        ALERTA_MAXIMO = "alerta_maximo", "Alerta máximo"

    name = models.CharField(max_length=150)
    reading_type = models.CharField(max_length=20, choices=Reading.ReadingType.choices)
    comparison = models.CharField(max_length=3, choices=Comparison.choices, default=Comparison.GTE)
    threshold_value = models.FloatField()
    severity = models.CharField(max_length=20, choices=Severity.choices, default=Severity.ATENCAO)
    station = models.ForeignKey(
        Station, on_delete=models.CASCADE, related_name="alert_rules", null=True, blank=True,
        help_text="Deixe em branco para aplicar a regra a todas as estações do tipo de leitura.",
    )
    municipality = models.CharField(max_length=120, blank=True)
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-severity", "name"]

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipality = canonico_ou_original(self.municipality)
        super().save(*args, **kwargs)

    def __str__(self):
        alvo = self.station.name if self.station else (self.municipality or "todas as estações")
        return f"{self.name} ({alvo})"

    def is_triggered_by(self, value: float) -> bool:
        if self.comparison == self.Comparison.GTE:
            return value >= self.threshold_value
        return value <= self.threshold_value


class RiskAlert(models.Model):
    """Classificação de risco oficial da Defesa Civil-RJ (CEMADEN-RJ/SEDEC),
    consumida da API pública de integração Power BI do painel GridLab
    (`/integracao/envia/cemaden/` — ver docs/fontes-de-dados.md). Diferente
    de `AlertRule`/`AlertEvent` (que são regras DESTE sistema disparadas por
    leitura de estação): aqui é a classificação já pronta que a Defesa Civil
    emite por REDEC ou por município.

    Guarda só o estado ATUAL por (tipo, redec, município) — não o histórico
    completo que a fonte expõe (esse histórico pode passar de 40MB por
    tipo; sem uso operacional aqui, e cada sync sobrescreve o registro via
    upsert)."""

    class Tipo(models.TextChoices):
        HIDROLOGICO = "hidrologico", "Aviso Hidrológico"
        GEOLOGICO = "geologico", "Aviso Geológico"
        METEOROLOGICO = "meteorologico", "Nível de Severidade Meteorológica"
        INCENDIO = "incendio", "Risco de Incêndio Florestal"

    class Risco(models.TextChoices):
        MUITO_BAIXO = "muito_baixo", "Muito baixo"
        BAIXO = "baixo", "Baixo"
        MODERADO = "moderado", "Moderado"
        ALTO = "alto", "Alto"
        MUITO_ALTO = "muito_alto", "Muito alto"

    tipo = models.CharField(max_length=20, choices=Tipo.choices)
    redec = models.CharField(max_length=40, help_text="Regional de Defesa Civil (ex: 'SERRANA I').")
    municipio = models.CharField(
        max_length=120, blank=True,
        help_text="Só preenchido pra tipos com granularidade municipal (hoje: só Geológico).",
    )
    risco = models.CharField(max_length=20, choices=Risco.choices)
    numero_externo = models.CharField(
        max_length=20, blank=True, help_text="ID do boletim/aviso na fonte original."
    )
    responsavel = models.CharField(max_length=120, blank=True)
    criado_em = models.DateTimeField(null=True, blank=True)
    atualizado_em = models.DateTimeField(null=True, blank=True)
    fonte = models.CharField(max_length=120, blank=True, default="CEMADEN-RJ - SEDEC")
    raw_payload = models.JSONField(default=dict, blank=True)
    ingested_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["tipo", "redec", "municipio"], name="unique_risk_alert_scope")
        ]
        ordering = ["tipo", "redec", "municipio"]

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipio = canonico_ou_original(self.municipio)
        super().save(*args, **kwargs)

    def __str__(self):
        alvo = self.municipio or self.redec
        return f"{self.get_tipo_display()} · {alvo} · {self.get_risco_display()}"


class AlertEvent(models.Model):
    rule = models.ForeignKey(AlertRule, on_delete=models.CASCADE, related_name="events")
    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="alert_events")
    reading = models.ForeignKey(Reading, on_delete=models.SET_NULL, null=True, blank=True)
    value = models.FloatField()
    triggered_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-triggered_at"]

    @property
    def active(self) -> bool:
        return self.resolved_at is None

    def __str__(self):
        estado = "ativo" if self.active else "resolvido"
        return f"{self.rule.name} · {self.station.name} · {estado}"


class Previsao(models.Model):
    """Previsão do tempo diária por região (REDEC) — substitui o sistema
    legado contingenciaverao.rj.gov.br/CTRLADM (uma linha por região/dia)."""

    REGIOES = [
        "BAIXADA FLUMINENSE", "BAIXADA LITORÂNEA", "CAPITAL", "COSTA VERDE", "METROPOLITANA",
        "NORTE", "NOROESTE", "SERRANA I", "SERRANA II", "SUL I", "SUL II",
    ]

    class Vento(models.TextChoices):
        FRACO = "Fraco", "Fraco"
        FRACO_MODERADO = "Fraco/Moderado", "Fraco/Moderado"
        MODERADO = "Moderado", "Moderado"
        MODERADO_FORTE = "Moderado/Forte", "Moderado/Forte"
        FORTE = "Forte", "Forte"

    class Icone(models.TextChoices):
        CEU_CLARO = "ceuClaro", "Céu claro"
        POUCAS_NUVENS = "ceuPoucasNuvens", "Poucas nuvens"
        PARCIALMENTE_NUBLADO = "ceuParcialmenteNublado", "Parcialmente nublado"
        PARCIALMENTE_NUBLADO_CHUVA = "ceuParcialmenteNubladoChuva", "Parcialmente nublado com chuva"
        PARCIALMENTE_NUBLADO_CHUVA_RAIOS = "ceuParcialmenteNubladoChuvaRaios", "Parcialmente nublado com chuva e raios"
        NUBLADO = "ceuNublado", "Nublado"
        NUBLADO_CHUVA = "ceuNubladoChuva", "Nublado com chuva"
        NUBLADO_CHUVA_RAIOS = "ceuNubladoChuvaRaios", "Nublado com chuva e raios"
        ENCOBERTO = "ceuEncoberto", "Encoberto"
        ENCOBERTO_CHUVA = "ceuEncobertoChuva", "Encoberto com chuva"
        ENCOBERTO_CHUVA_RAIO = "ceuEncobertoChuvaRaio", "Encoberto com chuva e raio"

    data = models.DateField(db_index=True)
    regiao = models.CharField(max_length=30, choices=[(r, r) for r in REGIOES])
    temperatura_maxima = models.SmallIntegerField()
    temperatura_minima = models.SmallIntegerField()
    umidade_maxima = models.PositiveSmallIntegerField()
    umidade_minima = models.PositiveSmallIntegerField()
    vento_velocidade = models.CharField(max_length=20, choices=Vento.choices, default=Vento.FRACO)
    vento_direcao = models.CharField(max_length=20, blank=True)
    nascer_sol = models.CharField(max_length=5, blank=True)
    por_sol = models.CharField(max_length=5, blank=True)
    comentario = models.CharField(max_length=200, blank=True)
    icone = models.CharField(max_length=40, choices=Icone.choices, blank=True)
    origem = models.CharField(max_length=10, default="painel", help_text="'painel' ou 'legado' (importado).")
    legado_id = models.PositiveIntegerField(null=True, blank=True, unique=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["data", "regiao"], name="unique_previsao_data_regiao")]
        ordering = ["-data", "regiao"]

    def __str__(self):
        return f"{self.data} · {self.regiao}"


class PrevisaoDia(models.Model):
    """Texto geral do estado para a previsão de um dia (um por data).

    Fecha o dia depois das 11 REDECs: resume céu, chuva e vento do estado e é o texto que abre a mensagem do Telegram, o
    mapa da previsão e as artes (story/post). O painel propõe um texto a partir das previsões lançadas; o operador edita."""

    data = models.DateField(unique=True)
    texto_geral = models.TextField(blank=True, max_length=600)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data"]
        verbose_name = "texto geral da previsão do dia"
        verbose_name_plural = "textos gerais da previsão"

    def __str__(self):
        return f"{self.data} · {self.texto_geral[:40]}"


class SistemaAtuanteDia(models.Model):
    """Sistemas atuantes do dia no estado (um registro por data): lista de códigos do catálogo (`core/sistemas_atuantes.py`, na
    ordem escolhida — o primeiro é o principal) e, se preciso, um sistema em texto livre. Aparece no Resumo 24 h; não altera a previsão."""

    data = models.DateField(unique=True)
    sistemas = models.JSONField(default=list, blank=True)
    outro = models.CharField(max_length=80, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data"]
        verbose_name = "sistemas atuantes do dia"
        verbose_name_plural = "sistemas atuantes"

    def __str__(self):
        return f"{self.data} · {', '.join(self.sistemas) or self.outro}"


class CotaHidrologica(models.Model):
    """Cotas de referência (cm) de uma estação hidrológica. Editável pelo Django
    Admin. Classificação do nível atual:
      < atenção  -> normal (verde)      >= atenção   -> atenção (laranja)
      >= alerta  -> alerta (vermelho)   >= inundação -> transbordo (roxo)
      >= extrema -> extrema (rosa), onde extrema = `extrema_cm` se preenchida,
      senão 20% acima da cota de inundação (transbordo)."""

    station = models.OneToOneField(Station, on_delete=models.CASCADE, related_name="cota")
    atencao_cm = models.FloatField(null=True, blank=True)
    alerta_cm = models.FloatField(null=True, blank=True)
    inundacao_cm = models.FloatField("Transbordo (inundação) cm", null=True, blank=True)
    extrema_cm = models.FloatField(
        null=True, blank=True, help_text="Vazio = 20% acima da cota de inundação (calculado)."
    )
    rio = models.CharField(max_length=120, blank=True)
    codigo_referencia = models.CharField(max_length=20, blank=True, help_text="CODIGO na planilha INEA/CPRM.")
    responsavel = models.CharField(max_length=40, blank=True)
    observacao = models.CharField(max_length=200, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "cota hidrológica"
        verbose_name_plural = "cotas hidrológicas"

    @property
    def extrema_calculada_cm(self):
        if self.extrema_cm is not None:
            return self.extrema_cm
        return self.inundacao_cm * 1.2 if self.inundacao_cm is not None else None

    def classificar(self, nivel_cm):
        """Devolve 'normal'|'atencao'|'alerta'|'transbordo'|'extrema'|'sem_cota'|None (sem leitura)."""
        if nivel_cm is None:
            return None
        if self.atencao_cm is None and self.alerta_cm is None and self.inundacao_cm is None:
            return "sem_cota"
        extrema = self.extrema_calculada_cm
        if extrema is not None and nivel_cm >= extrema:
            return "extrema"
        if self.inundacao_cm is not None and nivel_cm >= self.inundacao_cm:
            return "transbordo"
        if self.alerta_cm is not None and nivel_cm >= self.alerta_cm:
            return "alerta"
        if self.atencao_cm is not None and nivel_cm >= self.atencao_cm:
            return "atencao"
        return "normal"

    def __str__(self):
        return f"Cotas · {self.station.name}"


class SireneAcaoTipo(models.Model):
    """Nome de cada código de acionamento (`fk_idStatusAcaoEstacao`) do portal de
    sirenes. Editável no Admin: códigos novos aparecem aqui sozinhos (com nome
    provisório) na primeira vez que o sync os vê. Pelo código do próprio portal:
    4 (e 0) = normal / retorno à normalidade e 1 = estação mobilizada."""

    class Categoria(models.TextChoices):
        NORMAL = "normal", "Normal / retorno à normalidade"
        AVISO = "aviso", "Aviso de chuva"
        TESTE = "teste", "Teste de manutenção"
        MOBILIZACAO = "mobilizacao", "Mobilização"
        OUTRO = "outro", "Outro / a confirmar"

    codigo = models.IntegerField(unique=True)
    nome = models.CharField(max_length=80)
    categoria = models.CharField(max_length=15, choices=Categoria.choices, default=Categoria.OUTRO)
    observacao = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["codigo"]
        verbose_name = "tipo de acionamento de sirene"
        verbose_name_plural = "tipos de acionamento de sirene"

    def __str__(self):
        return f"{self.codigo} · {self.nome}"


class GatilhoPluviometrico(models.Model):
    """Gatilhos pluviométricos de acionamento de sirene, por município
    (2026-09-29, pedido do usuário — planilha repassada pela Defesa Civil).

    Cada gatilho é INDEPENDENTE dos demais (pode disparar só um, vários, ou
    nenhum, dependendo da situação dos acumulados) — confirmado pelo
    usuário. GI usa só a chuva de 1h; GII/GIII/GIV têm DUAS condições que
    precisam ser atingidas SIMULTANEAMENTE (1h + a janela mais longa da
    coluna). Threshold em branco = gatilho não definido pra esse município
    (mostra "--" na tabela, não "não atingido").

    Só fazemos a gestão de 13 municípios (os que a Defesa Civil nos
    repassou) — os demais ficam sem registro aqui mesmo, de propósito (ver
    [[sirenes-acionamento-e-niteroi]]).
    """

    municipio = models.CharField(max_length=120, unique=True)
    gatilho_i_1h_mm = models.FloatField("Gatilho I — chuva 1h (mm)", null=True, blank=True)
    gatilho_ii_1h_mm = models.FloatField("Gatilho II — chuva 1h (mm)", null=True, blank=True)
    gatilho_ii_24h_mm = models.FloatField("Gatilho II — chuva 24h (mm)", null=True, blank=True)
    gatilho_iii_1h_mm = models.FloatField("Gatilho III — chuva 1h (mm)", null=True, blank=True)
    gatilho_iii_96h_mm = models.FloatField("Gatilho III — chuva 96h (mm)", null=True, blank=True)
    gatilho_iv_1h_mm = models.FloatField("Gatilho IV — chuva 1h (mm)", null=True, blank=True)
    gatilho_iv_30d_mm = models.FloatField("Gatilho IV — chuva 30 dias (mm)", null=True, blank=True)

    class Meta:
        ordering = ["municipio"]
        verbose_name = "gatilho pluviométrico (por município)"
        verbose_name_plural = "gatilhos pluviométricos (por município)"

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipio = canonico_ou_original(self.municipio)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.municipio


class AvisoMauTempo(models.Model):
    """Avisos de mau tempo do Serviço Meteorológico Marinho (SMM/CHM,
    Marinha do Brasil) para a METAREA V — ver
    ingestion/connectors/marinha_avisos.py e docs/fontes-de-dados.md
    (seção "Avisos de mau tempo").

    Só ingerimos as áreas CHARLIE e DELTA, que juntas cobrem o litoral do
    RJ (confirmado pelo diretor do CEMADEN-RJ, usuário deste projeto).
    Cada boletim tem um número sequencial próprio da fonte (`numero_externo`,
    único em toda a METAREA V, não só dentro de uma área) — usado como chave
    de upsert. Diferente de `RiskAlert` (que guarda só o estado atual por
    escopo), aqui mantemos o histórico: vários avisos podem estar
    simultaneamente válidos pra uma mesma área, e um aviso expirado
    continua sendo um registro histórico útil (não é sobrescrito por um
    novo, tem seu próprio número)."""

    class Area(models.TextChoices):
        CHARLIE = "CHARLIE", "Área Charlie"
        DELTA = "DELTA", "Área Delta"

    numero_externo = models.CharField(
        max_length=20, unique=True, help_text="Ex: '716/2026' — número do boletim na fonte."
    )
    area = models.CharField(max_length=10, choices=Area.choices)
    tipo = models.CharField(
        max_length=80, help_text="Texto do tipo de aviso como vem da fonte (ex: 'VENTO FORTE', 'MAR GROSSO')."
    )
    descricao = models.TextField(help_text="Texto completo do aviso (área geográfica, intensidade, etc).")
    emitido_em = models.DateTimeField(null=True, blank=True)
    valido_ate = models.DateTimeField(null=True, blank=True)
    fonte = models.CharField(max_length=120, blank=True, default="Marinha do Brasil - SMM/CHM")
    raw_payload = models.JSONField(default=dict, blank=True)
    # 18/10/2026: polígono do aviso (o mesmo do mapa da página da Marinha, convertido para lon/lat) e filtro geográfico.
    categoria = models.CharField(max_length=20, blank=True, help_text="vento | onda | ressaca (da página da Marinha).")
    geojson = models.JSONField(null=True, blank=True, help_text="Geometria Polygon (lon, lat) da área do aviso.")
    afeta_rj = models.BooleanField(default=True, help_text="Área do aviso toca o litoral do RJ (até 100 km da costa).")
    sem_poligono = models.BooleanField(default=False)
    ingested_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-emitido_em", "area"]
        verbose_name = "aviso de mau tempo (Marinha)"
        verbose_name_plural = "avisos de mau tempo (Marinha)"

    def __str__(self):
        return f"{self.area} · {self.tipo} · NR {self.numero_externo}"


class AcumuladoOficial(models.Model):
    """Acumulado de chuva informado PRONTO pela própria fonte (03/10/2026).

    Existe pra comparar com o nosso acumulado, calculado somando os baldes que
    gravamos em `Reading` — que perde chuva quando uma rodada de ingestão
    falha ou a fonte publica mais rápido que o cron (ver
    docs/fontes-de-dados.md, "Auditoria de acumulados de chuva"). Hoje só o
    CEMADEN Nacional (`getJson2.php`) alimenta isto; guarda 1 h, 24 h e 96 h,
    uma vez por hora por estação (a 1ª leitura de cada hora), pra não inflar o
    banco. O retrato completo (1…96 h) da última leitura fica em
    `Station.raw_metadata["acumulados_oficiais"]`."""

    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="acumulados_oficiais")
    janela_h = models.PositiveSmallIntegerField(help_text="Janela do acumulado em horas (1, 24 ou 96).")
    valor_mm = models.FloatField()
    referencia = models.DateTimeField(help_text="Horário (UTC) da última leitura da estação a que o acumulado se refere.")
    coletado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["station", "janela_h", "referencia"], name="unique_acumulado_oficial")
        ]
        indexes = [models.Index(fields=["station", "janela_h", "-referencia"])]
        ordering = ["-referencia"]
        verbose_name = "acumulado oficial da fonte"
        verbose_name_plural = "acumulados oficiais da fonte"

    def __str__(self):
        return f"{self.station.name} · {self.janela_h}h = {self.valor_mm} @ {self.referencia:%Y-%m-%d %H:%M}"


class ChuvaDiaria(models.Model):
    """Chuva de um DIA (00h–24h, hora de Brasília) por estação, igual ao total OFICIAL da fonte (18/12/2026).

    Base para estatísticas (média por cidade/região, climatologia) e para conferir as leituras: ao fechar o dia, as leituras
    de chuva daquele dia são ajustadas para somar exatamente `mm`. `origem` diz de onde veio o valor:
      - "oficial_48_24": (48 h − 24 h) do retrato da meia-noite SEGUINTE — definitivo (já inclui lotes que chegaram atrasados);
      - "oficial_24": 24 h do retrato da meia-noite do fim do dia — provisório até o definitivo;
      - "total_do_dia": último total corrido do dia informado pela própria estação (Plugfield/Wunderground/Ecowitt).
    `mm_antes` = soma das leituras gravadas antes do ajuste (auditoria); `ref` = horário do retrato usado."""

    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="chuva_diaria")
    data = models.DateField()
    mm = models.FloatField()
    mm_antes = models.FloatField(null=True, blank=True)
    origem = models.CharField(max_length=20)
    ref = models.DateTimeField(null=True, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["station", "data"], name="unique_chuva_diaria")]
        indexes = [models.Index(fields=["data"])]
        verbose_name = "chuva diária oficial"
        verbose_name_plural = "chuva diária oficial"

    def __str__(self):
        return f"{self.station.name} · {self.data:%d/%m/%Y} = {self.mm} mm ({self.origem})"


class LeituraQualidade(models.Model):
    """Qualificação de uma leitura (03/10/2026, inspirada na coluna
    "Qualificação: válido" da Rede Salvar do CEMADEN). Só se grava a exceção:
    leitura SEM registro aqui foi avaliada e considerada válida (a regra só
    existe a partir de 03/10/2026 e hoje só roda no CEMADEN Nacional; leituras
    antigas ou de outras fontes não foram avaliadas). Regras em
    `core/qualidade.py` — controle de qualidade PRÓPRIO (faixa física e data),
    não o da Rede Salvar."""

    class Qualidade(models.TextChoices):
        SUSPEITO = "suspeito", "Suspeito"
        INVALIDO = "invalido", "Inválido"

    reading = models.OneToOneField(Reading, on_delete=models.CASCADE, related_name="qualidade")
    qualidade = models.CharField(max_length=10, choices=Qualidade.choices)
    motivo = models.CharField(max_length=120)
    avaliado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "qualificação de leitura"
        verbose_name_plural = "qualificações de leitura"

    def __str__(self):
        return f"{self.get_qualidade_display()} — {self.motivo}"


class FloodHubGauge(models.Model):
    """Posto do Google Flood Hub (Flood Forecasting API) na região do RJ (16/10/2026).

    Dois tipos de posto: `ANA_*` (estações reais da ANA, sem modelo: só situação, sem previsão) e
    `hybas_*` (pontos virtuais da rede de rios, com modelo próprio do Google: previsão de VAZÃO em
    m³/s com limiares de atenção/perigo/extremo; a maioria ainda não é "quality verified")."""

    gauge_id = models.CharField(max_length=64, unique=True)
    source = models.CharField(max_length=20, blank=True)
    site_name = models.CharField(max_length=200, blank=True)
    river = models.CharField(max_length=200, blank=True)
    latitude = models.FloatField()
    longitude = models.FloatField()
    municipio = models.CharField(max_length=120, blank=True)
    has_model = models.BooleanField(default=False)
    quality_verified = models.BooleanField(default=False)
    unit = models.CharField(max_length=30, blank=True, help_text="CUBIC_METERS_PER_SECOND ou METERS.")
    warning = models.FloatField(null=True, blank=True)
    danger = models.FloatField(null=True, blank=True)
    extreme = models.FloatField(null=True, blank=True)
    estacao = models.ForeignKey(
        Station, null=True, blank=True, on_delete=models.SET_NULL, related_name="floodhub_gauges",
        help_text="Estação hidrológica nossa mais próxima (até 3 km), se houver.",
    )
    distancia_estacao_km = models.FloatField(null=True, blank=True)
    # situação mais recente (floodStatus)
    severity = models.CharField(max_length=20, blank=True)
    trend = models.CharField(max_length=20, blank=True)
    status_emitido_em = models.DateTimeField(null=True, blank=True)
    previsao_inicio = models.DateTimeField(null=True, blank=True)
    previsao_fim = models.DateTimeField(null=True, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    metadados_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["municipio", "site_name", "gauge_id"]
        verbose_name = "posto Flood Hub"
        verbose_name_plural = "postos Flood Hub"

    def __str__(self):
        return f"{self.gauge_id} · {self.site_name or self.river or self.municipio}"


class FloodHubForecast(models.Model):
    """Previsão emitida para um posto (guardada para consulta e para a validação previsão × observado)."""

    gauge = models.ForeignKey(FloodHubGauge, on_delete=models.CASCADE, related_name="previsoes")
    emitida_em = models.DateTimeField()
    faixas = models.JSONField(default=list, help_text="[{inicio, fim, valor}] — valor na unidade do posto.")
    coletada_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["gauge", "emitida_em"], name="unique_floodhub_forecast")]
        indexes = [models.Index(fields=["gauge", "-emitida_em"])]
        ordering = ["-emitida_em"]

    def __str__(self):
        return f"{self.gauge.gauge_id} @ {self.emitida_em:%Y-%m-%d %H:%M}"


class FloodHubSituacao(models.Model):
    """Histórico diário da situação (severidade) de cada posto — a última de cada dia local —
    para comparar com o observado (aba de validação)."""

    gauge = models.ForeignKey(FloodHubGauge, on_delete=models.CASCADE, related_name="situacoes")
    dia = models.DateField()
    severity = models.CharField(max_length=20)
    trend = models.CharField(max_length=20, blank=True)
    emitido_em = models.DateTimeField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["gauge", "dia"], name="unique_floodhub_situacao_dia")]
        ordering = ["-dia"]


class FloodHubEvento(models.Model):
    """Evento do Google Flood Hub: "inundação significativa" (vários postos, vários dias) ou "chuva repentina"
    (flash flood, probabilidade em 24 h). Guardamos os eventos do Brasil com a marca `afeta_rj`; só os que tocam o RJ
    levam o contorno (`geojson`). `ativo` = veio na última consulta."""

    class Tipo(models.TextChoices):
        SIGNIFICATIVO = "significativo", "Inundação significativa"
        FLASH = "flash", "Chuva repentina (flash flood)"

    tipo = models.CharField(max_length=15, choices=Tipo.choices)
    chave = models.CharField(max_length=200, help_text="ID do polígono do evento (estável enquanto o evento não muda).")
    nivel = models.CharField(max_length=20, blank=True, help_text="flash: provavel | muito_provavel; significativo: vazio.")
    inicio = models.DateTimeField(null=True, blank=True)
    fim = models.DateTimeField(null=True, blank=True)
    emitido_em = models.DateTimeField(null=True, blank=True)
    periodo_horas = models.PositiveSmallIntegerField(null=True, blank=True)
    area_km2 = models.FloatField(null=True, blank=True)
    populacao = models.BigIntegerField(null=True, blank=True)
    gauge_ids = models.JSONField(default=list, blank=True)
    afeta_rj = models.BooleanField(default=False)
    geojson = models.JSONField(null=True, blank=True)
    ativo = models.BooleanField(default=True)
    visto_em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["tipo", "chave"], name="unique_floodhub_evento")]
        ordering = ["-emitido_em", "-inicio"]
        verbose_name = "evento Flood Hub"
        verbose_name_plural = "eventos Flood Hub"

    def __str__(self):
        return f"{self.get_tipo_display()} · {self.chave[:12]}…"


class RecomendacaoAlarme(models.Model):
    """Recomendação de alarme/acionamento de sirene emitida pelo CEMADEN-RJ (risco geológico).

    Substitui a planilha de controle "Recomendação Cemaden" (campos NÚMERO, MUNICÍPIO, DATA, HORA, PROBABILIDADE,
    ESTAÇÃO, ÍNDICE, GATILHO, ACIONARAM?, SIRENES, RESPONSÁVEL, OBSERVAÇÃO) e acrescenta as colunas de chuva e o estágio
    operacional que a planilha já trazia. Pedido do usuário, 22/10/2026.
    """

    class Probabilidade(models.TextChoices):
        BAIXA = "Baixa", "Baixa"
        MODERADA = "Moderada", "Moderada"
        ALTA = "Alta", "Alta"
        MUITO_ALTA = "Muito Alta", "Muito Alta"

    class Gatilho(models.TextChoices):
        I = "I", "I"  # noqa: E741
        II = "II", "II"
        III = "III", "III"
        IV = "IV", "IV"

    class Estagio(models.TextChoices):
        ATENCAO = "ATENÇÃO", "Atenção"
        ALERTA = "ALERTA", "Alerta"
        ALERTA_MAXIMO = "ALERTA MÁXIMO", "Alerta máximo"

    numero = models.CharField(max_length=12, unique=True, help_text="NN_AAAA (sequencial do ano da recomendação).")
    municipio = models.CharField(max_length=120, db_index=True)
    data = models.DateField(db_index=True)
    hora = models.TimeField()
    probabilidade = models.CharField(max_length=12, choices=Probabilidade.choices)
    estacao = models.CharField("estação pluviométrica", max_length=250, blank=True)
    indice_alcancado = models.CharField("índice alcançado (texto livre)", max_length=200, blank=True)
    chuva_1h_mm = models.FloatField(null=True, blank=True)
    chuva_24h_mm = models.FloatField(null=True, blank=True)
    chuva_96h_mm = models.FloatField(null=True, blank=True)
    chuva_30d_mm = models.FloatField(null=True, blank=True)
    gatilho = models.CharField(max_length=15, blank=True, help_text="Gatilho(s) atingido(s): I, II, III e/ou IV; vários separados por vírgula (ex.: \"I,IV\").")
    estagio_operacional = models.CharField(max_length=15, choices=Estagio.choices, blank=True)
    # A recomendação é enviada primeiro; a validação (acionaram? quantas e quais sirenes?) vem depois — enquanto isso,
    # `acionaram` fica nulo ("aguardando validação").
    acionaram = models.BooleanField(null=True, blank=True, default=None, help_text="O município acionou a(s) sirene(s) após a recomendação? Nulo = aguardando validação.")
    sirenes_qtd = models.PositiveSmallIntegerField("quantidade de sirenes acionadas", null=True, blank=True)
    sirenes_acionadas = models.TextField(blank=True, help_text="Nomes das sirenes acionadas (texto livre).")
    validado_por = models.CharField(max_length=150, blank=True)
    validado_em = models.DateTimeField(null=True, blank=True)
    responsavel = models.CharField(max_length=150, blank=True)
    observacao = models.TextField(blank=True)
    origem = models.CharField(max_length=12, default="painel", help_text="'painel' ou 'planilha' (importada).")
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data", "-hora", "-id"]
        verbose_name = "recomendação de alarme"
        verbose_name_plural = "recomendações de alarme"

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipio = canonico_ou_original(self.municipio)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.numero} · {self.municipio}"


class AcionamentoMunicipio(models.Model):
    """Mobilização de sirene feita pelo PRÓPRIO município, sem recomendação do CEMADEN-RJ (aba "Acionamento pelo Município"
    da planilha de controle). Qualquer um dos 92 municípios (inclui os autônomos, como Angra)."""

    municipio = models.CharField(max_length=120, db_index=True)
    data = models.DateField(db_index=True)
    hora = models.TimeField(null=True, blank=True)
    probabilidade = models.CharField(max_length=12, blank=True, help_text="Probabilidade de deslizamento na hora (texto da planilha, normalizado).")
    sirene = models.TextField(blank=True, help_text="Nome(s) da(s) sirene(s) mobilizada(s).")
    tipo_alarme = models.CharField(max_length=30, default="MOBILIZAÇÃO")
    quantidade = models.PositiveSmallIntegerField(null=True, blank=True)
    responsavel = models.CharField("responsável/usuário do município", max_length=150, blank=True)
    observacao = models.TextField(blank=True)
    origem = models.CharField(max_length=12, default="painel")
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data", "-hora", "-id"]
        verbose_name = "acionamento pelo município"
        verbose_name_plural = "acionamentos pelo município"

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipio = canonico_ou_original(self.municipio)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.municipio} · {self.data}"


class MunicipioComSirene(models.Model):
    """Municípios que aparecem na aba "Acionamentos do município" (os que têm sirenes). Editável no Admin do Django:
    marque/desmarque `ativo` ou inclua outro município quando passar a ter sirenes. Inicia com 17: os 13 que o CEMADEN-RJ
    gerencia + Rio de Janeiro, Niterói, Angra dos Reis e Mangaratiba (decisão do usuário, 22/10/2026)."""

    municipio = models.CharField(max_length=120, unique=True)
    ativo = models.BooleanField(default=True, help_text="Desmarque para tirar da lista sem apagar o histórico.")
    observacao = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["municipio"]
        verbose_name = "município com sirenes (acionamento pelo município)"
        verbose_name_plural = "municípios com sirenes (acionamento pelo município)"

    def save(self, *args, **kwargs):
        from core.municipios import canonico_ou_original

        self.municipio = canonico_ou_original(self.municipio)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.municipio


class NivelMonitoramento(models.Model):
    """Nível de Monitoramento (NM 0 a NM 5, PLANCON 2026/2027) VIGENTE de cada município — uma linha por município.

    Município sem linha = NM 0 (Vigilância). O NM é lançado por um plantonista (inserção humana); o histórico completo fica em
    `NivelMonitoramentoRegistro`. Regras de validação em core/niveis_monitoramento.py."""

    municipio = models.CharField(max_length=120, unique=True)
    nivel = models.PositiveSmallIntegerField(default=0)
    vigencia_ate = models.DateTimeField(null=True, blank=True, help_text="Fim da vigência (máx. 24 h para NM 2+); vencida = revisar.")
    registro = models.ForeignKey("NivelMonitoramentoRegistro", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    origem = models.CharField(max_length=10, default="humano", help_text="humano (lançado por um plantonista) ou automatico (gerado pelo sistema a partir dos mapas de risco).")
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["municipio"]
        verbose_name = "nível de monitoramento vigente"
        verbose_name_plural = "níveis de monitoramento vigentes"

    def __str__(self):
        return f"{self.municipio} · NM {self.nivel}"


class NivelMonitoramentoRegistro(models.Model):
    """Histórico (só acrescenta) dos lançamentos de Nível de Monitoramento: quem, quando, por quê, aprovação e avisos prévios."""

    municipio = models.CharField(max_length=120, db_index=True)
    nivel = models.PositiveSmallIntegerField()
    nivel_anterior = models.PositiveSmallIntegerField(default=0)
    equipe = models.CharField(max_length=3, blank=True, help_text="met, hid ou geo.")
    antecedencia = models.CharField(max_length=10, blank=True, help_text="mais_2h, ate_2h ou em_curso.")
    area_delimitada = models.BooleanField(default=False)
    populacao_exposta = models.BooleanField(default=False)
    motivo = models.TextField(blank=True)
    ferramentas = models.CharField(max_length=200, blank=True, help_text="Ferramentas da Idap usadas, separadas por vírgula.")
    vigencia_ate = models.DateTimeField(null=True, blank=True)
    aprovado_por = models.CharField(max_length=150, blank=True)
    comdec_avisada_em = models.DateTimeField(null=True, blank=True)
    redec_avisada_em = models.DateTimeField(null=True, blank=True)
    aviso_simultaneo = models.BooleanField(default=False)
    aviso_motivo = models.CharField(max_length=300, blank=True)
    encerramento = models.BooleanField(default=False, help_text="Retorno à normalidade (cancelamento/encerramento do alerta, não alerta novo).")
    lote = models.CharField(max_length=36, blank=True, db_index=True, help_text="Identificador do lançamento em lote (vários municípios de uma vez).")
    origem = models.CharField(max_length=10, default="humano", help_text="humano ou automatico (sistema).")
    sinais = models.JSONField(default=list, blank=True, help_text="Sinais que sustentaram o nível (só nos registros automáticos).")
    registrado_por = models.CharField(max_length=150, blank=True)
    registrado_em = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-registrado_em", "-id"]
        verbose_name = "registro de nível de monitoramento"
        verbose_name_plural = "registros de nível de monitoramento"

    def __str__(self):
        return f"{self.municipio} · NM {self.nivel_anterior}→{self.nivel} · {self.registrado_em:%d/%m %H:%M}"


class ConfiguracaoNm(models.Model):
    """Configuração e estado da automação do Nível de Monitoramento (uma linha só, pk=1; editável no Admin).

    O sistema gera sozinho, a partir dos mapas de risco (hidrológico, geológico e severidade meteorológica), os níveis que não dependem de validação
    humana, até `nivel_maximo_auto` (padrão NM 3). Acima disso só sugere (aba Produção → Pendências). NM 4 e NM 5 são sempre decisão humana."""

    ativo = models.BooleanField(default=True, help_text="Desligue para o sistema parar de gerar níveis sozinho.")
    nivel_maximo_auto = models.PositiveSmallIntegerField(default=3, help_text="Maior NM que o sistema pode gerar sem validação (0 a 3; NM 4 e 5 nunca).")
    ultima_execucao = models.DateTimeField(null=True, blank=True)
    ultimo_resumo = models.JSONField(default=dict, blank=True)

    class Meta:
        verbose_name = "automação do nível de monitoramento"
        verbose_name_plural = "automação do nível de monitoramento"

    @classmethod
    def obter(cls) -> "ConfiguracaoNm":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        self.nivel_maximo_auto = max(0, min(int(self.nivel_maximo_auto), 3))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Automação do NM · {'ativa' if self.ativo else 'desligada'} · até NM {self.nivel_maximo_auto}"


import re as _re

_NAO_BMP = _re.compile("[\U00010000-\U0010FFFF]")
_TOKEN = _re.compile(r"\{\{u:([0-9A-F]{5,6})\}\}")


class TextFieldSeguro(models.TextField):
    """TextField que sobrevive ao MySQL em utf8 de 3 bytes do servidor: ele CORTA o texto no primeiro caractere de 4 bytes (emoji como 📅 e 🌧) sem avisar.
    Na gravação cada caractere fora do plano básico vira `{{u:1F4C5}}`; na leitura volta ao caractere. Não muda a coluna (a migração enxerga um TextField)."""

    def get_prep_value(self, value):
        v = super().get_prep_value(value)
        return _NAO_BMP.sub(lambda m: "{{u:%X}}" % ord(m.group()), v) if isinstance(v, str) else v

    def from_db_value(self, value, expression, connection):
        return _TOKEN.sub(lambda m: chr(int(m.group(1), 16)), value) if isinstance(value, str) else value

    def deconstruct(self):
        nome, _caminho, args, kwargs = super().deconstruct()
        return nome, "django.db.models.TextField", args, kwargs


# ---------------------------------------------------------------- Informativo meteorológico (29/10/2026)
class InformativoMeteorologico(models.Model):
    """Informativo meteorológico do CEMADEN-RJ (nº/AAAA): cenário atual e previsão das próximas 6 h por REDEC, no modelo de texto do grupo de operadores.

    O texto é gerado a partir da matriz por REDEC (`InformativoRegiao`) e pode ser ajustado à mão; guarda-se o texto final E a matriz. A numeração reinicia
    a cada ano e o número é reservado ao criar o rascunho. Fluxo: rascunho → revisado → enviado (ou cancelado, nunca apagado). Documentação: docs/informativo-meteorologico.md."""

    class Estado(models.TextChoices):
        RASCUNHO = "rascunho", "Rascunho"
        REVISADO = "revisado", "Revisado"
        ENVIADO = "enviado", "Enviado"
        CANCELADO = "cancelado", "Cancelado"

    numero = models.PositiveIntegerField()
    ano = models.PositiveIntegerField(db_index=True)
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.RASCUNHO, db_index=True)
    emitido_em = models.DateTimeField(null=True, blank=True, db_index=True, help_text="Data e hora que vão no texto (padrão: agora ao criar).")
    texto = TextFieldSeguro(blank=True, help_text="Texto final (gerado e/ou ajustado à mão).")
    texto_gerado = TextFieldSeguro(blank=True, help_text="Último texto gerado pela matriz (para saber se houve ajuste manual).")
    texto_livre = models.BooleanField(default=False, help_text="Modo texto livre: casos fora do padrão; a matriz não gera o texto.")
    aproximacao_regioes = models.JSONField(default=list, blank=True, help_text="REDECs de que núcleos de chuva se aproximam.")
    aproximacao_por = models.CharField(max_length=40, blank=True, help_text="De onde vêm (ex.: Minas Gerais).")
    aproximacao_intensidade = models.CharField(max_length=40, blank=True)
    radar_fonte = models.CharField(max_length=120, blank=True, help_text="Ex.: Radar Tool INEA (Pico do Couto).")
    radar_quadro_em = models.DateTimeField(null=True, blank=True, help_text="Hora do quadro de radar anexado.")
    publico = models.BooleanField(default=True, help_text="Mostrar na página pública enquanto vigente (6 h).")
    observacao = models.CharField(max_length=300, blank=True)
    motivo_cancelamento = models.CharField(max_length=300, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    revisado_por = models.CharField(max_length=150, blank=True)
    revisado_em = models.DateTimeField(null=True, blank=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    enviado_em = models.DateTimeField(null=True, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    historico = models.JSONField(default=list, blank=True, help_text="Quem fez o quê e quando (criou, editou, revisou, enviou, cancelou).")
    importado = models.BooleanField(default=False, help_text="Veio da planilha de controle (2020-2026).")

    class Meta:
        ordering = ["-ano", "-numero"]
        constraints = [models.UniqueConstraint(fields=["ano", "numero"], name="unique_informativo_numero_por_ano")]
        verbose_name = "informativo meteorológico"
        verbose_name_plural = "informativos meteorológicos"

    def __str__(self):
        return f"Informativo nº {self.numero}/{self.ano} · {self.get_estado_display()}"


class InformativoRegiao(models.Model):
    """Uma linha por REDEC do informativo: chuva atual, chuva prevista nas 6 h e complementos; SMS enviado (SIM/NÃO) para o controle."""

    informativo = models.ForeignKey(InformativoMeteorologico, on_delete=models.CASCADE, related_name="regioes")
    regiao = models.CharField(max_length=30)
    chuva_atual = models.CharField(max_length=40, blank=True)
    raios_atual = models.BooleanField(default=False)
    chuva_prevista = models.CharField(max_length=40, blank=True)
    vento_previsto = models.CharField(max_length=40, blank=True, help_text="Rajadas: moderado | moderado_ocasion_forte | forte.")
    raios = models.BooleanField(default=False)
    granizo = models.BooleanField(default=False)
    isolada = models.BooleanField(default=False)
    sms_enviado = models.BooleanField(default=False)
    sms_enviado_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["informativo", "regiao"], name="unique_informativo_regiao")]
        ordering = ["informativo", "regiao"]
        verbose_name = "região do informativo"
        verbose_name_plural = "regiões do informativo"

    def __str__(self):
        return f"{self.informativo} · {self.regiao}"


class InformativoEnvio(models.Model):
    """Envio registrado de um informativo já enviado: reenvios do radar (vários por informativo, cada um com o radar escolhido e a hora do quadro) e
    canais da Idap (SMS, Google Alertas, TV por assinatura, DCA) com a validação por outra pessoa. O painel NÃO envia: registra o que a equipe fez."""

    class Tipo(models.TextChoices):
        RADAR = "radar", "Radar"
        IDAP = "idap", "Idap"

    informativo = models.ForeignKey(InformativoMeteorologico, on_delete=models.CASCADE, related_name="envios")
    tipo = models.CharField(max_length=10, choices=Tipo.choices)
    canal = models.CharField(max_length=40, help_text="Radar | SMS | Google Alertas | TV por assinatura | DCA.")
    detalhe = models.CharField(max_length=160, blank=True, help_text="Radar e produto usados (ex.: Radar Tool INEA (Guaratiba)).")
    quadro_em = models.DateTimeField(null=True, blank=True, help_text="Hora do quadro de radar enviado.")
    regioes = models.JSONField(default=list, blank=True)
    protocolo = models.CharField(max_length=80, blank=True, help_text="Número/identificação do disparo na Idap.")
    autorizado_por = models.CharField(max_length=120, blank=True, help_text="Quem autorizou (ok do diretor) — Idap.")
    observacao = models.CharField(max_length=300, blank=True)
    enviado_em = models.DateTimeField(default=timezone.now)
    enviado_por = models.CharField(max_length=150, blank=True)
    validado_em = models.DateTimeField(null=True, blank=True)
    validado_por = models.CharField(max_length=150, blank=True)

    class Meta:
        ordering = ["-enviado_em", "-id"]
        verbose_name = "envio do informativo"
        verbose_name_plural = "envios do informativo"

    def __str__(self):
        return f"{self.informativo} · {self.canal}"


class ConfiguracaoInformativo(models.Model):
    """Textos e regras configuráveis do informativo (uma linha só, pk=1; Admin): rodapé do texto e cadência do radar."""

    rodape = models.TextField(
        default=(
            "Em caso de mudança de cenário, a Defesa Civil Estadual atualizará as informações e emitirá os alertas necessários pelas equipes de monitoramento do CEMADEN-RJ."
        ),
        blank=True,
    )
    radar_fonte = models.CharField(max_length=120, default="Radar Tool INEA (Pico do Couto)")
    validade_horas = models.PositiveSmallIntegerField(default=6, help_text="Validade do informativo (renovar a cada 6 h se a chuva continua).")
    cadencia_radar_min = models.JSONField(
        default=dict, blank=True,
        help_text='Minutos entre reenvios do radar: {"intenso": 30, "moderada": 60, "noite": 120, "noite_fraca": 180}. Vazio = padrão do protocolo.',
    )

    class Meta:
        verbose_name = "configuração do informativo"
        verbose_name_plural = "configuração do informativo"

    @classmethod
    def obter(cls) -> "ConfiguracaoInformativo":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return "Configuração do informativo"



class RetiradaAcumulado(models.Model):
    """Dado suspeito tirado SÓ da publicação dos 10 maiores acumulados em 24 h (24/12/2026, pedido do usuário), com quem tirou e quem devolveu. Não é
    uma suspensão: o resto do painel continua usando o dado. A linha nunca é apagada: é o registro para consulta. Vale para a janela que termina em
    `janela_fim`; nome, município e valor ficam copiados, para o registro continuar legível se a estação mudar ou sair do cadastro."""

    janela_fim = models.DateTimeField(db_index=True, help_text="Fim da janela de 24 h da publicação (normalmente 06 h).")
    station = models.ForeignKey(Station, null=True, on_delete=models.SET_NULL, related_name="retiradas_acumulado")
    estacao_nome = models.CharField(max_length=255)
    municipio = models.CharField(max_length=120, blank=True)
    valor_mm = models.FloatField(help_text="Acumulado em 24 h no momento em que foi tirado.")
    tirado_por = models.CharField(max_length=310)
    tirado_em = models.DateTimeField(auto_now_add=True)
    devolvido_por = models.CharField(max_length=310, blank=True)
    devolvido_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-tirado_em"]
        verbose_name = "dado tirado da publicação de acumulados"
        verbose_name_plural = "dados tirados da publicação de acumulados"

    def __str__(self):
        return f"{self.municipio} · {self.estacao_nome} · {self.valor_mm} mm · {self.tirado_por}"


class AvisoMeteorologico(models.Model):
    """Aviso meteorológico do CEMADEN-RJ (nº/AAAA), emitido pelas meteorologistas e arte para as redes: vigência, região (vazio = todo o estado),
    sistemas atuantes, texto (trechos entre ** viram negrito) e o SMS/TV do Idap (146 e 62 caracteres). O painel NÃO envia nada: registra o aviso e
    o que a equipe enviou. Fluxo: rascunho → emitido (ou cancelado, nunca apagado). Numeração reinicia a cada ano; o número é reservado ao criar."""

    class Estado(models.TextChoices):
        RASCUNHO = "rascunho", "Rascunho"
        EMITIDO = "emitido", "Emitido"
        CANCELADO = "cancelado", "Cancelado"

    numero = models.PositiveIntegerField()
    ano = models.PositiveIntegerField(db_index=True)
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.RASCUNHO, db_index=True)
    vigencia_inicio = models.DateTimeField(db_index=True)
    vigencia_fim = models.DateTimeField(db_index=True)
    regioes = models.JSONField(default=list, blank=True, help_text="REDECs do aviso; vazio = todo o estado.")
    sistemas = models.JSONField(default=list, blank=True, help_text="Códigos do catálogo de sistemas atuantes.")
    icones = models.JSONField(default=list, blank=True, help_text='"chuva", "vento" e/ou "calor".')
    texto = TextFieldSeguro(blank=True, help_text="Texto original do aviso (vai na legenda da publicação); trechos entre ** ficam em negrito.")
    resumo = models.JSONField(default=dict, blank=True, help_text="Resumo da arte: titulo, linha, esperar [{icone, titulo, texto}] e fazer [{icone, texto}].")
    sms_texto = models.CharField(max_length=146, blank=True, help_text="Mensagem do SMS do Idap (até 146 caracteres).")
    tv_texto = models.CharField(max_length=62, blank=True, help_text="Mensagem da TV por assinatura do Idap (até 62 caracteres).")
    idap_enviado = models.BooleanField(default=False)
    idap_municipios = models.JSONField(default=list, blank=True)
    idap_protocolo = models.CharField(max_length=80, blank=True)
    idap_enviado_em = models.DateTimeField(null=True, blank=True)
    motivo_cancelamento = models.CharField(max_length=300, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    emitido_por = models.CharField(max_length=150, blank=True)
    emitido_em = models.DateTimeField(null=True, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    historico = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-ano", "-numero"]
        constraints = [models.UniqueConstraint(fields=["ano", "numero"], name="unique_aviso_met_numero_por_ano")]
        verbose_name = "aviso meteorológico"
        verbose_name_plural = "avisos meteorológicos"

    def __str__(self):
        return f"Aviso nº {self.numero:02d}/{self.ano} · {self.get_estado_display()}"


class NotaHidrologica(models.Model):
    """Nota Hidrológica do CEMADEN-RJ (22/12/2026): nº/AAAA e atualizações (00 = nota original, 01, 02… = atualizações da mesma nota),
    no modelo usado pela equipe ("Nota Hidrológica - dd/mm/aaaa - HHhMM"). O painel só sugere o rascunho e guarda o que foi emitido; não envia nada."""

    numero = models.PositiveIntegerField()
    ano = models.PositiveIntegerField(db_index=True)
    atualizacao = models.PositiveIntegerField(default=0, help_text="0 = nota original; 1, 2… = atualizações da mesma nota.")
    emitida_em = models.DateTimeField(db_index=True)
    texto = TextFieldSeguro(blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-ano", "-numero", "-atualizacao"]
        constraints = [models.UniqueConstraint(fields=["ano", "numero", "atualizacao"], name="unique_nota_hidro_numero_atualizacao")]
        verbose_name = "nota hidrológica"
        verbose_name_plural = "notas hidrológicas"

    def __str__(self):
        return f"Nota Hidrológica nº {self.numero:02d}/{self.ano} · atualização {self.atualizacao:02d}"


class OcorrenciaPlantao(models.Model):
    """Livro de ocorrências (L.O.) do plantão da meteorologia: um registro por turno (07 h → 07 h), identificado pela data em que o turno COMEÇOU.
    Guarda os campos do procedimento 03 e o texto final que a equipe copia para o e-mail e para o arquivo "Livro de ocorrências"."""

    data = models.DateField(unique=True, help_text="Data em que o turno começou (07 h).")
    plantao = models.CharField(max_length=60, blank=True)
    operador = models.CharField("Técnico em Meteorologia", max_length=120, blank=True)
    tecnico_encerra = models.CharField(max_length=120, blank=True)
    hora_encerra = models.CharField(max_length=5, blank=True)
    tecnico_inicia = models.CharField(max_length=120, blank=True)
    hora_inicia = models.CharField(max_length=5, blank=True)
    ocorrencias = models.JSONField(default=list, blank=True, help_text="Linhas livres: [{tipo, texto, hora, bloco}].")
    formato = models.PositiveSmallIntegerField(default=1, help_text="1 = texto único (até 12/2026); 2 = duas seções (07h-19h e 19h-07h), no formato dos e-mails.")
    operador_noite = models.CharField("Técnico em Meteorologia (noite)", max_length=120, blank=True, help_text="Técnico em Meteorologia das 19h às 07h (vazio = o mesmo do dia, que fica em `operador`).")
    ajustes = models.JSONField(default=dict, blank=True, help_text="Correções do técnico nas linhas automáticas: {chave: {hora, texto, oculta}}.")
    observacao = TextFieldSeguro(blank=True, help_text="Obs. no fim do e-mail.")
    texto_enviado = TextFieldSeguro(blank=True, help_text="Texto do último envio por e-mail.")
    texto = TextFieldSeguro(blank=True, help_text="Texto final do e-mail (gerado e/ou ajustado à mão).")
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    enviado_em = models.DateTimeField(null=True, blank=True, help_text="Último envio do L.O. por e-mail pelo painel (não conta o teste).")
    enviado_por = models.CharField(max_length=150, blank=True)
    enviado_para = models.TextField(blank=True, help_text="Destinatários do último envio, um por linha.")

    class Meta:
        ordering = ["-data"]
        verbose_name = "ocorrência do plantão (L.O.)"
        verbose_name_plural = "livro de ocorrências do plantão"

    def __str__(self):
        return f"L.O. {self.data}"


class ItemPlantao(models.Model):
    """Marca "feito" de um item do checklist do plantão (`core/plantao.py`), compartilhada entre os técnicos. `data` = dia em que o turno
    (07 h → 07 h) começou; a lista de itens e horários fica no código, não no banco."""

    data = models.DateField(db_index=True)
    codigo = models.CharField(max_length=40)
    feito_por = models.CharField(max_length=150, blank=True)
    feito_em = models.DateTimeField(default=timezone.now)
    numero = models.PositiveIntegerField(null=True, blank=True, help_text="Nº do briefing ou da tendência, digitado pelo técnico (a numeração é da equipe).")
    instagram_hora = models.CharField(max_length=5, blank=True, help_text="Hora (HH:MM) da postagem do briefing ou da tendência no Instagram, opcional.")
    observacao = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["data", "feito_em"]
        constraints = [models.UniqueConstraint(fields=["data", "codigo"], name="unique_item_plantao_por_turno")]
        verbose_name = "item do checklist do plantão"
        verbose_name_plural = "checklist do plantão"

    def __str__(self):
        return f"{self.data} · {self.codigo}"


class PanoramaMeteorologico(models.Model):
    """Previsão de curto prazo (nowcasting) do meteorologista: cenário atual e cenário futuro. Todo dia às 06 h e às 18 h, e em outros horários quando
    precisar. O briefing do mesmo horário copia o texto. Existir o registro = foi validado por alguém."""

    inicio = models.DateTimeField(unique=True, help_text="Hora do panorama; também é o começo da validade.")
    fim = models.DateTimeField()
    conteudo = models.JSONField(default=dict, blank=True, help_text="Campos do panorama (`core/panorama.py`, CAMPOS).")
    validado_por = models.CharField(max_length=150, blank=True)
    validado_em = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-inicio"]
        verbose_name = "panorama meteorológico"
        verbose_name_plural = "panoramas meteorológicos"

    def __str__(self):
        return f"Panorama de {timezone.localtime(self.inicio):%d/%m/%Y %Hh%M}"


class ResumoObservado(models.Model):
    """Resumo das condições observadas, das 06h30: o que aconteceu na noite, na madrugada e no começo da manhã. `data` é a do turno (07 h → 07 h), como em
    `ItemPlantao`; o resumo sai no dia seguinte. O texto é do técnico; o painel só sugere (`core/resumo_observado.py`)."""

    data = models.DateField(unique=True, help_text="Dia em que o turno começou (o resumo sai na manhã seguinte).")
    hora = models.CharField(max_length=5, default="06:30", help_text="Hora escrita na mensagem (HH:MM).")
    texto = TextFieldSeguro(blank=True)
    enviado_em = models.DateTimeField(null=True, blank=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    texto_enviado = TextFieldSeguro(blank=True, help_text="A mensagem como saiu no Telegram, com título, data e hora.")
    importado = models.BooleanField(default=False, help_text="Veio das mensagens antigas do Telegram: somente leitura no painel.")
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data"]
        verbose_name = "resumo das condições observadas"
        verbose_name_plural = "resumos das condições observadas"

    def __str__(self):
        return f"Resumo das condições observadas do turno de {self.data:%d/%m/%Y}"


class Briefing(models.Model):
    """Briefing das condições meteorológicas ("Boletim nº N"), dois por turno: `noite` (posto por volta das 18 h) e `dia` (por volta das 06 h da manhã
    seguinte). `data` é a do turno (07 h → 07 h), como em `ItemPlantao`. O número é o da equipe, digitado pelo técnico; `ano` é o do dia em que o
    briefing sai. Marcar como enviado marca o item do checklist, e a linha entra no livro de ocorrências."""

    class Periodo(models.TextChoices):
        NOITE = "noite", "Noite"
        DIA = "dia", "Manhã"

    data = models.DateField(help_text="Data em que o turno começou (07 h).")
    periodo = models.CharField(max_length=5, choices=Periodo.choices)
    numero = models.PositiveIntegerField(null=True, blank=True, help_text="Nº da equipe, digitado pelo técnico.")
    ano = models.PositiveIntegerField()
    partes = models.JSONField(default=dict, blank=True, help_text="área → {conteudo, mapas, por, em} (`core/briefing.py`, AREAS). `por` vazio = saiu sem validação.")
    panorama = models.JSONField(null=True, blank=True, help_text="Panorama como saiu no briefing (copiado ao marcar como enviado).")
    texto_original = TextFieldSeguro(blank=True, default="", help_text="Só nos importados do Telegram: o texto como saiu. Preenchido = somente leitura no painel.")
    enviado_em = models.DateTimeField(null=True, blank=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data", "periodo"]
        constraints = [models.UniqueConstraint(fields=["data", "periodo"], name="unique_briefing_turno_periodo")]
        verbose_name = "briefing"
        verbose_name_plural = "briefings"

    def __str__(self):
        return f"Briefing nº {self.numero or '—'}/{self.ano} · {self.data} {self.get_periodo_display()}"


class Tendencia(models.Model):
    """Previsão e tendência meteorológica para os próximos dias (segunda e quinta, em geral 4 dias), uma por turno. Número da equipe, digitado pelo
    técnico. Como no briefing, o painel não envia: marcar como enviada marca o item do checklist."""

    data = models.DateField(unique=True, help_text="Data em que o turno começou (07 h).")
    numero = models.PositiveIntegerField(null=True, blank=True, help_text="Nº da equipe, digitado pelo técnico.")
    ano = models.PositiveIntegerField()
    resumo = TextFieldSeguro(blank=True)
    dias = models.JSONField(default=list, blank=True, help_text="[{data, texto, tmax, tmin, icone}] em ordem de data.")
    texto_original = TextFieldSeguro(blank=True, default="", help_text="Só nos importados do Telegram: o texto como saiu. Preenchido = somente leitura no painel.")
    enviado_em = models.DateTimeField(null=True, blank=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-data"]
        verbose_name = "tendência meteorológica"
        verbose_name_plural = "tendências meteorológicas"

    def __str__(self):
        return f"Tendência nº {self.numero or '—'}/{self.ano} · {self.data}"


class BoletimExtraordinario(models.Model):
    """Boletim extraordinário, feito quando a situação pede. Número, data e hora são automáticos (`core/boletim.py`): o rascunho já reserva o número.
    Enquanto é rascunho acompanha o painel; ao marcar como enviado, `conteudo` guarda tudo como saiu."""

    numero = models.PositiveIntegerField(null=True, blank=True, help_text="Sequência do ano. Vazio só em importado sem número.")
    ano = models.PositiveIntegerField()
    data = models.DateField(db_index=True, help_text="Dia de `referencia`.")
    referencia = models.DateTimeField(help_text="Data e hora do boletim: os dados são os que valem até ela.")
    chuva_modo = models.CharField(max_length=3, choices=[("24h", "24 horas"), ("1h", "1 hora")], default="24h")
    chuva_fim = models.DateTimeField(null=True, blank=True, help_text="Fim da janela da chuva; vazio = a hora do boletim.")
    fora = models.JSONField(default=list, blank=True, help_text="Estações tiradas só deste boletim: [{station_id, estacao, municipio, valor, por, em}].")
    chuva_validada = models.JSONField(null=True, blank=True, help_text="{faixas, por, em}: os acumulados como a meteorologia validou.")
    textos = models.JSONField(default=dict, blank=True, help_text="Seções corrigidas à mão: {campo: texto}. Ausente = acompanha o painel.")
    conteudo = models.JSONField(null=True, blank=True, help_text="O boletim como saiu (`core/boletim.py`, montar).")
    texto_original = TextFieldSeguro(blank=True, default="", help_text="Só nos importados do Telegram: o texto como saiu. Preenchido = somente leitura no painel.")
    enviado_em = models.DateTimeField(null=True, blank=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-referencia", "-id"]
        verbose_name = "boletim extraordinário"
        verbose_name_plural = "boletins extraordinários"

    def __str__(self):
        return f"Boletim extraordinário nº {self.numero or '—'}/{self.ano}"


class AlertaPopulacao(models.Model):
    """Alerta à população pela Idap (SMS, TV por assinatura e Defesa Civil Alerta/Cell Broadcast), com todos os campos que o portal pede. O painel prepara,
    aprova e registra; quem envia é o especialista, no portal (VPN e conta gov.br individual). Regras em `core/alertas_idap.py`.
    O histórico das planilhas de controle entra na mesma tabela, com `origem` diferente de "painel" e somente leitura."""

    class Estado(models.TextChoices):
        RASCUNHO = "rascunho", "Rascunho"
        APROVACAO = "aprovacao", "Aguardando aprovação"
        DEVOLVIDO = "devolvido", "Devolvido para corrigir"
        APROVADO = "aprovado", "Aprovado, falta enviar na Idap"
        ENVIADO = "enviado", "Enviado"
        ENCERRADO = "encerrado", "Encerrado"
        CANCELADO = "cancelado", "Cancelado"

    class Origem(models.TextChoices):
        PAINEL = "painel", "Registrado no painel"
        IDAP = "idap", "Planilha de controle da Idap"
        DCA = "dca", "Planilha de controle do Cell Broadcast"
        TELEGRAM = "telegram", "Grupo do Telegram"

    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.RASCUNHO, db_index=True)
    origem = models.CharField(max_length=10, choices=Origem.choices, default=Origem.PAINEL)
    chave_externa = models.CharField(max_length=60, null=True, blank=True, unique=True, help_text="Só nos importados: evita entrar duas vezes.")
    orgao = models.CharField(max_length=120, blank=True, help_text="Quem enviou. Vazio = CEMADEN-RJ.")

    # o que a Idap pede, na ordem do portal
    nivel = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Nível de Monitoramento (2 a 5) que sustenta o alerta.")
    categoria = models.CharField(max_length=60, blank=True, db_index=True)
    severidade = models.CharField(max_length=20, blank=True)
    urgencia = models.CharField(max_length=20, blank=True)
    confianca = models.CharField(max_length=20, blank=True)
    acao = models.CharField("ação necessária", max_length=40, blank=True)
    inicio = models.DateTimeField(null=True, blank=True)
    inicio_agora = models.BooleanField(default=False, help_text='Caixa "Agora" da Idap: a vigência começa no envio.')
    fim = models.DateTimeField(null=True, blank=True)
    regioes = models.JSONField(default=list, blank=True, help_text="REDECs escolhidas inteiras (só para escrever o texto; vale `municipios`).")
    municipios = models.JSONField(default=list, blank=True)
    municipios_busca = models.TextField(blank=True, editable=False, help_text="|Município|Município|: procura por município no SQLite e no MySQL.")
    area = models.CharField(max_length=300, blank=True, help_text="Área delimitada (polígono): bairro, comunidade ou descrição. Vazio = município inteiro.")
    area_segura = models.CharField(max_length=300, blank=True, help_text="Ponto de apoio ou área segura informada.")
    descricao = TextFieldSeguro(blank=True)
    recomendacoes = TextFieldSeguro(blank=True, help_text="Uma por linha.")
    sms = models.BooleanField(default=False)
    tv = models.BooleanField(default=False)
    dca = models.BooleanField(default=False)
    outros_canais = models.CharField(max_length=80, blank=True)
    texto_sms = models.CharField(max_length=300, blank=True, help_text="A Idap usa a mesma caixa para SMS e Cell Broadcast (146). Os antigos podem passar disso.")
    texto_tv = models.CharField(max_length=120, blank=True, help_text="Até 62 na Idap.")
    simulado = models.BooleanField(default=False)

    # critérios do Severo e do Extremo e aviso ao município
    criterios = models.JSONField(default=dict, blank=True, help_text="{antecedencia, gatilho, populacao_exposta, comdec_em, redec_em, aviso_motivo}.")
    referencia = models.JSONField(default=dict, blank=True, help_text="De onde nasceu: {tipo: recomendacao|aviso|informativo|risco, id, titulo}.")
    anterior = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="atualizacoes", help_text="Alerta que este atualiza (CAP).")

    aprovado_por = models.CharField(max_length=150, blank=True)
    aprovado_em = models.DateTimeField(null=True, blank=True)
    aprovado_via = models.CharField(max_length=10, blank=True, help_text='"painel" ou "grupo".')
    enviado_em = models.DateTimeField(null=True, blank=True, db_index=True)
    enviado_por = models.CharField(max_length=150, blank=True)
    id_idap = models.CharField(max_length=20, blank=True, db_index=True)
    encerrado_em = models.DateTimeField(null=True, blank=True)
    encerrado_por = models.CharField(max_length=150, blank=True)
    observacao = models.CharField(max_length=300, blank=True)

    historico = models.JSONField(default=list, blank=True, help_text="[{acao, por, em, nota}].")
    versao = models.PositiveIntegerField(default=0)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-enviado_em", "-id"]
        verbose_name = "alerta à população (Idap)"
        verbose_name_plural = "alertas à população (Idap)"

    def __str__(self):
        return f"{self.categoria or 'Alerta'} · {self.get_estado_display()}"

    def save(self, *args, **kwargs):
        self.municipios_busca = f"|{'|'.join(self.municipios)}|" if self.municipios else ""
        super().save(*args, **kwargs)


class AlertaModelo(models.Model):
    """Mensagem pronta por categoria (painel azul dos alertas). Os textos aceitam campos entre chaves: {hoje}, {amanha}, {periodo}, {municipio}, {bairro},
    {rio} e {ponto}. Nasce com as mensagens que a equipe já usa e é editável na tela."""

    nome = models.CharField(max_length=80)
    categoria = models.CharField(max_length=60, db_index=True)
    nivel = models.PositiveSmallIntegerField(default=2)
    acao = models.CharField(max_length=40, blank=True, help_text="Vazio = a do nível.")
    descricao = TextFieldSeguro(blank=True)
    recomendacoes = TextFieldSeguro(blank=True)
    texto_sms = models.CharField(max_length=300, blank=True)
    texto_tv = models.CharField(max_length=120, blank=True)
    com_sirene = models.BooleanField(default=False, help_text="Usado na mensagem de deslizamento que parte de uma recomendação de mobilização.")
    validado = models.BooleanField(default=False, help_text="Alguém da equipe conferiu. Falso = proposta do painel.")
    ordem = models.PositiveSmallIntegerField(default=0)
    ativo = models.BooleanField(default=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["categoria", "ordem", "id"]
        verbose_name = "mensagem pronta de alerta"
        verbose_name_plural = "mensagens prontas de alerta"

    def __str__(self):
        return self.nome


class PontoApoio(models.Model):
    """Ponto de apoio do protocolo das sirenes (SRAAS). O nome do responsável é dado pessoal: só em `dados`, cifrado (core/contatos.py). O repositório é
    público: a lista entra por importação, nunca pelo código."""

    municipio = models.CharField(max_length=60, db_index=True)
    nome = models.CharField(max_length=160)
    endereco = models.CharField(max_length=250, blank=True)
    lat = models.FloatField(null=True, blank=True)
    lon = models.FloatField(null=True, blank=True)
    capacidade = models.PositiveIntegerField(null=True, blank=True)
    capacidade_nota = models.CharField(max_length=80, blank=True, help_text='Quando a capacidade não veio em pessoas ("200 m²").')
    conferir = models.CharField(max_length=300, blank=True, help_text="O que ficou em dúvida e precisa ser confirmado com o município.")
    observacao = models.CharField(max_length=300, blank=True)
    dados = models.TextField(blank=True, editable=False)
    fonte = models.CharField(max_length=120, blank=True)
    ativo = models.BooleanField(default=True)
    versao = models.PositiveIntegerField(default=0)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    historico = models.JSONField(default=list, blank=True, help_text="[{acao, campos, por, em}]: nunca o nome do responsável.")

    class Meta:
        ordering = ["municipio", "nome"]
        verbose_name = "ponto de apoio"
        verbose_name_plural = "pontos de apoio"

    def __str__(self):
        return f"{self.municipio}: {self.nome}"


class SireneProtocolo(models.Model):
    """Sirene como está no anexo do município no protocolo: comunidades, moradores e para onde a população vai."""

    municipio = models.CharField(max_length=60, db_index=True)
    nome = models.CharField(max_length=120)
    comunidades = models.CharField(max_length=500, blank=True)
    moradores = models.PositiveIntegerField(null=True, blank=True)
    moradores_nota = models.CharField(max_length=80, blank=True)
    rota_sinalizada = models.CharField(max_length=20, blank=True, help_text="Sim, Não ou vazio (não informado).")
    conferir = models.CharField(max_length=300, blank=True)
    pontos = models.ManyToManyField(PontoApoio, blank=True, related_name="sirenes")
    fonte = models.CharField(max_length=120, blank=True)
    ativa = models.BooleanField(default=True)
    versao = models.PositiveIntegerField(default=0)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    historico = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["municipio", "nome"]
        constraints = [models.UniqueConstraint(fields=["municipio", "nome"], name="unique_sirene_protocolo")]
        verbose_name = "sirene do protocolo"
        verbose_name_plural = "sirenes do protocolo"

    def __str__(self):
        return f"{self.municipio}: {self.nome}"


class ProtocoloMunicipio(models.Model):
    """O que o município respondeu no anexo do protocolo (plano de contingência e mapeamento de risco), editável pela Geologia."""

    municipio = models.CharField(max_length=60, unique=True)
    respostas = models.JSONField(default=list, blank=True, help_text="[{secao, pergunta, resposta}] na ordem do anexo.")
    observacao = models.TextField(blank=True)
    fonte = models.CharField(max_length=120, blank=True)
    versao = models.PositiveIntegerField(default=0)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    historico = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["municipio"]
        verbose_name = "protocolo de sirenes do município"
        verbose_name_plural = "protocolos de sirenes dos municípios"

    def __str__(self):
        return self.municipio


class PendenciaTecnica(models.Model):
    """Problema de infraestrutura do plantão (internet, VPN, equipamento) que passa de um turno para o outro no Livro de ocorrências até ser resolvido.
    Nada é apagado: a pendência resolvida fica como histórico, com quem abriu e quem resolveu."""

    class Categoria(models.TextChoices):
        INTERNET = "internet", "Internet"
        VPN = "vpn", "VPN"
        COMPUTADOR = "computador", "Computador"
        AR = "ar", "Ar-condicionado"
        OUTRA = "outra", "Outra"

    turno = models.DateField(db_index=True, help_text="Turno em que foi registrada: aparece no livro a partir dele.")
    desde = models.DateField(help_text="Dia em que o problema começou (pode ser antes do registro).")
    categoria = models.CharField(max_length=20, choices=Categoria.choices)
    descricao = models.CharField(max_length=300)
    criada_por = models.CharField(max_length=150, blank=True)
    criada_em = models.DateTimeField(auto_now_add=True)
    resolvida_em = models.DateTimeField(null=True, blank=True, db_index=True)
    resolvida_por = models.CharField(max_length=150, blank=True)
    solucao = models.CharField(max_length=300, blank=True)
    historico = models.JSONField(default=list, blank=True, help_text="Quem abriu, resolveu e reabriu, e quando.")

    class Meta:
        ordering = ["-desde", "-id"]
        verbose_name = "pendência técnica do plantão"
        verbose_name_plural = "pendências técnicas do plantão"

    def __str__(self):
        return f"{self.get_categoria_display()}: {self.descricao[:60]}"


class ConfiguracaoPlantao(models.Model):
    """Configuração do plantão da meteorologia (uma linha só, pk=1; Admin): destinatários do e-mail do L.O. (um por linha). Ficam aqui
    e não no código para não expor e-mails pessoais."""

    destinatarios_lo = models.TextField(blank=True, help_text="E-mails do L.O., um por linha.")
    assinatura_lo = models.TextField(blank=True, help_text="Assinatura fixa no fim do e-mail do L.O. (endereço, e-mail institucional, telefone).")
    destinatario_teste = models.EmailField(blank=True, help_text="E-mail que recebe o botão \"Enviar teste\" do Livro (vazio = a própria conta remetente).")

    class Meta:
        verbose_name = "configuração do plantão"
        verbose_name_plural = "configuração do plantão"

    @classmethod
    def obter(cls) -> "ConfiguracaoPlantao":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return "Configuração do plantão"


class VerificacaoDia(models.Model):
    """Verificação diária Previsto × Observado por REDEC (04/11/2026), no lugar das planilhas "Verificação_precipitação" e "Max&Min".

    Chuva observada = alguma estação da REDEC com chuva > 1 mm em 1 h (hora cheia) ou > 10 mm no dia civil. Temperaturas = extremos entre as
    estações da REDEC (faixa -5…48 °C, sem leituras inválidas/suspeitas). Os campos `*_painel` guardam sempre o que o painel calculou; os campos
    finais usam o valor da planilha quando ele existe (lista `planilha`) e o do painel nos demais (inclusive nos dias em branco da planilha)."""

    data = models.DateField(db_index=True)
    regiao = models.CharField(max_length=30)
    chuva_prev = models.BooleanField(null=True, blank=True)
    chuva_obs = models.BooleanField(null=True, blank=True)
    chuva_prev_painel = models.BooleanField(null=True, blank=True)
    chuva_obs_painel = models.BooleanField(null=True, blank=True)
    chuva_max_24h_mm = models.FloatField(null=True, blank=True)
    chuva_max_1h_mm = models.FloatField(null=True, blank=True)
    chuva_estacao = models.CharField(max_length=200, blank=True)
    tmax_prev = models.SmallIntegerField(null=True, blank=True)
    tmin_prev = models.SmallIntegerField(null=True, blank=True)
    tmax_obs = models.FloatField(null=True, blank=True)
    tmin_obs = models.FloatField(null=True, blank=True)
    tmax_obs_painel = models.FloatField(null=True, blank=True)
    tmin_obs_painel = models.FloatField(null=True, blank=True)
    tmax_estacao = models.CharField(max_length=200, blank=True)
    tmin_estacao = models.CharField(max_length=200, blank=True)
    alertas = models.JSONField(default=list, blank=True, help_text="Possíveis erros de dado nesta REDEC/dia, para o técnico avaliar.")
    planilha = models.JSONField(default=list, blank=True, help_text="Campos finais que vieram da planilha.")
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["data", "regiao"], name="unique_verificacao_data_regiao")]
        ordering = ["-data", "regiao"]
        verbose_name = "verificação diária"
        verbose_name_plural = "verificações diárias"

    def __str__(self):
        return f"{self.data} · {self.regiao}"


class TemperaturaEstacaoDia(models.Model):
    """Tmax/Tmin do dia civil de cada estação (base dos extremos por REDEC e dos extremos mensais por estação). `alerta_*` marca possível erro de dado."""

    data = models.DateField(db_index=True)
    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="temperaturas_dia")
    regiao = models.CharField(max_length=30, blank=True)
    tmax = models.FloatField(null=True, blank=True)
    tmin = models.FloatField(null=True, blank=True)
    n_leituras = models.PositiveSmallIntegerField(default=0)
    alerta_max = models.CharField(max_length=160, blank=True)
    alerta_min = models.CharField(max_length=160, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["data", "station"], name="unique_temp_dia_estacao")]
        ordering = ["-data"]
        verbose_name = "temperatura diária da estação"
        verbose_name_plural = "temperaturas diárias das estações"


class BaldeCorrigido(models.Model):
    """Trilha de auditoria dos baldes de chuva duplicados que a reconciliação apagou sozinha (17/11/2026). Guarda tudo para desfazer/conferir."""

    station = models.ForeignKey(Station, on_delete=models.SET_NULL, null=True, related_name="baldes_corrigidos")
    estacao_nome = models.CharField(max_length=160, blank=True)
    fonte = models.CharField(max_length=40)
    leitura_id = models.BigIntegerField(null=True, blank=True)
    timestamp = models.DateTimeField()
    valor_mm = models.FloatField()
    soma_anterior_mm = models.FloatField(null=True, blank=True)
    total_corrido_mm = models.FloatField(null=True, blank=True)
    modo = models.CharField(max_length=20)
    raw_payload = models.JSONField(default=dict, blank=True)
    corrigido_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-corrigido_em"]
        verbose_name = "balde corrigido"
        verbose_name_plural = "baldes corrigidos"

    def __str__(self):
        return f"{self.estacao_nome} · {self.valor_mm} mm @ {self.timestamp:%Y-%m-%d %H:%M} ({self.modo})"


class SuspensaoEstacao(models.Model):
    """Suspensão manual de uma estação (ou de uma variável dela) por dado espúrio (02/12/2026, pedido do usuário). O plantão marca a estação,
    escolhe a variável, o prazo (ou "até reativar" = lista negra) e o motivo. Enquanto vale, a estação continua nas tabelas, marcada e no fim
    da lista, some do mapa e fica FORA dos rankings, artes, limiares, mapa de calor, informativo e gatilhos de sirene. O NM automático NÃO
    usa a suspensão (decisão do usuário). Regras em `core/suspensoes.py`."""

    class Variavel(models.TextChoices):
        TODAS = "todas", "Toda a estação"
        CHUVA = "chuva", "Chuva"
        VENTO = "vento", "Vento"
        TEMPERATURA = "temperatura", "Temperatura"
        UMIDADE = "umidade", "Umidade"
        PRESSAO = "pressao", "Pressão"
        NIVEL = "nivel", "Nível e vazão"
        OUTRAS = "outras", "Radiação, UV e orvalho"

    station = models.ForeignKey(Station, on_delete=models.CASCADE, related_name="suspensoes")
    variavel = models.CharField(max_length=12, choices=Variavel.choices, default=Variavel.TODAS)
    inicio = models.DateTimeField(help_text="A partir de quando os dados ficam fora (pode ser no passado, para tirar leituras espúrias já gravadas).")
    fim = models.DateTimeField(null=True, blank=True, help_text="Vazio = até alguém reativar (lista negra).")
    motivo = models.CharField(max_length=300)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    encerrado_em = models.DateTimeField(null=True, blank=True, help_text="Reativação antes do prazo.")
    encerrado_por = models.CharField(max_length=150, blank=True)
    dados_reais = models.BooleanField(
        default=False, help_text="Marcado na reativação quando se viu que os dados eram reais: o período volta a contar nos cálculos."
    )

    class Meta:
        ordering = ["-criado_em"]
        indexes = [models.Index(fields=["station", "variavel"])]
        verbose_name = "suspensão de estação"
        verbose_name_plural = "suspensões de estações"

    @property
    def fim_efetivo(self):
        """Fim real: o menor entre o prazo e a reativação (None = ainda sem fim)."""
        datas = [d for d in (self.fim, self.encerrado_em) if d is not None]
        return min(datas) if datas else None

    def ativa(self, agora=None) -> bool:
        agora = agora or timezone.now()
        fim = self.fim_efetivo
        return self.inicio <= agora and (fim is None or fim > agora)

    def __str__(self):
        return f"{self.station.name} · {self.get_variavel_display()} · {self.motivo[:40]}"


class BoiaLeitura(models.Model):
    """Leitura de uma boia oceanográfica do SiMCosta (FURG; dado público) — medição real do mar (21/12/2026).

    `boia` = código público ("RJ-4"); `instante` = horário da medição (UTC, como a fonte publica); `dados` = valores da fonte
    sem conversão, com os nomes do SiMCosta (Hsig/Hmax em m, Tp em s, Avg_Wv_Dir_N em graus verdadeiros, Avg_Wnd_Sp e
    Gust_Sp em m/s, Avg_Wnd_Dir_N em graus verdadeiros, Avg_W_Tmp1 em °C, Avg_Air_Tmp em °C, Avg_Air_Press em hPa)."""

    boia = models.CharField(max_length=20)
    instante = models.DateTimeField()
    dados = models.JSONField(default=dict)
    criado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["boia", "instante"], name="unique_boia_instante")]
        indexes = [models.Index(fields=["boia", "-instante"], name="core_boiale_boia_6a1f0e_idx")]
        verbose_name = "leitura de boia (SiMCosta)"
        verbose_name_plural = "leituras de boias (SiMCosta)"

    def __str__(self):
        return f"{self.boia} {self.instante:%d/%m/%Y %H:%M}"


# ---------------------------------------------------------------- Avisos e alertas de risco: área própria de inserção (23/12/2026, EM TESTE)
class AvisoRisco(models.Model):
    """Aviso hidrológico ou geológico de uma REDEC ("mensagem" no painel antigo da GridLab): abre com risco Baixo ou maior, recebe
    atualizações e encerra quando a REDEC inteira volta a Muito baixo. Documentação: docs/avisos-alertas-modelagem.md.

    EM TESTE: nada aqui alimenta `RiskAlert`, o Nível de Monitoramento, os mapas nem as páginas públicas."""

    class Tipo(models.TextChoices):
        HIDROLOGICO = "hidrologico", "Hidrológico"
        GEOLOGICO = "geologico", "Geológico"

    tipo = models.CharField(max_length=20, choices=Tipo.choices)
    numero = models.PositiveIntegerField(help_text="Sequência contínua por tipo (não reinicia no ano), como no painel antigo.")
    redec = models.CharField(max_length=40)
    # "tipo|redec" enquanto aberto e NULL depois de encerrado: garante no banco um só aviso aberto por tipo e REDEC (o MySQL não tem índice parcial).
    aberto_chave = models.CharField(max_length=70, null=True, blank=True, unique=True, editable=False)
    criado_em = models.DateTimeField()
    encerrado_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-numero"]
        constraints = [models.UniqueConstraint(fields=["tipo", "numero"], name="unique_aviso_risco_tipo_numero")]
        indexes = [models.Index(fields=["tipo", "redec", "-numero"], name="aviso_risco_tipo_redec_idx")]
        verbose_name = "aviso de risco (teste)"
        verbose_name_plural = "avisos de risco (teste)"

    def __str__(self):
        return f"{self.get_tipo_display()} nº {self.numero} · {self.redec}"


class AvisoRiscoAtualizacao(models.Model):
    """Cada emissão do aviso (00 = abertura). Só se acrescenta: nunca se edita nem se apaga."""

    aviso = models.ForeignKey(AvisoRisco, on_delete=models.PROTECT, related_name="atualizacoes")
    sequencia = models.PositiveIntegerField()
    risco = models.CharField(max_length=20, choices=RiskAlert.Risco.choices)
    municipios = models.JSONField(default=list, blank=True, help_text="Municípios atingidos; lista vazia = a REDEC inteira.")
    registrado_por = models.CharField(max_length=150, blank=True)
    registrado_em = models.DateTimeField(db_index=True)

    class Meta:
        ordering = ["aviso_id", "sequencia"]
        constraints = [models.UniqueConstraint(fields=["aviso", "sequencia"], name="unique_aviso_risco_sequencia")]
        verbose_name = "atualização de aviso de risco (teste)"
        verbose_name_plural = "atualizações de avisos de risco (teste)"

    def __str__(self):
        return f"{self.aviso} · atualização {self.sequencia:02d} · {self.get_risco_display()}"


class BoletimRisco(models.Model):
    """Boletim único do estado com o risco das 11 REDECs: severidade meteorológica ou incêndio florestal. O novo substitui o anterior.
    EM TESTE, como `AvisoRisco`."""

    class Tipo(models.TextChoices):
        METEOROLOGICO = "meteorologico", "Severidade meteorológica"
        INCENDIO = "incendio", "Risco de incêndio florestal"

    tipo = models.CharField(max_length=20, choices=Tipo.choices)
    numero = models.PositiveIntegerField(help_text="Sequência contínua por tipo.")
    ativo_chave = models.CharField(max_length=20, null=True, blank=True, unique=True, editable=False, help_text="Igual ao tipo no boletim vigente; NULL nos demais.")
    riscos = models.JSONField(default=dict, help_text="{REDEC: risco} das 11 REDECs.")
    registrado_por = models.CharField(max_length=150, blank=True)
    registrado_em = models.DateTimeField(db_index=True)

    class Meta:
        ordering = ["-numero"]
        constraints = [models.UniqueConstraint(fields=["tipo", "numero"], name="unique_boletim_risco_tipo_numero")]
        verbose_name = "boletim de risco por REDEC (teste)"
        verbose_name_plural = "boletins de risco por REDEC (teste)"

    def __str__(self):
        return f"{self.get_tipo_display()} nº {self.numero}"


class CanalTelegram(models.Model):
    """Canal do Telegram que recebe os avisos de uma REDEC. O token do bot NÃO fica aqui: vai só no .env do servidor (AVISOS_TELEGRAM_BOT_TOKEN)."""

    redec = models.CharField(max_length=40, unique=True)
    chat_id = models.CharField(max_length=60, blank=True, help_text="@nome do canal público ou o ID numérico do canal privado.")
    link = models.CharField(max_length=120, blank=True, help_text="Endereço para entrar no canal (t.me/…).")
    ativo = models.BooleanField(default=True)
    atualizado_por = models.CharField(max_length=150, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        verbose_name = "canal do Telegram"
        verbose_name_plural = "canais do Telegram"

    def __str__(self):
        return f"{self.redec} · {self.chat_id or 'sem canal'}"


class EnvioTelegram(models.Model):
    """Registro de cada mensagem destinada a um canal. Em teste a situação é sempre `simulado`: nada sai do painel."""

    class Situacao(models.TextChoices):
        SIMULADO = "simulado", "Simulado"
        ENVIADO = "enviado", "Enviado"
        FALHOU = "falhou", "Falhou"
        SEM_CANAL = "sem_canal", "Sem canal"

    redec = models.CharField(max_length=40)
    tipo = models.CharField(max_length=20)
    texto = TextFieldSeguro()
    situacao = models.CharField(max_length=10, choices=Situacao.choices)
    detalhe = models.CharField(max_length=200, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "envio ao Telegram"
        verbose_name_plural = "envios ao Telegram"


class PerfilUsuario(models.Model):
    """Tipo de acesso de quem não é administrador (administrador continua sendo `is_superuser`). Sem perfil = Operador CEMADEN-RJ. O que cada tipo grava: api/permissoes.py."""

    class Tipo(models.TextChoices):
        OPERADOR = "operador", "Operador CEMADEN-RJ"
        AVANCADO = "avancado", "Usuário avançado"
        LIGACAO = "ligacao", "Oficial de ligação"
        TECNICO = "tecnico", "Técnico em Meteorologia"
        GEOLOGO = "geologo", "Especialista - Geólogo"
        HIDROLOGO = "hidrologo", "Especialista - Hidrólogo"
        METEOROLOGISTA = "meteorologista", "Especialista - Meteorologista"

    usuario = models.OneToOneField("auth.User", on_delete=models.CASCADE, related_name="perfil")
    tipo = models.CharField(max_length=15, choices=Tipo.choices, blank=True)
    trocar_senha = models.BooleanField(default=False, help_text="Senha provisória: pedir a troca ao entrar.")

    class Meta:
        verbose_name = "perfil de usuário"
        verbose_name_plural = "perfis de usuários"


class UsuarioLog(models.Model):
    """Quem criou, editou ou teve a senha redefinida, por quem e quando. Nunca guarda senha."""

    acao = models.CharField(max_length=20)
    usuario = models.CharField(max_length=150)
    detalhe = models.CharField(max_length=300, blank=True)
    autor = models.CharField(max_length=150)
    criado_em = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "registro de usuários"
        verbose_name_plural = "registros de usuários"


class PresencaPainel(models.Model):
    """Primeiro e último acesso de cada usuário ao painel em cada dia (a sessão do Django dura semanas, então `last_login` não diz se a pessoa
    entrou hoje). Serve só para explicar o atraso da previsão (`core/pontualidade_previsao.py`)."""

    usuario = models.ForeignKey("auth.User", on_delete=models.CASCADE, related_name="presencas")
    data = models.DateField(db_index=True)
    primeiro_em = models.DateTimeField()
    ultimo_em = models.DateTimeField()

    class Meta:
        ordering = ["-data", "usuario"]
        constraints = [models.UniqueConstraint(fields=["usuario", "data"], name="unique_presenca_usuario_dia")]
        verbose_name = "presença no painel"
        verbose_name_plural = "presenças no painel"

    def __str__(self):
        return f"{self.data} · {self.usuario}"


class PrevisaoAdiamento(models.Model):
    """Cada clique em "Lembrar em 30 min" na faixa da previsão pendente."""

    data_previsao = models.DateField(db_index=True)
    usuario = models.ForeignKey("auth.User", on_delete=models.SET_NULL, null=True, related_name="+")
    nome = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField()
    ate = models.DateTimeField()

    class Meta:
        ordering = ["-criado_em"]
        verbose_name = "adiamento da previsão"
        verbose_name_plural = "adiamentos da previsão"

    def __str__(self):
        return f"{self.data_previsao} · {self.nome}"


class PrevisaoPontualidade(models.Model):
    """Histórico: a previsão de cada dia saiu no prazo? Uma linha por data prevista, gravada pelo robô (`core/pontualidade_previsao.py`)."""

    class Situacao(models.TextChoices):
        PENDENTE = "pendente", "Atrasada, ainda não concluída"
        NO_PRAZO = "no_prazo", "No prazo"
        ATRASADA = "atrasada", "Concluída com atraso"
        NAO_FEITA = "nao_feita", "Não foi concluída"

    class Motivo(models.TextChoices):
        ADIOU = "adiou", "Pediu para lembrar depois"
        INCOMPLETA = "incompleta", "Começou e não terminou"
        PAINEL_ABERTO = "painel_aberto", "Painel aberto após o prazo, sem adiar"
        SAIU_ANTES = "saiu_antes", "Entrou no dia, mas não após o prazo"
        NAO_ENTROU = "nao_entrou", "Ninguém da equipe entrou no dia"

    data_previsao = models.DateField(unique=True)
    prazo = models.DateTimeField()
    situacao = models.CharField(max_length=10, choices=Situacao.choices, default=Situacao.PENDENTE, db_index=True)
    motivo = models.CharField(max_length=15, choices=Motivo.choices, blank=True)
    detalhe = models.TextField(blank=True)
    concluida_em = models.DateTimeField(null=True, blank=True)
    aviso_em = models.DateTimeField(null=True, blank=True, help_text="Primeiro aviso enviado.")
    reforco_em = models.DateTimeField(null=True, blank=True, help_text="Segundo aviso enviado.")
    encerramento_em = models.DateTimeField(null=True, blank=True, help_text="Mensagem de que a previsão foi concluída.")

    class Meta:
        ordering = ["-data_previsao"]
        verbose_name = "pontualidade da previsão"
        verbose_name_plural = "pontualidade da previsão"

    def __str__(self):
        return f"{self.data_previsao} · {self.get_situacao_display()}"


class FechamentoPlantao(models.Model):
    """Histórico: como terminou cada turno da meteorologia (07 h → 07 h). Uma linha por turno, gravada pelo robô (`core/fechamento_plantao.py`)."""

    data = models.DateField(unique=True, help_text="Data em que o turno começou (07 h).")
    livro_enviado_em = models.DateTimeField(null=True, blank=True, help_text="Envio do L.O. pelo painel, como o robô o viu pela primeira vez.")
    nao_marcados = models.JSONField(default=list, blank=True, help_text="Itens do checklist sem marca na conferência das 07h30.")
    marcados_tarde = models.JSONField(default=list, blank=True, help_text="Itens marcados mais de 30 min depois do horário.")
    detalhe = models.TextField(blank=True)
    aviso_em = models.DateTimeField(null=True, blank=True)
    encerramento_em = models.DateTimeField(null=True, blank=True, help_text="Mensagem de que o L.O. atrasado foi enviado.")
    conferido_em = models.DateTimeField()

    class Meta:
        ordering = ["-data"]
        verbose_name = "fechamento do plantão"
        verbose_name_plural = "fechamentos do plantão"

    def __str__(self):
        return f"Plantão de {self.data}"


class ConfiguracaoPontualidade(models.Model):
    """Configuração dos avisos do robô: previsão atrasada e fechamento do plantão (uma linha só, pk=1; Admin)."""

    ativo = models.BooleanField(default=True, help_text="Desmarque para desligar todos os avisos.")
    avisar_previsao = models.BooleanField(default=True, help_text="Previsão de amanhã não concluída até as 16h.")
    avisar_plantao = models.BooleanField(default=True, help_text="Às 07h30: livro de ocorrências não enviado e checklist incompleto ou atrasado.")
    destinatarios = models.TextField(blank=True, help_text="E-mails que recebem o aviso, um por linha. Vazio = só grava o histórico, sem enviar.")

    class Meta:
        verbose_name = "configuração dos avisos do robô"
        verbose_name_plural = "configuração dos avisos do robô"

    @classmethod
    def obter(cls) -> "ConfiguracaoPontualidade":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return "Configuração dos avisos do robô"


class ContatoMunicipio(models.Model):
    """Contatos da Defesa Civil de um município e a autonomia de envio dele. Nomes, telefones, e-mails e endereços ficam só em `dados`, cifrado
    (core/contatos.py, chave no .env): nunca gravar esses valores em outra coluna, no registro de alterações ou em log."""

    municipio = models.CharField(max_length=60, unique=True)
    autonomo_sms = models.BooleanField(default=False, help_text="Envia o próprio SMS pela Idap.")
    autonomo_dca = models.BooleanField(default=False, help_text="Envia o próprio alerta por Cell Broadcast (Defesa Civil Alerta).")
    dados = models.TextField(blank=True, editable=False)
    conferido_em = models.DateTimeField(null=True, blank=True, help_text="Última vez que alguém salvou ou confirmou os contatos.")
    conferido_por = models.CharField(max_length=150, blank=True)
    versao = models.PositiveIntegerField(default=0, help_text="Sobe a cada gravação; impede que uma tela aberta há tempo apague a mudança de outra pessoa.")

    class Meta:
        ordering = ["municipio"]
        verbose_name = "contato de município"
        verbose_name_plural = "contatos de municípios"

    def __str__(self):
        return self.municipio


class ContatoRedec(models.Model):
    """Coordenador de cada REDEC (nome, posto, telefones, e-mails), também só em `dados` cifrado."""

    redec = models.PositiveSmallIntegerField(unique=True)
    dados = models.TextField(blank=True, editable=False)
    conferido_em = models.DateTimeField(null=True, blank=True)
    conferido_por = models.CharField(max_length=150, blank=True)
    versao = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["redec"]
        verbose_name = "contato de REDEC"
        verbose_name_plural = "contatos de REDEC"

    def __str__(self):
        return f"REDEC {self.redec}"


class ContatoLog(models.Model):
    """Quem mexeu em qual contato e em que campos. Nunca guarda o valor dos campos."""

    alvo = models.CharField(max_length=60)
    acao = models.CharField(max_length=20)
    campos = models.CharField(max_length=300, blank=True)
    autor = models.CharField(max_length=150)
    criado_em = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "registro de contatos"
        verbose_name_plural = "registros de contatos"


class DestinoTelegram(models.Model):
    """Grupo ou canal que recebe as imagens do painel (Produção → Telegram). Um robô só para todos; o token fica no .env do servidor."""

    nome = TextFieldSeguro()
    chat_id = models.CharField(max_length=60, unique=True)
    ativo = models.BooleanField(default=True)
    criado_por = models.CharField(max_length=150, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        verbose_name = "destino do Telegram"
        verbose_name_plural = "destinos do Telegram"

    def __str__(self):
        return self.nome


class RotaTelegram(models.Model):
    """O que vai para onde: um tipo de mensagem (`core/difusao.py`) ligado a um destino, na etapa de revisão ou na de divulgação."""

    tipo = models.CharField(max_length=20)
    etapa = models.CharField(max_length=10)
    destino = models.ForeignKey(DestinoTelegram, on_delete=models.CASCADE, related_name="rotas")

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["tipo", "etapa", "destino"], name="rota_telegram_unica")]
        verbose_name = "rota do Telegram"
        verbose_name_plural = "rotas do Telegram"


class DifusaoTelegram(models.Model):
    """Uma imagem (ou álbum) enviada pelo painel. As imagens não ficam no servidor: guarda-se o identificador que o Telegram devolve, e é ele que se usa na
    divulgação, o que garante que sai exatamente a imagem aprovada."""

    class Estado(models.TextChoices):
        REVISAO = "revisao", "Em revisão"
        APROVADO = "aprovado", "Aprovado pela direção"
        DIVULGADO = "divulgado", "Divulgado"
        DESCARTADO = "descartado", "Descartado"

    tipo = models.CharField(max_length=20)
    titulo = TextFieldSeguro()
    legenda = TextFieldSeguro(blank=True)
    imagens = models.JSONField(default=list)
    resumo = models.CharField(max_length=64)
    estado = models.CharField(max_length=10, choices=Estado.choices)
    entregas = models.JSONField(default=list)
    criado_por = models.CharField(max_length=150)
    criado_em = models.DateTimeField(auto_now_add=True, db_index=True)
    aprovado_por = models.CharField(max_length=150, blank=True)
    aprovado_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "difusão no Telegram"
        verbose_name_plural = "difusões no Telegram"
