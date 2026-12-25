# API nova do INEA × site oficial — tarde de 23/12/2026 (12h00 a 17h30)

Comparação, horário por horário (de 15 em 15 min), das leituras da API `api.alertadecheias.com.br` (rota `/stations/{id}/observations`) com a página de cada estação no site oficial (`alertadecheias.inea.rj.gov.br/dados/regiao/<código>.html`). Coleta feita às 17h40 de 23/12. Arquivo com todas as linhas: `inea-api-nova-comparacao-23-12.csv` (separador `;`).

**Como as estações foram casadas:** o código da página do site é o código da API com "20" no fim (ex.: Paracambi `2243333` → `224333320`). Casaram 100 das 106 estações da API; 6 não estão nas tabelas do site (Conselheiro Paulino, Mumbuca, Alto da Serra, Barra de Maricá, Parati e Juturna).

**Critérios:** nível "igual" = diferença de até 5 cm do site; "÷100" = o valor da API é o nível do site dividido por 100 (ex.: 0,04 m no lugar de 3,96 m). Chuva "igual" = mesma chuva de 15 min do site; "contador" = número grande e fixo (centenas de mm) no lugar da chuva do intervalo. A tarde foi seca em quase todo o estado, então a comparação de chuva vale sobretudo para mostrar o formato do dado.

## O que a comparação mostra

- **Leituras esperadas:** 2438 (106 estações × 23 horários). A API entregou **1255** (51%); faltaram 1183.
- **Nível** (onde os dois lados têm valor, 983 horários): igual ao site em **447** (45%); dividido por 100 em **485** (49%); outro valor em 51.
- **Chuva** (1090 horários comparáveis): igual ao site em **361**; contador no lugar da chuva em **604**; outro valor em 125.
- **Dois formatos misturados até 14h00:** em muitas estações os horários :00 e :30 traziam um registro correto (chuva do intervalo e nível em metros, perto do site) e os :15 e :45 um registro bruto (contador de chuva e nível ÷100). Ex.: Paracambi alterna 0,0 mm / 0,80 m e 382,4 mm / 0,01 m até 14h00.
- **A partir de 14h15 a chuva correta praticamente some** (2 a 5 estações por horário). Fica o contador no lugar da chuva, e o nível segue ÷100 em ~27 estações; em ~20 o nível continua em metros (ex.: Fazenda Escola UBM).
- **39 estações pararam entre 13h30 e 14h00 na API**, enquanto o site seguiu até 17h15–17h30. Outras 16 aparecem uma hora à frente do site (ex.: API em 17h15 com o site em 16h15).
- **Mesmo o formato correto tem diferenças pequenas de nível** em algumas estações (Itaipava 4,41 × 4,46 m; Fazenda Escola UBM 0,91 × 0,95 m).
- **Valores impossíveis:** Capela Mayrink com 415,2 mm e depois 105,0 mm de "chuva" numa tarde seca, e o nível pulando de 0,41 para 0,14 e 1,05 m.
- **Conclusão:** a API ainda não serve como fonte de dados. O painel continua lendo as tabelas do site oficial.

## Por horário (todas as estações)

| Horário | Leituras na API | Nível igual ao site | Nível ÷100 | Chuva igual | Chuva = contador | Sem leitura na API |
|---|---|---|---|---|---|---|
| 12:00 | 73 | 34 | 2 | 54 | 2 | 33 |
| 12:15 | 43 | 10 | 27 | 10 | 24 | 63 |
| 12:30 | 69 | 32 | 0 | 53 | 0 | 37 |
| 12:45 | 43 | 12 | 25 | 11 | 22 | 63 |
| 13:00 | 73 | 35 | 2 | 57 | 2 | 33 |
| 13:15 | 50 | 17 | 27 | 11 | 31 | 56 |
| 13:30 | 85 | 49 | 0 | 56 | 14 | 21 |
| 13:45 | 54 | 22 | 24 | 12 | 32 | 52 |
| 14:00 | 86 | 49 | 2 | 57 | 16 | 20 |
| 14:15 | 52 | 19 | 27 | 5 | 38 | 54 |
| 14:30 | 52 | 20 | 27 | 2 | 40 | 54 |
| 14:45 | 52 | 19 | 28 | 2 | 41 | 54 |
| 15:00 | 51 | 20 | 27 | 2 | 40 | 55 |
| 15:15 | 51 | 19 | 26 | 2 | 39 | 55 |
| 15:30 | 51 | 20 | 25 | 2 | 38 | 55 |
| 15:45 | 52 | 19 | 28 | 2 | 40 | 54 |
| 16:00 | 52 | 20 | 28 | 3 | 40 | 54 |
| 16:15 | 48 | 12 | 26 | 3 | 31 | 58 |
| 16:30 | 48 | 5 | 26 | 3 | 25 | 58 |
| 16:45 | 48 | 5 | 28 | 3 | 26 | 58 |
| 17:00 | 46 | 3 | 26 | 3 | 21 | 60 |
| 17:15 | 42 | 3 | 28 | 4 | 22 | 64 |
| 17:30 | 34 | 3 | 26 | 4 | 20 | 72 |

