# O que a equipe produz pelos grupos do Telegram

Levantamento de 30/12/2026 nos grupos 00 (operações, desde 2021) e 10 (meteorologia, desde 05/2022), comparado com o código do painel na mesma data. Contagem automática pelo título da mensagem, com pequena margem de erro. "60 dias" vai de 31/10 a 30/12/2026. O que falta fazer está em [o-que-falta-no-painel.md](o-que-falta-no-painel.md).

## Em uso

| Produto | Desde | Total | 60 dias | No painel |
|---|---|---|---|---|
| Previsão do dia e de amanhã (06h e 16h) | 2021 | 3.330 | diária | sim |
| Radar | 2021 | 4.902 | 455 | sim |
| Briefing (06h e 18h) | 03/2025 | 1.298 | diário | sim |
| Tendência | 2022 | 369 | segunda e quinta | sim |
| Informativo meteorológico | 2021 | 1.320 | sai como imagem | sim |
| Aviso meteorológico numerado | 2022 | 76 | | sim |
| Recomendação de mobilização | 2021 | 241 | | sim |
| Resumo das condições observadas (06h30) | 2021 | 2.002 | diário | em parte: tem os dados, falta o texto no modelo |
| Acumulados ao longo do dia | 2021 | 1.611 | 241 | sim |
| Avisos do INMET | 2021 | 1.997 | 120 | em parte: mapa e lista, sem texto pronto nem histórico |
| Avisos da Marinha | 2021 | 563 | 13 | em parte: guarda, não envia |
| Estágio dos rios, INEA, por município | 2021 | 1.755 | 30 | em parte: cotas sim, mudança de estágio não |
| Toque de aviso de chuva | 10/2024 | 553 | 111 | em parte: ao vivo, sem o texto pronto |
| Sirenes mobilizadas e desligadas | 2021 | 412 | 30 | em parte: idem |
| Teste de manutenção de sirenes | 11/2024 | 308 | 9 | em parte: idem |
| Envio de Cell Broadcast | 04/2025 | 345 | 267 | em parte: só a frase do livro |
| Lista do dia do Defesa Civil Alerta | 2024 | 58 | 17 | não |
| Alerta via Idap (SMS e TV) | 08/2025 | 387 | 78 | em parte: envio avulso sem texto nem vigência |
| Alerta de risco por município (imagem) | 2021 | 204 | 91 | em parte: em teste, por REDEC |
| Severidade meteorológica por REDEC | 2021 | 872 | 11 | em parte: em teste |
| Boletim extraordinário | 01/2026 | 46 | 8 | não |
| Boletim especial (imagem) | 2024 | 60 | | não |
| Boletim hidrológico | 2022 | 26 | | não |
| Nota informativa hidrológica | | 14 | 0 | em parte: não envia ao Telegram |
| Alertas do Cemaden nacional por município | 2021 | 2.900 | 166 | não |
| Cenário de risco do Cemaden nacional (07h) | 2021 | 2.851 | 89 | não |
| Mapa de raios | | 365 | 281 | não |
| Previsão por regiões hidrográficas (16h) | 08/2026 | 127 | diária | não |
| Roteiro de vídeo da tendência | 07/2026 | 59 | 34 | não |

## Parados

- Aviso hidrológico (762) e aviso geológico (435): 03/2021 a 03/2024, quase todos de 2021.
- Panorama de risco hidrológico (1.205) e de deslizamento (915): 12/2021 a 03/2024.
- Permanência de risco (43, até 03/2024), panorama das 07h30 (1.211, até 2025), boletim meteorológico numerado (66, até 04/2025), atualização hidrológica (11, só 09/2024).

## Modelos em uso

- **Toque:** `TOQUE DE AVISO DE CHUVA (data - hora)`, município e quantidade de sirenes, fonte.
- **Mobilizada:** `SIRENES MOBILIZADAS`, data e hora, município e quantidade, fonte. No fim, `SIRENE DESLIGADA`.
- **Teste:** `TESTE DE MANUTENÇÃO (data)`, município, quantidade de estações e hora de início; depois `FIM DO TESTE`.
- **Cell Broadcast:** data e hora, tipo (Severo ou Extremo), categoria, município, descrição e mensagem.
- **Lista do dia:** `DEFESA CIVIL ALERTA (DCA/CBS) – data`, nível, hora da atualização, total por categoria e por município.
- **Idap:** `ALERTA VIA IDAP`, quem recebe, tipo, vigência, descrição, recomendações, mensagem do SMS e da TV.
- **Boletim extraordinário:** número/ano, data, hora, cenário atual, cenário futuro com o horário final, risco hidrológico e de deslizamento com os municípios, acumulados acima de 40 mm em 24 h, alertas enviados, sirenes, fonte.
- **Resumo das 06h30:** data, hora e um texto sobre a noite, a madrugada e a manhã, com as regiões onde choveu.
- **Nota hidrológica:** número/ano, atualização, data, horário, município, rio e texto.

## O que pode virar dado no painel

| Material | Quantidade | Regularidade |
|---|---|---|
| Aviso hidrológico e geológico, 2021 a 2024 | 1.197 | todos os campos em 99% |
| Panoramas de risco, 12/2021 a 03/2024 | 2.120 | 99% |
| Severidade meteorológica | 872 | 97% |
| Resumo das 06h30 | 2.002 | 99% |
| Toque e teste de sirenes, desde 2024 | 861 | 99% |
| Sirenes mobilizadas, desde 2021 | 323 | 91% |
| Alertas do Cemaden nacional | 2.900 | 92% |
| Texto dos informativos | 1.279 números | os 1.818 do painel vieram da planilha, sem texto |

O percentual é teste de padrão, não importação: conferir uma amostra antes. Mapas, radar e raios saíram como imagem e não servem como dado.
