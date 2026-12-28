# Envio do informativo ao Telegram

O botão **Enviar ao Telegram** (Produção → Meteorologia → Informativo) publica o texto no grupo configurado e registra quem enviou e quando.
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
- **Reenvio:** informativos já enviados têm o botão **Reenviar ao Telegram**, no Histórico e ao abrir o informativo. A mensagem sai com "🔁 REENVIO" na primeira linha e, se
  a validade já passou, com "FORA DA VALIDADE" e a data de emissão. Reenviar não muda a data nem torna o informativo vigente de novo. Entre dois envios do mesmo, espera de 1 minuto.
- Para enviar uma correção: **Reabrir para edição** e enviar de novo (sai uma nova mensagem; a anterior continua no grupo).
- Informativo cancelado não é enviado.
- Limite de 4.096 caracteres por mensagem.
- Cancelar o informativo no painel não apaga a mensagem do grupo.

- Envia quem edita Meteorologia (`tipos-de-acesso.md`).

## Avisos de risco

A aba Telegram de Avisos e alertas (teste) é outra coisa: um canal por REDEC (`core/avisos_telegram.py`). Usa o mesmo token, mas preencher o token **não**
liga esses envios: eles só simulam enquanto a área estiver em modo teste.

## WhatsApp

Em 25/12/2026 não há conexão oficial da Meta para um sistema publicar em **canais** do WhatsApp; a de grupos aceita até 8 participantes e exige conta
comercial oficial. Serviços não oficiais têm risco de bloqueio do número.
