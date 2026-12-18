# Levantamento do app SeaSpot (OceanPact) — 18/12/2026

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
