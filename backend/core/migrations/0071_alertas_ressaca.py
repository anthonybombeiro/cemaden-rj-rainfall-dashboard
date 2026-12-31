# Escrita à mão em 30/12/2026 (alerta de ressaca por município: docs/alertas-ressaca.md).

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0068_boletim_extraordinario"),
    ]

    operations = [
        migrations.CreateModel(
            name="AlertaRessaca",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("municipio", models.CharField(max_length=80)),
                ("nivel", models.CharField(max_length=10)),
                ("onda_max", models.FloatField(blank=True, null=True)),
                ("periodo", models.FloatField(blank=True, null=True)),
                ("vento_max", models.FloatField(blank=True, null=True)),
                ("pico_em", models.DateTimeField(blank=True, null=True)),
                ("aberto_em", models.DateTimeField(db_index=True)),
                ("encerrado_em", models.DateTimeField(blank=True, null=True)),
                (
                    "difusao",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="alertas_ressaca",
                        to="core.difusaotelegram",
                    ),
                ),
            ],
            options={"verbose_name": "alerta de ressaca", "verbose_name_plural": "alertas de ressaca", "ordering": ["-aberto_em", "municipio"]},
        ),
        migrations.CreateModel(
            name="VerificacaoRessaca",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("em", models.DateTimeField(db_index=True)),
                ("avaliacao", models.JSONField(default=list)),
                ("resultado", models.CharField(blank=True, max_length=300)),
            ],
            options={"verbose_name": "verificação do alerta de ressaca", "verbose_name_plural": "verificações do alerta de ressaca", "ordering": ["-em"]},
        ),
    ]
