# Levantamento do app SeaSpot (OceanPact) — 18/12/2026

> **Resultado do levantamento no emulador (seção 7):** das quatro boias do SiMCosta no RJ só a RJ-4 transmite,
> a balneabilidade do INEA já existe em 252 pontos com coordenadas, e o vento do app vem quase todo do INMET.

Pedido do usuário (18/12/2026): investigar o app **SeaSpot**, da OceanPact, para ver o que vale trazer
para o painel; documentar o levantamento aqui; ver se as boias do **SiMCosta** e a **balneabilidade do
INEA** dão dado em tempo real; e tirar a parte de praia/mar de Meteorologia para uma aba própria em
Hidrologia (feito: Hidrologia → **Praias e mar**, ver fim deste arquivo).

## 1. Fontes consultadas

| Fonte | O que deu |
|---|---|
| Notícia de lançamento (OceanPact, Búzios Sailing Week 2025) | Previsão para praias de SC ao ES; vento, ondas, maré, UV; modelos da AtmosMarine; dados públicos de boias e estações "sempre que possível". |
| Página de projetos da OceanPact (`oceanpact.com/projetos/`) | Praias de RS, SC, RJ e ES; ondas, temperatura e qualidade da água, vento, UV; mapa interativo; previsão até 14 dias; modelo SOPHIA (AtmosMarine). |
| Matérias OceanPact (Dream Tour, Rocinha Surf School) | SOPHIA é híbrido (medições + modelagem numérica e estatística). OceanPact instalou boias em São Conrado (altura, período e direção de onda). |
| Google Play (`app.oceanpact.seaspot.twa`, atualizado 05/10/2026, 1 mil+ downloads, grátis) | Notas da versão: login, notificações das praias favoritas, praias favoritas, índice de surfabilidade, gráficos, **mapa dinâmico de partículas de vento**. |
| App Store (id 6740876969) | "Previsão confiável para lazer"; machine learning; v1.1 com mais dados de boias metoceanográficas e estações de vento. |
| **16 capturas de tela feitas pelo usuário no celular (18/12/2026)** | Detalhes de tela abaixo (seção 2). As imagens não foram copiadas para o repositório (uma delas mostra dados pessoais da conta). |
| Post do Instagram (`instagram.com/p/DKIa2EoOB-S/`) | **Não lido** (o site bloqueia leitura automática). |

Observação: o pacote Android termina em `.twa` (Trusted Web Activity), ou seja, o app é um **site
empacotado** (`seaspot.oceanpact.app`). Só o cabeçalho da página foi lido; o conteúdo é montado por JavaScript.

## 2. O que o SeaSpot mostra (catálogo pelas telas)

**Mapa e camadas** (botões na lateral direita):
- **Praias** (ícone guarda-sol) e **raias de vela**.
- **Boias**: "dados recentes" ou "sem dados". Ex.: boia **RJ-4** (entrada da Baía de Guanabara) — swell
  1,0 m SE 10 s, vento 8 kt ESE, rajada 6 kt, água 23,1 °C, **fonte SIMCOSTA**, atualizada 19h00 de
  18/12/2026 (leitura horária). Legenda da boia: vento, rajada, pressão, altura e período da onda.
- **Estações de vento**: "dados recentes", "sem dados" e **Frota OceanPact** (navios como estação).
- **Balneabilidade**: bandeira verde (água própria), vermelha (imprópria) e cinza (dado com mais de
  10 dias); cartão "Água Própria para Banho — Atualização 14/12/2026 — Fonte INEA". Cobre Niterói,
  Rio (Zona Sul, Zona Oeste, Ilha do Governador, Paquetá) e o resto do litoral.
- **Vento animado com partículas**, escala 0–12 m/s (roxo → amarelo).
- Agrupamento de marcadores com contagem (ex.: 56, 29, 15).

**Cartão da praia** (ao tocar): nome e município, temperatura e ícone do tempo, **vento** (kt + seta),
**onda** (m, período s, seta) e **surfabilidade x/5**. Botão de compartilhar.

**Detalhe da praia** — três abas:
- **Agora**: valores do momento.
- **Tabela**: uma coluna por hora, células coloridas por faixa (vento, rajada, direção, altura,
  período e direção da onda, temperatura da água e do ar, condição do tempo, chuva, UV, maré).
