# Robô de avisos

Dois avisos, por e-mail e no grupo do Telegram: **previsão atrasada** e **fechamento do plantão** (livro de ocorrências e checklist).

**E-mail × Telegram:** o e-mail leva tudo, inclusive nomes e acessos de cada pessoa. O grupo recebe um resumo **sem nomes**: o que falta e o motivo. Se só um dos dois sair, o aviso conta como dado e não é repetido; quando o Telegram falha, o e-mail diz o motivo; se nenhum sair, o robô tenta de novo em 5 minutos.

# 1. Previsão atrasada

Avisa quando a previsão do tempo de amanhã não foi concluída no painel até as 16h e explica por quê. Código: `backend/core/pontualidade_previsao.py`.

## Regra
* **Concluída** = as 11 REDECs e o texto geral do estado (a mesma regra da faixa laranja do painel).
* **Prazo:** 16h. **Primeiro aviso:** 16h30. **Segundo aviso:** 18h, se ainda faltar. **Encerramento:** quando a previsão sai, com o tempo de atraso.
* **No prazo:** uma confirmação curta, por volta das 16h05. Atraso menor que 30 minutos: só a mensagem de conclusão.
* Todo dia chega ao menos uma mensagem. Se não chegar nenhuma até as 18h10, o robô parou.

## Motivos
| Motivo | Quando |
|---|---|
| Pediu para lembrar depois | alguém clicou em "Lembrar em 30 min" |
| Começou e não terminou | há REDEC ou texto lançado, mas falta algo |
| Painel aberto após o prazo, sem adiar | alguém da equipe usou o painel depois das 16h |
| Entrou no dia, mas não após o prazo | acessou o painel, mas não quando a faixa aparece |
| Ninguém da equipe entrou no dia | nenhum acesso |

O motivo é o do momento do aviso: começar a preencher depois dele não muda por que a previsão atrasou. Só um adiamento posterior, ou o segundo aviso, atualiza o motivo.

O e-mail lista também o primeiro e o último acesso de cada pessoa da equipe e a marca do item "Revisar e enviar a previsão" do checklist.
O robô vê o painel, não o Telegram: uma previsão enviada só pelo Telegram conta como atrasada.

# 2. Fechamento do plantão

Código: `backend/core/fechamento_plantao.py`. Às **07h30**, confere o turno que terminou às 07h e manda **um** e-mail se:
* o livro de ocorrências não foi enviado pelo painel (diz se foi salvo e por quem, ou se ninguém começou);
* algum item do checklist ficou sem marca (itens condicionais não contam);
* algum item foi marcado mais de 30 minutos depois do horário.

Se estiver tudo certo, manda uma confirmação curta ("tudo certo"). Se não chegar nada até as 7h45, o robô parou. Quando um livro atrasado é enviado (até 3 dias depois), chega uma mensagem de encerramento.
O histórico fica no Admin, em "Fechamentos do plantão". Livro enviado por fora do painel e item feito mas não marcado aparecem como pendentes.

# 3. Configuração e publicação

## Configuração (Django Admin → Configuração dos avisos do robô)
* **Destinatários:** um e-mail por linha. Vazio = não manda e-mail.
* **Grupo do Telegram:** `TELEGRAM_ROBO_CHAT_ID` no `.env` do servidor, com o mesmo robô do informativo (`envio-telegram.md`). Vazio = não manda ao Telegram. É separado do grupo do informativo, mesmo que o número seja igual.
* **Equipe:** não se configura aqui. São as contas ativas do tipo Meteorologista e Técnico em Meteorologia (Produção → Usuários). Só o adiamento de quem edita a Meteorologia é registrado.
* **Ativo** desliga tudo; **Avisar previsão** e **Avisar plantão** desligam um só.

O histórico fica no Admin, em "Pontualidade da previsão".

## Publicação
1. Enviar o backend e aplicar a migração `0060_robo_avisos`; depois publicar o frontend (é ele que registra o adiamento).
2. Preencher os destinatários. Não há cron novo: o robô pega carona em `ingest cemaden_mctic` (5 min, tempo limite de 120 s).
