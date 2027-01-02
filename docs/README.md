# Documentação do projeto (índice)

Regra do projeto: **toda ação é registrada** em `registro-de-acoes.md`; sem credenciais nos documentos.

| Documento | Conteúdo |
|---|---|
| `registro-de-acoes.md` | Diário cronológico de tudo que foi feito (o quê, onde, como foi verificado, pendências) |
| `operacao-cron-e-producao.md` | Servidor (HostGator), crontab real, como gerenciá-lo, ações administrativas e rotas novas, salvaguardas das sirenes |
| `fontes-de-dados.md` | Catálogo de todas as fontes, CEMADEN Nacional (acesso, campos, qualificação, calibração), auditorias de acumulados |
| `dados-por-fonte-e-estacao.md` | Quantas estações por fonte, que dados cada uma traz, pontos de atenção |
| `tabelas-individuais-por-fonte.md` | Tabelas por rede em Dados: regras, colunas por fonte, TX-15, valor oficial na Precipitação, layout no celular |
| `redes-sensiveis-plugfield-macae-wunderground.md` | Levantamento, correção de Macaé, validação e inventário das redes sensíveis |
| `estacoes-em-acompanhamento.md` | Estações paradas ou suspeitas a rever a cada 3 meses (INEA e UHE Ilha dos Pombos) e histórico das revisões |
| `alerta-rio-niteroi-inea-e-saude-das-fontes.md` | Alerta Rio (−99,99, atualização de 10 min), Niterói, INEA, saúde das fontes, investigação do cron, conferências agendadas |
| `informativo-meteorologico.md` | Informativo meteorológico: estado real do código, API, tela, importação da planilha e o que falta |
| `briefing-e-tendencia.md` | Panorama meteorológico, briefing (06 h e 18 h) e tendência: de onde vem cada campo, quem valida, numeração, artes e código |
| `boletim-extraordinario.md` | Boletim extraordinário: de onde vem cada parte, numeração, conferência dos acumulados, envio e pontos de troca para sirenes e alertas |
| `mensagens-de-sirene.md` | Mensagens de sirene: hora exata pelo log do portal, textos prontos, envio e consulta por período |
| `resumo-das-06h30.md` | Resumo das condições observadas, das 06h30: regras, modelo do texto, sugestão das estações e envio só de texto |
| `escala-do-dia.md` | Escala do dia: quem preenche, modelo do texto, envio ao grupo 00, privacidade e a 2ª etapa (escala mensal) |
| `modelo-escala-02-01/` | Telas da escala do dia (nomes inventados) |
| `modelo-resumo-0630-30-12/` | Telas do resumo das condições observadas (aba em branco, envio no celular, histórico e um resumo antigo) (dados fictícios) |
| `historico-telegram/` | Memória dos grupos do Telegram: textos dos alertas enviados por SMS, TV e Cell Broadcast, de 2021 a 30/12/2026, por mês e em CSV; o que conta como envio e os limites (comece pelo `README.md` da pasta). Também o que a equipe produz pelos grupos e o que falta no painel |
| `avisos-outros-orgaos.md` | Alertas → Avisos e alertas de outros órgãos: Cemaden Nacional, INMET e Marinha, previsão geo-hidrológica, como ligar e o que não mudou na ressaca |
| `envio-telegram.md` | Envio das imagens do painel ao Telegram: grupos, o que vai para onde, revisão da direção, botão do informativo, configuração do robô e WhatsApp |
| `modelo-menus-deslizantes-30-12/` | Menus e barras de botões que correm para o lado, no celular e no computador (dados fictícios); regra em `registro-de-acoes.md`, 30/12/2026 |
| `modelo-zoom-risco-30-12/` | Telas do zoom nos mapas de risco, na imagem compartilhada e em Produção → Avisos e alertas (dados fictícios) |
| `contatos-defesas-civis.md` | Contatos das Defesas Civis: cifra, quem lê e edita, conferência trimestral, autonomia no SMS e no Cell Broadcast, publicação |
| `robo-de-avisos.md` | Robô de avisos por e-mail e Telegram: previsão atrasada (com o motivo) e fechamento do plantão (livro de ocorrências e checklist) |
| `floodhub.md` | Google Flood Hub: chave, dados, aba/mapa/detalhe, validação e alerta informativo |
| `meteorologia-producao.md` | Produção da Meteorologia: plantão, checklist, livro de ocorrências, aviso, acumulados; dias anteriores e Histórico; peso das páginas; migrações e testes |
| `livro-ocorrencias-base-conhecimento.md` | Livro de ocorrências: levantamento dos 27 e-mails reais da equipe (04/11/2026) |
| `lista-de-tarefas.md` | Lista de tarefas do painel: o que está feito, o que falta e o que depende de decisão |
| `resumo-24h.md` | Aba Resumo 24h: acontecimentos, Top 10, previsão × observado e cidades com chuva/rajada |
| `mapa-modos-de-visualizacao.md` | Mapa: botão Estações e modos (sirenes, chuva 1 h/24 h, vento); tabelas CEMADEN-RJ e Paracambi |
| `raios.md` | Raios no Mapa: fontes (RINDAT, INPE, NOAA, REDEMET), regras de uso, código e o que falta conferir |
| `balneabilidade-inea.md` | Balneabilidade das praias e qualidade da água de rios, lagoas, baías e reservatórios (SEIRHI/INEA), mapa da Hidrologia; leitura antiga do PDF |
| `detalhe-da-estacao-cotagrama.md` | Detalhe da estação: baldes 1 h/24 h, cotagrama, tooltips, compartilhar gráfico |
| `referencia-visual-rede-salvar.md` | Referência visual da Rede Salvar (CEMADEN) |
| `redemet-api-completa.md`, `redemet-cadastro-rascunho.md`, `email-inmet-rascunho.md` | REDEMET e INMET (API, cadastro, rascunhos) |