- **Gráficos** (hora a hora, 00–23 h, com faixa de dia/noite no topo): vento, rajada e direção;
  **onda com a barra colorida pelo período** (0–3, 3–6, 6–9, 9–12, 12–16, 16–20, >20 s) e seta de
  direção; temperatura do ar; temperatura da água; maré (m); chuva (mm); UV.
- Unidades: vento em **nós (kt)**, onda em m, temperaturas em °C, maré em m.

**Conta e avisos**: perfil em 5 etapas; **notificações push e por email**; **praias favoritas**;
"**Avaliar previsões**" (o usuário dá retorno sobre a previsão); calendário de eventos (SeaSports).

**Modelo**: "SOPHIA, desenvolvido pela Atmos Marine, combinando modelos numéricos, observações em
campo e imagens de satélite. Técnicas de Inteligência Artificial refinam continuamente os resultados."
É proprietário; não há como reaproveitar.

## 3. Comparação com o painel

| Função do SeaSpot | No painel hoje | Situação |
|---|---|---|
| Ondas, período, direção, temp. da água, vento, UV, tempo por praia | Hidrologia → Praias e mar (Open-Meteo, 351 praias do OSM) | **Já existe** |
| Maré | Tábuas da Marinha, porto mais próximo | **Já existe** (oficial) |
| Alertas indicativos (mar agitado, ressaca, rajada, UV) | Faixa "Atenção" na mesma tela | **Já existe** (texto) |
| Previsão de mais dias | Um dia por vez, até ~7 dias | Parcial |
| Mapa de praias com cor/índice (surfabilidade) | Só busca por nome | **Falta** |
| Boias medindo (SiMCosta) ao lado da previsão | Nada medido no mar; PNBOIA/REMObs aguardando liberação (`fontes-de-dados.md` §4) | **Falta** |
| Balneabilidade INEA no mapa | Não tem | **Falta** |
| Gráfico de onda colorido por período, tabela colorida hora a hora | Tabela de 3 em 3 h | Parcial |
| Partículas de vento | Grades u10/v10 (ICON, GFS, IFS, AIFS) com setas paradas | **Falta** a animação |
| Push / email por praia ou município | PWA instalável, sem push | **Falta** |
| Praias favoritas, login | Login existe; favoritos não | Parcial |
| Avaliar previsões (retorno do usuário) | `docs/verificacao.md` (verificação interna) | Ideia a avaliar |

## 4. Fontes de dado em tempo real

### SiMCosta (boias) — provável dado aberto, falta confirmar a RJ-4
- O site do SiMCosta diz que os dados processados são livres ao público.
- Há uma rota JSON **sem autenticação** usada em código público:
  `https://simcosta.furg.br/api/intrans_data?boiaID={id}&type=json&time1={unix}&time2={unix}&params={lista}`
  (exemplo de um caderno público com a boia 220, parâmetros `Fluo,Sal,Tmp,Turb`). Outros projetos
  públicos no GitHub consomem a mesma API (cliente R `rsimcosta`, com rotas `standard` e `currents`;
  pacote Python `oceanobs`; um projeto de previsão de onda de 1 h com a boia **RJ-4**).
- **Não confirmado daqui**: o id da RJ-4 (e de outras boias do RJ), os nomes dos parâmetros de onda e
  vento, e a latência. O ambiente onde este levantamento foi feito não alcança `simcosta.furg.br`.
- Próximo passo: de um lugar com internet normal (servidor de produção ou GitHub Actions), listar as
  boias e baixar 24 h da RJ-4; se responder, criar o conector (mesmo padrão de `backend/ingestion/connectors/`).
- Vantagem: **não depende do REMObs** (que segue aguardando liberação por boia).

### Balneabilidade do INEA — dado oficial, mas em PDF semanal
- O INEA publica o **Boletim Semanal de Balneabilidade do Estado do RJ** em PDF
  (ex.: edição de 20/03/2026: 25 seções, 24 municípios, de Paraty a São Francisco de Itabapoana) e
  históricos por município (`{municipio}_historico.pdf`).
- O texto do boletim não traz a tabela por ponto (os resultados vêm como imagem/tabela no PDF);
  coordenadas dos pontos não aparecem.
- Não foi achada API nem mapa oficial com dados estruturados. O SeaSpot mostra bandeiras por ponto
  com fonte INEA, então ele extrai do boletim (ou recebe do INEA por outro canal).
- **Não é tempo real**: é semanal (o SeaSpot marca em cinza dado com mais de 10 dias).
- Próximo passo: baixar um boletim recente de produção, ver se os resultados são texto ou imagem
  e montar a lista de pontos com coordenadas; perguntar ao INEA se há planilha/serviço.
