# Auditoria da chuva gravada × dado oficial das fontes (18/12/2026)

Pedido: os dados gravados de cada estação têm de espelhar os das fontes (CEMADEN Nacional, rede própria do CEMADEN-RJ, INEA e
demais), porque vão servir para médias por cidade/região e estatísticas climatológicas que balizam decisões de proteção.

## 1. Medição (sem mudar nada)

`/api/stations/precipitacao/` devolve, para cada estação que tem acumulado oficial, o nosso cálculo (`calculado`) ao lado do
oficial. Soma em todas as estações, 18/12/2026 ~12h:

| Rede | 24 h (nosso ÷ oficial) | 96 h | Mês / 30 dias | Diagnóstico |
|---|---|---|---|---|
| CEMADEN Nacional (`cemaden_mctic`) | 54% | 46,5% | — | **perda grave** (ver 2.1) |
| INEA | 74% | 77% | 30 dias: 334% | **perda grave** (ver 2.2); 30 dias com histórico antigo inflado |
| Alerta Rio | 93% | 100% | mês 114% | perda pequena; mês acima |
| Sirenes CEMADEN-RJ | 98% | 96% | 30 dias 97% | perda pequena |
| Niterói | 95% | 97% | mês 100% | perda pequena |
| Macaé (UFRJ) | 100% | 100% | — | correto (histórico por minuto) |
| Plugfield | — | — | mês 99,6% | correto |
| Wunderground | "hoje" 442% | — | — | 1 estação (id 135) duplicando o total do dia (ver 2.3) |
| Ecowitt Paracambi | — | — | mês 118% | acima — a investigar |

INMET e ANA não publicam acumulado oficial para comparar (série horária/por intervalo completa).

## 2. Causas

### 2.1 CEMADEN Nacional
- A estação manda as leituras de 10 min **em lote** (de hora em hora no tempo seco) e o `ultimovalor` do `getJson2.php` é só o
  último pedaço do lote. Ex.: São João da Barra (G2-330500001A), 17/12 23h UTC: oficial de 1 h 25,2 mm, gravado 0,4 mm;
  24 h: 72,6 mm oficiais × 11,6 mm gravados. Simulação de dezembro (253 estações com retrato): **gravado 37,5% do oficial**.
- Mesmo em leituras seguidas de 10 min, o `ultimovalor` não é a chuva do intervalo (o oficial subiu 4,4 mm, o `ultimovalor` era 0,2).
- **As janelas curtas do CEMADEN não servem para somar**: em blocos encaixados, o "1 h" soma de 0,8 a 1,9 vez o oficial de 96 h
  conforme a estação (Independência2 1,87; Nogueira 1,47; Morin 0,83; Barra do Piraí 1,0). As de 12 h a 96 h batem (≈1,00).
- O acumulado de um instante pode estar **incompleto** (lote ainda chegando) — o retrato seguinte completa.

### 2.2 INEA
A tabela do INEA muda de **hora em hora** e `chuva_mm` é só o último intervalo de 15 min da hora. Ex.: Rialto, 17/12: gravado
0,4–0,6 mm por hora × oficial de 1 h 1,6–2,2 mm (24 h: 9,2 × 35,6 mm).

### 2.3 Wunderground
O balde era "total do dia − soma já gravada hoje". A estação 135 (Rio de Janeiro) **não zera o total à meia-noite**: às 01h03
de 18/12 ainda informava 58,17 mm (o total de 17/12), gravado de novo como chuva de hoje. Acontecia todo dia nessa estação.

## 3. Método adotado (validado nos dados reais antes de gravar)

Tentativas descartadas (registradas porque explicam a escolha):
- Forçar a série a bater com TODAS as janelas oficiais a cada retrato: inflava (Independência2: 501 mm × ~150 mm reais) —
  culpa das janelas curtas incoerentes e de a correção só conseguir mover chuva para trás.
- Usar só janelas longas com "saldo devedor": ainda inflava (o mesmo excesso era anotado a cada leitura).

