"""Estações cadastradas no RJ que ficam em municípios de outros estados (05/12/2026, pedido do usuário).

A planilha de origem do Wunderground (e a fonte do INEA) atribuíam a essas estações um município do RJ vizinho (ex.: as de Cunha, SP, vinham como
"Paraty"; as de Juiz de Fora, MG, como "Comendador Levy Gasparian"), o que somava a chuva delas ao município errado. Aqui fica o município e o
estado REAIS, usados quando a coordenada não cai em nenhum município do RJ. As estações NÃO são excluídas: continuam aparecendo, agora com o nome certo."""

from __future__ import annotations

# external_id (Wunderground) -> (município real, UF)
WUNDERGROUND_FORA_DO_RJ = {
    "ICUNHA2": ("Cunha", "SP"), "ICUNHA4": ("Cunha", "SP"), "ICUNHA6": ("Cunha", "SP"), "ICUNHA7": ("Cunha", "SP"),
    "ICUNHA8": ("Cunha", "SP"), "ICUNHA9": ("Cunha", "SP"),
    "ISOPAULO82": ("São José do Barreiro", "SP"),
    "IBOCAI22": ("Bocaina de Minas", "MG"),
    "IJUIZD9": ("Juiz de Fora", "MG"), "IJUIZD29": ("Juiz de Fora", "MG"), "IJUIZD31": ("Juiz de Fora", "MG"),
    "IJUIZD37": ("Juiz de Fora", "MG"), "IJUIZD39": ("Juiz de Fora", "MG"),
    "IMINASGE43": ("Pequeri", "MG"),
    "IPASSA105": ("Passa Vinte", "MG"),
    "IMIMOS4": ("Mimoso do Sul", "ES"),
}

# Estação do INEA cuja coordenada cai fora do polígono do município mas que pertence a ele (distrito na divisa).
INEA_MUNICIPIO_FIXO = {"VISCONDE DE MAUA": "Resende"}

# Municípios de outros estados que aparecem no painel (estações de qualquer fonte), com o nome do IBGE, e o estado deles.
UF_DO_MUNICIPIO = {
    "Cunha": "SP", "São José do Barreiro": "SP",
    "Bocaina de Minas": "MG", "Juiz de Fora": "MG", "Pequeri": "MG", "Passa Vinte": "MG", "Matias Barbosa": "MG", "Belmiro Braga": "MG",
    "Simão Pereira": "MG", "Carangola": "MG", "Patrocínio do Muriaé": "MG",
    "Mimoso do Sul": "ES",
}


def municipio_e_uf_wunderground(external_id: str, municipio_poligono: str | None, municipio_planilha: str) -> tuple[str, str]:
    """Município (e UF) de uma estação do Wunderground: o do polígono do RJ quando houver; senão o real de outro estado; senão o da planilha."""
    if municipio_poligono:
        return municipio_poligono, "RJ"
    real = WUNDERGROUND_FORA_DO_RJ.get(external_id)
    return real if real else (municipio_planilha, "RJ")