- O ambiente deste levantamento também não alcança `inea.rj.gov.br`.

## 5. Recomendação (ordem)

1. **Boias do SiMCosta** — medição real do mar (RJ-4 e outras), ao lado da previsão da praia.
2. **Mapa das praias** — cor por risco ao banhista (onda, período, vento, maré) e bandeira de
   balneabilidade do INEA.
3. **Alertas** push/email por praia ou município (ressaca, onda ≥ 2,5 m), para Guarda-Vidas e COMPDECs.
4. **Vento animado** com partículas a partir das grades u10/v10 já geradas.
Depois: gráficos hora a hora no estilo do SeaSpot (onda colorida por período), previsão de vários dias,
praias favoritas.

## 6. Mudança feita em 18/12/2026

- A sub-aba **Marés** saiu de **Meteorologia** e virou **Hidrologia → Praias e mar** (mesmo conteúdo:
  tábuas da Marinha, condições do dia, busca das 351 praias). Arquivos: `Dashboard.tsx`,
  `MeteorologiaPanel.tsx`, `MaresPanel.tsx`, `DataTable.tsx` (comentário).
- Os produtos de ondas e oceano da Marinha continuam em Meteorologia → Previsão numérica (estão
  junto com os atmosféricos no mesmo painel).

## 7. Levantamento no emulador Android (18/12/2026, noite)

Resultado: o app foi percorrido tela a tela no emulador; os dados vêm de um backend próprio da OceanPact,
e as fontes públicas por trás dele são SiMCosta (boias), INMET (vento) e INEA (balneabilidade).

**Como foi feito.** Emulador Android 15 com Google Play (`SeaSpot_API35`, ver `registro-de-acoes.md`);
o usuário entrou com a conta Google, instalou o app (versão 2.0.1.0, pacote `app.oceanpact.seaspot.twa`)
e fez o primeiro acesso. A navegação foi feita por `adb` (toques e capturas de tela). Como o app é um site
empacotado no Chrome, a lista de recursos carregados pela página foi lida pelo canal de depuração do Chrome
(`adb forward tcp:9333 localabstract:chrome_devtools_remote`): só endereços e nomes de parâmetros, sem
cabeçalhos, cookies ou tokens. Nenhuma tela de conta ou perfil foi fotografada.

Obs. técnica: com a GPU em modo software (SwiftShader, padrão do emulador) o mapa fica em branco;
abrindo com `-gpu host` (usa a placa NVIDIA do computador) o mapa aparece normalmente.

### 7.1 Telas (prints em `docs/seaspot/`)

| Print | O que mostra |
|---|---|
| `01-mapa-praias.jpg` | Mapa inicial (MapLibre + MapTiler) com agrupamentos de praias pelo litoral do RJ (137, 98, 83, 45). |
| `02-mapa-zona-sul.jpg` | Zona Sul do Rio: ícones de praia (guarda-sol) e de raia de vela. |
| `03-cartao-copacabana.jpg` | Cartão da praia: temperatura, vento (kt e seta), onda (m, s, seta) e surfabilidade 2/5. |
| `04-praia-agora.jpg` | Aba **Agora**: vento e rajada; temperatura com mínima e máxima, UV e chuva; onda com **swell** e **wind sea** separados, água e surfabilidade; maré com baixa e alta do dia; "Última atualização 18/12 às 06h52" (uma rodada por dia). |
| `05-praia-tabela.jpg`, `06-praia-tabela-dias-seguintes.jpg` | Aba **Tabela**: hora a hora no dia corrente e de 6 em 6 h nos dias seguintes, até **24/12 às 18h (7 dias)**; linhas de vento, rajada, direção, altura, período e direção da onda, surfabilidade, água, ar, tempo, chuva, UV e maré, com células coloridas por faixa. |
| `07`, `08`, `09-praia-graficos-*.jpg` | Aba **Gráficos** por dia (seletor Sex 18/12, Sáb 19/12…): vento com barras coloridas por faixa de rajada; onda com barras coloridas por período (0–3 … >20 s) e setas; temperatura do ar e da água; maré; chuva. |
| `10-boia-rj3-sem-dados.jpg` | Boia RJ-3 (SiMCosta, em frente a Copacabana): sem dados. |
| `11-boia-rj4-com-dados.jpg` | Boia RJ-4 (SiMCosta, entrada da Baía de Guanabara): swell 1,0 m SE 9 s, vento 2 kt NE, rajada 3 kt, água 23,5 °C, atualizada 22h00 de 18/12. |
| `12-estacao-vento-crg.jpg` | Estação de vento "CRG" (Urca/Botafogo): 0 kt ENE, rajada 1 kt, fonte AtmosMarine, 22h00. |
| `13-balneabilidade-mapa.jpg`, `14-balneabilidade-cartao.jpg` | Bandeiras: vermelhas no Flamengo e Botafogo, verdes em Copacabana e Leme; cartão "Água imprópria para banho — atualização 14/12/2026 — fonte INEA". |
| `15-vento-particulas.jpg` | Vento animado: campo colorido 0–12 m/s com partículas em movimento. |
| `16-menu-legendas.jpg` | Menu: legendas (praias, raias de vela, boias, estações de vento, Frota OceanPact, balneabilidade), calendário SeaSports e suporte. |

