# Camadas de bacias e rios (22/12/2026)

Geram os arquivos de `frontend/public/geo/` usados em Hidrologia → Bacias e rios, no modo Rios do Mapa e na ficha da estação.

Fontes (baixadas uma vez, fora do repositório, em `C:\Users\antho\dados-geo\`):
- ANA, Base Hidrográfica Ottocodificada BHO 6 (v6.2.4): `geoft_bho_ach_otto_nivel_06.gpkg`, `geoft_bho_curso_dagua.gpkg`, `geoft_bho_trecho_drenagem.gpkg` (metadados.snirh.gov.br).
- INEA via WFS do INDE (geoservicos.inde.gov.br): `INEA:gpl_rh_2024_25` (regiões hidrográficas) e `INEA:bacias_hidrograficas_50k` (bacias).

Ordem:
1. `bho_recorte.py otto` e `bho_recorte.py rios 200` — recorta ottobacias nível 6 e cursos d'água do Sudeste (caixa -46,9/-23,7 a -40,7/-19,9).
2. `geo_camadas.py <pasta INEA> <recorte> <saída>` — RH, bacias do RJ, otto6 e otto4 simplificados.
3. Filtrar otto4/otto6 para os códigos 778*, 779*, 7777, 7778, 7779 (Paraíba do Sul, Itabapoana e litoral do RJ).
4. `geo_rios.py <recorte> <saída> <trecho.gpkg>` — rios principais (área ≥ 300 km²) com nome e nomes das ottobacias nível 4.
5. `snap_estacoes.py <estações id,lat,lon> <publico/rios.json> <trecho.gpkg> <saída>` — liga cada estação hidrológica ao trecho da ANA (`estacoes-otto.json`, chave = id da estação em produção). Rodar de novo quando entrarem estações novas; sem ligação, a tela usa a ottobacia onde o ponto cai.
