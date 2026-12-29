# Envio do informativo ao Telegram

O botão **Enviar ao Telegram** (Produção → Meteorologia → Informativo) abre a tela **Compartilhar** com a arte do informativo. Nela, o botão **Enviar ao Telegram**
publica no grupo configurado a **imagem mostrada** (3:4 com radar ou 1:1 só texto) e registra quem enviou e quando. O mesmo botão aparece em **Registrar e Publicar**, no
ícone de gerar a arte do Resumo e no Histórico, no computador e no celular.
Ele só aparece quando o servidor tem o robô e o grupo configurados.

## Configuração (uma vez)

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

## Artes do briefing

Em Produção → Meteorologia → Briefing, **Enviar ao Telegram** manda todas as artes ao grupo, para o técnico publicar no Instagram pelo celular. Precisa do número do briefing.

- O álbum do Telegram aceita de 2 a 10 imagens. Com mais de 10 artes, saem dois álbuns de tamanho parecido, na ordem do carrossel, com "Cards 1 a 8 de 15" na legenda.
- Se o segundo álbum falhar, a tela diz o que já chegou e o botão vira **Enviar as que faltam**.
- Sem todas as validações, a tela pergunta antes. O reenvio também pergunta e sai com "🔁 REENVIO". Espera de 1 minuto entre dois envios.
- Vai como foto, que o Telegram comprime. A opção **como arquivo** mantém a qualidade original.
- Enviar ao Telegram **não** marca o briefing como enviado: essa marca é a da publicação.
- Grupo: `TELEGRAM_BRIEFING_CHAT_ID` no `.env`. Em branco, usa o do informativo.
  **Preencher antes de publicar:** pelo fluxo da equipe (usuário, 29/12/2026), o briefing vai primeiro ao grupo de revisão da direção e só depois de aprovado aos grupos de divulgação. O botão atende só a primeira etapa.
- Envia quem edita Meteorologia.

**Sem o Telegram:** com o painel aberto no celular, **Compartilhar do celular** prepara as artes e abre a tela de compartilhamento do aparelho, em grupos de até 10. Falta conferir em Android e iPhone reais se o Instagram recebe várias de uma vez.

## Avisos de risco

A aba Telegram de Avisos e alertas (teste) é outra coisa: um canal por REDEC (`core/avisos_telegram.py`). Usa o mesmo token, mas preencher o token **não**
liga esses envios: eles só simulam enquanto a área estiver em modo teste.

## WhatsApp

Em 25/12/2026 não há conexão oficial da Meta para um sistema publicar em **canais** do WhatsApp; a de grupos aceita até 8 participantes e exige conta
comercial oficial. Serviços não oficiais têm risco de bloqueio do número.
