"""Bairro ou localidade de cada estação do Wunderground (29/12/2026, pedido do usuário).

Muitas estações chegavam só com o nome da cidade (17 "Rio de Janeiro" na tela). O nome passa a ser "Cidade – Bairro".
Bairros obtidos da coordenada de cada estação no OpenStreetMap (Nominatim, consulta de 29/12/2026; dados © colaboradores
do OpenStreetMap, ODbL). A coordenada é a que o dono informou, às vezes arredondada: perto de divisa, o bairro pode ser o vizinho.
Ficaram sem bairro as de coordenada arredondada demais (IARMAO4, IARMAO9, IRIODA5, IRIODA16) e as que o mapa não identifica.
Nome que continue repetido, ou sem bairro conhecido, leva o código da estação: "Cunha (ICUNHA2)".
Para corrigir ou incluir um bairro, basta editar a tabela; o nome muda na coleta seguinte.
"""

from __future__ import annotations

from collections import Counter

BAIRROS = {
    "IANGRA31": "Sapinhatuba II", "IANGRA34": "Jacuecanga",
    "IARMAO3": "Cem Braças",
    "IBARRA137": "Ipiabas", "IBARRA138": "Ipiabas", "IBARRA57": "Ipiabas",
    "IBOCAI22": "Mirantão",
    "ICABOF4": "Centro", "ICABOF7": "Maria Joaquina",
    "ICASIM5": "Peixe Dourado I",
    "IITAGU8": "Ilha da Madeira",
    "IITATI13": "Jambeiro", "IITATI4": "Penedo",
    "IJUIZD29": "Cascatinha", "IJUIZD31": "Santa Luzia", "IJUIZD37": "Adolpho Vireque", "IJUIZD39": "Viña del Mar", "IJUIZD9": "Spinaville",
    "IMACA44": "Praia Campista",
    "IMARIC14": "Ponta Negra", "IMARIC16": "Jardim Atlântico Leste",
    "INOVAF23": "Amparo", "INOVAF27": "Conselheiro Paulino", "INOVAF28": "Vargem Grande", "INOVAF30": "Olaria", "INOVAF31": "Mury",
    "INOVAF41": "Rio Bonito de Cima", "INOVAF42": "Cardinot",
    "INOVAI19": "Chacrinha", "INOVAI21": "Adrianópolis",
    "IPARAB14": "Salutaris",
    "IPETRP11": "Itaipava", "IPETRP17": "Quitandinha", "IPETRP21": "Posse", "IPETRP25": "Quitandinha", "IPETRP27": "Posse",
    "IPETRP35": "Cascatinha", "IPETRP36": "Videiras", "IPETRP37": "Videiras", "IPETRP7": "Mosela",
    "IRESEN10": "Agulhas Negras", "IRESEN13": "Engenheiro Passos", "IRESEN15": "Palmital", "IRESEN17": "Engenheiro Passos",
    "IRESEN20": "Visconde de Mauá",
    "IRIOBO1": "Centro", "IRIOCL8": "Lídice", "IRIODA6": "Bosque Beira Rio",
    "IRIODE105": "Barra Olímpica", "IRIODE108": "Costa Barros", "IRIODE109": "Barra da Tijuca", "IRIODE112": "Campo Grande",
    "IRIODE113": "Vargem Grande", "IRIODE114": "Laranjeiras", "IRIODE122": "Manguinhos", "IRIODE130": "Jardim Botânico",
    "IRIODE135": "Laranjeiras", "IRIODE144": "Moneró", "IRIODE149": "Cidade Universitária", "IRIODE150": "Botafogo",
    "IRIODE157": "Lagoa", "IRIODE159": "Jardim Oceânico", "IRIODE165": "Recreio dos Bandeirantes", "IRIODE170": "Flamengo",
    "IRIODE81": "Guaratiba", "IRIODE85": "Bancários", "IRIODE89": "Copacabana", "IRIODE90": "Cidade Universitária",
    "IRIODE96": "Muzema", "IRIODEJA96": "Leblon",
    "ISEROP9": "Jardim Maracanã",
    "ITERES23": "Vale dos Agriões de Dentro", "ITERES38": "Vale de Bonsucesso", "ITERES48": "Beira Linha", "ITERES52": "Albuquerque",
    "IVALEN520": "Santa Isabel do Rio Preto",
    "IVOLTA15": "Centro",
}


def nomes_de_exibicao(estacoes: list[dict]) -> dict[str, str]:
    """{código: nome na tela}: "Cidade – Bairro"; o código entre parênteses entra só quando o nome sozinho não distingue a estação."""
    base = Counter(e["name"] for e in estacoes)
    nomes = {e["external_id"]: f'{e["name"]} – {BAIRROS[e["external_id"]]}' if e["external_id"] in BAIRROS else e["name"] for e in estacoes}
    vezes = Counter(nomes.values())
    return {
        e["external_id"]: f'{nome} ({e["external_id"]})' if vezes[nome] > 1 or (e["external_id"] not in BAIRROS and base[e["name"]] > 1) else nome
        for e in estacoes
        for nome in [nomes[e["external_id"]]]
    }
