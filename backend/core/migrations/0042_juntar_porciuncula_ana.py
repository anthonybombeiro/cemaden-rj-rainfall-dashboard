"""Junta o registro repetido de Porciúncula (ANA): o código pluviométrico 2042027 virou estação própria, em outra posição, com a mesma série
da fluviométrica 58934000 (04/12/2026). Leva para a fluviométrica só as leituras que faltam nela e apaga o registro repetido."""

from django.db import migrations


def junta(apps, schema_editor):
    Station = apps.get_model("core", "Station")
    Reading = apps.get_model("core", "Reading")
    repetida = Station.objects.filter(source__slug="ana", external_id="2042027").first()
    certa = Station.objects.filter(source__slug="ana", external_id="58934000").first()
    if not repetida or not certa:
        return
    ja_tem = set(Reading.objects.filter(station=certa).values_list("reading_type", "timestamp"))
    faltam = [
        pk for pk, tipo, quando in Reading.objects.filter(station=repetida).values_list("pk", "reading_type", "timestamp") if (tipo, quando) not in ja_tem
    ]
    for i in range(0, len(faltam), 500):
        Reading.objects.filter(pk__in=faltam[i : i + 500]).update(station=certa)
    certa.raw_metadata = {**(certa.raw_metadata or {}), "codigos_ana": ["2042027", "58934000"]}
    certa.save(update_fields=["raw_metadata"])
    repetida.delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0041_suspensao_estacao")]
    operations = [migrations.RunPython(junta, migrations.RunPython.noop)]