## Por estação

Contagens nos 23 horários da tarde. "Última API" e "Última site" = horário da leitura mais recente de cada lado no momento da coleta.

| Estação | Município | Leituras na API | Nível igual | Nível ÷100 | Chuva igual | Chuva = contador | Sem dado no site | Última API | Última site |
|---|---|---|---|---|---|---|---|---|---|
| 213042120 | Santo Antônio de Pádua | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| 2141090 | Itaperuna | 23 | 23 | 0 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| 2141091 | Italva | 0 | 0 | 0 | 0 | 0 | 0 | 23/12 08:30 | 23/12/2026 08:15 |
| 223343020 | Magé | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| 2243276 | Magé | 23 | 23 | 0 | 5 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| 2243295 | Magé | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| 2243296 | Duque de Caxias | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| 2243313 | Petrópolis | 23 | 20 | 0 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Acari | Rio de Janeiro | 23 | 0 | 0 | 6 | 16 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Alto da Serra | Petrópolis | 5 | 0 | 0 | 0 | 0 | 0 | 23/12 14:00 | — |
| Araras | Petrópolis | 1 | 0 | 0 | 0 | 0 | 1 | 23/12 13:30 | 08/01/2026 15:00 |
| Banquete | Bom Jardim | 23 | 5 | 18 | 5 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Barra de Marica | Marica | 0 | 0 | 0 | 0 | 0 | 0 | 06/12 16:45 | — |
| Barra do Sana | Macaé | 18 | 6 | 0 | 2 | 0 | 5 | 23/12 17:15 | 23/12/2026 16:00 |
| Barragem da CEDAE | Itaboraí | 18 | 14 | 0 | 2 | 12 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Barão do Rio Branco | Petrópolis | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| BE712682 | Nova Friburgo | 13 | 13 | 0 | 2 | 11 | 0 | 23/12 16:00 | 23/12/2026 16:00 |
| BE71950C | Cachoeiras de Macacu | 14 | 14 | 0 | 2 | 12 | 0 | 23/12 16:45 | 23/12/2026 16:45 |
| Bingen | Petrópolis | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Bom Jesus do Itabapoana | Bom Jesus do Itabapoana | 23 | 0 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Bonfim | Petrópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 13:45 | 23/12/2026 16:45 |
| BR-101 | Tanguá | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Caboclo | Macaé | 2 | 2 | 0 | 2 | 0 | 0 | 23/12 13:45 | 23/12/2026 16:15 |
| Cachoeiras de Macacu | Cachoeiras de Macacu | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Campelo | Campos dos Goytacazes | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Campo Grande | Rio de Janeiro | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Cantagalo | Cantagalo | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| Capela Mayrink | Rio de Janeiro | 13 | 5 | 0 | 1 | 4 | 8 | 23/12 16:00 | 23/12/2026 14:00 |
| Capim Roxo | Petrópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Cel Veiga | Petrópolis | 23 | 2 | 17 | 3 | 17 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| CET Meriti | São João de Meriti | 23 | 4 | 18 | 4 | 17 | 2 | 23/12 17:30 | 23/12/2026 17:30 |
| Colubandê-Alcântara | Sao Goncalo | 23 | 5 | 18 | 23 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Comari | Teresópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Conselheiro Paulino | Nova Friburgo | 0 | 0 | 0 | 0 | 0 | 0 | 09/09 14:45 | — |
| Corrêas Igreja | Petrópolis | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Cuiabá | Petrópolis | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Duques | Tanguá | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/12/2026 15:15 |
| Eletrobrás | Rio de Janeiro | 3 | 0 | 0 | 0 | 0 | 3 | 23/12 13:30 | 08/01/2026 15:00 |
| Escola União | Guapimirim | 0 | 0 | 0 | 0 | 0 | 0 | 14/01 23:30 | 08/01/2026 14:45 |
| Estrada da Conceição | Magé | 0 | 0 | 0 | 0 | 0 | 0 | 15/07 05:45 | 20/06/2026 06:30 |
| Fazenda Escola UBM | Barra Mansa | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:00 | 23/12/2026 16:00 |
| Galdinópolis | Nova Friburgo | 13 | 13 | 0 | 2 | 11 | 0 | 23/12 16:00 | 23/12/2026 16:00 |
| GBM Nova Iguaçu | NOVA IGUACU | 0 | 0 | 0 | 0 | 0 | 0 | 10/03 17:30 | 10/03/2026 17:30 |
| Glicério | Macaé | 23 | 0 | 0 | 0 | 0 | 23 | 23/12 17:30 | 28/10/2026 10:45 |
| Guandu Dutra | Queimados | 23 | 5 | 15 | 5 | 15 | 3 | 23/12 17:30 | 23/12/2026 17:30 |
| Guandu Seropédica | Seropédica | 23 | 0 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Guapiaçu Cascataí | Cachoeiras de Macacu | 0 | 0 | 0 | 0 | 0 | 0 | 15/09 01:30 | 15/09/2020 01:30 |
| Guapimirim | Guapimirim | 23 | 0 | 0 | 5 | 17 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Haras MZC | Tanguá | 0 | 0 | 0 | 0 | 0 | 0 | 27/11 08:45 | 27/11/2026 08:45 |
| Haras Vitória | Tanguá | 5 | 5 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Independência | Petrópolis | 5 | 0 | 0 | 3 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Ipiíba | Sao Goncalo | 5 | 5 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Itaipava | Petrópolis | 5 | 2 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| Itamarati | Petrópolis | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| Japuíba | Cachoeiras de Macacu | 1 | 0 | 0 | 0 | 0 | 1 | 23/12 12:00 | 08/01/2026 15:00 |
| Javary | Miguel Pereira | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Jundiá | Rio das Ostras | 5 | 5 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Juturna | Silva Jardim | 0 | 0 | 0 | 0 | 0 | 0 | 29/10 10:45 | — |
| Lagoa Feia - Fazenda Modelo E Carães | Campos dos Goytacazes | 23 | 3 | 17 | 5 | 0 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Laje do Muria | Laje do Muriaé | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Largo da Ideia | Sao Goncalo | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| LNCC | Petrópolis | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| Macaé de Cima | Nova Friburgo | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Morin | Petrópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| Mumbuca | Marica | 5 | 0 | 0 | 0 | 0 | 0 | 23/12 14:00 | — |
| Natividade | Natividade | 23 | 3 | 16 | 3 | 16 | 4 | 23/12 17:30 | 23/12/2026 17:30 |
| Niterói / BPRV | Niterói | 5 | 0 | 0 | 4 | 0 | 1 | 23/12 14:00 | 23/12/2026 17:15 |
| Niterói / Engenhoca | Niterói | 23 | 5 | 17 | 5 | 17 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Nogueira | Petrópolis | 18 | 14 | 0 | 2 | 12 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Olaria | Nova Friburgo | 23 | 5 | 17 | 5 | 0 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Orindí | Guapimirim | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Paquequer | Teresópolis | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:00 | 23/12/2026 16:00 |
| Paracambi | Paracambi | 23 | 5 | 18 | 5 | 18 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Parati | Paraty | 0 | 0 | 0 | 0 | 0 | 0 | 11/07 18:15 | — |
| Paulo de Frontin | Paulo de Frontin | 5 | 5 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Pico Caledônia | Nova Friburgo | 1 | 0 | 0 | 0 | 0 | 1 | 23/12 12:15 | 24/08/2026 12:30 |
| Piller | Nova Friburgo | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Ponte de Ferro Capivari | Duque de Caxias | 23 | 5 | 17 | 5 | 17 | 1 | 23/12 17:30 | 23/12/2026 17:15 |
| Ponte do Baião | Macaé | 2 | 0 | 0 | 2 | 0 | 0 | 23/12 13:45 | 23/12/2026 16:00 |
| Ponte Estrada Dona Mariana | Nova Friburgo | 18 | 14 | 0 | 3 | 11 | 4 | 23/12 17:00 | 23/12/2026 16:00 |
| Ponte Paraoquena | Santo Antônio de Pádua | 14 | 14 | 0 | 2 | 12 | 0 | 23/12 16:45 | 23/12/2026 16:45 |
| Ponte Tanguá | Tanguá | 0 | 0 | 0 | 0 | 0 | 0 | 22/01 03:15 | 04/03/2024 19:30 |
| Portal Silva Jardim | Silva Jardim | 23 | 5 | 18 | 5 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Posse | Petrópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| Posse - São Sebastião | Teresópolis | 23 | 5 | 18 | 5 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Quebra Frascos | Teresópolis | 23 | 4 | 19 | 4 | 19 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Quitandinha | Petrópolis | 5 | 0 | 0 | 4 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| Quizanga | Cachoeiras de Macacu | 13 | 13 | 0 | 2 | 11 | 0 | 23/12 16:00 | 23/12/2026 16:00 |
| Realengo | Rio de Janeiro | 5 | 0 | 0 | 0 | 0 | 5 | 23/12 14:00 | 08/01/2026 15:00 |
| Rialto | Barra Mansa | 15 | 11 | 0 | 2 | 8 | 4 | 23/12 17:00 | 23/12/2026 16:00 |
| Rio das Flores | Rio das Flores | 23 | 4 | 18 | 4 | 18 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| Samambaia | Petrópolis | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Santa Cruz da Serra | Duque de Caxias | 23 | 5 | 18 | 23 | 0 | 0 | 23/12 17:30 | 23/12/2026 17:30 |
| Soarinho | Cachoeiras de Macacu | 18 | 14 | 0 | 2 | 12 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Suspiro | Nova Friburgo | 5 | 5 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| São Cristóvão | Rio de Janeiro | 20 | 4 | 16 | 10 | 8 | 1 | 23/12 17:30 | 23/12/2026 17:30 |
| São José do Ribeirão | Bom Jardim | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| São Pedro | Macaé | 3 | 3 | 0 | 3 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Sítio Beira Rio | Silva Jardim | 5 | 3 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Tanguá | Tanguá | 0 | 0 | 0 | 0 | 0 | 0 | 23/12 02:00 | 23/12/2026 05:00 |
| Tatu | Cachoeiras de Macacu | 18 | 14 | 0 | 2 | 12 | 4 | 23/12 17:15 | 23/12/2026 16:15 |
| Unifeso | Teresópolis | 5 | 0 | 0 | 3 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:30 |
| Venda das Pedras | Nova Friburgo | 5 | 0 | 0 | 5 | 0 | 0 | 23/12 14:00 | 23/12/2026 17:15 |
| Visconde de Mauá | Resende | 23 | 3 | 11 | 4 | 11 | 8 | 23/12 17:30 | 23/12/2026 17:30 |
| Yacht Club Lagoa de Cima | Campos dos Goytacazes | 0 | 0 | 0 | 0 | 0 | 0 | 18/11 03:00 | 28/10/2026 10:45 |
| Ypu | Nova Friburgo | 23 | 5 | 17 | 5 | 17 | 1 | 23/12 17:30 | 23/12/2026 17:15 |

