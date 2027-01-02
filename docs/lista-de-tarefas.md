# Lista de tarefas a fazer (atualizada em 30/12/2026)

Itens combinados com o usuário para investigar e detalhar depois.

## A investigar

### 1. Livro de ocorrências alinhado aos e-mails reais
Base: `docs/livro-ocorrencias-base-conhecimento.md` (27 e-mails, 05/10 a 03/11).
* **Etapa 1 feita no código (24/12/2026, migração 0053; publicado em 28/12/2026):** duas seções, assunto com a data do turno, linhas dos informativos, avisos, Idap e checklist em ordem de hora, hora corrigível, Obs. e assinatura. Regras em `docs/meteorologia-producao.md`.
* **Número e hora do Instagram do briefing e da tendência (24/12/2026, migrações 0054 e 0055; publicado em 28/12/2026):** a numeração já existe na equipe; por enquanto o técnico digita o número no item do checklist, com a hora da postagem (opcional), e os dois entram na linha do livro.
* **Aviso antes do envio (24/12/2026; publicado em 28/12/2026):** lista o que falta (técnico, previsão, Tmax/Tmin, resumo, número vazio ou repetido, linha sem hora) sem bloquear. Etapa 2 concluída no código.
* **Envio avulso (25/12/2026; publicado em 28/12/2026):** botão no livro registra canal, assunto, destino e hora de um envio sem informativo, com a frase "municípios não autônomos".
* **Pendências técnicas (25/12/2026, migração 0056; publicado em 28/12/2026):** internet, VPN e equipamentos passam de um turno para o outro até serem marcados como resolvidos, com histórico.
* **Técnico em Meteorologia, antes "Operador" (25/12/2026; publicado em 28/12/2026):** no lugar da escala, o livro abre com o nome do usuário logado, editável; o próximo técnico é escolhido na lista de usuários do tipo Técnico em Meteorologia. Depende de cada técnico ter o próprio login, com nome cadastrado. Etapa 3 concluída no código.
* Já decididos: tendência na segunda e na quinta (28/10); municípios autônomos na Idap e no Cell Broadcast: Angra dos Reis, Petrópolis e Rio de Janeiro (27/10).
* Em aberto: se o L.O. do painel substitui o e-mail do técnico.

### 2. E-mail automático ao gerar uma recomendação de alarme
* Hoje não há e-mail de município em nenhum modelo.
* Ideia: cadastro de contatos por município (Admin), botão "Gerar e-mail" na recomendação (abre o e-mail com destinatários, assunto "Recomendação nº NN_AAAA – Município – data/hora" e corpo-padrão) e registro de "e-mail gerado por quem e quando".
* O painel não envia sozinho (regra do projeto); envio direto exigiria conta de e-mail com senha de aplicativo.
* Precisa do usuário: lista de e-mails dos municípios e o texto-padrão.

### 3. Briefing e tendência produzidos no painel
Pedido do usuário em 24/12/2026. Panorama, briefing e tendência publicados em 29/12/2026 (PR 17). Próximo produto: boletins. Detalhes: `docs/briefing-e-tendencia.md`.
* Falta o usuário confirmar o texto de 2026 e aprovar as artes.
* Feito e publicado em 30/12/2026 (PR 46): o painel gera o número no lugar do técnico, continuando a numeração da equipe.

### 4. O que a equipe ainda faz só pelo Telegram
Levantamento de 30/12/2026 nos grupos 00 e 10. Lista completa: `docs/historico-telegram/o-que-falta-no-painel.md`.
* Maiores faltas: registro dos alertas por SMS e Cell Broadcast com o texto, mensagens de sirene prontas, boletim extraordinário e resumo das 06h30 (no ar desde 31/12/2026: `resumo-das-06h30.md`).
* Boletim extraordinário: no ar desde 31/12/2026 (`docs/boletim-extraordinario.md`). Antigos carregados e grupos do Telegram marcados no mesmo dia. Falta a ligação com os registros próprios de sirenes e alertas.
* Nos demais, o usuário escolhe por qual começar.

### 5. Escala do dia
Pedido do usuário em 31/12/2026 (`docs/escala-do-dia.md`). 1ª etapa (preenchimento diário) pronta no código, ainda não publicada.
* 2ª etapa: lançar a escala do mês e o Operador validar as substituições. Falta ver a escala mensal da equipe.
* Posto e graduação dos militares no cadastro de usuários, para saírem no texto da escala (suspenso pelo usuário em 02/01/2027).

## Pendências de outras entregas
* Arte dos acumulados e arte do aviso: publicadas em 24/12/2026. Suporte de Meteorologia: só local, aguarda o OK.
* Planilhas de Verificação (precipitação e Tmax/Tmin): importar para os meses sem leituras no painel (ver `docs/verificacao.md`); aguarda autorização para baixar os arquivos do Drive.
* Rajada "muito forte" (76 × 100 km/h) e escala única de chuva.
* Envio ao Telegram (PR 15): publicado em 28/12/2026 com o grupo de teste. Primeiro envio real confirmado pelo usuário em 28/12. Envio da imagem no lugar do texto (PR 28): publicado em 28/12, envio real confirmado pelo usuário em 29/12.
* Destinos do Telegram, com revisão da direção e botão em todas as telas de imagem (29/12/2026): publicado em 29/12 (PR 29). Falta o usuário cadastrar os quatro grupos na tela e marcar o que vai para onde. Briefing e tendência já usam essa tela (PR 17, publicado em 29/12/2026).
* Aviso de risco desatualizado e página pública da chuva mais leve (PR 36): publicados em 30/12/2026. Falta abrir o chamado na HostGator sobre as panes de 29/12 e avisar a Defesa Civil das falhas do risco hidrológico por município.
* WhatsApp: decidir se entra o botão que copia o texto e abre o WhatsApp para colar no canal (não há conexão oficial para canais).
