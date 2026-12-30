# Histórico dos alertas SMS e Cell Broadcast

Alertas à população enviados pela Idap (SMS e TV) e pelo Defesa Civil Alerta (Cell Broadcast, "CB"), separados das mensagens de dois grupos de trabalho do CEMADEN-RJ no Telegram: 00 (operações, 01/2021 a 30/12/2026) e 10 (meteorologia, 27/05/2022 a 30/12/2026). Exportação de 30/12/2026. Só há aqui o alerta público, sem conversas nem dados pessoais.

**Para contar envios, use a exportação oficial da Idap.** O grupo não tem todos os alertas. Este histórico serve para consultar os textos, as datas e as áreas.

## Arquivos

- `sms-2021-a-2025.md` e `sms-2026.md`: SMS, por mês.
- `cell-broadcast-2025-a-novembro-2026.md` e `cell-broadcast-dezembro-2026.md`: Cell Broadcast, por mês.
- `simulados-e-recomendacoes.md`: 41 registros fora dos totais (simulados, recomendações e confirmações sem texto).
- `produtos-da-equipe.md`: tudo o que a equipe produz pelos grupos, com quantidades, modelos e o que já existe no painel.
- `o-que-falta-no-painel.md`: o que falta fazer ou acertar no painel.
- `alertas-idap.csv`: os mesmos 908 envios, um por linha (UTF-8, separador `;`).

## Totais: 908 envios (466 SMS, 141 deles também na TV, e 442 Cell Broadcast)

| Ano | SMS | Cell Broadcast |
|---|---|---|
| 2021 | 53 | 0 |
| 2022 | 27 | 0 |
| 2023 | 1 | 0 |
| 2024 | 1 | 0 |
| 2025 | 106 | 1 |
| 2026 | 278 | 441 |

| Tipo | SMS | Cell Broadcast |
|---|---|---|
| geológico | 0 | 39 |
| hidrológico | 8 | 152 |
| meteorológico | 452 | 251 |
| ressaca | 5 | 0 |
| não informado | 1 | 0 |

| Nível | SMS | Cell Broadcast |
|---|---|---|
| Extremo | 0 | 29 |
| Severo | 0 | 410 |
| não se aplica | 466 | 0 |
| não informado | 0 | 3 |

| Órgão | SMS | Cell Broadcast |
|---|---|---|
| Estado | 460 | 277 |
| município | 6 | 42 |
| não informado | 0 | 123 |

## O que conta como envio

- Mensagem nos modelos "ALERTA VIA IDAP", "AVISO VIA IDAP" ou "ENVIO DE DEFESA CIVIL ALERTA (CELLBROADCAST)".
- Alerta com nível e município nas listas de Cell Broadcast e nos boletins extraordinários, quando não havia mensagem própria.
- Texto de SMS postado de 2021 a 2024, antes do modelo padronizado. Sem confirmação de envio, a certeza é média.
- Repetições contam uma vez. Pedido ou sugestão de envio não conta.

A certeza só aparece nos arquivos .md quando não é alta. No CSV aparece sempre.

## Limites

- SMS só tem a hora da postagem no grupo; o disparo pode ter sido antes ou depois.
- A postagem só foi padronizada em 20/08/2025. Antes disso há muitas falhas, principalmente de 2023 a meados de 2025.
- Cell Broadcast com "órgão não informado" não é sinônimo de envio do Estado.
- Os envios de dezembro de 2026 não foram conferidos com outra fonte.
- 18 datas digitadas erradas foram corrigidas pela data da postagem; a data original está na observação.
- Telefones que não são 193, 199 ou 40199 viraram `[telefone]`.
- A categoria foi padronizada a partir do texto (por exemplo, vendaval aparece como vento).

## Como pesquisar

- Por mês: procure o título, por exemplo `## Novembro de 2026`.
- Por município ou região: procure o nome nos arquivos .md ou nas colunas `abrangencia` e `local` do CSV. SMS para uma região não lista cada município.
- Por perigo: procure chuva, vento, raios, inundação, alagamento, enxurrada, deslizamento, ressaca, baixa umidade ou temperatura.
