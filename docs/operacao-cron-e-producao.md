# Operação em produção — crontab, deploy e salvaguardas

Documento vivo: tudo que existe no servidor (HostGator compartilhado, usuário
cPanel `prese257`) e **como** operá-lo sem shell. Atualizado em 03/10/2026.
Credenciais **não** são registradas aqui (ficam no `.env` do servidor e na
memória local do assistente).

## 1. Arquitetura de execução (resumo)

- Sem shell SSH (só SFTP) e sem Passenger: o Django roda como **CGI** — um
  processo novo por requisição; subir um `.py` por SFTP já vale na próxima
  chamada (não há restart).
- Backend em `~/cemadenrj_backend/`; frontend estático (Next.js export) em
  `~/cemadenrj.preserve.rio.br/`.
- Ingestão periódica: **Cron Jobs do cPanel** chamando
  `POST /api/admin/run/` (header `X-Admin-Secret`) — ações `ingest`
  (`source=<slug>`), `sync_sirenes`, `sync_risk_alerts`, `sync_avisos_mau_tempo`.
- Dependências Python novas: não há "Ensure dependencies" disponível ao
  usuário — vendorizar por SFTP em `~/.local/lib/python3.9/site-packages`
  ou embutir o arquivo no projeto (foi o caso do bundle de CA do INEA).

## 2. Crontab (lido via API2 do cPanel, segredo omitido; reconferido em 03/10/2026 após a alteração do usuário)

| Minuto | Comando (`/api/admin/run/`) | Timeout curl |
|---|---|---|
| **`2-59/5`** | `ingest alerta_rio` (alterado em 06/10/2026; antes `2-59/15`; grava `m05`) | 25 s |
| `4-59/15` | `ingest wunderground` | 25 s |
| `6-59/15` | `ingest plugfield` | 25 s |
| `8-59/15` | `ingest inmet` | 25 s |
| `10-59/15` | `sync_risk_alerts` | 280 s |
| **`3-59/5`** | `ingest cemaden_mctic` (alterado em 03/10/2026; antes `13-59/15`) | 120 s |
| **`0-59/5`** | `ingest niteroi` (alterado em 06/10/2026; antes `14-59/15`; grava `m05`) | 280 s |
| **`*/2`** | **`sync_sirenes`** (alterado pelo usuário no cPanel em 03/10/2026; antes `*/15`, 25 s) | 60 s |
| `1-59/15` | `ingest inea` | 25 s |
| `0,30` | `sync_avisos_mau_tempo` | 25 s |
| `5-59/15` | `ingest macae_ufrj` (criado em 03/10/2026; passou a baixar o histórico por minuto, 4-10 s por rodada) | 120 s |
| `7-59/15` | `ingest redemet` (criado em 03/10/2026) | 120 s |
| `9-59/15` | `ingest ecowitt_paracambi` (criado em 03/10/2026) | 120 s |

### Achados do crontab

1. **`sync_sirenes` estava a cada 15 min** (planejado: 2 min desde 23/09) —
   **corrigido para `*/2` pelo usuário em 03/10/2026** e verificado: sync às
   06:16:03 e 06:18:03 UTC com o painel fechado. O sync dura ~1,5 s. Agora o
   erro de tempo de `triggered_at`/`resolved_at` cai para ~2 min.
2. **Sem cron (até 03/10/2026)**: `macae_ufrj`, `redemet`, `ecowitt_paracambi`
   — **criados em 03/10/2026** (tabela acima); continua sem cron
   `rio_chuva_bairro` (fonte possivelmente descontinuada). Macaé só atualizava no
   botão "Atualizar agora" (explicava o atraso/estações paradas). O REDEMET
   também é atualizado pelo painel aberto (a cada 15 min) como reforço.
3. **`cemaden_mctic`** estava a cada 15 min com fonte de ~10 min (perdia baldes:
   intervalos de 10-70 min entre leituras). **Passou a `3-59/5` em 03/10/2026**
   (aplicado com a autorização do usuário e verificado no `fetchcron`: 13 jobs).
   Cada rodada baixa 1 JSON (~395 estações) e grava só leituras novas; os
   acumulados oficiais 1/24/96 h vão para `AcumuladoOficial` 1×/hora.
