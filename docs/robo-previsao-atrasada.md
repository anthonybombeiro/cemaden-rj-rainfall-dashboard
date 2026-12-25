# Robô da previsão atrasada

Avisa quando a previsão do tempo de amanhã não foi concluída no painel até as 16h e explica por quê. Código: `backend/core/pontualidade_previsao.py`.

## Regra
* **Concluída** = as 11 REDECs e o texto geral do estado (a mesma regra da faixa laranja do painel).
* **Prazo:** 16h. **Primeiro aviso:** 16h30. **Segundo aviso:** 18h, se ainda faltar. **Encerramento:** quando a previsão sai, com o tempo de atraso, só se houve aviso.
* Atraso menor que 30 minutos fica só no histórico.

## Motivos
| Motivo | Quando |
|---|---|
| Pediu para lembrar depois | alguém clicou em "Lembrar em 30 min" |
| Começou e não terminou | há REDEC ou texto lançado, mas falta algo |
| Painel aberto após o prazo, sem adiar | alguém da equipe usou o painel depois das 16h |
| Entrou no dia, mas não após o prazo | acessou o painel, mas não quando a faixa aparece |
| Ninguém da equipe entrou no dia | nenhum acesso |

O e-mail lista também o primeiro e o último acesso de cada pessoa da equipe e a marca do item "Revisar e enviar a previsão" do checklist.
O robô vê o painel, não o Telegram: uma previsão enviada só pelo Telegram conta como atrasada.

## Configuração (Django Admin → Configuração do aviso da previsão)
* **Destinatários:** um e-mail por linha. Vazio = só grava o histórico.
* **Equipe:** meteorologistas e técnicos em meteorologia. Vazio = todos os usuários ativos que não são administradores.
* **Ativo:** desliga o robô.

O histórico fica no Admin, em "Pontualidade da previsão".

## Publicação
1. Enviar o backend e aplicar a migração `0047_pontualidade_previsao`; depois publicar o frontend (é ele que registra o adiamento).
2. Preencher destinatários e equipe. Não há cron novo: o robô pega carona em `ingest cemaden_mctic` (5 min) e `ingest inea` (15 min).