Adotado:
1. **Fechamento do dia pelo total oficial.** Total do dia (00h–24h, Brasília) = **48 h − 24 h do retrato da meia-noite
   seguinte** (definitivo: já inclui lotes atrasados e cancela o deslocamento das janelas) ou, até lá, **24 h do retrato da
   meia-noite do fim do dia** (provisório). Conferido contra blocos oficiais de 96 h em 6 estações:

   | Estação | Blocos de 96 h | Soma dos dias (48 h − 24 h) |
   |---|---|---|
   | Barra do Piraí | 160,2 | 160,2 |
   | Defesa Civil (Barra do Piraí) | 191,8 | 191,8 |
   | G2-330500001A (S. João da Barra) | 13,4 | 13,4 |
   | Morin (Petrópolis) | 106,0 | 106,4 |
   | Nogueira (Petrópolis) | 107,8 | 107,5 |
   | Independência2 (Petrópolis) | 153,3 | 148,7 |

   As leituras do dia são ajustadas para somar exatamente esse total; o valor vai para a tabela nova **`ChuvaDiaria`**
   (estação, data, mm, soma de antes, origem, horário do retrato) — base para médias por cidade/região e climatologia.
2. **Ao vivo (CEMADEN Nacional e INEA):** a chuva do intervalo = variação do oficial de 24 h + o que saiu da janela (o mesmo
   intervalo 24 h antes). Nunca negativa; o fechamento do dia acerta o total.
3. **Wunderground:** balde = total agora − total da leitura anterior (de qualquer dia); se o total caiu, a estação zerou e o
   balde é o total novo.

Rastro: leitura alterada guarda o valor da fonte em `raw_payload["_valor_fonte"]`; leitura criada no fechamento tem
`raw_payload["_fechamento_diario"]`. Código: `backend/core/reconciliacao_chuva.py`; ganchos nos conectores do CEMADEN Nacional,
INEA, Alerta Rio, Niterói e sirenes (madrugada, 00h–03h); auditoria só de leitura e reprocessamento:
`POST /api/admin/auditoria-chuva/` (`estacoes`, `amostra`, `fechar_dias`).

## 4. Aplicação (18/12/2026, à tarde)

Publicado em produção e reprocessado de 04/10 a 17/12 (simulação conferida antes de cada gravação):

| Rede | Gravado ÷ oficial antes | Leituras ajustadas | Conferência independente |
|---|---|---|---|
| CEMADEN Nacional | dez. 47%; out–nov 46,8% | 113.093 (+23 criadas) | Morin CEMADEN × Morin INEA (mesmo bairro, dias comuns): 469 × 472 mm |
| INEA | dez. 73,8%; out–nov 70,7% | 21.281 | 96 h agora 99,2% |
| Alerta Rio | dez. 113,8%; out–nov 98,8% (Barra/Itanhangá 1.035 × 581 mm) | 15.673 | soma dos dias + hoje 4.542 × "mês" oficial 4.596 mm |
| Niterói | dez. 92,5%; out–nov 97,8% | 7.850 | soma dos dias + hoje 3.671 × "mês" oficial 3.677 mm |
| Wunderground | 64 estações duplicavam a virada do dia | 310 (−1.813 mm) | "hoje" 100% |

Medição depois (nosso ÷ oficial): CEMADEN Nacional 96 h 97,1%; INEA 96 h 99,2%; Alerta Rio mês 99,2%; Niterói mês 100,0%;
Wunderground "hoje" 100,0%. O 24 h do CEMADEN Nacional (107%) atravessa o dia corrente, que só fecha de madrugada.

Também: o "30 dias" oficial do INEA (`chuva_30d`) saiu da tabela — em 81 de 95 estações, só 1–17/12 (soma dos 24 h oficiais do
próprio INEA) já passava dele (Cantagalo 260 × 40 mm); fica o nosso cálculo.

## 5. Alerta Rio, Ecowitt e sirenes (18/12/2026, fim da tarde)

**Alerta Rio** — duas causas do excesso:
1. Picos espúrios do PRÓPRIO feed, depois descartados pelo Alerta Rio: Barra/Itanhangá publicou 350,6 mm em 5 min (13/11
   12h05) e 581,4 mm em 15 min (04/12 20h40); o 24 h oficial da meia-noite seguinte voltou a 0. Explica a estação ter
   1.035 mm gravados contra 581 oficiais. O fechamento diário já zerou esses dias; agora o conector também não grava
   intervalo > 60 mm em até 30 min.
2. Mistura de horários: o "10 min" vinha da página do portal e o horário do JSON; quando os dois não eram do mesmo instante,
   a chuva entrava deslocada ou repetida (23/11 01h05: 0,6 mm gravado com m15 do JSON = 0,2). Agora o portal só completa o
   JSON se a "Hora Leitura" for a mesma; senão o 10 min sai do próprio JSON (m15 agora − m05 da leitura de 10 min antes).
Testes: api/test_alerta_rio_chuva.py.

