# Lista de tarefas a fazer (atualizada em 04/11/2026)

Itens combinados com o usuário para investigar e detalhar depois.

## A investigar

### 1. Livro de ocorrências alinhado aos e-mails reais
Base: `docs/livro-ocorrencias-base-conhecimento.md` (27 e-mails, 05/10 a 03/11).
* Formulário em duas seções (07–19 h e 19–07 h), assunto `Ocorrências Gerais - dd/mm/aaaa - 07h / 07h.` com a data do turno.
* Linhas geradas a partir das marcas do checklist (previsão, panorama, resumo 06h30, Tmax/Tmin, acumulados) e dos informativos.
* Número de briefing e de tendência no item do checklist (sequencial por ano).
* Registro de envios Idap-SMS, Idap-SMS+TV e Cell Broadcast; lista de municípios autônomos; escala dos técnicos.
* Pendências técnicas (internet, VPN) com histórico até serem resolvidas.
* Decisões em aberto: regra real da tendência (segunda e quinta?), se o L.O. do painel substitui o e-mail, escala, municípios autônomos, vocabulário Idap, turnos de 17/10, 21/10 e 27/10 sem e-mail.

### 2. E-mail automático ao gerar uma recomendação de alarme
* Hoje não há e-mail de município em nenhum modelo.
* Ideia: cadastro de contatos por município (Admin), botão "Gerar e-mail" na recomendação (abre o e-mail com destinatários, assunto "Recomendação nº NN_AAAA – Município – data/hora" e corpo-padrão) e registro de "e-mail gerado por quem e quando".
* O painel não envia sozinho (regra do projeto); envio direto exigiria conta de e-mail com senha de aplicativo.
* Precisa do usuário: lista de e-mails dos municípios e o texto-padrão.

## Pendências de outras entregas
* Arte dos acumulados e arte do aviso: publicadas em 24/12/2026. Suporte de Meteorologia: só local, aguarda o OK.
* Planilhas de Verificação (precipitação e Tmax/Tmin): importar para os meses sem leituras no painel (ver `docs/verificacao.md`); aguarda autorização para baixar os arquivos do Drive.
* Item "Revisar e enviar a previsão" do checklist: 15h30 ou 16h?
* Rajada "muito forte" (76 × 100 km/h) e escala única de chuva.
* Envio ao Telegram (PR 15): criar o robô e o grupo de teste, preencher o `.env` do servidor, conferir se a HostGator alcança `api.telegram.org` e fazer o envio real. Depois, levar o botão para previsão, avisos e acumulados.
* WhatsApp: decidir se entra o botão que copia o texto e abre o WhatsApp para colar no canal (não há conexão oficial para canais).
