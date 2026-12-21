from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0043_chuva_diaria'),
    ]

    operations = [
        migrations.CreateModel(
            name='BoiaLeitura',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('boia', models.CharField(max_length=20)),
                ('instante', models.DateTimeField()),
                ('dados', models.JSONField(default=dict)),
                ('criado_em', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'verbose_name': 'leitura de boia (SiMCosta)',
                'verbose_name_plural': 'leituras de boias (SiMCosta)',
                'indexes': [models.Index(fields=['boia', '-instante'], name='core_boiale_boia_6a1f0e_idx')],
            },
        ),
        migrations.AddConstraint(
            model_name='boialeitura',
            constraint=models.UniqueConstraint(fields=('boia', 'instante'), name='unique_boia_instante'),
        ),
    ]
