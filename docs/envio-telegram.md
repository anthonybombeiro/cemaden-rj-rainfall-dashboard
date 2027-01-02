# Envio das imagens do painel ao Telegram

## Grupos, revisão e divulgação (29/12/2026)

Um só robô publica em vários grupos e canais. O que muda é o número do grupo, cadastrado em **Produção → Telegram → Destinos** (só administrador).
Nada sai sozinho: alguém sempre aperta o botão, e pode desmarcar algum grupo na hora.

Regras definidas pelo usuário em 29/12/2026:

| Mensagem | 1ª etapa (revisão) | Divulgação |
|---|---|---|
| Informativo, previsão, radar e satélite, chuva, vento, sirenes, rios e nowcasting hidrológico, Nível de Monitoramento, recomendação de mobilização, mapas de risco, gráficos das estações | não tem | 00 CEMADEN-RJ Operações e canal SALA DE SITUAÇÃO CEMADEN-RJ |
| Resumo das condições observadas (só texto, `resumo-das-06h30.md`) | não tem | 00 CEMADEN-RJ Operações |
| Escala do dia (só texto, `escala-do-dia.md`) | não tem | 00 CEMADEN-RJ Operações |
| Aviso meteorológico e tendência | 10 CEMADEN METEO | os mesmos, depois de aprovado |
| Briefing, maiores acumulados e boletim extraordinário (este, só texto) | 06 CEMADEN-RJ Briefing e Boletins | os mesmos, depois de aprovado |

A tabela da tela é que vale: os grupos não estão no código. Só a exigência de revisão está (`TIPOS`, em `core/difusao.py`).

### Cadastrar um grupo
1. Colocar o robô no grupo. No canal, como administrador com permissão de publicar mensagens.
2. Escrever `/start@nome_do_robo` no grupo (no canal, publicar qualquer mensagem) e, em até 24 horas, tocar em **Encontrar grupos** e em **Cadastrar**.
3. **Conferir acesso** diz se o robô pode publicar, sem mandar mensagem.
4. Marcar nas duas tabelas o que o grupo recebe. "marcar todas" vale para a coluna.

"Pausar" suspende o grupo sem perder as marcações. Se o grupo virar supergrupo, o número é atualizado sozinho no envio seguinte.

### Aprovar e divulgar
- Em **Produção → Telegram → Envios e aprovação**: depois do ok da direção no grupo de revisão, **Aprovado pela direção** e, em seguida, **Divulgar agora**. Sai a mesma imagem que foi revisada.
- Marca a aprovação a direção (administrador ou usuário avançado) ou quem edita Meteorologia. O painel guarda quem marcou e quando. Divulga quem pode enviar aquele tipo.
- Se a imagem foi corrigida, **Descartar** e enviar a nova para revisão.
- A falha em um grupo não impede os outros. O painel mostra onde chegou e **Repetir nos que falharam** manda só a esses.
- A mesma imagem só pode ser reenviada depois de 1 minuto.

### Histórico (no ar desde 30/12/2026, PR 38)

Subaba com todos os envios, por mês e com busca, no mesmo modelo das outras abas da Produção (`docs/meteorologia-producao.md`).

### Detalhes
- Enviam: Meteorologia, para informativo, previsão, aviso, tendência, briefing e acumulados; quem lança o Nível de Monitoramento, para as demais.
- O carrossel da previsão sai como um álbum (até 10 imagens). Texto de até 1.024 caracteres vai na legenda; maior, numa mensagem logo depois. "Mandar o texto junto" pode ser desmarcado.
- O boletim extraordinário vai sem imagem. Texto acima do limite do Telegram sai em partes, e a repetição manda só a parte que faltou.
- O servidor não guarda as imagens, só o identificador delas no Telegram.
- **Sem nenhum grupo marcado para o informativo**, ele continua indo ao grupo do `.env` (`TELEGRAM_INFORMATIVO_CHAT_ID`). Os outros botões só aparecem quando há grupo marcado para aquele tipo.
- Briefing e tendência: ver "Artes do briefing e da tendência", abaixo.
- Código: `core/difusao.py`, `core/telegram.py`, `api/telegram_views.py`, migração `0064_destinos_telegram`; na tela, `EnvioTelegram.tsx`, `producao/Telegram.tsx` e `lib/telegram.ts`. Testes: `api/test_telegram_destinos.py`.

## Botão do informativo

O botão **Enviar ao Telegram** (Produção → Meteorologia → Informativo) abre a tela **Compartilhar** com a arte do informativo. Nela, o botão **Enviar ao Telegram**
publica no grupo configurado a **imagem mostrada** (3:4 com radar ou 1:1 só texto) e registra quem enviou e quando. O mesmo botão aparece em **Registrar e Publicar**, no
ícone de gerar a arte do Resumo e no Histórico, no computador e no celular.
Ele só aparece quando o servidor tem o robô e o grupo configurados.