Textos do "Sobre o Aplicativo": cobre as principais praias de SC, PR, SP, RJ e ES; modelo SOPHIA (Atmos
Marine) com modelos numéricos, observações em campo, satélite e IA; aviso de que toda previsão tem incerteza.

### 7.2 De onde vêm os dados

| Função | Rota do app | Observação |
|---|---|---|
| Lista de praias | `appmetocean-backend.azurewebsites.net/localidades` | Backend próprio da OceanPact (Azure). |
| Previsão por praia | `appmetocean-function-cache.azurewebsites.net/api/function_http_cache_get_metocean_info?location_id=` | Cache da rodada diária do SOPHIA. |
| Boias | `.../boias` (lista) e `.../boia/{id}` (detalhe) | 10 boias, **todas SiMCosta**. |
| Estações de vento | `.../estacoes` e `.../estacao/{id}` | 28 estações: **INMET 21**, AtmosMarine 4, IBM 2, OceanPact 1. |
| Navios (Frota OceanPact) | `.../function_http_cache_get_ship_data` | Navios da empresa como estação de vento. |
| Balneabilidade | `.../balneabilidade` | 517 pontos com `data`, `lat`, `lon`, `status`: **INEA 252**, CETESB 162, IAT (PR) 76, Prefeitura de Vitória 27. |
| Vento animado | `.../particles-fields` e imagens WebP em `appmetoceandata.blob.core.windows.net/particles/wind/...` | O campo de vento vai codificado numa imagem por horário (técnica comum de partículas em WebGL). |

**Boias do SiMCosta no RJ** (código, posição, situação às 22h de 18/12/2026):

| Boia | Lat | Lon | Dados |
|---|---|---|---|
| RJ-1 | −22,962 | −43,125 | sem dados |
| RJ-2 | −22,932 | −43,148 | sem dados |
| RJ-3 | −22,983 | −43,174 | sem dados |
| RJ-4 | −22,972 | −43,150 | **com dados** (22h00) |

Campos da boia no app: `hs` (altura significativa), `tp` (período de pico), `dp` (direção de pico),
`prmsl`, `wspd2m`, `wdir2m`, `gust2m`, `tmp2m`, `rh2m`, `dpt2m`, `dswrfsfc` (radiação), `hmax`, `tsm` (temperatura do mar).

### 7.3 O que isso muda nas recomendações (seção 5)

- **SiMCosta:** confirmado que só a **RJ-4** está transmitindo no RJ (leitura de hora em hora). As posições
  acima servem para o nosso conector, que deve buscar direto no SiMCosta (seção 4), não no backend da OceanPact.
- **Balneabilidade do INEA:** a OceanPact já transformou o boletim do INEA em **252 pontos com coordenadas e
  data**. Isso mostra que o boletim dá para estruturar; o nosso caminho continua sendo o boletim oficial do
  INEA (ou pedir a planilha ao INEA), não o backend da OceanPact.
- **Vento nas praias:** a maior parte das "estações de vento" do app é do **INMET**, que o painel já coleta.
- **Previsão:** uma rodada por dia (06h52 em 18/12), 7 dias, hora a hora no primeiro dia. O painel já tem
  previsão por praia (Open-Meteo); o que falta é o estilo de gráfico e tabela (seção 3).
- **Rotas da OceanPact:** são de uso interno do app, sem documentação pública nem autorização de uso; não
  devem ser consumidas pelo painel. Ficam registradas só para saber de onde vem cada dado.