4. Todos os comandos usam `> /dev/null 2>&1`: falha de cron é **silenciosa**
   (por isso a salvaguarda de status das sirenes, abaixo).
5. Os minutos estão escalonados (0-14) de propósito para não rodar vários CGI
   ao mesmo tempo no plano compartilhado.

## 3. Como gerenciar o cron sem abrir o cPanel

API2 (a UAPI moderna `/execute/Cron/...` **não existe** neste servidor), base
`https://preserve.rio.br:2083/json-api/cpanel`, header
`Authorization: cpanel prese257:<TOKEN>` (token de API do cPanel guardado na
memória local do assistente, nome do token "cemadenrjpreserveriobr").

- Listar: `cpanel_jsonapi_apiversion=2&cpanel_jsonapi_module=Cron&cpanel_jsonapi_func=fetchcron`
- Adicionar: `func=add_line` com `command`, `minute`, `hour`, `day`, `month`,
  `weekday`.
- Remover: `func=remove_line` com `linekey` (vem do `fetchcron`).
- **Cuidado:** o `add_line` aceita comando com aspas faltando e devolve
  "crontab installed". Monte o `-d` do curl com aspas simples em volta do JSON
  e **sempre** reconfira com `fetchcron` depois.
- **Em 03/10/2026 o classificador de permissões do Claude Code bloqueou
  `add_line`/`remove_line`** (alteração de configuração persistente), mesmo com
  autorização do usuário no chat. **Solução:** o usuário adicionou a regra
  `Bash(curl *preserve.rio.br:2083*)` em
  `.claude/settings.local.json` (arquivo local, fora do git); a partir daí as
  alterações pela API funcionam.
- **Técnica que funcionou:** gravar o comando do cron num arquivo temporário e
  passá-lo com `--data-urlencode "command@C:/caminho/arquivo.txt"` (evita
  problema de aspas; o curl do Windows exige caminho no formato `C:/...`, não
  `/tmp/...`). O `fetchcron` também devolve o segredo dentro do comando de cada
  linha — nunca imprimir sem mascarar.

### Incidente de 03/10/2026 — `sync_sirenes` voltou para `*/20`

A conferência feita logo após a alteração do usuário mostrou `*/2`; cerca de
30 min depois, ao reler o crontab para criar os 3 novos crons, a linha estava
em `*/20` (a leitura anterior às minhas inclusões já mostrava `*/20`, então
não foi efeito das minhas operações; origem da mudança desconhecida — edição
manual ou outra sessão). Corrigido pelo assistente adicionando a linha
`*/2` e removendo a antiga (`linekey` 2639992328), e relido: 13 jobs, uma só
linha `sync_sirenes` em `*/2`. **Lição:** reconferir o crontab periodicamente;
a tela já alerta (faixa âmbar) se o sync passar de 5 min.

### Alteração recomendada e pendente

| Ação | Motivo |
|---|---|
| ~~`sync_sirenes`: `*/15` → `*/2`, `curl -m 60`~~ **FEITO em 03/10/2026** (reaplicado: ver incidente abaixo) | toque de sirene salva vidas; sync de 1,5 s |
| ~~Criar `ingest macae_ufrj` em `5-59/15`~~ **FEITO** | Macaé sem cron |
| ~~Criar `ingest redemet` em `7-59/15`~~ **FEITO** | histórico de METAR |
| ~~Criar `ingest ecowitt_paracambi` em `9-59/15`~~ **FEITO** | sem cron |

**Testes de 03/10/2026 (cada ingestão rodada uma vez em produção):** `macae_ufrj`
1,2 s (26 estações atualizadas, +13 leituras), `redemet` 2,3 s (17 estações,
470 leituras já existentes), `ecowitt_paracambi` 2,5 s (2 estações, +12
leituras) — todas sem erro, então `-m 120` basta. Minutos ímpares escolhidos
para não coincidir com o `sync_sirenes` (minutos pares) nem com os demais
(0, 1, 2, 4, 6, 8, 10, 13, 14). Comando de cada linha (mesmo formato dos
existentes): `curl -s -m 120 -X POST https://cemadenrj.preserve.rio.br/api/admin/run/
-H "X-Admin-Secret: <segredo>" -H "Content-Type: application/json"
-d '{"action":"ingest","source":"<slug>"}' > /dev/null 2>&1`.
| ~~`ingest cemaden_mctic`: `13-59/15` → a cada 5 min~~ **FEITO em 03/10/2026** (`3-59/5`, `-m 120`) | fonte de 10 min |

