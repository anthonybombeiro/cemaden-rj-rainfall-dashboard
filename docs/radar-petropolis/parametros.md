# Radar meteorológico de Petrópolis (radar-morin) — parâmetros recebidos em 07/12/2026

Fonte: capturas de tela do software do radar (IRIS), enviadas pelo usuário. Imagens nesta pasta.

| Item | Valor |
|---|---|
| Latitude da antena | -22,53968° (22,5397° S) |
| Longitude da antena | -43,14883° (43,1488° W) |
| Altitude do terreno | 1555,0 m |
| Altura da antena sobre o solo | 25,0 m |
| Modo de varredura | PPI completo, círculo inteiro, 8 ângulos de 0,5° a 8,0°, 10,4 °/s |
| Alcance máximo | 100,00 km (1334 bins de 75 m) |
| Polarização | H+V (dupla) |
| Produto das imagens no servidor | MAX (refletividade máxima), PNG transparente 587 x 587 px |

## Escala de refletividade (dBZ)
Barra de cores: azul (2 dBZ) → ciano → verde (~28–34) → amarelo (~37–39) → laranja → vermelho (~50–55) → magenta (> 72).
Rótulos da barra (dois lados): 2, 7, 12, 18, 21, 23, 28, 34, 37, 39, 44, 50, 55, 60, 66, > 72 dBZ. Para converter a cor de cada pixel em dBZ,
amostrar a própria barra (03-escala-dbz.png).

## Recorte geográfico (hipótese a confirmar com a sobreposição no mapa)
A imagem de exemplo tem o círculo de alcance encostando nas bordas e o centro (buraco de "cone de silêncio") no meio: o radar fica no centro do PNG
e a imagem cobre ±100 km (587 px ≈ 0,34 km/px). Limites aproximados: lat -22,5397 ± 0,899° (-23,439 a -21,641); lon -43,1488 ± 0,972° (-44,121 a -42,177).
CONFERIDO em 07/12/2026 sobrepondo no mapa: o ponto cego (centro da imagem) cai exatamente sobre Petrópolis, e o raio de 100 km encosta nas bordas da imagem.

## Estado das imagens no servidor (conferido em 07/12/2026)
`~/preserve.rio.br/radar_petropolis/Mapa_Morin/max_png`: 1702 arquivos, de 26/11 23:55 a 05/12 17:40 (a cada 5 min). Nada novo desde 05/12 17:40 UTC (14:40 de Brasília) —
verificar se o envio por FTP do radar parou.
