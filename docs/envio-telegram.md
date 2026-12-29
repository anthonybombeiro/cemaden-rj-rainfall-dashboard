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

## Avisos de risco

A aba Telegram de Avisos e alertas (teste) é outra coisa: um canal por REDEC (`core/avisos_telegram.py`). Usa o mesmo token, mas preencher o token **não**
liga esses envios: eles só simulam enquanto a área estiver em modo teste.

## WhatsApp

Em 25/12/2026 não há conexão oficial da Meta para um sistema publicar em **canais** do WhatsApp; a de grupos aceita até 8 participantes e exige conta
comercial oficial. Serviços não oficiais têm risco de bloqueio do número.