## 4. Salvaguardas das sirenes (implementadas em 03/10/2026)

O toque de sirene é dado de segurança: se o sync parar, a tela mostraria "0
sirenes tocando" — um falso "tudo normal".

1. **Reforço pelo painel aberto:** `POST /api/refresh/sirenes/` a cada 2 min
   por painel. O servidor **pula** se o último sync tem menos de 90 s
   (`SIRENES_INTERVALO_MIN_S`), evitando rajada de logins no portal da
   GridLab (risco de bloqueio da conta de serviço).
2. **Alerta de dado velho:** `GET /api/sirenes/status/` devolve idade do último
   sync (`max(Station.updated_at)` da fonte). Se `> 300 s` (ou o servidor não
   responde) o topo do painel mostra faixa âmbar: "status das sirenes está
   DESATUALIZADO… confirme pelo portal do CBMERJ".
3. Com o painel **fechado** vale só o cron, agora a cada 2 min (verificado).

Ideias ainda não feitas: sync de sirenes também por GitHub Actions
(redundância fora do HostGator); gravar `ultimo_sync_ok`/`ultimo_erro` num
modelo; alerta ativo (e-mail/Telegram) quando o sync falhar.

## 5. Deploy

- Backend: `put` por SFTP (chave `~/.ssh/hostgator_cemaden`, usuário
  `prese257`) para `cemadenrj_backend/...`.
- Frontend: build com `NEXT_PUBLIC_API_BASE_URL=https://cemadenrj.preserve.rio.br/api npm run build`
  (a variável é obrigatória — um `.env.local` esquecido faria o build apontar
  para localhost) e upload de `frontend/out/` para
  `~/cemadenrj.preserve.rio.br/`.
- **Service worker (PWA):** o navegador guarda o app em cache; para testar
  uma versão nova pode ser preciso desregistrar o SW e limpar `caches`.
  Desde 03/10 o SW não intercepta requisições de outra origem
  (`CACHE_VERSION` = `cemadenrj-v2`).
- Migrations/comandos Django: via `/api/admin/run/` (ações) ou endpoints de
  superusuário `/api/admin/*` (sessão + CSRF).

## 6. Repositório canônico

**`H:\Meu Drive\Claude\cemaden-rj-painel`** é o repositório canônico
(`origin` = `github.com/anthonybombeiro/cemaden-rj-rainfall-dashboard`).
Em 03/10/2026 o usuário confirmou isso e comparamos com a cópia antiga
`C:\Users\antho\projects\cemaden-rj-painel` (`origin` = `.../cemadenrj`): o
HEAD do C: (`3a338d9`) é ancestral do histórico do H:, e os arquivos que
diferem trazem apenas versões **antigas** das mesmas rotinas (nenhum conteúdo
exclusivo do C: faltava no H:). Único acerto: 4 variáveis do `.env` local
(`CEMADEN_RJ_SIRENES_*` e `ECOWITT_PARACAMBI_*`) copiadas do C: para o H:.
Detalhes em `docs/registro-de-acoes.md`.

## Ações administrativas somente leitura (03/10/2026)

Além de `migrate`, `ingest`, etc., `POST /api/admin/run/` (header `X-Admin-Secret`)
aceita três ações **que não gravam nada**, criadas para auditar as fontes:

| Ação | Corpo | Devolve |
|---|---|---|
| `analise_chuva_qc` | `{"source": "cemaden_mctic", "dias": 30}` | distribuição dos baldes de chuva, vizinhança e sequências iguais (calibração da qualificação) |
| `snapshot_precip` | `{"source": "<slug>"}` | nossos acumulados (1/24/96 h, hoje) por estação, para comparar com o oficial da fonte |
| `analise_funcionamento` | `{"source": "<slug>", "dias": 7}` | por estação: primeira/última leitura, idade, instantes, intervalo mediano, maior lacuna e variáveis presentes |
| `cotas_hidro` | `{"nome": "Laje"}` (opcional) | cotas (atenção/alerta/transbordo/extrema, cm), rio monitorado, região hidrográfica e bacia das estações hidrológicas |
| `analise_negativos` | `{"source": "alerta_rio"}` (opcional) | leituras de chuva negativas (valores-sentinela): total, valores, estações e datas |