## Exemplos, horário por horário

### Paracambi

| Horário | API chuva (mm) | API nível (m) | Site chuva 15 min (mm) | Site 30 dias (mm) | Site nível (m) |
|---|---|---|---|---|---|
| 12:00 | 0.0 | 0.8 | 0.0 | 312.0 | 0.81 |
| 12:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.81 |
| 12:30 | 0.0 | 0.8 | 0.0 | 312.0 | 0.81 |
| 12:45 | 382.4 | 0.01 | 0.0 | 312.0 | 0.81 |
| 13:00 | 0.0 | 0.8 | 0.0 | 312.0 | 0.81 |
| 13:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 13:30 | 0.0 | 0.8 | 0.0 | 312.0 | 0.81 |
| 13:45 | 382.4 | 0.01 | 0.0 | 312.0 | 0.81 |
| 14:00 | 0.0 | 0.79 | 0.0 | 312.0 | 0.77 |
| 14:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.81 |
| 14:30 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 14:45 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 15:00 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 15:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 15:30 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 15:45 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 16:00 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 16:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 16:30 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 16:45 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 17:00 | 382.4 | 0.01 | 0.0 | 312.0 | 0.79 |
| 17:15 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |
| 17:30 | 382.4 | 0.01 | 0.0 | 312.0 | 0.80 |