**Ecowitt (Paracambi)** — os dados gravados estão CERTOS: dia a dia iguais ao histórico oficial da Ecowitt
(api/v3/device/history) nas 4 estações (Cascata 268,5 = 268,5; BNHdeCima 267,1 × 267,3; Mutirão 34,9 = 34,9; Sabugo 91,0 =
91,0, 1–17/12). A lacuna de 17 h da Cascata (17–18/12) não perdeu chuva (contador semanal: só os 27,7 mm do dia 18). O
"118%" era do contador de MÊS do aparelho, incoerente com o próprio histórico (Sabugo: mês 0 depois de 91 mm) — saiu da
tabela; fica o nosso cálculo.

**Sirenes do CEMADEN-RJ** — o portal (área autenticada, login de serviço) tem a "Consulta do Histórico dos Pluviômetros
(Calculado)", com TODOS os registros de cada estação desde a instalação: um a cada 15 min na grade :00/:15/:30/:45 (Tempo15m
= chuva exata do quarto de hora) e, durante a chuva, registros extras a cada 3 min com o Tempo15m deslizante (somar tudo
conta várias vezes: Rosário 2, 26/11, 295 × 81,6 mm). A grade bate com o 24 h oficial da meia-noite (Rosário 2, dezembro:
diferenças ≤ 0,4 mm, salvo dias com registro faltando). Importador: core/sirenes_historico.py (troca as leituras do período
pela grade oficial e fecha cada dia no 24 h/48 h do registro de 00h00); ação `sirenes_importar` na rota de auditoria.

Aplicado em 04/10–17/12 nas 85 estações com pluviômetro (soma antes 40.974 × grade oficial 40.239 mm). Correções feitas no
caminho: (1) 3 estações de Cachoeiras de Macacu vieram sem histórico porque o município está gravado como "Cachoeira de
Macacu" — o importador zerou as leituras delas; foram restauradas pelo `_valor_fonte`, o nome do portal foi mapeado
(`MUNICIPIO_NO_PORTAL`) e elas foram reimportadas; o importador agora nunca mexe em estação sem histórico. (2) Dia sem o
registro de 00h00 (estação fora do ar no portal) não é mais trocado pela grade — 285 dias em 16 estações foram desfeitos
(9 leituras restauradas, 123 criadas removidas). Medição depois: 30 dias 99,6%, 48 h 99,9%, 96 h 99,2% do oficial do portal
(antes 97,0% / — / 95,6%). O 24 h (95%) atravessa o dia corrente, que só é fechado de madrugada.

## 6. Pendências
- Conferir na manhã de 19/12 se o fechamento automático da madrugada rodou (tabela `ChuvaDiaria` com 17/12 definitivo e 18/12
  provisório) e se o 24 h do CEMADEN Nacional voltou para perto de 100%.
- Dado definitivo de 10 em 10 min do CEMADEN: só por download com captcha (manual) ou pela API de dados do CEMADEN com
  cadastro — o fechamento diário já espelha o total oficial; a distribuição dentro do dia é aproximada.

## 7. Chuva repetida a cada 24 h (achado e correção de 02/01/2027)
O método ao vivo da seção de correção (variação do oficial de 24 h + o que saiu da janela) repetia a chuva antiga quando a fonte e
o painel tiravam a mesma chuva da janela em leituras diferentes. A regra agora é, em `chuva_do_intervalo`:

`chuva = maior entre (subida do oficial) e (menor entre variação + o que saiu, e oficial de 24 h − o que já gravamos nas 24 h)`

Passos depois de publicar o código, com autorização, em `POST /api/admin/auditoria-chuva/` (administrador):
1. Simular: `{"acao": "chuva_repetida", "fonte": "cemaden_mctic", "desde": "2026-12-18", "offset": 0, "limite": 20}`. Repetir com
   `offset` = `proximo_offset` até vir `null`. A resposta traz, por estação e dia, a chuva antes, depois e a oficial.
2. Conferir a contagem com o usuário e comparar algumas estações com a fonte.
3. Aplicar: o mesmo pedido com `"aplicar": true`. Depois simular de novo: deve dar zero leituras.
4. Repetir para `"fonte": "inea"`, se a simulação mostrar repetição.

Para desfazer: `"desfazer": true, "aplicar": true`, com a mesma data. As leituras voltam ao valor anterior; os totais diários
oficiais gravados em `ChuvaDiaria` ficam. O dia sem retrato oficial perto da meia-noite é só recalculado, sem ajuste ao total.
