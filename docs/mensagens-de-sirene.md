# Mensagens de sirene e consulta dos acionamentos

Geologia → **Mensagens de sirene**. Decisão de 30/12/2026: hora exata pelo portal, texto pronto para a equipe conferir e enviar, e consulta por período. **No ar desde 02/01/2027 (PRs 50 e 64).** Histórico do portal carregado de 01/01/2025 em diante (o portal tem registros desde pelo menos janeiro de 2015).

## Como usar

1. **Mensagens prontas** mostra o que as sirenes tocaram nas últimas 24 horas, uma linha por tipo de toque e município.
2. Marque uma ou mais linhas do mesmo tipo: o texto aparece ao lado e pode ser corrigido à mão.
3. **Copiar texto** ou **Enviar ao Telegram** (só texto, para os grupos cadastrados em "sirenes", com confirmação). Nada sai sozinho.
4. **Consulta por período** abre nos últimos 7 dias, com filtro de município e tipo, totais e planilha (CSV). Até um ano por consulta.

## Modelos

Seguem as mensagens que a equipe já manda no grupo de operações, sem os asteriscos.

| Toque | Título | Observação |
|---|---|---|
| Aviso de chuva | TOQUE DE AVISO DE CHUVA | |
| Mobilização | SIRENES MOBILIZADAS | "SIRENE MOBILIZADA" quando é uma só |
| Sirene que parou depois de mobilizada | SIRENES DESLIGADAS | o portal só diz "Em Espera."; confirmar antes de enviar |
| Retorno à normalidade | SIRENES - RETORNO À NORMALIDADE | com o nome das sirenes; o título antigo dizia "desmobilizadas" (título novo aprovado em 31/12/2026) |
| Aviso de simulado | TOQUE DE AVISO DE SIMULADO | com o nome das sirenes |
| Teste de manutenção | TESTE DE MANUTENÇÃO | três opções: início, fim, ou início e fim na mesma mensagem |

Com horas iguais, a hora vai no título; com horas diferentes, em cada município. Se as sirenes de um município tocaram com 10 minutos ou mais entre a primeira e a última, sai a faixa: "(17h42 a 18h02)".

## De onde vêm os dados

- **Log das Ações do portal** (`ingestion/connectors/cemaden_rj_sirenes_log.py` → `AcaoSirene`): hora exata de cada comando. É lido junto com a leitura das sirenes, desde a última leitura certa (até 7 dias atrás).
- **Estado visto pelo painel** (`AlertEvent`): completa o que o log não tem. Angra dos Reis aparece no log até maio de 2026; de junho em diante não achamos toque dela no log, só pelo painel. A hora aparece como "(aprox.)".
- A junção está em `core/sirenes.py`. O mesmo comando visto pelas duas fontes conta uma vez. Comandos do mesmo tipo e município com até 30 minutos entre eles formam uma ocorrência; no teste de manutenção, até 4 horas, e o fim é quando a última sirene para.
- O boletim extraordinário usa a mesma base (`no_periodo`).

**Cancelas** (Petrópolis: Ponte Fones, Duas Pontes e UPA Centro): recebem comandos de toque, mas não são estações do painel. O comando é guardado com o nome delas, aparece na consulta como "(cancela)" e fica fora da contagem de sirenes, das mensagens prontas e do boletim.

**Áudio personalizado:** aparece só na consulta. O log não diz o conteúdo nem a quem se destinava.

**Ações que o painel ignora:** "Requisitar Dados dos Sensores" e "Movimentar Cancela".

**Limites:** o log não tem resultado, então a hora é a do comando, e não prova de que a sirene tocou. Se a leitura falhar, a tela avisa, e a leitura das sirenes segue normal.

## Segurança

- O portal **aciona sirenes de verdade**. O código só abre a página da consulta e pesquisa por período. Não chamar nenhum outro endereço do portal.
- O log traz operador e IP: são descartados na leitura e nunca vão para o banco nem para o registro de erros.

## Instalação

1. Migração `0070_acao_sirene`: cria a tabela e põe o código 2 na categoria nova "Retorno à normalidade (toque)". Conferir a ordem com as outras migrações antes de publicar. Não pôr o código 2 em "normal": a leitura deixaria de registrar esse toque.
2. Histórico, se desejado: `POST /api/admin/importar-log-sirenes/` com `{"de": "AAAA-MM-DD", "ate": "AAAA-MM-DD"}`, até 31 dias por vez, só administrador. Repetível.

Testes: `api/test_sirenes_acionamentos.py`.