### Natividade

| Horário | API chuva (mm) | API nível (m) | Site chuva 15 min (mm) | Site 30 dias (mm) | Site nível (m) |
|---|---|---|---|---|---|
| 12:00 | 0.0 | 3.95 | Dado Nulo | 161.8 | Dado Nulo |
| 12:15 | 161.8 | 0.04 | Dado Nulo | 161.8 | Dado Nulo |
| 12:30 | 0.0 | 3.95 | 0.0 | 161.8 | 3.96 |
| 12:45 | 161.8 | 0.04 | 0.0 | 161.8 | 3.96 |
| 13:00 | 0.0 | 3.95 | 0.0 | 161.8 | 3.96 |
| 13:15 | 161.8 | 0.04 | 0.0 | 161.8 | 3.96 |
| 13:30 | 0.0 | 3.95 | 0.0 | 161.8 | 3.96 |
| 13:45 | 161.8 | 0.04 | 0.0 | 161.8 | 3.96 |
| 14:00 | 0.0 | 3.95 | Dado Nulo | 161.8 | Dado Nulo |
| 14:15 | 161.8 | 0.04 | 0.0 | 161.8 | 3.96 |
| 14:30 | 161.8 | 0.04 | Dado Nulo | 161.8 | Dado Nulo |
| 14:45 | 161.8 | 0.04 | 0.0 | 161.8 | 3.96 |
| 15:00 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 15:15 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 15:30 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 15:45 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 16:00 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 16:15 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 16:30 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 16:45 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 17:00 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 17:15 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |
| 17:30 | 161.8 | 0.04 | 0.0 | 161.8 | 3.95 |