Observação: o servidor responde 406 a requisições com o `User-Agent` padrão do
Python; use o do `curl` (ou `curl`) ao chamar de scripts.

### Saúde das fontes e incidente do cron de sirenes (06/10/2026)

- `GET /api/fontes/saude/` (login) resume, por fonte, a idade da última coleta contra o limite
  esperado (3 × cadência, mín. 20 min) e as estações que pararam; o painel mostra uma faixa
  laranja quando há problema (`SaudeFontesBanner`).
- Em 06/10 o `sync_sirenes` estava de novo em `*/20` (mesma linha de antes, `linekey`
  2639992328); nada no repositório altera o cron, então a origem é externa (cPanel/edição
  manual). Reaplicado `*/2` e verificado. **Reconferir o crontab periodicamente.**
- Após a mudança, o crontab tem 13 jobs: Alerta Rio `2-59/5`, Niterói `0-59/5`, CEMADEN
  `3-59/5`, sirenes `*/2`, demais em 15 min.

## Atualização 06-07/10/2026

- **Cron das sirenes:** investigação da "trava" e monitor do crontab em
  `alerta-rio-niteroi-inea-e-saude-das-fontes.md` §10.6 (sem shell; sem limite de frequência;
  restauração externa da linha original `*/20`).
- **Conferências agendadas** de Alerta Rio e Niterói: 08/10 10:00 e 10/10 22:00 (§10.5 do mesmo
  documento); script `backend/scripts/conferir_oficial_vs_nosso.py`.
- A ação admin `analise_funcionamento` passou a devolver também o código da estação
  (`cod_estacao`/`codigo`).

**Rotas autenticadas novas de 06-07/10/2026** (login; não são ações administrativas): `GET /api/stations/rede/?source=<slug>`
(tabelas por fonte), `GET /api/fontes/saude/` (saúde das fontes) e `GET /api/stations/{id}/detalhe/` (acumulados 1 h/24 h e cotas
do detalhe da estação). Detalhes em `tabelas-individuais-por-fonte.md`, `alerta-rio-niteroi-inea-e-saude-das-fontes.md` e
`detalhe-da-estacao-cotagrama.md`.

## Atualização 08-16/10/2026 — ações administrativas, rotas e variáveis novas
Ações de `POST /api/admin/run/` (header `X-Admin-Secret`) criadas neste período, **todas somente leitura exceto `sync_floodhub`**:

| Ação | Para quê |
|---|---|
| `teste_dsat` (`tipo`) | testa a descoberta de quadros do satélite DSAT/CPTEC a partir do servidor (tempo e erro por passo) |
| `teste_redemet` (`caminhos`: lista de `/produtos/...`) | GET na API-REDEMET com a chave do servidor (nunca exibida); usada para achar a área `st` do radar de Santa Teresa |
| `sync_floodhub` (`forcar`) | sincroniza o Google Flood Hub (situação, previsões; `forcar` refaz metadados/limiares/casamentos) — **escreve** em `FloodHub*` |
| `floodhub_pares` | postos do Flood Hub casados com estações nossas |
| `floodhub_proximas` (`raio` km) | estações hidrológicas nossas mais próximas de cada posto verificado (revisão de casamentos) |
| `migrate` | aplicou a migração `0017_floodhub` em 16/10 |

Rotas novas (todas exigem login): `/api/resumo/` (aba Resumo 24h), `/api/imagery/dsat/` (satélite DSAT), `/api/imagery/radar/?area=st|pc` (radar REDEMET,
`area` validada), `/api/floodhub/` e `/api/floodhub/validacao/`.

Variáveis de ambiente novas: `FLOODHUB_API_KEY` (Google Flood Hub; local em `backend/.env`, servidor em `~/cemadenrj_backend/.env`, enviada por SFTP com cópia
`.env.bak-AAAAMMDD`). `REDEMET_API_KEY` já existia (só no servidor).