## Configuração do robô (uma vez)

1. No Telegram, abrir o @BotFather, enviar `/newbot` e escolher o nome. Ele devolve o **token**.
2. Criar um **grupo de teste**, colocar o robô nele e escrever no grupo `/start@nome_do_robo`.
3. No próprio navegador, abrir `https://api.telegram.org/bot123456789:AAExemplo/getUpdates`, trocando `123456789:AAExemplo` pelo token (colado na palavra `bot`, sem espaço e
   sem `<` `>`), e copiar o número de `"chat":{"id":…}`. O de grupo é negativo.
   Erro 404: token incompleto ou endereço montado errado. `"result":[]`: o robô ainda não recebeu mensagem; escrever de novo no grupo e atualizar a página.
4. No `.env` do servidor, preencher:
   ```
   AVISOS_TELEGRAM_BOT_TOKEN=<token>
   TELEGRAM_INFORMATIVO_CHAT_ID=<número do grupo>
   ```
5. Testar. Depois, colocar o robô no grupo oficial, repetir o passo 3 e trocar só o número.

O token controla o robô: não mandar por mensagem nem colocar no repositório. Se vazar, gerar outro no @BotFather com `/revoke`.
Se o grupo virar supergrupo, o número muda e precisa ser atualizado.

## Regras

- Se o Telegram recusar ou não responder, o informativo **não** é marcado como enviado e a tela mostra o motivo.
- **Reenvio:** informativos já enviados têm o botão **Reenviar ao Telegram**, no Histórico e ao abrir o informativo. Também sai a imagem, com "🔁 REENVIO" na legenda e, se
  a validade já passou, com "FORA DA VALIDADE" e a data de emissão. Reenviar não muda a data nem torna o informativo vigente de novo. Entre dois envios do mesmo, espera de 1 minuto.
- Para enviar uma correção: **Reabrir para edição** e enviar de novo (sai uma nova mensagem; a anterior continua no grupo).
- O primeiro envio sai só com a imagem, sem legenda.
- Ao enviar um rascunho, ele é salvo antes; só vira "enviado" quando o Telegram confirma.
- Informativo vencido abre em "1:1 só texto", porque o radar da arte é sempre o de agora, não o da emissão. Dá para trocar.
- Informativo cancelado não é enviado.
- Imagem de até 10 MB. Sem imagem na chamada (página antiga ainda aberta), o servidor envia o texto, de até 4.096 caracteres.
- Cancelar o informativo no painel não apaga a mensagem do grupo.

- Envia quem edita Meteorologia (`tipos-de-acesso.md`).

## Artes do briefing e da tendência

Em Produção → Meteorologia → Briefing ou Tendência, os botões ficam acima das artes:

- **Baixar**, **Copiar imagem** e **Copiar texto**, como no compartilhamento do radar. No briefing, que tem várias artes, cada uma tem o seu **Copiar** e **Baixar**: a área de transferência só aceita uma imagem por vez.
- **Enviar para revisão** (ou **Enviar ao Telegram**, se a tabela não pedir revisão): manda as artes e o texto ao grupo marcado em Destinos, pelo mesmo caminho dos outros produtos. O briefing é revisado no grupo 06 e a tendência no 10. Depois do ok da direção, **Aprovado pela direção** e **Divulgar agora**. Precisa do número, que é salvo antes do envio. O que ainda falta validar ou preencher aparece no quadro.
- **Mandar como arquivo**: mantém a qualidade original. Como foto, o Telegram comprime. A divulgação segue a mesma escolha.
- **Compartilhar do celular**: só aparece no celular e dispensa o Telegram. Prepara as artes e abre a tela de compartilhamento do aparelho, em grupos de até 10. Falta conferir em Android e iPhone reais se o Instagram recebe várias de uma vez.

O álbum do Telegram aceita até 10 imagens. Um briefing com mais artes (até 20) sai em dois álbuns de tamanho parecido. Se só o segundo falhar em um grupo, **Repetir nos que falharam** manda apenas o que faltou ali.
Se nenhum grupo receber tudo, o envio não é registrado e a mensagem diz quais imagens já chegaram; enviar de novo manda todas.

Enviar ao Telegram **não** marca o produto como enviado: essa marca é a da publicação. Envia quem edita Meteorologia. Sem grupo marcado em Destinos, o botão não aparece.

## Avisos de risco

A aba Telegram de Avisos e alertas (teste) é outra coisa: um canal por REDEC (`core/avisos_telegram.py`). Usa o mesmo token, mas preencher o token **não**
liga esses envios: eles só simulam enquanto a área estiver em modo teste.

## WhatsApp

Em 25/12/2026 não há conexão oficial da Meta para um sistema publicar em **canais** do WhatsApp; a de grupos aceita até 8 participantes e exige conta
comercial oficial. Serviços não oficiais têm risco de bloqueio do número.