### Capela Mayrink

| Horário | API chuva (mm) | API nível (m) | Site chuva 15 min (mm) | Site 30 dias (mm) | Site nível (m) |
|---|---|---|---|---|---|
| 12:00 | — | — | 0.0 | 396.2 | 0.41 |
| 12:15 | — | — | 0.0 | 396.2 | 0.41 |
| 12:30 | — | — | 0.0 | 396.2 | 0.41 |
| 12:45 | 0.0 | 0.41 | 0.0 | 396.2 | 0.41 |
| 13:00 | — | — | 0.0 | 396.2 | 0.41 |
| 13:15 | 415.2 | 0.41 | 0.0 | 396.2 | 0.41 |
| 13:30 | 415.2 | 0.41 | 0.0 | 396.2 | 0.41 |
| 13:45 | 415.2 | 0.41 | 0.0 | 396.2 | 0.41 |
| 14:00 | 415.2 | 0.41 | 0.0 | 396.2 | 0.41 |
| 14:15 | 105.0 | 0.14 | Dado Nulo | 396.2 | Dado Nulo |
| 14:30 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 14:45 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 15:00 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 15:15 | 105.0 | — | Dado Nulo | 396.2 | Dado Nulo |
| 15:30 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 15:45 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 16:00 | 0.0 | 1.05 | Dado Nulo | 396.2 | Dado Nulo |
| 16:15 | — | — | Dado Nulo | 396.2 | Dado Nulo |
| 16:30 | — | — | Dado Nulo | 396.2 | Dado Nulo |
| 16:45 | — | — | Dado Nulo | 396.2 | Dado Nulo |
| 17:00 | — | — | Dado Nulo | 396.2 | Dado Nulo |
| 17:15 | — | — | Dado Nulo | 396.2 | Dado Nulo |
| 17:30 | — | — | Dado Nulo | 396.2 | Dado Nulo |