**Atualização do Flood Hub sem cron novo:** a API do cPanel não cria cron (`add_line` bloqueado); `ingest source=inea` (cron de 15 min) chama
`floodhub.sync_se_vencido(30)`, que sincroniza a cada 30 min e nunca derruba o ingest.

**Deploy (resumo do que se usou):** backend por SFTP arquivo a arquivo para `~/cemadenrj_backend/<caminho>` (script `deploy_files.py`, caminhos `backend/...`);
frontend: `next build` em cópia limpa, depois envio por SFTP (script `deploy_sftp_v2.py`); migrações e testes por `/api/admin/run/`. Os scripts de apoio ficam na pasta
temporária da sessão (não estão no repositório): precisam da chave SSH `~/.ssh/hostgator_cemaden`.

Atualização 16/10/2026 (eventos do Flood Hub): `sync_floodhub` também sincroniza os eventos (resumo traz `eventos_brasil` e `eventos_no_rj`); nova rota
`/api/floodhub/eventos/`; migração `0018_floodhub_eventos` aplicada por `migrate`.

Ação admin de leitura nova (16/10/2026): `auditoria_precip` — coerência da tabela geral de Precipitação por fonte (janelas fora de ordem, oficial aplicado, estações sem leitura, diferenças oficial × nosso). Cuidado de deploy: o servidor roda **Python 3.9** (não usar `X | Y` em anotações sem `from __future__ import annotations`).

## Incidente de 18/10/2026 — HTTP 429 no site e pausa das consultas em abas ocultas
**O que houve:** das ~09:00 às 09:25 (BRT) o site `cemadenrj.preserve.rio.br` respondeu **HTTP 429 (Too Many Requests)** do **Apache**, antes do aplicativo, para todas as rotas (página, estáticos e API),
inclusive para o cron do próprio servidor (as ingestões falharam nesse intervalo); os outros domínios da conta funcionaram. Voltou sozinho às 09:25. Não havia regra de limite no `.htaccess`.
**Investigação no cPanel (somente leitura):** o plano (Plano M, servidor br722) **não tem "Uso de recursos" nem Gerenciador de processos**; o **Gator Protect** é o plano Free (só detecta: 0 ameaças nos arquivos,
7.914 requisições suspeitas em 30 dias, bloqueio só no plano Business pago); **Bloqueador de IP** vazio. Não dá para reiniciar o Apache nem derrubar abas pelo cPanel. A causa exata ficou **não confirmada**
(provável limite de requisições por tempo no servidor da HostGator; só o suporte vê). Texto sugerido para o chamado: ver `registro-de-acoes.md`.
**Mitigação aplicada (18/10/2026):** cada aba do painel fazia ~5-8 requisições/min mesmo em segundo plano (inclusive o POST de reforço das sirenes a cada 2 min). Novo `frontend/src/lib/intervaloVisivel.ts`:
as consultas periódicas **pausam com a aba oculta** e, ao voltar, atualizam na hora se já passou o intervalo. Aplicado a: sirene tocando/alertas ativos, status e reforço das sirenes, REDEMET (15 min), sirenes (aba e mapa), chuva do mapa,
hidrologia do mapa, Flood Hub do mapa, Alertas, Riscos, saúde das fontes e camada de satélite/radar. **Exceção de segurança:** a checagem leve de "sirene tocando" continua a cada 3 min em segundo plano
quando o aviso do navegador (push) está ativado. Medido no navegador local: 0 requisições em 130 s com a aba oculta (antes ≥ 10) e 4 imediatamente ao voltar à aba.
**Atenção:** como o reforço das sirenes pausa em aba oculta, o cron de sirenes (hoje em `*/20`, deveria ser `*/2`) passa a ser a principal fonte de atualização quando ninguém está com o painel visível.

