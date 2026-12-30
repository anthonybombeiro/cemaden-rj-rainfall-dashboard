# Relógio externo das sirenes

**Situação (30/12/2026):** código pronto, não publicado. Falta o usuário criar a conta no agendador e autorizar a publicação.

## Por que
- A tarefa `sync_sirenes`, de 2 min no cPanel, já foi alterada várias vezes para 20, 21 e 24 min.
- **Causa provável:** a [HostGator informa](https://www.hostgator.com.br/blog/cron-job-guia-completo-para-automatizar-tarefas/) que, na hospedagem compartilhada, o intervalo mínimo é de 15 min. Falta ela confirmar que é quem altera a linha. Isso corrige a conclusão de 06/10/2026 ("sem limite de frequência").
- As coletas de 5 min (Niterói, CEMADEN Nacional, Alerta Rio) também estão abaixo do limite. As sirenes hoje dependem das duas primeiras: se forem alteradas, as sirenes atrasam.

## Como funciona
1. Um agendador fora da HostGator faz `POST /api/sirenes/relogio/` a cada 2 min, com o cabeçalho `X-Relogio-Chave`.
2. O painel busca as sirenes no portal, se a última leitura tiver mais de 90 s; senão, pula.
3. As atualizações atuais (tarefa do cPanel, coletas de 5 min e painel aberto) continuam como reserva.

**Chave:** `SIRENES_RELOGIO_CHAVE`, no `.env` do servidor e no agendador, nunca no repositório ou em mensagem. Só atualiza as sirenes. O `ADMIN_TRIGGER_SECRET`, que altera o banco, não vai para o agendador. Vazia, a rota recusa tudo.

| Resposta | Significado |
|---|---|
| 200, `ok: true` | sirenes em dia (`pulado: true`: já tinham menos de 90 s) |
| 200, `ok: false` | portal das sirenes falhou; o painel mostra a faixa quando passa de 5 min |
| 401 | chave errada ou não configurada |
| 5xx | painel ou hospedagem fora do ar |

O portal fora do ar não responde erro de propósito: o cron-job.org desliga a tarefa depois de mais de 25 falhas seguidas (cerca de 50 min).

## Agendador sugerido: cron-job.org
Gratuito, até uma chamada por minuto, limite de 30 s por chamada, aviso por e-mail em caso de falha ([FAQ](https://cron-job.org/faq/), conferido em 30/12/2026). Não garante pontualidade. Alternativa: Cloudflare Workers (tarefas de 1 em 1 min no plano gratuito, exige código próprio).

1. Criar a conta com um e-mail da instituição.
2. "Create cronjob": endereço `https://cemadenrj.preserve.rio.br/api/sirenes/relogio/`, a cada 2 min.
3. Em "Advanced": método `POST`, cabeçalho `X-Relogio-Chave` com a chave.
4. Em "Notifications": avisar quando a tarefa falhar e quando for desligada.
5. "Test run": deve responder 200 com `"ok": true`.

Os nomes dos campos podem variar um pouco na tela.

## Publicar
1. Gerar a chave e gravar no `.env` do servidor (com cópia antes).
2. Enviar `config/settings.py`, `api/refresh_views.py`, `api/permissoes.py` e, por último, `api/urls.py`. Sem migração e sem mudança no site.
3. Conferir: sem chave, 401; com a chave, 200.
4. O usuário cadastra a tarefa. Acompanhar por um dia.
5. Depois, com autorização, passar a linha `sync_sirenes` do cPanel para 15 min, dentro da regra.

**Desfazer:** desligar a tarefa no agendador ou esvaziar a chave no `.env`.

## Limite
Se a HostGator cair, as sirenes param de atualizar do mesmo jeito. Para isso, só outra hospedagem (VPS) ou um coletor fora dela.
