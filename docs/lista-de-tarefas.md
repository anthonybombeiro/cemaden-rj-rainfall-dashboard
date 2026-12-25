# Lista de tarefas a fazer (atualizada em 24/12/2026)

Itens combinados com o usuário para investigar e detalhar depois.

## A investigar

### 1. Livro de ocorrências alinhado aos e-mails reais
Base: `docs/livro-ocorrencias-base-conhecimento.md` (27 e-mails, 05/10 a 03/11).
* **Etapa 1 feita no código (24/12/2026, migração 0047; publicação pendente):** duas seções, assunto com a data do turno, linhas dos informativos, avisos, Idap e checklist em ordem de hora, hora corrigível, Obs. e assinatura. Regras em `docs/meteorologia-producao.md`.
* **Número e hora do Instagram do briefing e da tendência (24/12/2026, migrações 0048 e 0049; publicação pendente):** a numeração já existe na equipe; por enquanto o técnico digita o número no item do checklist, com a hora da postagem (opcional), e os dois entram na linha do livro.
* **Aviso antes do envio (24/12/2026; publicação pendente):** lista o que falta (operador, previsão, Tmax/Tmin, resumo, número vazio ou repetido, linha sem hora) sem bloquear. Etapa 2 concluída no código.
* **Envio avulso (25/12/2026; publicação pendente):** botão no livro registra canal, assunto, destino e hora de um envio sem informativo, com a frase "municípios não autônomos".
* Etapa 3 (decidir item por item): pendências técnicas (internet, VPN) com histórico até serem resolvidas; escala dos técnicos.
* Já decididos: tendência na segunda e na quinta (28/10); municípios autônomos na Idap e no Cell Broadcast: Angra dos Reis, Petrópolis e Rio de Janeiro (27/10).
* Em aberto: se o L.O. do painel substitui o e-mail do técnico.

### 2. E-mail automático ao gerar uma recomendação de alarme
* Hoje não há e-mail de município em nenhum modelo.
* Ideia: cadastro de contatos por município (Admin), botão "Gerar e-mail" na recomendação (abre o e-mail com destinatários, assunto "Recomendação nº NN_AAAA – Município – data/hora" e corpo-padrão) e registro de "e-mail gerado por quem e quando".
* O painel não envia sozinho (regra do projeto); envio direto exigiria conta de e-mail com senha de aplicativo.
* Precisa do usuário: lista de e-mails dos municípios e o texto-padrão.

### 3. Briefing e tendência produzidos no painel
Pedido do usuário em 24/12/2026. Hoje os dois são feitos fora do painel, com numeração própria da equipe.
* Tendência: levantamento em `docs/protocolos-meteorologia-levantamento.md` (§4.4 e §5.4). Briefing: falta levantar o modelo.
* Continuar a numeração existente (o usuário informa o último número de cada um); depois disso o painel preenche o número do checklist no lugar do técnico.

## Pendências de outras entregas
* Arte dos acumulados e arte do aviso: publicadas em 24/12/2026. Suporte de Meteorologia: só local, aguarda o OK.
* Símbolos do Corpo de Bombeiros, da Defesa Civil e do Governo em boa resolução, para trocar `public/arte/orgaos.png`.
* Planilhas de Verificação (precipitação e Tmax/Tmin): importar para os meses sem leituras no painel (ver `docs/verificacao.md`); aguarda autorização para baixar os arquivos do Drive.
* Item "Revisar e enviar a previsão" do checklist: 15h30 ou 16h?
* Rajada "muito forte" (76 × 100 km/h) e escala única de chuva.