## Cron de sirenes voltou a `*/20` pela 3ª vez — sirenes independentes da linha dedicada (18/10/2026)
* **Fato:** o usuário corrigiu a linha de `sync_sirenes` para `*/2` e informou que ela voltou para `*/20` sem ninguém alterar. Estado lido às 09:55 de 18/10: `*/2` (`linekey` novo `2311784480`; a linha
  antiga `*/20` tinha `2639992328`). As outras 12 linhas do crontab estavam corretas. Nenhum código do repositório altera o crontab (só lê); a causa continua **externa e não identificada**
  (hipóteses: restauração pelo provedor ou uma tela de cron do cPanel aberta/salva com a versão antiga).
* **Correção estrutural (18/10/2026):** o sync de sirenes agora **também roda como carona nas ingestões de 5 min de Niterói (`0-59/5`) e CEMADEN Nacional (`3-59/5`)**
  (`backend/api/admin_views.py` + `refresh_views.sincronizar_sirenes_se_vencido`), respeitando o piso de 90 s entre syncs (`SIRENES_INTERVALO_MIN_S`) e sem nunca derrubar a ingestão. Mesmo que a linha
  dedicada volte a `*/20`, as sirenes são atualizadas a cada ~2-3 min enquanto os outros jobs rodarem. Verificado em produção: a ingestão do CEMADEN Nacional devolveu "sirenes (carona): estações: 225 … erros: 0".
  Escolhidos esses dois porque seus crons têm timeout longo (120 s e 280 s); o de Alerta Rio tem `-m 25` e não foi usado.
* Segue valendo conferir o crontab de vez em quando (`fetchcron`, somente leitura) e o aviso vermelho do painel quando o status das sirenes passa de 5 min.

## Leitura do SEIRHI/INEA de carona no cron de Niterói (24/12/2026)
* **O que roda:** `ingestion/seirhi.py`, dentro de `ingest niteroi` (`0-59/5`, limite de 280 s). Lê praias e águas interiores a cada 3 h, ou 30 min depois de uma falha. Sem cron, senha ou migração novos; uma falha não derruba a ingestão de Niterói.
* **Onde grava:** `balneabilidade-inea.json`, `aguas-interiores-inea.json` e `seirhi-estado.json`, na pasta pública do site (`SEIRHI_DIR` em `config/settings.py`).
* **Como conferir:** `https://cemadenrj.preserve.rio.br/seirhi-estado.json` deve ter `erros` vazio e `tentado_em` de menos de 3 h e pouco. O painel avisa quando a última leitura tem mais de 2 dias.
* **Cuidado ao publicar o site:** esses três arquivos são gerados no servidor. Não apagar nem enviar cópias por cima.
* O robô do GitHub que lia o PDF (`balneabilidade-inea.yml`) ficou só manual. Detalhes em `balneabilidade-inea.md`.

## Histórico de raios da RINDAT de carona no cron de Niterói (02/01/2027)
* `ingestion/rindat_historico.py` copia cada leitura nova (a cada 15 min) para `rindat-historico/`, na pasta pública do site, e mantém as 7 últimas. Sem cron, senha ou migração novos; uma falha não derruba a ingestão.
* **Cuidado ao publicar o site:** essa pasta é gerada no servidor. Não apagar nem enviar por cima.
* **Como conferir:** `https://cemadenrj.preserve.rio.br/rindat-historico/historico.json` deve ter a última `hora` (UTC) com menos de 30 min. A resposta do cron traz "RINDAT (carona)".

## Robô de avisos de carona no cron (PR 14, no ar desde 28/12/2026)
* `ingest cemaden_mctic` (`3-59/5`, 120 s) também roda `core.pontualidade_previsao.verificar` e `core.fechamento_plantao.verificar`. Nenhuma linha nova no crontab. Escolhido pelo tempo limite longo: o envio de e-mail pode levar até 25 s, o mesmo limite do cron do INEA.
* Se essa linha do cron parar, os avisos param. Falha de e-mail é tentada de novo na passada seguinte e nunca derruba a ingestão. Regras e configuração em `robo-de-avisos.md`.

## Cache entre requisições (29/12/2026)
Cada requisição é um processo novo (CGI), então o cache padrão do Django, na memória, não é reaproveitado. Para cálculo pesado pedido com frequência, usar `compartilhado()`, de `core/calculo_compartilhado.py`, que guarda em `cache_arquivo/`, dentro da pasta do backend. A pasta é criada sozinha e pode ser apagada.
