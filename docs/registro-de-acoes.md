# Registro de ações do projeto (diário de bordo)

**Regra (definida pelo usuário em 03/10/2026):** toda ação feita no projeto
— código, servidor, cron, configuração, investigação, correção, decisão —
deve ser registrada aqui, em ordem cronológica, para servir de base à
documentação de publicação da ferramenta. Cada entrada: **o quê**, **por quê**,
**onde** (arquivos/servidor), **como foi verificado** e **pendências**.
Documentos de apoio: `fontes-de-dados.md` (cada fonte e achados),
`operacao-cron-e-producao.md` (servidor, cron, deploy, salvaguardas),
`redemet-api-completa.md` (API REDEMET).

Os dados de entradas anteriores a 03/10/2026 foram reconstruídos do histórico
git e de resumos de sessões anteriores; as de 03/10 foram registradas na hora.

---

## Até 02/10/2026 (reconstruído)

| Data | Ação | Detalhe / verificação |
|---|---|---|
| 23/09 | Sirenes CEMADEN-RJ integradas (225 estações, toque em tempo real) | commit `1f71c9f`; cron `sync_sirenes` criado a cada 2 min; conector público antigo `cemaden_rj` retirado |
| 25/09 | Sirenes: tipos de acionamento editáveis (`SireneAcaoTipo`), coluna Chuva 1h; Niterói passa a gravar `m15` (era `m05`, subestimava ~3×) | migração 0012 regravou o histórico de Niterói |
| 29/09 | Gatilhos pluviométricos GI-GIV (13 municípios), `tipo_sirene`, `risco_sirene`, REF | migrações 0013/0014 |
| 01/10 | Correção da chuva inflada das sirenes (`tempo1` é janela deslizante): intervalo mínimo 14 min + comando `fix_sirenes_chuva_sobreposta` | 779 leituras sobrepostas removidas; commit `a1b26cd` |
| 01-02/10 | Produção em Python 3.9: `from __future__ import annotations` em `core/municipios.py`; `soupsieve==2.5` pinado | import quebrava em 3.9 |
| 01-02/10 | `.htaccess`: cache de 24 h valia para toda resposta `application/json`; restringido a arquivos `.json/.geojson` | respostas da API eram servidas velhas |
| 01-02/10 | Aba "Avisos de mau tempo" (Marinha) e conector REDEMET (METAR 17 estações + satélite/radar) em produção (PR #10) | |

## 02/10/2026

| Ação | Onde | Verificação |
|---|---|---|
| Animação de satélite/radar no mapa (play/pause, barra, data/hora, atualizar, dropdowns) | `MapView.tsx`, `redemet_imagery_views.py` | testado no navegador em produção |
| Bug: o proxy não repassava `anima` à REDEMET (sempre 1 quadro) | `redemet_imagery_views.py` | satélite passou a 15 quadros |
| Radar REDEMET: resposta com `anima>1` vem 1 grupo por quadro; proxy achata; só 8 quadros reais (conferido no site oficial) → frontend pede `anima=8` e remove repetidos | `redemet_imagery_views.py`, `MapView.tsx` | radar com 8-13 quadros únicos |
| Botão "Satélite/Radar" renomeado "Opções"; "Camada das estações" separada com checkbox que de fato oculta os marcadores; filtros do mapa iniciam fechados; recarga automática 10 min; quadros a cada 1,2 s; sem remontar o `ImageOverlay` por quadro | `MapView.tsx`, `Dashboard.tsx` | |
| Correção do crash ao trocar satélite→radar (estado antigo sobrescrevia a troca) | `MapView.tsx` | sem erros de console |
| Radar de Niterói (API pública, direto do navegador; backend não alcança a porta 3337) | `MapView.tsx` (`buscarRadarNiteroi`) | 15 quadros reais |
| Service worker interceptava requisições de outra origem e devolvia o HTML do painel; corrigido (`cemadenrj-v2`) | `frontend/public/sw.js` | causa do "nenhuma imagem" |
| Radares INEA (mosaico, Guaratiba, Macaé, Mendanha, Sumaré) via proxy `/api/imagery/radar-inea/`; o servidor do INEA não envia o certificado intermediário → bundle de CA próprio | `inea_radar_views.py`, `api/certs/inea-ca-bundle.pem` | 15 quadros; Mendanha sem imagem (radar parado) |
| Tentativa de vendorizar `certifi` por SFTP (`~/.local/lib/python3.9/site-packages`) — **não resolveu** (causa era o intermediário ausente); permanece lá, inofensivo | servidor | |
| Estações REDEMET: busca em lote, janela de 3 h, horário real do METAR, `POST /api/refresh/redemet/` a cada 15 min pelo painel | `redemet.py`, `refresh_views.py`, `Dashboard.tsx` | +400 leituras; SBJR com histórico 14h-17h |
| Alerta Rio (Sumaré/Mendanha) direto: inviável (Cloudflare JS + sem CORS) | — | documentado |
| Memória do assistente: nunca pedir ações no cPanel ao usuário | memória local | |

## 03/10/2026

| Ação | Onde | Verificação / resultado |
|---|---|---|
| Auditoria de acumulados de chuva por fonte (cálculo na consulta, nada gravado); comparação medida: CEMADEN `cemaden_mctic` ~40% do oficial, Alerta Rio dentro de ~1-6% (1-24 h) | `fontes-de-dados.md` | Casimiro de Abreu 24 h 33,2 × 80 mm |
| Catálogo comparativo de fontes (tabelas por frequência; consumo × gravação; veracidade; camadas para dashboard/climatologia) | `fontes-de-dados.md` | |
| Documentação completa da fonte CEMADEN-RJ sirenes/pluviômetros (acesso, campos, `tempo1` deslizante, toques, gatilhos, validação de 12 estações) | `fontes-de-dados.md` | 24 h bate com o oficial em 9/12; 96 h/1 mês com déficit (histórico desde 23/09) |
| Commits/push dos `.md` e do código | GitHub `cemaden-rj-rainfall-dashboard` | `581b4ab`, `7449f0c`, `539ce3d` |
| **Crontab lido** (API2 do cPanel, `fetchcron`): `sync_sirenes` em `*/15` (planejado 2 min); sem cron para Macaé, REDEMET, Ecowitt; `cemaden_mctic` a cada 15 min | `operacao-cron-e-producao.md` | leitura confirmada |
| Medido o tempo do sync de sirenes (3×) | produção | 1,4-1,7 s por execução |
| **Alteração do cron de sirenes (`*/15` → `*/2`) tentada e BLOQUEADA** pelo classificador de permissões do Claude Code (alteração de configuração persistente) — nenhuma linha do cron foi alterada | — | pendente: o usuário libera a permissão ou altera; ver `operacao-cron-e-producao.md` §3 |
| Salvaguarda das sirenes: `POST /api/refresh/sirenes/` (reforço pelo painel a cada 2 min, piso de 90 s no servidor) e `GET /api/sirenes/status/` + faixa âmbar na tela quando o último sync tem > 5 min | `refresh_views.py`, `urls.py`, `api.ts`, `Dashboard.tsx` | testado em produção: status "obsoleto" detectado (387 s), 1ª chamada sincronizou, 2ª foi pulada |
| Comparação C:\ × H:\ (repositório canônico = H:\ confirmado pelo usuário) | — | H: contém todo o histórico do C: (HEAD `3a338d9` é ancestral); arquivos diferentes eram versões antigas; nenhum conteúdo exclusivo do C: faltava |
| Copiadas do `.env` do C: para o do H: (gitignored) 4 variáveis ausentes: `CEMADEN_RJ_SIRENES_USERNAME/PASSWORD`, `ECOWITT_PARACAMBI_API_KEY/APPLICATION_KEY` | `backend/.env` (local) | só nomes conferidos; valores não exibidos |
| Autorização do usuário: o token do cPanel (memória local) pode ser usado para gerenciar cron | memória local | uso de leitura funcionou; escrita bloqueada (acima) |

| O **usuário alterou o cron de sirenes para `*/2` (`-m 60`) direto no cPanel**; o assistente **conferiu** via `fetchcron` (cron correto, demais crons intactos, aspas do `-d` íntegras) e **verificou a execução** com o painel fechado: syncs às 06:16:03 e 06:18:03 UTC (cadência de 2 min) | cPanel; `operacao-cron-e-producao.md` | confirmado |

| Testadas em produção, uma vez cada, as ingestões de Macaé, REDEMET e Ecowitt (admin/run) para dimensionar os crons que faltam | produção | Macaé 1,2 s; REDEMET 2,3 s; Ecowitt 2,5 s; todas sem erro. Crons propostos (`5-59/15`, `7-59/15`, `9-59/15`, `-m 120`) em `operacao-cron-e-producao.md` — **criação pendente** (nova alteração de cron via API não foi tentada após o bloqueio anterior) |

| Usuário liberou a regra de permissão `Bash(curl *preserve.rio.br:2083*)`; **assistente criou os 3 crons** via API2 (`add_line`): Macaé `5-59/15`, REDEMET `7-59/15`, Ecowitt `9-59/15` (`-m 120`) | cPanel; `operacao-cron-e-producao.md` | crontab relido: 13 jobs, formato e aspas corretos |
| **Incidente:** ao reler o crontab, `sync_sirenes` estava em `*/20` (origem da mudança desconhecida; já estava assim antes das minhas inclusões). Assistente adicionou `*/2` (`-m 60`) e removeu a linha antiga | cPanel | crontab final: 13 jobs, uma única linha `sync_sirenes` em `*/2` |

| Verificação da execução dos novos crons após os horários 06:50 (Macaé), 06:52 (REDEMET) e 06:54 (Ecowitt) UTC | produção | **Ecowitt**: última leitura passou de 03:31 para 03:53 BRT (cron rodou). **REDEMET**: de 03:34 para 03:48 BRT (METAR novo coletado). **Macaé**: sem leitura nova porque o portal não tinha dado mais recente que 02:58 BRT (ingestão manual posterior: +0 leituras, 71 duplicadas) — o cron foi criado e validado no crontab, mas a execução não é comprovável por dados novos |

| **CEMADEN Nacional — pacote de fidelidade (03/10/2026):** (1) cron `ingest cemaden_mctic` `13-59/15` → `3-59/5` (`-m 120`) via API2, autorizado pelo usuário; (2) conector ampliado: inclui hidrológicas (H, 10) e geotécnicas (G, 26) só com chuva, guarda código oficial da estação (API pública `mapservices`) e os acumulados oficiais 1/3/6/12/24/48/72/96 h; (3) novos modelos `AcumuladoOficial` (histórico oficial 1/24/96 h, 1×/hora) e `LeituraQualidade` + migração 0016 aplicada em produção; (4) `core/qualidade.py` (válido/suspeito/inválido; só exceção gravada) e gancho `pos_ingestao` em `BaseConnector`; (5) endpoint `GET /api/stations/cemaden/`; (6) bug `name 'time' is not defined` na 1ª ingestão, corrigido e reimplantado | `models.py`, `migrations/0016…`, `qualidade.py`, `base.py`, `cemaden_rj_pluviometros.py`, `views.py`; crontab | ingestão sem erros; 392 estações; 246 códigos já preenchidos (restante nas próximas rodadas); 14 leituras "no futuro" = estações com relógio vermelho na Salvar; crontab relido (13 jobs) |
| **Aba Dados → "CEMADEN Nacional"** (tabela espelhando a Rede Salvar: sem Rede/UF; ordenada por 1 h; cores de chuva do painel; atraso com 🕒 nas faixas da Salvar; REDEC, atualização e código por último; estação clicável; exportar CSV) | `CemadenNacionalTable.tsx`, `Dashboard.tsx`, `api.ts` | build OK, deploy SFTP (80 arquivos), verificado no navegador em produção (392 estações, códigos e relógio exibidos) |
| Documentação da fonte CEMADEN Nacional reescrita (acesso, campos, H/G, ANA, qualificação, causa da divergência, cron) e demais `.md` corrigidos | `fontes-de-dados.md`, `dados-por-fonte-e-estacao.md`, `operacao-cron-e-producao.md`, `referencia-visual-rede-salvar.md` | — |

| **Análise para calibrar os limites da qualificação** (ação nova, somente leitura, `analise_chuva_qc` em `/api/admin/run/`): 30 dias do `cemaden_mctic` = 58.586 baldes de 10 min, 274 estações. Chuva > 0: mediana 0,2 mm, p99 2,2 mm, p99,9 8,2 mm. Acima de 10 mm: 8 leituras; 15 mm: 2; 20 mm: 2 (26,4 e 51,4); 50 mm: 1. Das 18 leituras ≥ 8 mm, só 1 teve apoio de estação vizinha (mesmo município e horário), 8 não tinham vizinha no horário e 9 estavam isoladas (ex.: Teresópolis, estação 987: 13,1 / 12,4 / 10,1 mm em horários próximos com vizinhas em 0). Sequências de ≥ 6 leituras iguais: 190, todas de 0,2 mm (resolução do pluviômetro, não indica sensor travado). **Conclusão:** limite de 20 mm marca só 2 de 58 mil; proposta (10 mm + regra de vizinhança) **adiada para o verão por decisão do usuário**, documentada em `fontes-de-dados.md` | `admin_views.py` | executado em produção; nada foi gravado |

| **Redes sensíveis (Plugfield, Macaé, Wunderground) — levantamento e correção (03/10/2026).** (1) Sondagem direta das três fontes (endpoints, campos, histórico, unidades); (2) comparação oficial × nosso por estação em produção: **Macaé gravava ~3% do oficial** (Bicuda Grande 24 h: 3,4 × 90,8 mm), Plugfield 17/17 corretos, Wunderground 95/96 corretos (IMARIC14: contador regrediu); (3) **conector de Macaé corrigido**: histórico por minuto (`POST /Leituras/getEstatisticasLeiturasJson`), acumulados oficiais 1/24/96 h (`AcumuladoOficial`), código da estação; idempotente e sem apagar nada; (4) **qualificação** (`registrar_qualidade_chuva`, dica `qc_hint`) para Plugfield e Wunderground: total do dia regrediu → suspeito, `qcStatus` 0 → suspeito, 1ª leitura do dia não avaliada; Wunderground passa a guardar `observacao_oficial` (`precipTotal`, `precipRate`, `qcStatus`); (5) endpoint genérico `GET /api/stations/rede/?source=` e `RedeTable.tsx`: abas **Plugfield**, **Macaé** e **Wunderground** em Dados (mesmo padrão da tabela CEMADEN Nacional); (6) novas ações admin **somente leitura** `snapshot_precip` e `analise_funcionamento` (e `analise_chuva_qc`) | `macae_ufrj.py`, `plugfield.py`, `wunderground.py`, `base.py` (`bucket_from_running_daily_detalhe`), `qualidade.py`, `views.py`, `admin_views.py`, `RedeTable.tsx`, `Dashboard.tsx`, `api.ts` | **Testes locais** em SQLite temporário com credenciais reais (1ª e 2ª rodadas sem duplicar; Macaé igual ao oficial) e das 3 abas no navegador local; **produção:** Macaé reingerido (backfill 96 h, 0 erros) e comparação final igual ao oficial; Plugfield e Wunderground reingeridos sem erros; frontend publicado (80 arquivos) |
| Documento novo `redes-sensiveis-plugfield-macae-wunderground.md` (funcionamento, API, validação, qualificação, tabelas, inventário por estação, pendências) e demais `.md` atualizados (`fontes-de-dados.md`, `dados-por-fonte-e-estacao.md`, `operacao-cron-e-producao.md`) | `docs/` | — |

## 04/10/2026

| Ação | Onde | Verificação |
|---|---|---|
| **Nascer e pôr do sol automáticos na previsão do tempo.** Tabela de referência do CEMADEN-RJ (`DADOS DE REFERENCIA/Meteorologia/tabela_nascer_por_sol_redecs_2026_2035.json`, 40.172 linhas = 11 REDECs x 3.652 dias, 01/01/2026 a 31/12/2035, horários locais do município-sede) convertida em arquivo compacto no repositório (`backend/core/data/sol_redecs_2026_2035.json`, 563 KB; ver `core/sol.py`). (1) `GET /api/previsoes/sol/?data=` devolve nascer/pôr das 11 REDECs; (2) ao **criar** previsão sem nascer/pôr, o backend preenche da tabela; (3) o formulário de cadastro preenche os campos vazios ao escolher data/região, mostra "Automático (tabela de referência) — pode editar" e o botão "Restaurar automático (HH:MM)" quando o operador altera. **Editável:** o valor gravado é do operador; edições posteriores não são refeitas. Fora de 2026-2035 não há preenchimento. A tabela de origem fica fora do repositório (Drive); para regenerar o arquivo compacto basta repetir a conversão (por região: data inicial + lista "HH:MM HH:MM"). | `core/sol.py`, `core/data/sol_redecs_2026_2035.json`, `api/views.py` (`sol`), `api/serializers.py`, `PrevisaoForm.tsx`, `api.ts` | Testado localmente: endpoint (11 regiões; fora da tabela `{}`; data inválida 400), criação sem horários preenchida, horário digitado preservado, edição posterior preservada; formulário no navegador local (05:31/17:52 em 04/10, edição → dica some e aparece o botão de restaurar). Publicado (backend por SFTP e frontend, 80 arquivos); em produção a rota responde 403 sem login (existe) |

## 06/10/2026

| Ação | Onde | Verificação |
|---|---|---|
| **Item 1 — cron de sirenes:** estava de novo em `*/20` (`linekey` 2639992328); nada no repositório mexe no cron. Reaplicado `*/2` (add + remove da linha antiga) | cPanel | crontab relido (13 jobs, aspas íntegras); leitura de sirenes às 22:45 UTC |
| **Item 2 — dados em produção:** CEMADEN 392/392 códigos; Macaé continua igual ao oficial (mais estações offline hoje); sirenes ativas | produção | ações `analise_funcionamento`/`snapshot_precip` |
| **Achado grave — Alerta Rio com sentinela −99,99:** 235 leituras negativas (21/09-06/10) distorciam acumulados (Grota Funda 96 h = −445,6 mm). Correção: `BaseConnector.run` não grava chuva negativa; consultas de chuva ignoram valores < 0 (`views.py`); nada foi apagado | `base.py`, `views.py`, nova ação `analise_negativos` | 0 janelas negativas após a correção; erro médio 24 h −0,6 mm |
| Alerta Rio: 2 estações sem chuva desde sempre (`Barra/Barrinha`, `Barra/Riocentro`) — apelidos de nome | `alerta_rio.py` | passaram a gravar |
| **Item 5 — acumulados oficiais** de Alerta Rio, Niterói e INEA em `raw_metadata` + `AcumuladoOficial` (1/24/96 h, 1×/hora); helper `gravar_acumulados_oficiais` | `base.py`, `alerta_rio.py`, `niteroi.py`, `inea.py` | teste local (2 rodadas) e produção sem erros |
| Alerta Rio e Niterói passam a gravar **`m05`** (grade de 5 min) com **cron de 5 min** (`2-59/5` e `0-59/5`, autorizado nesta rodada, código e cron aplicados juntos) | conectores + cPanel | 13 jobs; reconferir 96 h em 24-48 h |
| **Item 3 — saúde das fontes:** `GET /api/fontes/saude/` e `SaudeFontesBanner.tsx` | `saude_views.py`, `urls.py`, `Dashboard.tsx`, `api.ts` | faixa testada localmente (fonte atrasada + estações paradas); rota em produção responde 403 sem login |
| **Item 4 — lacunas:** Wunderground recupera baldes de `observations/all/1day` (lacuna > 45 min); Plugfield `/data/hourly` não usado (4,4 × 3,3 mm) | `wunderground.py` | teste local com lacuna simulada: soma = oficial, idempotente |
| **Tabelas individuais Alerta Rio e Niterói** na aba Dados (oficiais + colunas "Calc", REDEC, atualização e código por último) | `RedeTable.tsx`, `views.py` (`rede`), `Dashboard.tsx` | 33 e 30 linhas no navegador local; frontend publicado |
| Documento novo `alerta-rio-niteroi-inea-e-saude-das-fontes.md` e demais `.md` atualizados | `docs/` | — |

| Crontab reconferido (13 jobs; sirenes `*/2`, Alerta Rio `2-59/5`, Niterói `0-59/5`). **CEMADEN:** do feed, só ~200 de 389 estações atualizaram na última hora, 158 estão há > 6 h e 142 de 392 há > 48 h sem reportar. Faixa de saúde ajustada: só coleta atrasada e paradas das redes sensíveis disparam; CEMADEN fica nos detalhes | `saude_views.py`, `SaudeFontesBanner.tsx`, `api.ts` | publicado; docs atualizados |

## 06-07/10/2026 — lote de 7 pedidos (classificados por prioridade e executados do mais fácil ao mais difícil)

| # | Pedido | Ação | Verificação |
|---|---|---|---|
| 1 | Tirar Município e REDEC de Niterói, Macaé e Alerta Rio | `RedeTable` configurável por fonte (`CONFIG`): `municipio`/`redec` só nas redes de várias cidades | abas no navegador local |
| 7 | Colunas Calc depois dos dados; Plugfield sem Calc | Calc ao final em todas; Plugfield ganhou "Calc Hoje"; Wunderground reordenado | idem |
| 4 | Agendar a conferência de Alerta Rio e Niterói | Duas tarefas únicas (08/10 10:00 e 10/10 22:00 BRT) + script `backend/scripts/conferir_oficial_vs_nosso.py` | baseline medido (§10.4 do doc do Alerta Rio) |
| 2 | Alerta Rio: sem coluna Fonte nem Rajada; Dir. do vento; Localização no lugar da REDEC; 10/15/30 min e TX-15; documentar TX-15 | Portal HTML do Alerta Rio lido (Localização, m10, m30, h06, h12, TX-15, "ND"); feed sem rajada; coluna Dir. (bússola) em todas as redes com direção; TX-15 = taxa mm/h (15 min × 4) documentado; texto errado de "Pico ≈ TX-15" corrigido | 33 estações com Localização; TX-15 = 27,2 para Barra/Barrinha |
| — | **Erro meu corrigido:** o `m05` (troca de ontem) perdia ~metade da chuva do Alerta Rio porque o feed atualiza a cada 10 min | `_valor_janela` (m05/m10/m15/m30 conforme o intervalo desde a última leitura) | erro médio de 1 h: −3,55 → −1,19 mm (14 min depois) |
| 6 | Faixa de saúde cortava os botões inferiores no celular (aba Mapa) | `h-dvh`, padding com `safe-area-inset-bottom`, faixa de saúde em 1 linha, aviso das sirenes menor no celular | emulação 375×812: botões Opções/Legenda visíveis |
| 5 | Existe trava da HostGator no cron? | Investigado: sem shell, sem limite de frequência, linha `*/20` restaurada com o mesmo `linekey`, nenhuma outra sessão/tarefa mexe; monitor do crontab ativo; sirenes reaplicado `*/2` | §10.6; log do monitor |
| 3 | Tabelas individuais das fontes restantes | **INEA** (oficiais 1/4/24/96 h/30 d, nível, tipo), **Ecowitt** (oficiais 1 h/dia/evento/semana/mês/ano/taxa), **INMET**, **REDEMET**; Ecowitt incluído no cálculo de chuva (estava de fora); INEA: nosso 96 h −17,8 mm vs oficial → a tabela de Precipitação **exibe o oficial** das janelas informadas pela fonte (≤ 2 h) | Ecowitt hoje = oficial; INEA/Ecowitt locais ok; INMET/REDEMET dependem de tokens (produção) |
| 8 | Documentar tudo | `tabelas-individuais-por-fonte.md` (novo) + atualizações em `alerta-rio-niteroi-inea-e-saude-das-fontes.md`, `redes-sensiveis-…`, `fontes-de-dados.md`, `operacao-cron-e-producao.md` | — |

## 07/10/2026 — detalhe da estação

| Ação | Onde | Verificação |
|---|---|---|
| **Baldes de chuva do detalhe da estação sempre 1 h e 24 h** (antes: última leitura); endpoint `GET /api/stations/{id}/detalhe/` com acumulados (oficial da fonte quando houver) e cotas | `views.py` (`detalhe`), `Gauges.tsx` (`BaldeAcumulado`), `StationHistoryPanel.tsx`, `api.ts` | cards "Chuva 1 h"/"Chuva 24 h" no navegador local |
| **Cotagrama** nas estações hidrológicas (aba Nível do rio): nível + linhas de cota (atenção/alerta/inundação/extrema) + chuva em barras penduradas do topo, como INEA e SGB/CPRM; alternância de escala | `CotagramaChart.tsx` | cotas reais (213/284/355 cm) + série sintética, local |
| **Tooltips** com detalhes ao passar o mouse/dedo (cotagrama, histórico, precipitação acumulada) | `CotagramaChart.tsx`, `HistoryChart.tsx`, `AccumulationChart.tsx` | idem |
| **Compartilhar gráfico** (imagem/texto) como na tabela Ventos: `ShareData.corpo`/`textoPronto` | `ShareModal.tsx`, `shareExport.ts`, `StationHistoryPanel.tsx` | modal testado local; frontend publicado |
| Documento novo `detalhe-da-estacao-cotagrama.md` | `docs/` | — |

### 07/10/2026 (noite) — 9 correções do cotagrama / card de compartilhar

| # | Correção | Ação | Verificação |
|---|---|---|---|
| 1 | Títulos do card | `<Município> — Nível do <rio monitorado> (m)`; linha 1 `<estação> - <Região Hidrográfica>`; linha 2 `<REDEC> - Nível (m) - <período>`; `detalhe` devolve município, rio, região hidrográfica e bacia | texto/card no navegador local |
| 2, 5 | Chuva separada do nível; gráfico mais alto e centralizado | painéis empilhados (chuva em cima, nível embaixo), margens simétricas, altura 520 no modo imagem | idem |
| 3 | Eixo X apertado | semana/mês só com data (dd/mm), ≤ 7 marcas | ticks 08/09…03/10 |
| 4 | Espaço sobrando no card | gráfico preenche o card (legenda a 635 de 657 px) | idem |
| 6 | Rótulos cortados; "Nível do rio" | margens maiores; eixo e legenda "Nível (m)" | idem |
| 7 | Cotas | nomes e cores da tabela Hidrológicos (Atenção laranja, Alerta vermelho, Transbordo roxo, Extrema rosa); valores já eram os mesmos (conferido com a ação admin `cotas_hidro`) | idem |
| 8 | Hidrológicos com a lógica de valores corrigidos | já usava o oficial; adicionada a coerência entre janelas (`_garantir_janelas_coerentes`) | teste unitário local |
| 9 | Nível na frente de Chuva acumulada | `nivel_m` primeiro na lista e como aba padrão | navegador local |

| 07/10 | **Resultado do monitor do crontab:** ~3 h, 88 leituras, nenhuma mudança (sirenes `*/2` o tempo todo); documentado em §10.7 do doc do Alerta Rio. **Auditoria da documentação** (a pedido do usuário): faltavam o resultado do monitor, as ações `cotas_hidro`/rotas novas em `operacao-cron-e-producao.md` e um índice — corrigidos; criado `docs/README.md` |
| 07/10 | **Mapa — botão Estações** com 5 modos (por rede, sirenes, chuva 1 h, chuva 24 h, vento); **aba Paracambi** (renomeada de Ecowitt); **aba CEMADEN-RJ** (acumulados oficiais da página pública lidos no `sync_sirenes`, `rede` e `MAPA_ACUMULADOS_OFICIAIS`). Deploy de `api/views.py`, `cemaden_rj_sirenes.py` e frontend; `sync_sirenes` rodado (225 estações, 0 erros). Detalhes em `mapa-modos-de-visualizacao.md`. Pendente: conferir em produção com login que as 85 linhas casaram |
| 07/10 | **Satélite DSAT/CPTEC-INPE (GOES-19) no mapa:** True Color (padrão), IR realçado, IR canal 13 e Visível canal 02; nova rota `/api/imagery/dsat/` (`dsat_imagery_views.py`). Deploy de backend e frontend; documentado em `mapa-modos-de-visualizacao.md` |
| 07/10 | **Aba Resumo 24h** (após Alertas): rota `/api/resumo/`, `ResumoPanel.tsx`; resumo do dia, Top 10 (chuva, Tmáx, Tmín, rajada), previsão × observado por REDEC e cidades com chuva/rajada. Deploy backend+frontend; documentado em `resumo-24h.md` |
| 08/10 | **Correções a pedido do usuário:** (1) Resumo 24h não rolava e ficava ruim no celular → contêiner com rolagem, listas e grids responsivos; (2) satélite DSAT em "Carregando…" eterno → o CPTEC esvaziou o ftp, rota passou a sondar `satelite.cptec.inpe.br/repositoriogoes` por HEAD; mapa mostra erro claro; ação admin de leitura `teste_dsat`. Deploy backend+frontend |
| 08/10 | **Conferência Alerta Rio × Niterói (24 h):** critério atendido nas duas (erro médio ≈ 0, 0 estações com \|erro\| > 2 mm); Niterói também 96 h OK; Alerta Rio 96 h ainda −5,94 por perda de 04-06/10 (revalida 10/10 22:00). Detalhes em `alerta-rio-niteroi-inea-e-saude-das-fontes.md` §10.8 |
| 09/10 | **Radar de Santa Teresa (REDEMET, área `st`)** no mapa: 5 cortes; `area` validada no backend; ação admin de leitura `teste_redemet`. Deploy backend+frontend. Ver `mapa-modos-de-visualizacao.md` |
| 09/10 | **Menus do mapa:** listas de satélite/radar limitadas a ~5 opções com rolagem interna; rolar/tocar no painel não move mais o mapa (`MapView.tsx`, `MapaBolhas.tsx`). Deploy frontend |
| 09/10 | **Satélite DSAT alinhado ao mapa:** imagem em lat/lon linear era esticada em Mercator pelo `ImageOverlay`; nova `CamadaGeografica.tsx` (tiles em canvas com reprojeção por linha). Deploy frontend. Ver `mapa-modos-de-visualizacao.md` |
| 16/10 | **Barra de opacidade** das imagens de satélite/radar acima da animação (padrão 70%, salva no navegador). Deploy frontend |
| 16/10 | **Conferência 96 h Alerta Rio × Niterói:** critério atendido nas duas (Niterói −0,85 mm, 3 estações > 4 mm; Alerta Rio +0,26 mm, 1 estação > 4 mm). Detalhes em `alerta-rio-niteroi-inea-e-saude-das-fontes.md` §10.9 |
| 16/10 | **Google Flood Hub (etapas 1 a 4):** chave `FLOODHUB_API_KEY` no `.env` local e do servidor (SFTP, com backup); migração `0017_floodhub`; `ingestion/floodhub.py` (situação, limiares, previsões, casamento ≤ 3 km, histórico diário) com carona no job de 15 min do INEA; endpoints `/api/floodhub/` e `/api/floodhub/validacao/`; ações admin `sync_floodhub` e `floodhub_pares`; modo "Flood Hub" no mapa, aba Dados → Flood Hub, previsão no detalhe da estação, validação e alerta informativo (também no Resumo 24h). 196 postos no RJ (15 verificados), 20 casados com estações. Ver `floodhub.md` |
| 16/10 | **Flood Hub — revisão a pedido do usuário (6 itens) + auditoria da documentação:** retirados os postos de MG fora das bacias que escoam para o RJ; ANA casa com estação do mesmo rio (24 pares) e mostra o nível observado; caixa de não verificados no mapa; ficha do posto; ordenação/filtros/busca/CSV nas tabelas; correção do histórico por baixo do mapa (`isolation: isolate`). **Auditoria:** todos os commits de código desde 06/10 tocaram os docs; faltavam em `operacao-cron-e-producao.md` as ações admin e rotas novas e em `fontes-de-dados.md` o DSAT/radar `st`/Flood Hub — acrescentados. Ver `floodhub.md` |
| 16/10 | **Flood Hub — polígonos de eventos no mapa:** inundação significativa e chuva repentina (provável/muito provável); modelo `FloodHubEvento` (0018), sincronização com KML→GeoJSON e filtro "toca o RJ", rota `/api/floodhub/eventos/`, camada, legenda e popup no mapa, blocos na aba Flood Hub e no Resumo 24h. Hoje: 1 evento no Brasil, nenhum no RJ; desenho validado com eventos sintéticos só no banco local. Ver `floodhub.md` |
| 16/10 | **Mapa:** bolinhas do Flood Hub nas cores originais do Google e sem transparência; imagens de satélite/radar e polígonos de chuva repentina passam para panes acima das estações (`imagensMeteo` 650, `eventosFH` 660), com clique atravessando para a estação. Ver `floodhub.md` |
| 16/10 | **Ordem das camadas:** polígonos de chuva repentina do Flood Hub (pane 620) ficam sobre as estações e abaixo das imagens de radar/satélite (pane 650). Verificado localmente (satélite a 45% esmaece estações e polígonos). Ver `floodhub.md` |
| 16/10 | **Mapa — temperatura/umidade e hidrologia:** 6 modos novos (Rios nível e cotas, Temperatura agora, Tmáx, Tmín, Umidade máx., Umidade mín.) com escalas/legendas; ver `mapa-modos-de-visualizacao.md`. **Tabela geral Precipitação revisada:** auditoria `auditoria_precip` (803 estações), "—" no lugar de 0,0 sem leitura, coerência entre janelas oficiais e calculadas, oficial no Plugfield/Wunderground, coluna Origem e qualificação; ver `tabelas-individuais-por-fonte.md` §8. Incidente de ~poucos min (500 por anotação Python 3.9) corrigido |
| 17/10 | **Tolerância de atraso por fonte:** estações horárias do INMET só ficam "atrasadas" após 3 h (antes 1 h) em todas as tabelas e no mapa; janelas do INMET ancoradas na última leitura dentro da tolerância. Ver `tabelas-individuais-por-fonte.md` §9 |
| 18/10 | **Site com HTTP 429 por ~25 min (09:00-09:25):** diagnóstico (429 do Apache, afeta cron e usuários, outros domínios ok; cPanel sem Uso de recursos; Gator Protect Free; IP blocker vazio) e **pausa das consultas periódicas com a aba oculta** (`intervaloVisivel.ts`); causa exata não confirmada. Texto para chamado HostGator: "O domínio cemadenrj.preserve.rio.br (conta prese257, servidor br722) devolveu HTTP 429 do Apache para todas as requisições, inclusive as do próprio servidor, entre ~09:00 e 09:25 de 18/10/2026; os outros domínios da conta funcionaram. Qual limite ou regra gerou o 429 e como evitar que se repita?". Ver `operacao-cron-e-producao.md` |
| 18/10 | **Cron de sirenes reverteu para `*/20` de novo (3ª vez, sem causa conhecida):** usuário reajustou para `*/2`; criada **carona do sync de sirenes nas ingestões de 5 min (Niterói e CEMADEN Nacional)** para independência da linha dedicada; verificado em produção. Ver `operacao-cron-e-producao.md` |
| 18/10 | **REDEMET com tolerância de atraso de 3 h** (como o INMET). **Validação Flood Hub × observado reavaliada** (4 dias: 41 de 57 conferem; 16 "Flood Hub abaixo" em estações com régua estável em atenção; sem cheia no período) — `floodhub.md`. **Redes sensíveis reavaliadas** (Macaé 8/26 em dia; Plugfield 2 de Cambuci paradas e Areal intermitente; Wunderground 108/121 e IMARIC14 normalizada) — `redes-sensiveis-plugfield-macae-wunderground.md`. Ação admin `floodhub_validacao` |
| 18/10 | **Avisos de mau tempo: só os que atingem o litoral do RJ + mapa de polígonos** (NR 763 RS–SC deixa de aparecer). Conector lê o SVG da Marinha, converte para lon/lat, filtra por 100 km da costa; migration 0019; `AvisosMapa.tsx`. **Deploy feito em produção (18/10):** backend por SFTP, migration 0019 aplicada, `sync_avisos_mau_tempo` (15 avisos, 0 erros) e frontend publicado; `/api/auth/csrf/` = 200. Cartas sinóticas: inviáveis por Cloudflare — ver `fontes-de-dados.md` |
| 18/10 | **Site em branco após o deploy dos avisos (relatado pelo usuário):** o service worker (`sw.js`) guardava no cache respostas 404 de `_next/static/*` (pedidas enquanto o upload ainda rodava) e as servia para sempre. Correção: só cacheia resposta `ok` e `CACHE_VERSION` → `cemadenrj-v3` (limpa o cache contaminado). Frontend republicado; verificado no Chrome (site abre, aba Avisos mostra NR 760, 759 e 756 e o mapa com 3 polígonos). Quem ainda ver tela em branco: recarregar 2x ou limpar dados do site. Lição: o deploy do frontend pode deixar o SW com 404 em cache — por isso a correção |
| 18/10 | **Cartas sinóticas da Marinha na aba Meteorologia** (nova sub-aba): mapa com a carta embutida (WMS do IDEM-DHN, achado pelo usuário) + cartas originais 2 por vez com paginação. Substitui a conclusão anterior de "inviável" (Cloudflare do CHM). Deploy do frontend e verificado no Chrome. Ver `fontes-de-dados.md` |
| 18/10 | **Cartas sinóticas — revisão:** mapa em tela cheia (melhor no celular), animação das 7 últimas, comparação de 2 cartas sincronizadas, contornos do mapa-base; removidas as imagens soltas e o "abrir em tamanho grande". Investigação de outros produtos da Marinha: meteogramas e modelos de previsão estão no servidor `assets.marinha.mil.br/chm/sites/www.marinha.mil.br.chm/files/smm/{00,12}/...` (sem Cloudflare); tábuas de maré só no site do CHM (Cloudflare Turnstile — não contornado). Aguardando decisão do usuário. Deploy do frontend feito |
| 18/10 | **Cartas sinóticas — ajustes de interface (celular/PC):** sub-abas só com ícones no celular, cabeçalho e controles compactos, comparação apenas no PC, mapa sem barra de rolagem, botão "Carta inteira". Deploy do frontend e verificado no Chrome (PC e quadro de 390 px). Lint: o erro `set-state-in-effect` em `PrevisaoDiaria` é anterior a esta mudança |
| 18/10 | **Produtos da Marinha na aba Meteorologia:** novas sub-abas **Modelos** (atmosférico 11 produtos × 4 áreas, ondas 5 áreas × 2, oceanográfico 6 áreas × 7; rodadas 00Z/12Z; barra de tempo e animação), **Meteogramas** (10 pontos do RJ, 2 gráficos) e **Marés** (7 portos do RJ: tábuas de 2026 extraídas dos PDFs da Marinha por `backend/scripts/gerar_mares_marinha.py`; curva do dia, próxima maré, tábua do mês). Imagens vêm direto de `assets.marinha.mil.br` (sem Cloudflare). Sub-abas só com ícones no celular (7 em uma linha). Deploy do frontend e verificado no Chrome (PC e quadro de 390 px). Ver `produtos-marinha.md`. Rotina anual: refazer o JSON de marés em dezembro |
| 18/10 | **Levantamento dos produtos do INMET** (VIME/COSMO, Sondagem, Meteogramas, Avisos, Análise sinótica): APIs abertas com CORS, sondagem do RJ = Galeão 83746 (o código 83378 do link é Brasília), meteograma por coordenada, índices K/CAPE no COSMO. Proposta de aglutinar com a Marinha nas sub-abas Cartas/Modelos/Meteogramas/Avisos + nova Sondagem. **Implementado em 19/10 (itens 1 a 5 abaixo).** Ver `produtos-inmet.md` |
| 19/10 | **Produtos do INMET integrados (itens 1 a 5):** nova sub-aba **Sondagem** (Skew-T Galeão 83746 e outras 32 estações); **Cartas** com alternância Marinha/INMET (análise sinótica com texto); **Meteogramas** com Marinha e INMET (COSMO 2,8 km; 30 cidades do RJ e coordenada livre) lado a lado; **Avisos** com mapa único e cartões INMET + Marinha; **Modelos** com COSMO 7 km e 2,8 km (VIME) ao lado dos modelos da Marinha. Frontend direto nas APIs abertas do INMET. Deploy do frontend e verificado no Chrome (PC e quadro de 390 px). Ver `produtos-inmet.md` seção 9 |
| 19/10 | **Ajustes do INMET a pedido do usuário:** seta de dia das marés alinhada no celular; áreas oficiais por modelo no COSMO (2,8 km: S/SE/NE + estados ES/MG/RJ/SP; 7 km: SE/S/CO/NE/N/Brasil/AS); instruções dos avisos do INMET (a API devolve arrays); cartas INMET da mais recente para a mais antiga. Deploy do frontend e verificado no Chrome. **Proposta** para previsão por município, anomalias/precipitação e CAPE/CIN (via Wyoming) em `produtos-inmet.md` seção 11 — aguardando aprovação |
| 19/10 | **Levantamento do CPTEC/INPE** (previsão numérica, subsazonal, sazonal, demais sites): catálogo de 7 modelos (MONAN, WRF, BRAMS, ETA, BAM, SMEC, Wwatch) embutido no JS do site, imagens abertas em `s1.cptec.inpe.br`, datas em JSON com CORS; SMEC e as séries por município parados desde 27/08; ETA com 503; subsazonal/sazonal por figuras em `s0.cptec.inpe.br`; **sem sondagem observada** no CPTEC. Proposta de "Previsão numérica" unificada (Marinha+INMET+CPTEC, 1–4 quadros sincronizados), Tendência (sub/sazonal) e estrutura vertical. **Nada implementado; aguardando aprovação.** Ver `produtos-cptec.md` |
| 19/10 | **Nowcasting do CPTEC investigado (a pedido do usuário; corrige a conclusão de que o CPTEC não tinha sondagem):** radiossondagem observada (43 estações, inclui Galeão; Skew-T + hodógrafa + CAPE/CINE/LFC/EL/SRH/K na própria imagem), sondagem do modelo MONAN (67 pontos, Rio = RJR, 3 em 3 h até 72 h), radares do RJ (Pico do Couto e Macaé atuais; Guaratiba parado desde 23/09) com VIL/Echotop/chuva, TATHU, LightningCast, camadas MONAN (MUCAPE/cisalhamento, IVT…). API sem CORS (precisa proxy); imagens/WMS abertos. Nada implementado; aguardando aprovação. Ver `produtos-cptec.md` seção 7 |
| 19/10 | **Entrega da aba Meteorologia (a pedido do usuário):** nova **Previsão numérica** unificada (CPTEC, Marinha e INMET por tema, 1–4 quadros alinhados pela hora de validade, animação, setas do teclado, quadros empilhados no celular; Wwatch × ondas da Marinha; estrutura vertical); **Sondagem** com CPTEC observada, INMET, MONAN prevista e **números de Wyoming (CAPE/CIN, índices) via novo endpoint `/api/sondagem/numerica/`** (backend implantado; servidor alcança Wyoming); **Clima** (anomalias e chuva acumulada INMET; subsazonal e sazonal CPTEC com notas técnicas); **Previsão INMET** (92 municípios, 5 dias) com comparação por região com o CEMADEN-RJ; aba antiga renomeada **Previsão CEMADEN-RJ**. Sem meteogramas do CPTEC (decisão do usuário). Correções: cache de 10 anos dos arquivos da Marinha (parâmetro de versão, também nos meteogramas), nova tentativa em 503 do CPTEC. Deploy backend+frontend e verificado no Chrome (PC e 390 px). Ver `previsao-numerica.md` |

## 20/10/2026 — retorno do usuário sobre Meteorologia (5 itens)

Executados do mais fácil ao mais difícil; cada item conferido em produção (Chrome) após o deploy.

1. **Clima:** imagens sempre inteiras (`object-contain`, botão "Ampliar"); Tendência em 2 por vez no PC/tablet e 1 por vez no celular, com paginação ◀ ▶ (`ClimaPanel.tsx`, `lib/useMedia.ts`).
2. **Cartas sinóticas:** dois painéis independentes lado a lado (INMET×Marinha, Marinha×Marinha em horas diferentes, INMET×INMET), análise do INMET abaixo da carta, animação também no INMET, opacidade só na Marinha (`PainelCarta.tsx`, `CartasSinoticasPanel.tsx`; removidos `CartasSinoticasMapa.tsx` e `AnaliseSinoticaInmet.tsx`).
3. **Marés:** gráfico maior, escala de hora em hora no PC (3 em 3 h no celular), valor ao passar o mouse/dedo, valores e horas de preamar/baixa-mar no gráfico, ☀ no nascer e ☾ no pôr do Sol, indicador enchendo/vazando (`MareGrafico.tsx`). Bug corrigido: o pôr do Sol saía 12:13 por causa do sinal da longitude; conferido (05:16/17:59 × INMET 05h20/18h00). Tideschart/tabuademares são terceiros e **não** foram copiados; Niterói usa o Porto do Rio de Janeiro (Ilha Fiscal).
4. **Previsão numérica:** refeita com fonte → produto → área nativos por quadro e hora individual (detalhes em `previsao-numerica.md` §5; `lib/catalogoModelos.ts` novo).
5. **Mapa → Previsão:** nova sub-aba com a previsão do CEMADEN-RJ no mapa das 11 REDECs (sem mapa-base), cartões com ícone e mín/máx, detalhes ao clicar e exportação em post (imagem quadrada com as duas logos, texto para WhatsApp e versão em tabela). Ver `docs/mapa-previsao.md`.

Sugestão para os Guarda-Vidas (ainda não decidida): estágio futuro com praia, ondas e marés juntas.

## 20/10/2026 (2ª rodada) — segunda revisão do usuário

Testado em servidor local com dados simulados, em PC e celular, antes de publicar.

1. **Previsão numérica:** título + botões + Sincronizar horas na mesma linha; texto explicativo removido; figuras ocupam toda a altura útil sem barra de rolagem (PC 1024x768 e celular 375x812).
2. **Cartas do INMET fora do ar:** o servidor de imagens apicommet.inmet.gov.br está resetando as conexões (curl e navegador, ontem e hoje); a lista de análises (apiprevmet3) funciona. A aba agora mostra imagem fora do ar, o texto da análise segue abaixo, e botão Tentar de novo. Dependência do INMET; rever quando voltar.
3. **Clima:** imagens sem espaço em branco nem corte (altura máxima em vez de caixa fixa), seletores em 2 colunas no celular.
4. **Mapa → Previsão refeito** (dados completos, mapa numerado, sem linhas no celular, story 1080x1920 com comentário): ver docs/mapa-previsao.md.
5. **Marés + condições de praia** a partir dos links do usuário: ver docs/mares-praia.md.

Aprendizados: o service worker mantém JS antigo (limpar ao testar); html-to-image pode falhar na 1ª captura (agora tenta de novo); comentários reais da previsão têm ~58 caracteres.

## 20/10/2026 (3ª rodada) — mapa quase perfeito + praias do Estado

1. **Mapa → Previsão:** nascer/pôr do Sol de cada região em todos os cartões e formatos; post quadrado trocado por post de feed 1080x1350 com umidade, vento, Sol e comentário; texto para copiar com todos os campos. Ver docs/mapa-previsao.md.
2. **Marés para cada praia do Estado:** 351 praias (OpenStreetMap) em 22 municípios, busca na aba Marés, maré do porto mais próximo e clima/mar/Sol/Lua do ponto da praia. Ver docs/mares-praia.md.
Testado em servidor local (PC e celular) antes de publicar.

## 22/10/2026 — aba Geologia e banco de recomendações de alarme

A aba Sirenes virou sub-aba da nova aba **Geologia**, junto de **Recomendações** (cartões/tabela) e **Cadastrar recomendação**. Novo modelo `RecomendacaoAlarme` (migração 0020, aplicada em produção), API `/api/recomendacoes/`, testes de backend e teste local de ponta a ponta; nenhum dado de teste gravado em produção. Ver docs/geologia-recomendacoes.md. Pendente: importar a planilha de 2020 (25 linhas) com autorização do usuário.

## 22/10/2026 (tarde) — planilha 2020–2026, validação em duas etapas e mensagem de envio

Estudo da planilha enviada pelo usuário e ajuste do cadastro: validação posterior (acionaram nulo = aguardando), 13 municípios, sugestão de gatilho, mensagem de envio em imagem/texto, nova sub-aba Acionamentos do município. Importador pronto (273 recomendações + 26 acionamentos), migração 0021 aplicada em produção; **gravação dos dados históricos pendente de autorização**. Ver docs/geologia-recomendacoes.md e docs/recomendacoes-planilha-relatorio.md.

## 22/10/2026 (noite) — histórico gravado e recomendação pré-preenchida

Com a autorização do usuário, a planilha 2020–2026 foi gravada em produção (273 recomendações + 26 acionamentos do município; correções, pelo painel). Nova coluna **Recomendação** na tabela de Sirenes (botão aparece com gatilho em andamento e abre o cadastro pré-preenchido) e quadro **Gatilhos em andamento agora** no cadastro. Ver docs/geologia-recomendacoes.md.

## 22/10/2026 (noite) — vários gatilhos por recomendação

Recomendação com mais de um gatilho (campo `gatilho` como lista, migração 0022), pré-preenchimento com todos os gatilhos ativos e controle do que já foi recomendado hoje por gatilho. Ver docs/geologia-recomendacoes.md (4ª etapa).

## 22/10/2026 (noite) — municípios com sirenes editáveis

Aba Acionamentos do município restrita aos 17 municípios com sirenes, em lista editável no Admin (modelo `MunicipioComSirene`, migração 0023). Ver docs/geologia-recomendacoes.md (5ª etapa).

## 22/10/2026 — API HidroWebService da ANA (levantamento e conector)

Leitura do OpenAPI, do manual oficial e da resposta da ANA; conector `ana_hidroweb.py` (fonte `ana`, inativa até haver credencial), tipo de leitura `vazao_m3s` (migração 0024) e rota de diagnóstico somente leitura `/api/admin/ana/`. A senha **não** foi vista nem registrada. Ver docs/ana-hidrowebservice.md.

## 22/10/2026 (tarde) — ANA em produção

Credenciais enviadas ao `.env` do servidor por SFTP (sem exibir valores). Fonte `ana` ligada: 121 estações (94 com nível, 62 com vazão), primeira ingestão em produção sem erros, coluna **Vazão (m³/s)** na tabela Hidrológicos e nova sub-aba **Dados → ANA**. Sem cron próprio: a ANA roda de **carona no cron da REDEMET** (`7-59/15`, 120 s), lote de até 40 estações por rodada em rodízio, com orçamento de 80 s. Detalhes e achados confirmados em docs/ana-hidrowebservice.md (seção 6).

## 23/10/2026 — Modelos numéricos em grade (IFS, IFS 0,1°, AIFS, GFS, ICON, conjuntos IFS ENS/GEFS)

Gerador `scripts/modelos/` + workflow `modelos-grades.yml` (GitHub Actions, a cada 3 h, 7 jobs em paralelo) publicam grades recortadas do Sudeste no branch `dados-modelos`; o painel lê direto do navegador. Camada interativa **Modelo numérico** na aba Mapa (contornos, ranking por município, meteograma por clique, faixa de incerteza dos conjuntos) e as mesmas fontes na Previsão numérica. Inclui ondas, produtos derivados (divergência, vorticidade, cisalhamento, fluxo de umidade, índice de calor, Tmax/Tmin) e auditoria do que ficou de fora. Detalhes em docs/modelos-numericos.md.

Gerador `scripts/modelos/gerar_grades.py` + workflow `modelos-grades.yml` (GitHub Actions, a cada 3 h) publicam grades recortadas do Sudeste no branch `dados-modelos`; o painel lê direto do navegador. Camada interativa **Modelo numérico** na aba Mapa e fontes **IFS/GFS (interativo)** na Previsão numérica, com meteograma por clique. Detalhes, variáveis e limitações em docs/modelos-numericos.md.

## 25/10/2026 — Radar da REDEMET: consulta a cada 5 min

O radar do mapa passou a reconsultar a cada 5 min (antes 10, igual ao satélite) e o cache do servidor para o radar caiu de 5 para 2 min, porque o site oficial publica a cada 10 min e a defasagem máxima chegava perto de um quadro inteiro. Satélite segue em 10 min. Arquivos: `MapView.tsx` (`INTERVALO_ATUALIZACAO_RADAR_MS`) e `backend/api/redemet_imagery_views.py` (`CACHE_TTL_RADAR_SEGUNDOS`).

## 25/10/2026 (tarde) — Camada de radar/satélite: histórico sempre carregado e escolha da imagem

Removida a opção "Animar histórico": ao escolher radar ou satélite o painel abre na **última imagem** e o histórico fica no controle (anterior, play/pausa, próxima e régua para escolher a imagem, com o horário inicial e final). A reconsulta automática não tira o usuário do quadro que ele escolheu (só acompanha o último se ele já estava nele). O radar REDEMET passou a pedir 15 quadros (antes 8). **Achado:** a API-REDEMET devolve o radar do Pico do Couto a cada ~20 min (com `anima` ou com `frames`, que é o que o próprio site da REDEMET usa; o parâmetro `data=AAAAMMDDHH` devolve só a última imagem da hora). Os quadros de 10 min que o usuário viu em outro site não vêm dessa API — origem a identificar.

## 25/10/2026 (noite) — Mosaico dos radares da REDEMET no Sudeste

Nova opção **REDEMET — Mosaico Sudeste (RJ, SP, MG, ES)** na camada de radar. `GET /api/imagery/radar-mosaico/` (backend/api/redemet_imagery_views.py, `montar_mosaico`) pede à API-REDEMET os 15 quadros de **todos** os radares, fica só com os de RJ/SP/MG/ES (hoje 4 com dado: Pico do Couto/RJ, São Roque/SP, Almenara/MG e Santa Teresa/MG; São Francisco/MG e Três Marias/MG vêm sem imagem) e **alinha os horários**: os quadros de referência são os do radar com mais imagens e cada radar entra com a imagem mais próxima (tolerância de 10 min; na prática ≤ 3 min); só vira quadro o instante em que **todos** os radares ativos têm imagem (radar parado há mais de 1 h sai e é informado), então a animação pode encurtar. No navegador cada quadro desenha as imagens dos radares juntas (o do RJ por cima nas sobreposições), abre no último quadro e tem o mesmo controle de histórico (anterior, play, régua). Não há imagem única fundida: a REDEMET não envia cabeçalho CORS nas imagens (o navegador não deixa ler os pixels) e o servidor não tem Pillow/numpy.

## 25/10/2026 (noite) — Radar: escolha separada de radar e de produto

No painel de camadas o radar passou a ter dois seletores: **Radar** (REDEMET Pico do Couto, Santa Teresa e Mosaico Sudeste; INEA Mosaico, Guaratiba, Macaé, Mendanha e Sumaré; Niterói) e **Produto**, que depende do radar. Produtos verificados em 25/10/2026: REDEMET = MAXCAPPI e CAPPI 3/5/7/10 km (inclusive no mosaico, 4 radares × 14 quadros); INEA (Radar Tool, `frames.php?product=zh|rr|vel`) = refletividade, **precipitação (mm/h)** e **velocidade radial (m/s)** — o mosaico não tem velocidade (0 quadros) e Sumaré/Pico do Couto só publicam refletividade; Niterói = MAXDISPLAY da Prefeitura (única opção pública da API deles, os outros tipos pedem login) mais os 3 produtos via INEA (código `nit`, passo de 5 min). Mendanha estava sem imagem no momento do teste. Legenda de cores e valores do INEA exibida no painel para zh/rr/vel. Backend: `inea_radar_views.py` (parâmetro `produto`, radar `nit`, validação por radar) e mosaico REDEMET já aceitava o tipo.

## 28/10/2026 — Nível de Monitoramento do PLANCON 2026/2027

Implementados no repositório: modelos + migração 0025, regras do PLANCON, API (inclusive pública sem login), aba Alertas > Nível de Monitoramento (mapa, lançamento com assistente, pendências, histórico, guia) e página pública `/publico`. Testado localmente (tsc, 9 testes, navegador). Arquivos do backend enviados ao servidor por SFTP; **publicado em produção no mesmo dia**: migração 0025 aplicada (POST /api/admin/migrate/ com sessão, autorizado pelo usuário), `.htaccess` com a regra `/publico` (backup `.htaccess.bak-publico`) e front implantado por SFTP (94 arquivos); `/publico` verificado sem login. Detalhes e pendências em `nivel-monitoramento-plancon.md`.

## 28/10/2026 (tarde) — Página pública no celular

Correção a pedido do usuário: no celular o cabeçalho de `/publico` ficava espremido (logo, título e horário em linha) e o mapa ficava numa caixa alta demais, com vazio em cima, e travava a rolagem da página. Agora o cabeçalho empilha em telas estreitas, o mapa usa proporção 900:640 (altura máxima só como teto) e `touch-action: pan-y` quando sem zoom (`PublicoMonitoramento.tsx`, `monitoramento/MapaNiveis.tsx`; vale também para a aba privada). Publicado (94 arquivos) e conferido em produção com tela de 390 px. Observação de teste: no `localhost` o service worker serve chunks antigos (sem hash no dev) — desregistrar o SW antes de testar; em produção os chunks têm hash e o HTML vem sempre da rede.

## 28/10/2026 (noite) — Reorganização: Produção e Suporte

A pedido do usuário: (1) o guia do plantão em HTML (iframe) foi **refeito como componente nativo** no padrão do painel e colocado numa sub-aba **Suporte**; (2) o lançamento do NM saiu de Alertas e foi para uma **nova aba principal "Produção"** (sub-abas Lançar nível, Pendências, Histórico e Suporte), no mesmo padrão da Geologia/recomendações de sirenes; (3) **Alertas → Nível de Monitoramento** ficou só com a visualização (contagens, mapa, regionais, municípios em NM ≥ 2), com atalho "Lançar nível para estes" para a Produção. Backend: removidos a view/rota `/api/monitoramento/guia/` e o `guia_plantao.html` (também no servidor, por SFTP); 8 testes passando. Front: build e deploy SFTP (95 arquivos, 0 falhas). Verificado em produção: aba Produção e Suporte abrem; `niveis`, `sugestoes`, `registros` e `publico` respondem 200, `guia` 404 (esperado). Nenhum NM foi lançado em produção.

## 28/10/2026 (noite) — Levantamento dos protocolos de Meteorologia

A pedido do usuário, investigado o artefato "Protocolo Meteorologia CEMADEN-RJ" (texto, 10 tabelas e 42 figuras) e as bases enviadas depois: tabela do risco de incêndio (Nesterov, com fórmulas), página do INMET, modelos de informativo (docx e planilha de controle 2020–2026), previsão diária, Tmax/Tmin, verificação de precipitação, sistemas atuantes e as artes de acumulados, radar, tendência e aviso. **Só leitura e documentação: nenhum código, banco ou servidor foi alterado.** Resultado em `protocolos-meteorologia-levantamento.md`: o que já existe × falta, módulos propostos (onde entram na aba Produção, dados, arquivos, exemplos e testes), inconsistências do protocolo e fases. Achados principais: faixas do Nesterov resolvidas (≤300 / 500 / 1000 / 4000), tendência sai **segunda e quinta** (o protocolo diz terça e sexta), três escalas de chuva diferentes em uso, e o histórico de ≈ 1.400 informativos é importável. Pendências: SRAAS, limite de rajada (76 × 100 km/h), critério de chuva significativa, janela da chuva no Nesterov.

## 28/10/2026 (noite) — Previsão × Telegram, informativo e NM: sinalização

Respostas do usuário: tendência **segunda e quinta**; SRAAS = sistema de sirenes. **(1) NM:** a pergunta "ele já sobe automaticamente até NM 2?" foi verificada no código e em produção (somente leitura): **não sobe**; só há sugestões em Produção → Pendências; sem selo fora da aba, sem som; gatilhos pluviométricos e dados de informativo não entram. Também corrigida a documentação, que dizia que o servidor bloqueava lançamento abaixo do piso (não bloqueia; é orientação do assistente). **(2) Previsão:** comparados 5 dias × 11 REDECs (23, 24, 25, 27, 28/10) do painel (GET em produção) com o texto do Telegram: 52/55 blocos iguais; 3 divergências em 27/10 (umidade 99 × 100 em duas REDECs; Noroeste Tmin 13 × 18); **26/10 sem nenhuma previsão cadastrada**; diferença estrutural = comentário por REDEC × texto geral do estado com a frase do vento. Propostas em `previsao-comparacao-telegram.md`. **(3) Informativo:** proposta detalhada (29 funcionalidades, dados, API, arquivos, fases, testes, decisões) em `informativo-meteorologico-proposta.md`. **Nada foi alterado em código, banco ou servidor.**

## 28/10/2026 (noite) — Previsão: texto geral, aviso das 15 h 30, validações e umidade 100

A pedido do usuário. **Texto geral do estado** (modelo `PrevisaoDia`, migração 0026; rotas `texto-geral` e `cobertura`): card no fim do cadastro (clicar na caixa traz um texto proposto a partir das REDECs lançadas), exibido como cartão principal antes das REDECs e junto ao mapa em Previsão CEMADEN-RJ, Mapa → Previsão, Story, Post, Tabela e texto copiado. **Aviso diário**: a partir das 15 h 30 (Brasília) uma faixa avisa se a previsão de amanhã está sem REDECs ou sem texto geral, com "Cadastrar agora" e ponto na aba Meteorologia. **Validações ao salvar** (confirmáveis): mínima/máxima/umidade fora do padrão das outras REDECs e do histórico da região, amplitude, salto em relação a ontem, imagem × comentário, data estranha. **Umidade máxima de 100 %** aceita. Testes: 27 no backend, script das funções, navegador (PC e 375 px). Detalhes em `previsao-comparacao-telegram.md` §5. Lição: **não usar `git stash`** neste repositório do Drive (falhou no meio e deixou arquivos deletados; recuperado com checkout + pop, nada se perdeu).

## 28/10/2026 (noite) — Previsão publicada em produção

Backend enviado por SFTP (models, admin, serializers, views, migração 0026), **migração 0026 aplicada** por `POST /api/admin/migrate/` (autorizado pelo usuário no chat; o classificador bloqueia sem a frase expressa) e front compilado e implantado (95 arquivos, 0 falhas). Verificado em produção com a sessão do usuário, **só leitura, sem gravar nada**: `texto-geral` e `cobertura` respondem 200; a faixa "A previsão de amanhã (qui 29/10) está incompleta: falta o texto geral do estado" aparece com o ponto na aba Meteorologia; Mapa → Previsão mostra o lembrete do texto geral antes dos 11 cartões. Dia 28/10 e 29/10 já têm as 11 REDECs e ainda **sem texto geral**: a faixa some quando o texto de 29/10 for salvo.

## 28/10/2026 (noite) — Previsão: card geral do tamanho das REDECs, 12 cartões, rodapé, pop-up e ícones

A pedido do usuário: o texto geral deixou de ser um card largo e virou o **1º dos 12 cartões** (mesmo tamanho dos das REDECs) na aba Previsão CEMADEN-RJ, no Mapa → Previsão, no Story e no Post; o rodapé das artes virou uma faixa azul de ponta a ponta com uma linha curta; o pop-up de exportação cabe sem barra de rolagem (e passou a abrir no `<body>`, acima da barra inferior do celular, que cobria "Compartilhar" e "Copiar texto"); os cartões do mapa, o Story e o Post usam os mesmos ícones da aba Previsão (Lucide) no lugar dos emojis, e a Tabela mostra a imagem do clima; os textos copiados mantêm os emojis. Só frontend (sem migração). Testes e arquivos em `previsao-comparacao-telegram.md` (revisão de 29/10).

## 28/10/2026 (noite) — Cartões da previsão publicados

Front compilado e implantado (95 arquivos, 0 falhas; sem backend nem migração). Verificado em produção por leitura: aba Previsão CEMADEN-RJ com 12 cartões de mesma altura (o 1º é "Previsão geral"), Mapa → Previsão com 12 cartões, 11 ícones de gota (Lucide) e nenhum emoji, Story (12 cartões de 216 px) e Post (12 cartões de 148 px) sem barra de rolagem no pop-up e desenhados no `<body>`.

## 29/10/2026 — Story e Post: mapa maior à esquerda, texto geral à direita (publicado)

A pedido do usuário (mapa pequeno e ilegível, números cobrindo as regiões): legenda em uma linha longa sob o cabeçalho; abaixo, à esquerda o mapa (~2,3× a área anterior) sobre 5 cartões de REDEC e à direita o cartão da previsão geral sobre os outros 6. Uma 1ª versão (mapa + texto no topo, 11 cartões abaixo) foi publicada por engano e reprovada; as seguintes foram mostradas por imagem antes de publicar (regra salva na memória). Só frontend, sem migração; verificado em produção por leitura. Medidas e arquivos em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: mapa neutro com ícones e carrossel (modelo local, não publicado)

A pedido do usuário (cor do mapa passava previsão errada em dia de sol com pancadas à tarde): item 1 (mapa neutro com ícone e número, sem legenda de cores, temperaturas no canto do cartão, coluna do mapa mais larga) e carrossel de 2 imagens (mapa com balões + detalhes). Montado e testado só localmente; imagens enviadas ao usuário para aprovar antes de publicar. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: marcadores em volta do mapa, estilo INEA (modelo local, não publicado)

A pedido do usuário: nos dois modelos (imagem única e carrossel) os ícones, e no carrossel também as temperaturas, ficam no entorno do mapa com uma linha curta até a região. Posicionamento automático e determinístico pelo espaço livre em volta do Estado. Só local; imagens enviadas para aprovação antes de publicar. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: Post no modelo A e carrossel Story no modelo D (modelo local, não publicado)

A pedido do usuário, depois de quatro propostas: o Post passou a ter mapa com balões em volta, texto geral, Sol do Estado, tabela por grupos de regiões (umidade e vento) e observações só do que difere; o carrossel Story tem no slide 1 balões completos (com umidade e vento) e no slide 2 os textos normais com os mesmos números. Só local; imagens enviadas para aprovação antes de publicar. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: ajustes do modelo A e do D (modelo local, não publicado)

A pedido do usuário: balões perto das regiões em volta do mapa (busca local que minimiza o comprimento das linhas e os cruzamentos), tabela do Post por numeração, sem barra de umidade, com Sol por região; mapa de referência primeiro no slide 2 do carrossel. Só local; imagens enviadas. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: posições dos balões marcadas pelo usuário, Post com texto por região e slide 2 clássico (modelo local, não publicado)

A pedido do usuário: balões nas posições que ele desenhou (fixas, em fração do mapa); Post com linha única do Sol e, por região, umidade, vento e o texto; observações excluídas no Post e no carrossel; slide 2 do carrossel com o cartão clássico. Só local; imagens enviadas. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: data por extenso, colunas do Post, linhas do slide 1 e numeração oficial das REDECs (modelo local, não publicado)

A pedido do usuário: data "Quarta-feira, 28/10/2026" em letra maior nas artes; Post com umidade centralizada e vento no fim da tabela; ajuste das linhas da Sul I/Sul II e da Baixada Fluminense no slide 1; e numeração oficial das REDECs em todo o sistema (2 Baixada Fluminense, 3 Metropolitana), com `REDECS` como fonte única. Só local; imagens enviadas. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: publicação das artes e mapa clicável da aba Mapa → Previsão

Publicados o Post (modelo A), o carrossel Story (modelo D), a data por extenso e a numeração oficial das REDECs (verificado por leitura: lista de REDECs na nova ordem e data longa nos arquivos do site; sem "Observações"). Em seguida, a pedido do usuário: mapa da aba Mapa → Previsão no modelo do carrossel (balões completos, regiões e balões clicáveis que destacam o cartão ao lado) e número oficial nos cartões da aba Meteorologia → Previsão CEMADEN-RJ. Só frontend, sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: correções do mapa da aba e do carrossel (publicado)

A pedido do usuário, depois do uso em produção: fim do corte no mapa interativo, balões de baixo lado a lado, layout por tamanho de tela (celular no estilo do story, tablet e PC com cartões 2 a 2), botão Story retirado (o carrossel o substitui) e botões Compartilhar e Copiar texto visíveis no carrossel do celular. Só frontend, sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: dia e data no canto do mapa do carrossel (modelo local, não publicado)

O story do carrossel tinha o cabeçalho coberto pelo perfil do Instagram. A pedido do usuário, cabeçalho e rodapé ficaram como estão (a imagem também serve ao Telegram e ao WhatsApp) e o dia da semana e a data foram acrescentados em duas linhas no canto superior esquerdo do mapa (slide 1) e do mapinha (slide 2). Imagens enviadas para aprovação. Sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Previsão: mapa da aba no celular igual ao do carrossel (publicado)

A pedido do usuário, o celular passou a mostrar na aba Mapa → Previsão o mesmo mapa com balões completos do carrossel, na largura toda (antes mostrava só ícones em volta). Só frontend, sem migração.

## 29/10/2026 — Previsão na página pública (publicado)

A pedido do usuário, o mapa de Mapa → Previsão (balões clicáveis e cartões ao lado) entrou na página pública `/publico`. Novo endpoint público somente leitura `GET /api/publico/previsao/` (sem autoria nem datas de edição; testes passando), enviado por SFTP (`api/previsao_publica_views.py` e `api/urls.py`; sem migração), e frontend publicado. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — Página pública fluida para PC, TV, videowall, tablet e celular (publicado)

A página pública parecia uma tela curta (coluna de 1152 px). Agora é fluida, escala em telas acima de 1920 px (TV, videowall, 4K), usa 2 e 4 colunas em telas largas, e a previsão se atualiza sozinha a cada 5 minutos. Verificada localmente em 390, 844×390, 1024×768, 1920×1080 e 3840×2160. Só frontend, sem migração. Detalhes em `previsao-comparacao-telegram.md`.

## 29/10/2026 — NM automático e informativo meteorológico (publicado)

Pedido: automatizar o que não depende de ação do técnico no NM, fazer o informativo meteorológico (F1–F29, fases A–D) e desenhar o modo TV. Publicado no fim do dia (commit 59ca161): migrações 0027 e 0028 aplicadas, backend por SFTP, front no ar; verificado em produção só por leitura (NM automático rodou na 1ª ingestão: 92 mantidos, 0 criados; nenhum dado de teste gravado). **Incidente:** subi o código antes de migrar e o site ficou em 500 por alguns minutos até restaurar os arquivos anteriores; depois migrei e subi de novo. Ordem correta: migrações → `migrate` → código. A importação da planilha NÃO foi feita em produção (pede autorização).
* **NM automático**: `core/nm_automatico.py`, `ConfiguracaoNm`, `AutomacaoNmView`, caronas em `admin_views.py`, sugestão de cota hidrológica, selo "automático". Regras e propostas: `nivel-monitoramento-plancon.md`. 14 testes novos.
* **Informativo meteorológico (fase A + parte das B–D)**: modelos, gerador de texto validado com os informativos reais 168–193, API completa, tela em Produção → Meteorologia, card na página pública, importador `importar_informativos` (simulado sobre a planilha real: 1.813 informativos). Detalhes e o que falta: `informativo-meteorologico.md`.
* Lição de ferramenta: heredoc Python na Bash converte `\n` em quebra real (quebrou duas f-strings); usar `chr(92)` ou arquivo gravado com Write. `openpyxl` instalado no venv local só para a importação.
* Modo TV: desenho apresentado ao usuário para aprovação (não implementado).

## 29/10/2026 (tarde) — Modo TV público e importação do histórico de informativos
* **Modo TV**: página pública `https://cemadenrj.preserve.rio.br/tv/` (sem login, `noindex`). Alterna sozinha entre Nível de Monitoramento, Previsão por regional, Mapas de risco, Informativo vigente (só aparece quando existe um vigente e público) e Sirenes; conteúdo mais alto que a tela rola devagar durante a exibição. Parâmetros no endereço: `?seg=15` (segundos por tela, 4 a 120, padrão 12) e `?telas=nm,previsao,riscos,informativo,sirenes` (escolhe e ordena). Teclado: espaço pausa, setas trocam, F tela cheia. Atualiza os dados a cada 30–60 s, recarrega a página a cada 30 min (pega versão nova) e pede ao navegador para não apagar a tela. Código: `frontend/src/components/ModoTv.tsx`, `frontend/src/app/tv/page.tsx`.
* **Sirenes públicas** (autorizado pelo usuário): `GET /api/publico/sirenes/` (sem login): totais online/offline e as sirenes tocando (nome, município, bairro, ação, desde quando). Sem endereço, coordenadas ou telefones. `api/publico_sirenes_views.py` + 2 testes.
* **Servidor**: o Apache só serve `/tv/` com uma regra no `.htaccess` da raiz (`RewriteRule ^tv/?$ /tv.html [L]`, ao lado da do `/publico`); sem ela dá 403. A regra foi acrescentada por SFTP (cópia em `.htaccess.bak-tv`). **Lembrete:** o `.htaccess` não está no repositório; toda página nova do Next exportado precisa de uma regra assim.
* **Importação do histórico de informativos em produção**: feita com autorização explícita do usuário (1.818 informativos). Detalhes na seção própria de `informativo-meteorologico.md`; relatório de revisão em `informativos-importacao-revisao.csv`.
* Ordem seguida (sem migração nova): código do backend por SFTP → conferir `200` → frontend → regra do `.htaccess`. O Chrome travou nas duas abas (timeout de 45 s); navegar para outra página do site destravou.

## 30/10/2026 — Informativo: fases B a D (apoio ao plantão)
* Backend (sem migração; subido por SFTP, conferido `200`): `core/informativo_apoio.py`, `api/informativo_apoio_views.py`, rotas `informativos/apoio|verificacao|importacao-revisao|radar/imagem`, `emitir`/`chuva_atual`/`hoje` no acompanhamento, sugestão de NM do informativo em `monitoramento/sugestoes`, `informativos` no Resumo 24 h. Frontend: `ApoioChuva`, `Verificacao`, `FilaRevisao`, `TextoLivreGuiado`, `FaixaInformativo` (faixa no Dashboard) e blocos no Resumo 24 h. 106 testes `api core` OK.
* Conferido em produção **só por leitura** (GET): apoio, acompanhamento (já havia o informativo nº 194 vigente, criado pela equipe), fila de revisão (8 pendentes), verificação. Nada foi gravado em produção nesta etapa.
* Detalhes e regras: `informativo-meteorologico.md` (seção "Fases B a D"). Pendente: F14 (recorte do radar com legenda) e F20 (mapa/arte), aguardando aprovação do modelo visual.
* Lição: heredoc na Bash converte `\\n` em quebra de linha real também em arquivos TSX/Python gerados por script (quebrou uma função de inserir frase); para trechos com `\\n` use o Edit. A tela local pede login: criei um usuário de teste só no banco local de teste (nunca em produção).

## Pendências abertas (03/10/2026)

1. ~~Aplicar `sync_sirenes` a cada 2 min no cron~~ — **feito e verificado**.
2. ~~Cron para Macaé/REDEMET/Ecowitt~~ — **criados**; `cemaden_mctic` passou a 5 min; falta investigar quem alterou o cron de sirenes para `*/20`.
3. Validar em campo os códigos de acionamento das sirenes (nomes de 5, 6 e 8) e
   consultar `SireneAcaoTipo` no Admin.
4. Persistir acumulados e valores oficiais das fontes (CEMADEN, Alerta Rio,
   INEA, Niterói) e metadados/QC por leitura (ver `fontes-de-dados.md`).
5. Incluir `ecowitt_paracambi` em `PRECIPITACAO_BUCKET_SOURCES`.
6. **Reavaliar a qualificação de chuva no verão** (limite de suspeito 20 para 10 mm e regra de vizinhança), com mais dados: ver "Calibração dos limites da qualificação" em `fontes-de-dados.md`. Decisão do usuário em 03/10/2026.
7. **Macaé:** 15 das 26 estações internas sem dado; **Plugfield:** 2 estações de Cambuci paradas há meses e lacuna de 20 h em Areal; **Wunderground:** IMARIC14 (contador regrediu) e 15 estações sem dado — ver `redes-sensiveis-plugfield-macae-wunderground.md` §9.
8. **Reconferir Alerta Rio e Niterói em 24-48 h** (96 h oficial × nosso após o `m05`); investigar o intervalo mediano de 60 min do CEMADEN; descobrir quem reescreve o cron de sirenes.
9. **Conferências agendadas** (08/10 10:00 e 10/10 22:00) de Alerta Rio e Niterói; ler `cron_monitor.log` para saber quando (e se) o cron de sirenes mudou; decidir sobre a redundância via GitHub Actions para as sirenes.
10. INMET e REDEMET: validar as novas abas em produção com login (os tokens só existem no servidor).

## 30/10/2026 (noite) — Acompanhamento do informativo em cards
- Pedido: ver no acompanhamento a mensagem do vigente e os últimos enviados, como no aviso de mau tempo (mapa dos ativos + cards dos anteriores do episódio, com notificações e sugestões). Fila de decisão registrada em `informativo-meteorologico.md`.
- Backend (`api/informativo_views.py`) publicado por SFTP, sem migração; front construído sem o bloco "Imagens para enviar" (aguarda OK) e publicado (Failed: 0). Testes: 34 OK.

## 30/10/2026 (noite) — Ajustes do compositor
- Núcleos que se aproximam no texto, botões Raios/Rajadas separados, cinco intensidades novas, botão Limpar. Backend (`core/informativos.py`) e front publicados (Failed: 0, bloco de imagens ainda fora). Testes: 40 OK.

## 30/10/2026 (madrugada) — Protótipo de envio, imagens e validação Idap (NÃO publicado)
- Código local: modelo e migração 0029 (`InformativoEnvio`), regras de Idap, rotas de envio/validação, proxy de radar com REDEMET, imagem do informativo 1:1/4:3/3:4, radar 1:1 com escolha do radar, card no estilo das recomendações. Banco de teste local migrado e semeado (`test_rest.sqlite3`, usuário de teste local). Nada enviado ao servidor.

## 30/10/2026 (manhã) — 2ª rodada do protótipo de envio e imagens (NÃO publicado)
- Ajustes pedidos pelo usuário: compositor intacto + Registrar e Publicar + Fechar edição; arte 3:4 com radar e 1:1 só texto; radar 1:1 no card com seletor e prévia sem rolagem; cabeçalho do painel no radar; card no estilo INMET/mau tempo; popup de validação Idap com as ferramentas do NM; publicar na página pública marcado por padrão (migração 0030). Corrigido bug de exportação com prévia reduzida. Tudo só local.

## 30/10/2026 — Publicado: envio, imagens e validação Idap
- Aprovado pelo usuário. Ordem: migrações 0029/0030 por SFTP → `POST /api/admin/migrate/` (OK) → backend (models, informativos, informativo_envios, informativo_views, informativo_apoio_views, urls) → front (Failed: 0). Verificado em produção só por leitura: acompanhamento devolve `envios` e `episodio`; informativo vigente nº 195 com publicação ainda desmarcada (o padrão novo vale só para os novos).

## 30/10/2026 — Incidente: texto do informativo cortado (MySQL utf8 3 bytes) — corrigido
- Causa e correção em `informativo-meteorologico.md`. Ordem: models.py + migração 0031 por SFTP → migrate (OK) → front. Testes: 47 OK.

## 30/10/2026 — Radares e satélite na imagem; frases removidas; texto de informativo antigo
- Ordem: models.py + migração 0032 por SFTP → migrate (OK; 193/194/195 restaurados, frases removidas) → views → front (Failed: 0). Testes: 67 OK.

## 31/10/2026 — Satélite REDEMET e botão do Mapa (publicado)
- **Correção:** o satélite da REDEMET (realçada/IR/visível) e o do CPTEC são o mesmo recorte do GOES-19 (mesmos limites, -56 a 12,5° de latitude, mesma proporção; a REDEMET tem ~4x menos resolução: 857x787 contra 3738x3426). Eu tratava a REDEMET como Mercator e o recorte do RJ saía deslocado; agora todos os satélites usam latitude linear (`camadaImagem.ts`).
- **Mapa:** o botão "Gerar imagem" virou só o ícone de envio (o mesmo do card do informativo).

## 31/10/2026 — Sistemas atuantes do dia (PUBLICADO, migração 0033)
- **Pedido do usuário:** só o campo de sistemas atuantes, sem mexer no texto nem no cadastro da previsão; ver no Resumo 24 h; calendário também no Resumo 24 h.
- **Dados:** modelo novo `SistemaAtuanteDia` (data única, `sistemas` = códigos do catálogo na ordem escolhida, o primeiro é o principal; `outro` texto livre até 80). Catálogo fixo em `core/sistemas_atuantes.py` (9 itens com cor). Rota `GET/PUT /api/sistemas-atuantes/` (`?data=` devolve o dia, o último registro anterior e o catálogo; `?mes=AAAA-MM` devolve o mês; lista e texto vazios apagam o registro). Testes: `api/test_sistemas_atuantes.py` (4; inclui "não altera o texto geral da previsão").
- **Telas:** formulário (cartão à parte, acima do cadastro da previsão, que não foi alterado) em Meteorologia → Cadastro, com chips, "Outro", data e "Repetir de <dia anterior>"; no Resumo 24 h → Resumo, cartão com os sistemas do dia, o texto geral da previsão (só leitura) e o calendário do mês (cor = sistema principal; dia sem registro cinza).
- **Fora desta entrega (guardado):** campo no aviso meteorológico (módulo ainda não existe), calendário na aba Verificação quando o módulo mensal existir, e conferir com o usuário se faltam sistemas no catálogo.
- **Teste local:** banco de teste, senha de teste do usuário local redefinida; em produção só leitura da rota.

## Sistemas atuantes: data vinculada e aba Mensal (01/11/2026)
- O cartão "Sistemas atuantes" passou para dentro do `PrevisaoForm` (mesma rolagem) e usa a data do cadastro da previsão; não tem mais seletor de dia próprio.
- Resumo 24 h: "Resumo" mantém só sistemas do dia + texto geral; o calendário do mês foi para a nova seção "Mensal" (`SistemasAtuantesMensal`), onde entrarão outras informações mensais.
- Só frontend, publicado por SFTP; sem migração.

## Informativo: texto de outro informativo preso e "Reabrir para edição" (01/11/2026)
- Causa do texto do 200 aparecendo ao abrir o 201: a arte/texto do "Registrar e Publicar" ficava no estado do painel e aparecia sob qualquer aba/informativo. Agora só aparece no compositor do próprio informativo e some ao trocar de aba ou abrir outro.
- Nova ação `POST /api/informativos/<id>/reabrir/` (enviado → revisado) e botão "Reabrir para edição" no compositor. O informativo deixa de ser o vigente até registrar o envio de novo (que atualiza a hora do envio e o torna o vigente). Registrado no histórico. Teste em `test_informativos.py`.

## Informativo: salvar depois de Regerar mantinha o texto antigo (01/11/2026)
- Causa: ao salvar sem texto na requisição, o backend mantém o texto gravado quando ele estava "ajustado à mão"; depois de Regerar, o painel não mandava nada e o texto antigo (de outro informativo) voltava. Agora, com o texto em modo gerado, o painel manda `regenerar_texto: true` ao salvar/registrar. Teste novo em `test_informativos.py`. Só frontend.

## 02/11/2026 — 429 do Apache (2ª vez) e ajustes de tabela/faixa
- Site com HTTP 429 do Apache na manhã de 02/11 (~08:30 BRT), de novo para todas as rotas; voltou sozinho. Texto do chamado HostGator reaproveitado da ocorrência de 18/10 (ver acima), entregue ao usuário.
- Tabela Hidrológica: faltava o `<col>` da coluna "Vazão m³/s" no `colgroup` (cabeçalho com 13 colunas, grupo com 12), o que deslocava todas as larguras e espremia "Atualizado em" (data quebrando letra a letra, linhas altas). Corrigido (`HidrologicaTable.tsx`), data em uma linha, larguras salvas migradas para `larguras-hidrologica-v3`.
- Faixa "Fontes: estações paradas" ganhou botão X (fecha até o resumo mudar ou o navegador fechar; `sessionStorage`).
- Viewport: `minimumScale 0.5`, `maximumScale 5`, `userScalable` explícitos (pinça).

## 02/11/2026 — Wunderground pausado (chave limitada pela IBM)
- Todas as estações do Wunderground paradas desde 29/10. Teste direto na API (2 estações) devolveu `401 "API key is throttled"`. O conector fazia ~12 mil chamadas/dia (127 estações × cron de 15 min, em rajada); limite documentado das chaves PWS gratuitas: ~1.500/dia e 30/min (não confirmado para a chave atual).
- Pausa aplicada: `WUNDERGROUND_PAUSADO` (padrão ligado, `config/settings.py`) faz `fetch_readings` retornar vazio sem chamar a API. Retomar: `WUNDERGROUND_PAUSADO=0` no ambiente do servidor ou trocar o padrão. O cron continua rodando (só não chama a IBM).
- Opções em estudo pelo usuário: aguardar o desbloqueio; reduzir chamadas (≈12 estações por rodada, rodízio) ; chave nova/paga no Weather Company.

## 03/11/2026 — Wunderground retomado (novos termos aceitos, chave trocada) e atribuição
- **Causa do bloqueio:** os termos de uso do Weather Underground/The Weather Company (atualizados em 16/04/2026) precisaram ser aceitos de novo na conta do CEMADEN-RJ; o gráfico de uso da chave mostrou 10–14 mil chamadas/dia com sucesso até 28/10 e falha total de 30/10 a 31/10. O limite de chamadas não era o motivo. Depois de aceitar os termos, o usuário gerou/trocou a chave no `.env`.
- **Teste (1 estação):** endpoint atual `/v2/pws/observations/current` = 200 com dado novo; endpoint novo da documentação `/pws-api/observations/current-conditions` = 401 "apikey is not authorized for this product" (a chave não tem esse produto). O conector continua no endpoint atual.
- **Leitura dos termos (Seção 18, chave de dados da estação):** uso pessoal e não comercial; atribuição obrigatória ("Data provided by Weather Underground"); proibido alterar o dado ou redistribuir; a TWC pode suspender/auditar sem aviso. Uso do CEMADEN-RJ: apoio interno à decisão de especialistas em emergência e desastres, estações majoritariamente de Defesas Civis municipais; nada é exposto sem login.
- **Exposição pública conferida:** as únicas rotas sem login são `publico/monitoramento`, `publico/previsao`, `publico/informativo` e `publico/sirenes` (as demais exigem sessão, `DEFAULT_PERMISSION_CLASSES = IsAuthenticated`); `/tv` só lê `publico/*`; `/estacao` usa a API autenticada; o texto público do informativo é redigido pelos especialistas. Nenhuma leitura do Wunderground aparece sem login.
- **Atribuição:** rodapé da exportação de Ventos = "Fonte: INMET, REDEMET, Plugfield, CEMADEN-RJ, Data provided by Weather Underground"; histórico de estação do Wunderground exporta "Data provided by Weather Underground"; nota da aba Wunderground ganhou a frase.
- **Retomada:** chave do servidor (`cemadenrj_backend/.env`, só a linha `WUNDERGROUND_API_KEY`) igualada à do `.env` local, com cópia `.env.bak-20261103`; padrão `WUNDERGROUND_PAUSADO` passou a "0" (`config/settings.py`, por SFTP); front publicado. Ritmo mantido (127 estações, cron `4-59/15`).

## 03/11/2026 (tarde) — Wunderground 15/30 min, nomes curtos das fontes, larguras individuais, mapa
- **Wunderground (opção 1):** colunas "15min" e "30min" na aba DCM/Wunderground = última e duas últimas coletas (a fonte é coletada a cada 15 min; sem coleta nos últimos 20/35 min = sem dado, nunca 0,0). Sem chamadas extras à API. Backend: `acumulado_coleta1_mm`/`acumulado_coleta2_mm` em `_calcular_precipitacao` e `nosso.m15`/`nosso.m30` na rota `rede`. Verificado em produção: 89–90 das 121 estações com valor. **O endpoint de 5 min (`observations/all/1day`) respondeu 401 "API key is throttled" a partir de 03:10 (o `current` segue 200); a troca para ele ficou suspensa.**
- **Nomes curtos das fontes** nas telas (os nomes completos seguem no /admin): AlertaRio, ANA, CEMADEN/MCTIC, CEMADEN-RJ, DC Paracambi, DC Macaé, DC Niterói, INEA, INMET, DCM/Plugfield, DCM/Wunderground (+ REDEMET). `SOURCE_LABELS`/`nomeFonte()` em `lib/api.ts`; abas, tabelas, faixa de fontes.
- **Larguras de coluna individuais** (antes as janelas de chuva compartilhavam uma só largura): `useColumnWidths` ganhou `colW(base, coluna)`; `resetWidth` remove ajustes por coluna. Tabelas: Rede (todas as abas), Precipitação, Hidrológica, CEMADEN/MCTIC e Meteorológicos.
- **Mapa:** opção "Mostrar estações atrasadas" (Opções > Camada das estações); desmarcada, esconde só as atrasadas (regra `getDelayStatus` por fonte; sirenes inativas) em todos os modos.

## 03/11/2026 (noite) — Cotas (INEA/SGB), bacia do Muriaé e REDEC Noroeste
- **Fonte dos dados do SGB/CPRM (SACE):** `sace.sgb.gov.br/niveis/` — por estação `api/dados/muriae_<pm>_cota.csv` e `_chuva.csv` (15 min), `relatorio.php?...&pm=&s=&sr=` (cotas de referência), `api/bacias/bacia_muriae_shape.json` e `api/hidrografias/hidrografia_muriae_shape.json` (contorno e rios). Sete estações: São Fidélis 58880001 (sem cotas publicadas), Patrocínio do Muriaé 58920000 (MG), Carangola 58930000 (MG), Porciúncula 58934000 (sem cotas; parada desde 30/09), Itaperuna 58940000, Cardoso Moreira 58960000, Campos 58974000.
- **ANA/SGB com cotas:** `COTAS_SACE` em `ana_hidroweb.py` (atenção/alerta/inundação em cm: 58920000 = 400/450/500, 58930000 = 200/300/390, 58940000 = 290/340/400, 58960000 = 300/500/750, 58974000 = 800/900/1.040); `pos_ingestao` cria a cota só se a estação ainda não tem (ajuste do Admin nunca é sobrescrito). O gráfico (cotagrama) já desenhava as linhas a partir de `CotaHidrologica`; faltava a linha cadastrada.
- **Estações de MG incluídas:** `EXTRAS_PADRAO = "58920000,58930000"` (padrão de `ANA_HIDRO_INCLUIR`); o inventário em cache passa a ser refeito quando falta algum extra; correção: `inventario()` devolvia a própria lista (mutada ao anexar extras). Front: `Patrocínio do Muriaé` e `Carangola` → REDEC NOROESTE em `fetchMunicipioRedecMap`.
- **Cotas do INEA conferidas com a página oficial** (`alertadecheias.inea.rj.gov.br/alertadecheias/graficos<código sem os 2 últimos dígitos>.html`: "Cota de 80%" e "Cota de transbordamento"): das 74 estações, só divergiam Rio das Flores (planilha 355 cm; INEA 287) e Unifeso (297; INEA 196); São José do Ribeirão (540), Comari (380) e Acari (440) não tinham cota. Migração `core.0034_cotas_inea_conferidas` (alerta = 80%, atenção = 60% do transbordo, mesma proporção da planilha; não sobrescreve cota editada à mão). Aplicada em produção; Acari não existe no banco de produção.
- **Definições das cotas** (SACE) nos balões das legendas (tabela Hidrológico e mapa) — `COTA_DEFINICOES`. "Seca extrema" do SACE não foi adotada (sem cotas numéricas publicadas).
- **Mapa "Rios e Cotas":** contorno e rios da bacia do Muriaé (SGB) em `public/geo/` com opção "Mostrar bacia e rios (Muriaé)". Outras bacias do RJ exigem outro conjunto de dados.

## 03/11/2026 (manhã) — Produção da Meteorologia: calendário de chuva, limiares, acumulados, aviso, L.O. e checklist
- **Pedido (8 itens):** calendário de dias com chuva ≥ 10 mm no Resumo → Mensal (com filtro por REDEC); aviso da previsão passou de 15 h 30 para 16 h; alertas de limiar (chuva > 25 mm/h, 3+ estações com 40 mm/24 h, umidade < 30 %); Suporte de Meteorologia (só local); arte dos 10 maiores acumulados (base 06 h, modelo do anexo); aviso meteorológico próprio com arte, vigência e SMS Idap; livro de ocorrências; checklist do plantão compartilhado.
- **Backend:** migração `0035_meteorologia_producao` (`AvisoMeteorologico`, `OcorrenciaPlantao`, `ItemPlantao`, `ConfiguracaoPlantao`); `core/plantao.py` (itens e horários do protocolo); `api/meteorologia_views.py` (acumulados, calendário, limiares, avisos, checklist, livro); rotas em `api/urls.py`; Admin registrado. Testes `api/test_meteorologia.py` (19); suíte completa 149 OK.
- **Frontend:** `lib/producaoMet.ts`; `components/producao/*` (Plantão, Acumulados, Aviso, Livro, FaixaLimiares, ChuvaCalendario, MetProducao; arte e Suporte atrás de `NEXT_PUBLIC_MET_EXPERIMENTAL`); `ProducaoHub` passou a abrir "Meteorologia" com sub-abas; faixa de limiares e calendário no Resumo 24 h.
- **Cuidados:** Weather Underground fora da arte pública; destinatários do e-mail do L.O. em Admin (não no código); artes só locais até aprovação do modelo (enviadas ao usuário); nada gravado em produção durante os testes (banco SQLite de teste).
- Detalhes e decisões em aberto: `docs/meteorologia-producao.md`; proposta do Suporte: `docs/suporte-meteorologia-proposta.md`.

## 03/11/2026 - Cadastro da previsao: uma area de rolagem so

O cartao de Sistemas atuantes, o formulario da previsao e o Texto geral agora ficam dentro de um unico contêiner (largura maxima igual, rolagem unica, folga no fim para alcançar a caixa do texto geral em qualquer tela). Arquivos: `PrevisaoForm.tsx`, `SistemasAtuantesForm.tsx`. Front publicado por SFTP (108 arquivos, 0 falhas), sem a arte e sem o Suporte. Se a tela antiga persistir, é o service worker: Ctrl+F5 / limpar dados do site.

## 03/11/2026 - Botao do Sistemas atuantes no padrao da previsao

`SistemasAtuantesForm.tsx`: botao "Salvar sistema" com icone, cor sedec-600, a direita, igual ao "Salvar previsao". Front publicado por SFTP sem a arte/Suporte.

## 04/11/2026 - Carga dos sistemas atuantes de 2026 (planilha da equipe)

Importados 277 dias (01/01 a 30/10/2026) da planilha "Sistemas meteorologicos atuantes - 2026" pelo endpoint `PUT /api/sistemas-atuantes/` (sessao logada, sem tocar em registros existentes). Dias em branco na planilha nao foram criados. Textos mapeados ao catalogo (ordem do texto = principal); "Aproximacao de frente fria" (09/08 e 04/09) e "Cavado" (29/10) foram para o texto livre. Ja existiam e foram mantidos: 31/10 (painel: Areas de instabilidade; planilha: Baixa pressao + Transporte de umidade) e 01 a 04/11. Mapeamento: `scratchpad/sistemas_2026.py` (nao versionado).

## 04/11/2026 - Base de conhecimento do Livro de ocorrencias

Lidos os 27 e-mails "Ocorrencias Gerais" (05/10 a 03/11) da caixa do usuario (somente leitura). Gerado `docs/livro-ocorrencias-base-conhecimento.md` (formato real, catalogo de linhas, horarios reais x checklist, erros, plano de automacao, tabela por turno). Nada foi implementado; sem enderecos de e-mail no documento. Arquivo apenas local, sem commit/push (aguarda decisao do usuario).

## 04/11/2026 - Verificacao, relatorio de sistemas atuantes e Cavado

* Cavado no catalogo de sistemas atuantes (cor #C4A484); registro de 29/10 convertido de texto livre para "Cavado" em producao.
* Relatorio de sistemas atuantes (`/api/sistemas-atuantes/relatorio/`, Producao > Meteorologia > Sistemas atuantes; mensal/anual, sintetico/analitico, copiar, MD, XLSX, PNG). Artefato com a analise de 2026 publicado.
* Verificacao Previsto x Observado (migracao 0036, `core/verificacao.py`, carona no cron, tela em Producao > Meteorologia > Verificacao). Historico gravado de 01/01 a 03/11 pelo endpoint admin; so setembro em diante tem dados do painel. Detalhes em `docs/verificacao.md`.
* Lista de tarefas (L.O. x e-mails reais; e-mail da recomendacao) em `docs/lista-de-tarefas.md`.
* Backend por SFTP + migrate; front publicado (109 arquivos, 0 falhas) sem arte/Suporte.

## 05/11/2026 - Alerta falso "Chuva forte em Capital"

Causa: estacao do Wunderground ("Rio de Janeiro") com 25,1 mm em 1 h, reprovada no controle de qualidade da fonte (qcStatus 0, leitura marcada suspeita), entrou em `chuva_atual_por_redec` e disparou "Emitir informativo agora". Correcao: `core/informativo_apoio.py` ignora estacoes com leitura suspeita/invalida nas ultimas 24 h; teste novo. Publicado por SFTP (sem migracao).

## 05/11/2026 — Wunderground "parado" (diagnóstico)
* Sintoma: faixa "110 estações paradas > 4 h". Consulta a `/api/fontes/saude/`: a coleta roda (última há ~3 min), mas as 100 estações com dado pararam de gravar leituras ~01h04 local (5,5 h); 21 sem dado em 48 h.
* O conector engolia falhas HTTP (só log, que o cron descarta). Alteração em `ingestion/connectors/wunderground.py`: conta os códigos HTTP da rodada e, se não houver leitura alguma, grava o resumo em `Source.last_ingest_error` (aparece na saúde das fontes). Publicado por SFTP, sem migração.
* Resultado do diagnóstico (09h49 UTC): **401 em todas as 121 chamadas** (`observations/current`). A coleta roda, mas a chave é recusada desde ~01h04 local de 05/11. Conector passou a gravar também o início do corpo da resposta no erro, para distinguir "throttled" de "chave inválida/termos".

## 05/11/2026 — Macaé: 26 estações no painel × 43 no portal
* Consulta somente leitura ao portal (login de serviço, rodada local): 43 estações listadas; 24 "internas" (6 online) e 19 "weather.com" = estações pessoais do Wunderground repassadas pelo portal (15 online). O "21 online" do usuário = 6 + 15.
* O conector Macaé ignora de propósito as "weather.com" (cobertas pelo conector Wunderground), e o Wunderground está com 401 desde ~01h04 de 05/11. Por isso só 7 estações de Macaé aparecem ativas.
* Nova ação somente leitura `macae_portal` em `/api/admin/run/` (publicada; exige o segredo, não usada em produção).
* **Feito (pedido do usuário):** as 18 estações PWS que o portal de Macaé repassa passam a ser coletadas pelo conector `macae_ufrj` (leitura atual + histórico por minuto + acumulados oficiais; chaves de API do cadastro removidas do que é gravado). As 12 que já existiam no Wunderground foram MOVIDAS (histórico preservado; chuva por minuto só continua de onde parou) e saíram de `STATIONS_RJ` (`MIGRADAS_PARA_MACAE`): Wunderground faz 109 chamadas por rodada em vez de 121. Duplicatas do portal (mesma PWS com dois nomes) são ignoradas.
* Confirmação em produção (10h35 UTC): Macaé 44 estações, 21 ativas (= 21 online no portal). Wunderground: erro "API key is throttled" (chave limitada por volume).

## 05/11/2026 — Wunderground a cada 2 h (cota da chave) e janelas curtas em Macaé
* Gráfico de uso da chave (TWC): ~1,5 mil chamadas bem-sucedidas/dia; o resto, falhas (chave "throttled"). Antes de 29/10 a mesma chave aguentava ~12 mil/dia.
* **Wunderground:** rodízio — cada estação é lida 1 vez a cada 8 rodadas de 15 min (2 h) → ~109 × 12 ≈ 1,3 mil chamadas/dia; sem chamadas extras de recuperação (`MAX_LACUNAS_POR_RODADA = 0`). Tolerância de "atrasada" 3 h (`TOLERANCIA_ATRASO_H` e `LIMITE_ATRASO_H_POR_FONTE`), estação "parada" só após 6 h (`PARADA_APOS_H_POR_FONTE`); colunas 15/30 min saíram da aba Wunderground; legenda "atualização a cada 2 h" nas tabelas Precipitação, Meteorologia, Ventos e Wunderground e no banner de saúde.
* **Macaé:** colunas 5/10/15/30 min (nossas), somando a chuva por minuto já gravada, até o último minuto gravado; sem minuto nos últimos 25 min = sem dado. Front e backend publicados.
* Possível próximo passo (não feito, proposta 2/3): coleta a cada 15 min onde estiver chovendo + teto diário de 1,4 mil.

## 05/11/2026 — Verificação e Sistemas atuantes no Resumo; heatmap dos índices; planilha de sistemas atualizada
* Sub-abas **Verificação** e **Sistemas atuantes** saíram de Produção → Meteorologia e foram para **Resumo 24 h** (`ResumoPanel.tsx`).
* Aba Índices (Wilks): mapa de calor (Acurácia, CSI, FAR, POD por REDEC + Total, mês e ano; escala 0–1 por magnitude; opção "inverter o FAR"; legenda "FAR: quanto menor, melhor") e gráfico de barras da razão (a+d)/(b+c) por REDEC, com linha em R = 1 e leitura R<1 / =1 / >1, a pedido da meteorologia. Tabelas continuam abaixo.
* Sistemas atuantes: planilha reconferida; 23 dias antes em branco gravados (17/04, 20/04, 01/05, 10/05, 19/05, 27/05, 04/06, 12/06, 16/06, 18/06, 20/06, 24/06, 26/06, 27/06, 15/08, 22/08, 23/08, 03/09, 16/09, 25/09, 26/09, 27/09, 22/10). 31/10 e 05/11 já estavam corretos no painel (31/10 = Baixa pressão + Transporte de umidade). Ainda em branco na planilha: 31/05, 30/08 e 31/08.

## 07/11/2026 — Avisos meteorológicos: histórico de 2026 importado e numeração corrigida
* **Problema:** o módulo de avisos (migração 0035) entrou sem os avisos já emitidos no ano. O sistema reservou o nº 1 (04/11, cancelado "gerado errado") e o nº 2 (rascunho de 07/11), que na prática já eram o 01 e o 02 de janeiro/fevereiro.
* **Fonte:** pasta "2026" do Drive (`avisos_emitidos_<mês>.docx`; só têm as artes, em imagem). Lidos e transcritos nº **01** (17/01), **02** (04/02), **03** (20/02), **04** (06/08, vendaval), **05** (15/08) e **08** (14/09). Sistemas atuantes ligados ao catálogo (ex.: "canal de umidade" → `transporte_umidade`); texto fiel à arte, com negrito `**`.
* **Importação:** `core/importacao_avisos.py` + `POST /api/admin/importar-avisos-meteorologicos/` (superusuário logado; `{"dry_run": true}` simula). Repetível; nunca sobrescreve aviso emitido diferente. O rascunho que ocupava o nº 2 foi renumerado para o **nº 9** (conteúdo preservado); o cancelado de 04/11 ficou com número 0 (nunca apagado). Executado em produção (simulação antes) — resultado: 6 emitidos + rascunho nº 9 + cancelado nº 0.
* **Lacunas:** **06 e 07** não estão nas pastas do Drive (e nada após o 08, de 14/09) — não foram inventados; o próximo número livre depois do rascunho é o 10. Para incluir os que faltam, basta acrescentar em `AVISOS` e repetir a importação.
* Testes: `ImportacaoAvisosTest` (5) em `api/test_meteorologia.py`; suíte de meteorologia 24 OK. Sem migração.

## 07/11/2026 (complemento) — Canal de umidade no catálogo; avisos 06 e 07 incluídos
* **Catálogo de sistemas atuantes:** novo item **Canal de umidade** (`canal_umidade`, cor #4FB8C9), pedido da equipe de meteorologia (`core/sistemas_atuantes.py`). Vale para o formulário, o calendário e o relatório de Sistemas atuantes. O aviso nº 01/2026, antes ligado a "Transporte de umidade", passou a usar o Canal de umidade (a importação corrige os sistemas dos avisos que ela mesma importou).
* **Avisos que faltavam:** nº **06** (21/08 09h → 22/08 06h, frente fria) e nº **07** (01/09 12h → 02/09 09h, frente fria + baixa pressão), enviados pelo usuário em texto e arte. Sem lacunas na numeração de 2026: 01 a 08 emitidos, **nº 9 = rascunho de hoje**, próximo livre = 10.
* Testes: 30 OK (meteorologia + sistemas atuantes; o teste do catálogo passou de 10 para 11 itens). Sem migração.

## 07/11/2026 - Avisos de 2024 e 2025 e sistemas atuantes de 2024 e 2025 importados; avisos no publico/TV (front pendente de OK)

- **Sistemas atuantes:** planilhas "Sistemas meteorologicos atuantes 2024" (xlsx) e "2025" (Google Sheets) mapeadas ao catalogo e gravadas por `PUT /api/sistemas-atuantes/` (sessao logada, nenhum dia existia antes): **363 dias de 2024 e 343 de 2025**, conferidos por contagem. Dias em branco na planilha nao foram criados (2024: 29/10, 30/09, 30/11; 2025: 31/01, 26-27/04, varios dias de out. e 11/11 e 25/11). Fora do catalogo foi para o texto livre: "Aproximacao de frente fria", "Ciclone (extratropical) sobre o oceano / no oceano", "Frente estacionaria", "Ventos em niveis medios". Mapeamento em `scratchpad/sistemas_2425.py` (nao versionado).
- **Avisos meteorologicos:** artes das pastas "Avisos 2024" e "Avisos 2025" do Drive (docx so com imagens) transcritas em `backend/core/importacao_avisos_historico.py` e gravadas pelo endpoint de superusuario `POST /api/admin/importar-avisos-meteorologicos/` com `{"ano": 2024|2025, "dry_run": ...}` (repetivel, nunca sobrescreve aviso diferente). **2024: 20 avisos (lacunas 15 e 16); 2025: 16 avisos (lacunas 01, 06 e 17).** Sistema fora do catalogo (massa de ar polar, ressaca, ciclone extratropical) entrou no fim do texto como "Sistema atuante: ...". O "Aviso de Mau Tempo n 674/2025" (Marinha) nao e aviso do CEMADEN e nao entrou. 2026 intacto.
- **Backend publicado:** `GET /api/publico/avisos/` (sem login; so emitido e dentro da vigencia; sem Idap/historico). Teste em `api/test_meteorologia.py`.
- **Front (so local, aguardando OK do modelo visual):** card de aviso em 1o na pagina publica e na TV (tela "avisos", antes de todas, so enquanto vigente); Resumo 24 h ganhou a aba "Acompanhamento" (primeira e padrao) com avisos vigentes + informativo vigente (o acompanhamento saiu de Producao > Informativo) + recomendacoes de alarme das ultimas 24 h. Arquivos: `AvisosVigentes.tsx`, `AcompanhamentoGeral.tsx`, `RecomendacoesAtivas.tsx`, `lib/avisosPublicos.ts`, `ModoTv.tsx`, `PublicoMonitoramento.tsx`, `ResumoPanel.tsx`, `informativo/InformativoPanel.tsx`, `informativo/CardInformativo.tsx`.

## 08/11/2026 - Front publicado: aviso na pagina publica e na TV; Acompanhamento do Nowcasting no Resumo

Aprovado pelo usuario apos ver o modelo local (cards lado a lado, aviso sempre em 1o, mapa com aviso e recomendacao). **Publicado por SFTP (110 arquivos, 0 falhas), sem a arte e sem o Suporte** (build com stubs; `grep "SIGA NOSSAS REDES" out` = 0).
- `/publico`: card do aviso meteorologico vigente em primeiro, laranja, antes de tudo; some quando a vigencia acaba. `/tv`: tela "avisos" em 1o lugar, so enquanto houver aviso vigente.
- Resumo 24 h: nova aba **Acompanhamento** (primeira e padrao), titulo "Acompanhamento do Nowcasting": mapa (contorno laranja tracejado nas REDECs do aviso; municipios com recomendacao contornados pela probabilidade) + grade "Vigente agora" com aviso(s) em primeiro, informativo vigente e uma recomendacao de alarme por card (ultimas 24 h). A barra Dia/Atualizar/Copiar resumo fica escondida nesta aba. O "Acompanhamento" saiu de Producao > Informativo.
- Producao > Informativo > Historico: botao **Cancelar** ao lado de Abrir e Duplicar (pede o motivo; nao apaga).
- Teste local: backend Django com sqlite de teste e dados inventados (`scratchpad/seed_resumo.py`), nada de producao.

## 08/11/2026 - Alerta Rio parado por 14 h: GeoJSON de estacoes (data.rio) fora do ar

- **Sintoma:** faixa "1 fonte atrasada (AlertaRio)" e as 33 estacoes paradas; ultima coleta 07/11 23:02 (horario local).
- **Causa:** `AlertaRioConnector.fetch_stations` baixava a lista de estacoes do `www.data.rio` (GeoJSON) em toda rodada; o servidor deu timeout (30 s) e o `run()` do conector aborta a rodada inteira se essa lista falha, entao nenhuma leitura entrava. O feed de chuva em si (websempre.rio.rj.gov.br) nao era o problema.
- **Correcao (publicada por SFTP, sem migracao):** timeout de 15 s e, se o GeoJSON falhar, usa as estacoes ja gravadas (`_estacoes_gravadas`); so falha de verdade se nao houver nenhuma gravada. Teste `api/test_alerta_rio_conector.py` (2). Conferido em producao: proxima rodada do cron (16:47 UTC) coletou, 33 estacoes ativas, sem erro.
- **Lacuna de dados:** nao ha leituras de chuva do Alerta Rio entre ~23:02 de 07/11 e ~13:47 de 08/11 (nossas colunas Calc 24 h/96 h ficam abaixo ate a janela passar; as colunas oficiais vem do feed e estao corretas).

## 12/11/2026 - NM automatico: teto NM 3, desce na hora e humano vale 3 h (migracao 0037)

Pedido do usuario. **Publicado** (migracao 0037 aplicada, backend por SFTP, front com o texto novo, 110 arquivos).
- **Teto NM 3:** `ConfiguracaoNm.nivel_maximo_auto` agora padrao 3 e a migracao 0037 ajustou a linha existente (era 2). Risco alto/muito alto em algum mapa = NM 3 automatico. NM 4/5 continuam nunca automaticos.
- **Sem histerese:** o NM automatico acompanha o risco na hora, para cima e para baixo (sem nenhum risco alto o NM 3 volta a NM 2; moderado = 2, baixo = 1, muito baixo = 0).
- **Humano vale 3 h:** nivel lancado por plantonista fica protegido por 3 h desde a ultima atualizacao humana (qualquer NM; antes dependia da vigencia de 24 h / 6 h no NM 0-1). Passadas as 3 h sem atualizar, vence e entra o nivel calculado dos mapas de risco, mesmo que rebaixe. Lancar de novo recomeca as 3 h. **Atencao:** vale tambem para NM 4 e 5 lancados por humano.
- Ao aplicar em producao: 15 municipios com risco alto subiram de NM 2 para NM 3 (antes: 36 NM 2 / 10 NM 1; depois: 21 NM 2 / 15 NM 3 / 10 NM 1). Testes: `api/test_nm_automatico.py` (16) + `test_monitoramento` = 24 OK.
- Tela Produção > Pendências: texto das regras atualizado; API `GET /api/monitoramento/automatico/` ganhou `regras.humano_expira_h` (e `histerese_baixar_h` = 0).

## 12/11/2026 - Tabelas de Dados se atualizam sozinhas e mostram a hora do dado; NM 4/5 seguem a regra de 3 h

- **Pedido do usuario:** entender por que mapa, CEMADEN/MCTIC e Precipitacao mostravam valores diferentes (a tabela CEMADEN/MCTIC estava parada em 22:30, as outras ja em 23:00: as tabelas de Dados carregavam so na 1a abertura da sub-aba). **Publicado:** todas as tabelas de Dados (Precipitacao, CEMADEN/MCTIC, redes, Hidrologicos, Meteorologicos, Ventos) recarregam a cada 5 min enquanto a aba esta aberta e visivel (mesma rotina do "Atualizar agora"; Flood Hub tem a propria). O texto de status mostra "dados de HH:MM · há N min · tabela atualizada às HH:MM" (com aviso se a tabela passa de 7 min sem recarregar). A hora do dado ignora horas no futuro: 9 estacoes do CEMADEN/MCTIC chegaram com leitura ate +53 min (relogio/feed da fonte; nao corrigido).
- **NM 4 e 5:** o usuario confirmou manter a regra de 3 h tambem para NM 4/5 lancados por humano (sem excecao).
- **Base de conhecimento do L.O.** (`docs/livro-ocorrencias-base-conhecimento.md`): a pedido, passa a ficar no repositorio (todas as bases de conhecimento ficam versionadas; nao ha regra em contrario — a nota de 04/11 "apenas local" era cautela minha, nao uma regra).

## 13/11/2026 - Usuarios no Django admin: ativar/desativar e trocar papel na lista

- **Pedido do usuario:** "nao consigo habilitar o usuario guijarro, ela esta como nao membro" e poder fazer isso no admin do Django.
- **Conferido em producao (so leitura, pelo /admin/ logado):** guijarro = **ativo**, operador (nao superusuario), **nao membro da equipe** (is_staff = nao), ultimo login 22/10/2026, senha com hash valido. "Membro da equipe" so serve para entrar no /admin/; operador nao precisa e ja entra no painel. Nada foi alterado na conta dele.
- **Publicado (`core/admin.py`, sem migracao):** `UsuarioAdmin` com colunas Papel no painel (Administrador/Operador), Ativo (editavel direto na lista), Membro da equipe, Superusuario e Ultimo login; filtros; acoes em massa "Ativar", "Desativar", "Tornar administrador" (superusuario + equipe + ativo) e "Tornar operador". A propria conta fica de fora de desativar/rebaixar. Testes `api/test_admin_usuarios.py` (4).

## 13/11/2026 - Login do painel tolera maiuscula/minuscula e espaco no usuario

guijarro (operador ativo, senha com hash valido) nao conseguia entrar com a senha. Sem como saber a senha dele, o caminho e redefinir em /admin/auth/user/3/password/. Alem disso o login (`api/auth_views.py`) agora tira espacos do usuario e aceita grafia diferente em maiuscula/minuscula quando so existe um usuario assim (o Django diferencia "Guijarro" de "guijarro"). Senha errada e usuario inativo continuam barrados. Testes `api/test_login_usuario.py` (4). Publicado por SFTP, sem migracao.

## 13/11/2026 - Corrigido: NM lancado por humano era sobrescrito pela automacao (Rio das Ostras, NM 4)

- **Ocorrencia:** NM 4 (Severo) lancado por anthony em Rio das Ostras as 15:08 (BRT), vigencia 2 h, voltou para NM 2 as 15:11 por "Sistema (automatico)".
- **Causa:** `registrar` (api/monitoramento_views.py) gravava o `NivelMonitoramento` com `update_or_create(defaults={nivel, vigencia_ate, registro})` SEM `origem`; num municipio que ja estava com NM automatico a linha continuava `origem="automatico"`, entao a automacao nao a via como nivel humano. Desde 29/10 isso ficava escondido porque a automacao so descia apos 3 h do ultimo update; ao tirar a espera (12/11, pedido do usuario) o defeito apareceu. Os testes antigos criavam a linha ja com origem humana, por isso nao pegaram.
- **Correcao (publicada por SFTP, sem migracao):** o lancamento humano passa a gravar `origem="humano"`. Teste de regressao em `api/test_nm_automatico.py` (lanca NM 4 sobre NM 2 automatico; 3 min depois continua 4 humano; so depois de 3 h entra o do sistema). Conferido no historico: foi o unico lancamento humano afetado desde 12/11. O NM 4 de Rio das Ostras precisa ser lancado de novo pelo plantonista.

## 17/11/2026 - Plugfield (Guapimirim): chuva do dia duplicada na virada do dia

- **Sintoma:** leituras "absurdas" nas estacoes Plugfield de Guapimirim (acumulado de 24 h e do mes muito acima do oficial: ex. 2065 Paroquia, mes 350 mm contra 246 oficial; 24 h 202 mm com a fonte mostrando 0,1 mm hoje).
- **Causa:** `bucket_from_running_daily_detalhe` (ingestao `ingestion/connectors/base.py`, usada por Plugfield, Wunderground e Ecowitt Paracambi) calculava o "hoje" pelo horario da COLETA e nao pelo da leitura. Quando a ultima atualizacao do aparelho antes da meia-noite (ex.: 23:58) era coletada depois das 00h, a soma do dia vinha zerada e o total corrido do dia anterior (que a fonte ainda mostra) virava um balde novo: a chuva do dia inteira contada de novo, gravada as 23:58. Em 16/11 foram +101,6 mm (2065 Paroquia) e +97,5 mm (Defesa Civil Guapimirim).
- **Alcance (varredura de 01 a 17/11 por API):** 13 baldes duplicados no Plugfield (Guapimirim 9, Engenheiro Paulo de Frontin 3, Rio Claro 1), de 1,2 a 101,6 mm; no Wunderground 1 caso duvidoso (Nova Friburgo, 0,8 mm, 11/11 23:32). Nao existia na fonte, so na nossa soma.
- **Correcao publicada (SFTP, sem migracao):** o dia passa a ser o da leitura (`referencia`) e a soma do dia fica entre 00h e 24h daquele dia. Os 3 conectores passam o horario da leitura. Teste `api/test_bucket_diario.py` (4).
- **Pendente (decisao do usuario):** remover os baldes duplicados ja gravados (lista na conversa) para corrigir acumulados de 24 h/mes.

## 17/11/2026 - Limpeza dos baldes duplicados do Plugfield (autorizada)

13 leituras de chuva duplicadas na virada do dia apagadas (Guapimirim 9, Eng. Paulo de Frontin 3, Rio Claro 1; 1,2 a 101,6 mm), pela ferramenta `POST /api/admin/limpar-baldes-duplicados/` (`core/limpeza_baldes.py`, superusuario, `dry_run` por padrao; simulacao antes = 13, depois = 0). Lista completa e antes/depois em `docs/limpeza-baldes-duplicados-17-11-2026.md`. Acumulado do mes das estacoes de Guapimirim voltou a bater com o oficial, exceto a 1999 (Defesa Civil Guapimirim), que ainda tem ~23,5 mm a mais (outra causa, a investigar).

## 17/11/2026 - Estacao 1999 (Defesa Civil Guapimirim): avaliada e corrigida

Excesso de 23,5 mm no mes era 1 balde duplicado (07/11 22:59, 29,3 mm = total do dia de novo; mesmo defeito da virada do dia, fora da janela 23:30-24:00). Ferramenta de limpeza ganhou `modo: "total_corrido"` (confere `rainDay` do raw_payload, qualquer hora, `external_id`); apagado 1 registro (id 6935472). Mes 272,5 -> 243,2 mm (oficial 249,0; o resto, ~5,8 mm, e diferenca interna da Plugfield entre `rainDay` e `/data/daily` em 07/11). Detalhes e os 16 outros casos nao apagados (25-30/10 e 07/11) em `docs/limpeza-baldes-duplicados-17-11-2026.md`.

## 17/11/2026 — Reconciliação automática de baldes duplicados
- Criada a tabela `BaldeCorrigido` (migração 0038, aplicada via /api/admin/migrate/) e `limpeza_baldes.reconciliar`/`reconciliar_se_for_hora`; carona no cron `ingest plugfield` (1x/30 min). Código subido por SFTP (models, admin, limpeza_baldes, admin_views). Verificado em produção: simulação retornou 0 achados, site ok.

## 19/11/2026 — Gatilhos de sirene: "acionado" só no gatilho atingido
- `core/gatilhos.aplicar_estado_real` marcava os 4 gatilhos como "acionado" quando a sirene tocava, e o botão Recomendar saía com I+II+III+IV. Agora só o gatilho já em "obrigatório" (≥110 %) vira "acionado"; os demais mantêm o status calculado; sirene tocando sem gatilho atingido não gera gatilho. Teste `api/test_gatilhos_acionado.py`. Subido por SFTP (só `core/gatilhos.py`, sem migração). Verificado: Barroso 1, Catarcione 1 e Granja Spinelli 1 (tocando, chuva 1h de 0,8 a 2,2 mm) passaram a ter os 4 gatilhos vazios.

## 19/11/2026 — Faixas do topo fechaveis e sub-abas da Meteorologia compactas
- Novo `FaixaFechavel` (frontend): botão X, fechamento só no navegador (sessionStorage); volta se o conteúdo mudar ou, nos avisos de segurança, depois do tempo indicado. Aplicado em: sirenes desatualizadas (volta em 15 min), sirenes tocando (muda o conjunto ou 30 min), informativo vigente (muda o número) e "emitir informativo" (alta urgência volta em 30 min; "considere" volta se o motivo mudar). A faixa de fontes paradas e o aviso das 16 h já tinham fechar/adiar.
- Sub-abas da Meteorologia: linha única, só a aba ativa mostra o nome abaixo de 1280 px (as outras ficam com ícone + dica). Build com stubs da arte (check "SIGA NOSSAS REDES" = 0), front publicado por SFTP (110 arquivos, 0 falhas), espelho restaurado.

## 21/11/2026 — Nova aba "Hidrologia"
- Aba própria entre Geologia e Alertas; a tabela de estações hidrológicas saiu de Dados (sub-aba "Hidrológicos" removida) e vive em Hidrologia > "Estações hidrológicas", reaproveitando filtros, carga, atualização de 5 min e exportação (`emDados`/`dadosSub` derivado em `Dashboard.tsx`). O modo "Rios (nível e cotas)" do Mapa não mudou. Barra inferior do celular com 8 abas (rótulo 10 px). Front publicado por SFTP; só frontend, sem migração.
- Próximos passos combinados: novas sub-abas de hidrologia (tabela "Monitoramento dos rios" por REDEC, que gera a imagem para envio, e o informe operacional por município).

## 21/11/2026 — Hidrologia > Monitoramento dos rios (1ª etapa)
- Backend: `core/rios_monitoramento.py` + rota `GET /api/stations/rios-monitoramento/?horas=12|24|48` (login). Estações automáticas (INEA + ANA) com nível horário (hora cheia de Brasília = última leitura até ela, no máx. 60 min antes), classe de cota por hora, transbordo, atual e fonte. REDEC pelo município (MG do Muriaé = Noroeste); rio = `Station.rio_monitorado` (INEA) ou tabela `RIO_POR_ESTACAO` (ANA); usinas/barramentos (Cgh/Pch/Uel/Uhe/Ugh) ficam de fora; quem não tem rio vai para "Rio a definir" (preencher `rio_monitorado` no Admin da estação). Testes: `api/test_rios_monitoramento.py`.
- Front: `MonitoramentoRios.tsx` (sub-aba padrão da Hidrologia): filtro de REDEC, janelas 12/24/48 h, "só em alerta ou acima", atualização a cada 5 min, agrupado por REDEC → rio (rio que corta várias REDECs aparece em cada uma só com as estações dela), cores das cotas do painel. Em produção: 90 estações; 7 sem rio definido (Mumbuca, Ponte do Souza, Comari, São José do Ribeirão, Piller, Manuel de Morais, Santa Rita do Prata).
- Próximas etapas combinadas: lançamento manual (COMDEC/DBM), exportação da tabela como imagem e o texto "Nowcasting da hidrologia" (informe operacional por município, no estilo do informativo meteorológico).

## 21/11/2026 — Monitoramento dos rios legível no celular
- `MonitoramentoRios.tsx`: fonte menor (10 px), no celular a coluna "Rio" vira linha de título e só a coluna da estação fica fixa à esquerda (nome sem o município), barra de controles e legenda passam a rolar junto com a tabela (antes ocupavam a tela e as duas colunas fixas escondiam as horas). Publicado por SFTP; conferido a 420 px de largura.

## 22/11/2026 — Última linha cortada no celular, coluna "Atual" e aba "Resumo"
- Causa da linha cortada: o rótulo "Resumo 24h" quebrava em duas linhas na barra inferior do celular, deixando-a mais alta que a folga reservada (3,5 rem), e a barra cobria o fim das tabelas. Corrigido: aba renomeada para "Resumo", rótulos da barra sem quebra de linha (`whitespace-nowrap`) e folga inferior aumentada para 4 rem (vale para todas as abas); no Monitoramento dos rios há ainda um espaçador no fim da tabela.
- `MonitoramentoRios.tsx`: a coluna "Atual" passou a ser a primeira depois do "Transb." (antes das horas); "Fonte" continua no fim.
- Front publicado por SFTP; sem migração.

## 22/11/2026 — Monitoramento dos rios: colunas relativas a agora, tendência e hora da leitura
- Correção de entendimento: as colunas não são horas do relógio e sim a leitura de N horas atrás (Atual, 1h, 2h, 3h… até 12/24/48 h), para acompanhar a evolução do rio. `core/rios_monitoramento.py`: `marcas_horarias` agora é relativa ao instante atual (1 h atrás, 2 h atrás…); cada ponto da série traz `t` (horário real da leitura) e a estação traz `tendencia` (subindo/descendo/estavel/null), `variacao_cm` e `tendencia_h`.
- Tendência: nível atual × leitura de 3 h antes (2 h ou 1 h se faltar); estável quando a variação é menor que ≈1 cm/h (mínimo 2 cm); sem tendência se a leitura atual tem mais de 3 h.
- `MonitoramentoRios.tsx`: ordem Transb. | Tend. (seta vermelha ▲ sobe, verde ▼ desce, cinza = estável, com cm no computador) | Atual | 1h, 2h, 3h… | Fonte; o cursor sobre qualquer valor mostra "valor · cota · leitura de dd/mm hh:mm". Testes em `api/test_rios_monitoramento.py` (5). Backend e front publicados por SFTP; sem migração.

## 22/11/2026 — Hidrologia > Nowcasting (informe operacional sugerido)
- Nova sub-aba "Nowcasting" na Hidrologia. `core/nowcasting_hidrologia.py` + rota `GET /api/stations/nowcasting-hidrologia/?atencao=1` (login) geram, a partir do Monitoramento dos rios, um informe por município no modelo das REDECs ("REDEC N – INFORME OPERACIONAL / Município / Data – hora / Evento / estação, entrou em cota de Alerta! / COMDEC e REDEC N seguem monitorando!"), com uma linha de detalhe (nível, transbordo, tendência em cm/3 h).
- Regras da 1ª versão: entra a estação com leitura atual de até 3 h em cota de Alerta ou acima (atenção só marcando "incluir cota de atenção"); "entrou em"/"ultrapassou" quando 1–3 h atrás estava em cota menor, senão "permanece em"; evento = o do pior caso do município (Alerta para inundação / Transbordamento / Cota extrema). Texto só sugerido: editável na tela, botões Copiar e Copiar todos; nada é enviado sozinho; atualiza a cada 5 min.
- Testes: `api/test_nowcasting_hidrologia.py` (4). Backend e front publicados por SFTP; sem migração. Em produção, no momento da publicação: 1 informe (Lagoa de Imboassica, Macaé, permanece em Alerta) e 6 com atenção incluída.
- Ainda não feito: histórico/numeração dos informes, tabela como imagem junto do texto, lançamento manual COMDEC/DBM.

## 24/11/2026 — Mapa de calor da chuva de 30 dias (por município e REDEC)
- Pedido: acumulado de chuva dos últimos 30 dias da nossa rede, sem Wunderground e sem outliers. Novo `core/mapa_calor_chuva.py` + rota `GET /api/stations/mapa-calor-chuva/?dias=30` (login; padrão 30, aceita 1–90) que soma as leituras `chuva_mm` por estação (mesma conta da coluna "1 mês" da Precipitação), descarta e LISTA cada estação com o motivo e agrega por município e REDEC (mediana). Testes: `api/test_mapa_calor_chuva.py` (7). Backend publicado por SFTP; sem migração; resultado em cache de 30 min por processo.
- Critérios de descarte: Wunderground; cobertura < 80% dos dias; leitura única > 100 mm ou dia > 350 mm; valor isolado muito acima (> 2,5× a mediana dos vizinhos e +120 mm) ou abaixo (< 25%) dos vizinhos SEM confirmação de uma estação de OUTRA rede a até 15 km; estação zerada com vizinhos ≥ 80 mm. Em produção (24/11): 651 estações, 532 usadas (71 por cobertura, 17 zeradas, 29 isoladas, 2 por valor impossível); 82 dos 92 municípios com dado.
- Imagem gerada localmente (matplotlib) a partir do resultado: `docs/mapas/mapa-calor-chuva-30d-2026-11-24.png`. Ainda não há aba/tela no painel para isso.

## 25/11/2026 — Baldes duplicados da Plugfield apagados e mapa de calor refeito
- Autorizado pelo usuário em 25/11/2026. `POST /api/admin/limpar-baldes-duplicados/` (`fonte: plugfield`, `modo: total_corrido`, `desde: 2026-10-20`): a simulação achou 16 e a execução apagou 16 (131,9 mm no total: Pátio da Câmara 17,6+5,3+2,0+2,3+40,5; Paracambi 9,6; Canal do Paiol 2,6+2,5; Paróquia 2,6; Canal Magemirim 2,8; Defesa Civil Areal 3,0; Defesa Civil Guapimirim 2,2; Nelson Costa Mello 2,8; Escola Castro Alves 2,8+17,4; Rio Claro 15,9). Nova simulação = 0; cada apagamento ficou na auditoria `BaldeCorrigido`. Efeito no mapa: Guapimirim 321 → 319 mm (os baldes duplicados NÃO explicam os ~400 mm das estações da Plugfield ali).
- Mapa refeito (janela 26/10–25/11): 651 estações, 534 usadas, 117 descartadas (70 cobertura < 80%, 28 isoladas vs. vizinhos, 17 zeradas com vizinhos chuvosos, 2 valores impossíveis). Arquivos: `docs/mapas/mapa-calor-chuva-30d-2026-11-25.png` e `docs/mapas/estacoes-descartadas-mapa-calor-2026-11-25.csv` (estação, município, rede, valor, critério, detalhe).

## 25/11/2026 — Camada do mapa de calor, conta FTP do radar de Petrópolis e ajustes do modo TV
- Camada "Mapa de calor da chuva (acumulado)" na aba Mapa (`CamadaCalorChuva.tsx`): períodos 7/15/30 dias, mês cheio ou data específica; escolha das redes; descarta estações sem leitura, atrasadas ou com cobertura baixa no período. Endpoint `mapa-calor-chuva` com `dias`, `mes`, `ini`, `fim`, `fontes`, `espurios`; consulta otimizada (30 dias em cerca de 3,5 s). Publicada (front + backend) por SFTP.
- Conta FTP do radar de Petrópolis criada pelo usuário no cPanel: usuário `radar_petropolis@preserve.rio.br`, servidor `ftp.preservesos.com.br`, porta 21 (FTPS explícito), pasta `~/preserve.rio.br/radar_petropolis` (pública pela web; o formato dos arquivos e a leitura no painel ainda dependem do primeiro envio). A senha não está registrada aqui.
- Modo TV: mapas de risco maiores (altura `(100vh − 15,5rem)/2`) e tela de Sirenes só com "Sirenes" (total) e "Tocando agora". Front publicado por SFTP.
- Mapas de risco (aba Riscos e modo TV): divisórias dos municípios de branco para cinza-escuro (#4b5563), para aparecerem sobre o amarelo. Front publicado por SFTP.
- Modo TV e página pública (25/11, a pedido do usuário): ordem passou a ser aviso meteorológico → informativo meteorológico → previsão por regional → Nível de Monitoramento → mapas de risco (TV: sirenes por último); na TV a tela de Sirenes só entra enquanto houver sirene tocando; no mapa do NM da TV os nomes só aparecem de NM 3 em diante (antes NM 2); título da página pública (cabeçalho e aba do navegador) agora "Painel Integrado de Monitoramento do Estado do Rio de Janeiro". Front publicado por SFTP.
- Informativo (arte 3:4/1:1, 25/11): cabeçalho do card maior (título 24 px, 'Emitido em' 18 px) via opção `cabecalhoGrande` em ShareModal/PublicarInformativo; demais cards inalterados. Divisórias cinza-escuro conferidas em produção também na aba Alertas (92 de 92 municípios com #4b5563 após limpar o cache do navegador). Front publicado por SFTP.
- Exportar dos mapas de risco (Alertas e Riscos, 26/11 de madrugada): deixou de gerar o PNG antigo (logo + título solto) e passou a abrir o modal Compartilhar padrão (cabeçalho azul com logos, mapa, legenda, rodapé 'Fonte: CEMADEN-RJ - SEDEC'; formatos 1:1 e 4:3; baixar/copiar imagem e copiar texto). O mapa é copiado no clique, com zoom/seleção aplicados. `ExportMapButton.tsx`; `exportMapImage.ts` ficou sem uso. Front publicado por SFTP.
- Lançar nível (Produção → Nível de Monitoramento, 26/11): no computador o clique no município não selecionava (nem Ctrl/Shift para vários) porque o mapa capturava o ponteiro já no clique e o navegador entregava o 'click' ao mapa; agora a captura só começa ao arrastar de fato (`MapaNiveis.tsx`). Conferido em produção: 1 clique + Ctrl+clique = 'Municípios (2)'. Front publicado por SFTP.
- Exportar dos mapas de risco (26/11): o texto copiado agora serve de legenda: título, 'Atualizado em' e 'Risco Muito Alto: …' / 'Risco Alto: …' com os municípios (geológico e hidrológico) ou as regionais (severidade meteorológica e incêndio, que só têm risco por REDEC), separados por vírgula e 'e' antes do último; sem nenhum, diz que não há. Título 'da Severidade Meteorológica'. Conferido em produção. Front publicado por SFTP.
- Exportar dos mapas de risco (26/11): Geologia passa a listar também 'Risco Moderado: …' no texto (hoje 13 municípios); no celular, o botão 'Compartilhar imagem + texto' leva a imagem e o texto como legenda (Web Share API, opção `textoComImagem` do ShareData, ligada só neste Exportar; se o aparelho recusar imagem+texto, cai para só a imagem). Texto da Geologia conferido em produção; o envio pelo celular não pôde ser testado daqui. Front publicado por SFTP.
- Checklist do plantão (26/11, a pedido do usuário): 'Menor umidade relativa de cada estação' passou de 01:00 para 17:30 (`core/plantao.py`), entre 'Temperaturas previstas por REDEC' (16:40) e 'Briefing noturno' (18:00). Conferido em /api/plantao/checklist/. Marcas já feitas continuam (guardadas pelo código do item). Backend publicado por SFTP, sem migração.
- Livro de ocorrências (Produção → Meteorologia → Livro de ocorrências, 26/11, a pedido do usuário): controle de datas igual ao da previsão (‹ data › + 'Hoje' + data por extenso), no lugar do botão só de 'Turno anterior'; o campo de data não deixa passar do turno em andamento; ao trocar de data com alteração não salva, pergunta antes. Só leitura/navegação, sem mudança no backend (a API já aceitava `?data=`). `producao/Livro.tsx`. Conferido em produção (turno de 25/11 → 24/11 → Hoje). Front publicado por SFTP.

## 26/11/2026 — Envio do Livro de ocorrências por e-mail pelo painel
- Conta remetente: `cemadenrj@preserve.rio.br` (criada pelo usuário no cPanel), servidor `mail.preserve.rio.br`, porta 465 com SSL. A senha foi colocada pelo próprio usuário no `.env` de produção (`EMAIL_HOST_PASSWORD`, em `/home2/prese257/cemadenrj_backend/.env`); não está registrada aqui nem no repositório. Permissão do `.env` fechada de 644 para 600.
- Código: configurações `EMAIL_*` em `config/settings.py`; migração `0039_livro_enviado` (campos `enviado_em`, `enviado_por`, `enviado_para` em `OcorrenciaPlantao`) aplicada em produção antes do código; endpoint `POST /api/plantao/livro/enviar/` (`data`, `assunto`, `texto`, `teste`, `reenviar`): envia aos destinatários do Admin → Configuração do plantão, recusa (409) turno já enviado sem `reenviar`, `teste` vai só para a própria conta com "[TESTE]" no assunto e não marca o turno. Tela: botões "Enviar por e-mail" (pede confirmação com a lista de destinatários e salva o registro antes) e "Enviar teste" no Livro; mostra "Enviado em … por …".
- Testes: `api.test_meteorologia` (32, 4 novos do envio). Backend e front por SFTP; migração por `POST /api/admin/migrate/`.
- Teste real feito em produção: 1 e-mail de teste para `cemadenrj@preserve.rio.br` (SMTP aceitou). Nenhum envio aos destinatários reais foi feito. Pendente: o usuário cadastrar os destinatários no Admin e conferir se o teste chegou (e se não caiu em spam).
- Envio do L.O. (26/11, a pedido do usuário): no modo teste, o administrador pode informar `para` (outro endereço); operador comum só testa para a conta remetente (403 se tentar). Backend publicado por SFTP; 33 testes. Teste real para o e-mail do usuário: a 1ª chamada deu 500 do servidor (sem causa no código, o caminho de validação respondeu normal logo depois; provável instabilidade momentânea logo após subir o arquivo) e a 2ª foi aceita pelo SMTP em 1 s. Resultado de entrega (caixa de entrada/spam) a confirmar pelo usuário.
- Destinatários do e-mail do L.O. (26/11, lista passada pelo usuário): cadastrados em Admin → Configuração do plantão (4 endereços: 2 do CEMADEN-RJ/uso do usuário e 2 da Gridlab; os endereços ficam só no banco, não neste arquivo, para não expor e-mails pessoais). Conferido pela API do Livro (`destinatarios` com os 4). Nenhum envio real foi feito.
- E-mail de teste do Livro (26/11, a pedido do usuário): novo campo `destinatario_teste` em Configuração do plantão (migração 0040, aplicada em produção antes do código); o botão 'Enviar teste' do Livro passa a mandar para ele (vazio = a conta remetente). Valor cadastrado no Admin (endereço só no banco). Testado pelo próprio botão em produção: 'Teste enviado para o e-mail de teste', SMTP aceitou. 34 testes. Backend e front por SFTP.

## 29/11/2026 — Estações do Rio Paraibuna (MG) incluídas no painel
- Pedido do usuário durante a cheia do Paraíba do Sul/Paraibuna: UHE Sobragi jusante (ANA 58521085, CBA, Juiz de Fora/MG) e PCH Monte Serrat montante 1 (58591000, Simão Pereira/MG) não estavam no painel (a ANA só entra com o inventário do RJ). Incluídas junto com Sobraji (58520000, SGB-CPRM, Belmiro Braga/MG) e PCH Paciência jusante (58490100, CEMIG, Matias Barbosa/MG), que serviram de referência a montante (acréscimo meu, fácil de tirar em `EXTRAS_PADRAO`).
- Código: `EXTRAS_PADRAO` do conector ANA (`ana_hidroweb.py`); em `rios_monitoramento.py` as estações de MG do Paraibuna caem na REDEC Sul I (nº 5), o rio é "Rio Paraibuna" e as três de nome de usina (UHE/PCH) passam a aparecer na tabela de Monitoramento dos rios (`USINAS_COMO_RIO`); front: municípios de MG → "SUL I" em `fetchMunicipioRedecMap`. Cotas de alerta dessas estações NÃO existem ainda (cadastrar no Admin → Cota hidrológica). Testes: `api.test_rios_monitoramento` (6) e `ingestion.test_ana`. Backend e front por SFTP; sem migração. A ingestão acontece de carona no cron da REDEMET (rodízio de ~40 estações por rodada).
- Monitoramento dos rios (29/11/2026, a pedido do usuário): as estações de usina/barramento (UHE, PCH, CGH, UEL, UGH) deixaram de ser escondidas (eram 88 das 106 fluviométricas da ANA ingeridas); o filtro e a lista `USINAS_COMO_RIO` saíram. O rio dessas estações vem do inventário da ANA (`raw_metadata["rio_nome"]`, gravado a cada rodada de ingestão; até a 1ª rodada após o deploy elas podem aparecer em "Rio a definir"), com `RIO_POR_ESTACAO`/`rio_monitorado` tendo prioridade. Nova alternância **Nível (m) / Vazão (m³/s)** na tabela: API devolve `vazao_atual`, `vazao_serie` (mesmas horas do nível) e tendência da vazão (`vazao_*`; estável se < 3 %); estações só com vazão também aparecem. Testes: `api.test_rios_monitoramento` (7). Backend e front por SFTP.
- Levantamento das estações da ANA no RJ cortadas (29/11/2026): do inventário de 1.967, 818 não operam, 445 não são telemétricas, 83 fluviométricas são de operadoras já ingeridas por outra fonte (INEA-RJ 34, INFOPER 49; 14 sem estação de mesmo nome no banco local, a conferir em produção: Fazenda do Maninho, Mumbuca, Colubandê, Quizanga, Ponte RJ-10, Estrada da Conceição, Ypu, Sítio Santa Paula, Conselheiro Paulino, Tanguá, CIEP 100, Av. Automóvel Clube, Vila Pequeri e Lagoa Feia). Três estações ativas na telemetria da ANA mas marcadas "não telemétrica" no cadastro (Três Irmãos/Cambuci 58795000, Moreli 58425000, UHE Simplício reservatório Anta 58630010) foram testadas: sem nenhuma leitura hoje nem há 20 dias na API da ANA; por isso NÃO foram incluídas.
- Monitoramento dos rios (29/11/2026): conferido em produção que as usinas aparecem (182 estações, 91 de usina, 73 com vazão; Paraibuna com 9 estações na REDEC Sul I). Filtro de REDEC passou a ser de múltipla escolha (`MultiSelectFilter`, vazio = todas), como nos demais filtros; nomes "Sul I/Serrana I" com numeral romano em maiúscula. Conferido na tela com Sul I + Serrana I e alternância para Vazão. Front publicado por SFTP.
- Monitoramento dos rios (29/11/2026, correções pedidas pelo usuário): o menu de REDEC abria por baixo da tabela (barra sem z-index) e o rótulo "REDEC" em cima da caixa aumentava a barra; agora `MultiSelectFilter` ganhou a opção `inline` (rótulo antes da caixa, na mesma linha) e a barra tem `z-40`; conferido em produção (rótulo à esquerda, lista clicável sobre a tabela). A API estava levando ~8 s com as usinas (DISTINCT sobre a junção com a tabela de leituras e varredura de 7 dias); passou a partir das estações hidrológicas e a buscar leitura de 7 dias só de quem não tem na janela: ~0,7–1,7 s (48 h: ~4,7 s a frio). Efeito: estações sem nenhuma leitura de nível/vazão nos últimos 7 dias deixam de aparecer (182 → 175). Backend e front por SFTP.

## 29/11/2026 — Compartilhar o Monitoramento dos rios e conferência das 14 estações INEA/INFOPER
- **Botão Compartilhar** na aba Hidrologia → Monitoramento dos rios (`CompartilharRios.tsx`, no cartão padrão do `ShareModal`: cabeçalho azul com logos, tabela, legenda, rodapé; formatos 3:4 (padrão), 1:1 e 4:3; baixar/copiar imagem e texto, e no celular imagem + texto). Antes de gerar, o modal pede: REDECs (já vêm marcadas as abertas na tela; sem filtro na tela vale a última escolha), "só rios com alguma estação em alerta ou acima", combos de múltipla escolha de Rios e de Estações (em funil: REDEC → alerta → rios → estações; vazio = todos) e Nível/Vazão. Mostra quantas linhas vão na imagem e o limite legível de cada formato (3:4 ≈ 55, 1:1 ≈ 38, 4:3 ≈ 26); fonte e altura das linhas se ajustam ao número de linhas. Colunas: Rio, Estação, Transb., Tend., Atual, 1h, 2h, 3h, 6h, 12h (a tela mostra todas). A última escolha fica lembrada no navegador (`cemaden.rios.compartilhar`); o filtro de REDEC da tela também passou a ser lembrado (`cemaden.rios.redecs`). Conferido em produção: REDEC 5 pré-marcada, 31 estações → só Rio Paraibuna 9 → 2 estações escolhidas, texto gerado e escolhas gravadas.
- Nomes na API de rios: siglas de usina em maiúsculas (UHE, PCH, UEL, CGH, UGH) e preposições em minúsculas ("UHE Ilha dos Pombos"); município de MG "Juiz de Fora".
- **14 estações INEA/INFOPER conferidas** (banco de produção, via API de estações): já estão no painel pela fonte INEA 6 (Colubandê-Alcântara, Conselheiro Paulino, Lagoa Feia, Mumbuca, Quizanga, Ypu). Não estão 8: Fazenda do Maninho (Aperibé, Paraíba do Sul; 58674000), Ponte RJ-10, Estrada da Conceição, Sítio Santa Paula, Tanguá (Rio Cacerib), CIEP 100, Av. Automóvel Clube, Vila Pequeri. Na API da ANA só a Fazenda do Maninho tem leitura hoje (cota 532 cm, 16h); as outras 7 não transmitem pela ANA, então não dá para incluí-las por essa fonte (dependem do portal do INEA/INFOPER). A Maninho foi incluída em `EXTRAS_PADRAO`, e as extras passaram a entrar mesmo com operadora "já no painel" (`fetch_stations`). Vai aparecer após a próxima rodada de ingestão da ANA (rodízio).
- Backend e front por SFTP, sem migração; 15 testes (`api.test_rios_monitoramento`, `ingestion.test_ana`).
- Botões "Compartilhar" padronizados e Nível de Monitoramento (29/11/2026, a pedido do usuário): componente único `BotaoCompartilhar` ("📤 Compartilhar", mesmo estilo dos de Ventos/Sirenes) usado nos mapas de risco da aba Alertas e da Visão Geral (antes "Exportar" com ícone de câmera, em `ExportMapButton`), no Monitoramento dos rios e no Nível de Monitoramento; os "Exportar CSV" das tabelas continuam como estão (são outra função). Novo **Compartilhar do Nível de Monitoramento** (`CompartilharNM.tsx`, aba Alertas → Nível de Monitoramento), no cartão padrão (cabeçalho com título e "Atualizado em", logos, rodapé), em duas imagens escolhidas no topo do modal: **1 — Mapa e cards** (os 6 cards de contagem NM 0–5 + mapa estático sem botões de zoom, com nomes dos municípios em NM 3 ou mais em letra maior, + legenda; formatos 1:1 e 4:3) e **2 — Tabelas** (regionais por nível + "Municípios em NM 2 ou acima"; 3:4 e 1:1; se há muitos municípios a lista se divide em 2 ou 3 colunas de tabela e as colunas Regional/Vigência saem das mais estreitas). O texto copiado traz as contagens e os municípios por nível. `MapaNiveis` ganhou `semControles` e `escalaRotulo`. Conferido em produção (botão em todas as abas de risco e na Visão Geral; as duas imagens do NM). Front publicado por SFTP.
- Compartilhar dos rios (29/11/2026, a pedido do usuário): a coluna Estação da imagem passa a mostrar "Município — estação" (município em negrito, estação em cinza), igual à tabela da tela; coluna Estação alargada (38%) e horas estreitadas. `CompartilharRios.tsx`. Front publicado por SFTP (116 arquivos, 0 falhas).
- Alarme falso de "chuva fora do informativo" (29/11/2026, a pedido do usuário): o Wunderground chega em rodízio de ~2 h e uma observação de até 90 min ainda valia como "chuva agora", então chuva que já tinha acabado seguia alarmando. Em `core/informativo_apoio.py` a fonte ganhou idade máxima própria (`IDADE_MAX_LEITURA_POR_FONTE_MIN`, Wunderground 35 min; demais fontes seguem 90). Teste novo; 21 testes OK. Backend por SFTP, sem migração.
- Monitoramento dos rios (30/11/2026, a pedido do usuário): dentro de cada rio e REDEC as estações agora seguem a ordem de MONTANTE para JUSANTE (antes: município e nome), na tela e na imagem do Compartilhar. `ORDEM_NO_RIO` em `core/rios_monitoramento.py` (Paraíba do Sul, Paraibuna, Piabanha, Preto, Macaé, Guapiaçu, Macacu, Bananal, Lajes, dos Macacos, Paquequer, Quitandinha); fora da lista: município e, na mesma usina, montante → barramento → jusante. Ordem a ser confirmada pela hidrologia. Teste novo (8 OK). Backend por SFTP, sem migração; conferido em produção.
- Mapa, modo Rios (30/11/2026, a pedido do usuário): (1) estação SEM cota definida passa de cinza para AZUL (cinza = atrasada); (2) novo modo "Rios (vazão)" no seletor de Estações, com a vazão em m³/s dentro da bolinha (73 estações com vazão), legenda própria; (3) o clique em qualquer estação de rio mostra as mesmas informações: cota, nome (siglas PCH/UHE em maiúsculas), rio · município, bacia/RH, nível e tendência, máx/mín 24 h, vazão atual e máx 24 h, cotas (ou "não cadastradas"), horários de nível e vazão, fonte. Backend: `/api/stations/hidrologicas/` passa a devolver o rio também das estações da ANA (`rio_da_estacao`). Front e backend por SFTP; 213 testes de api OK; conferido em produção.
- Mapa de rios, vazão (30/11/2026, a pedido do usuário): (1) tendência da vazão no mapa: `/api/stations/hidrologicas/` devolve `vazao_tendencia`, `vazao_variacao` e `vazao_tendencia_h` (mesma regra da tabela: atual × 3 h antes, estável se < 3 %); no modo "Rios (vazão)" a bolinha leva ↑ (sobe) ou ↓ (desce), sem seta = estável, e o popup mostra "↗ subindo (+x m³/s em 3 h)". Em produção: 32 estáveis, 31 descendo, 6 subindo. (2) Verificado: nenhuma estação da ANA ingerida tem só vazão (todas as 73 com vazão têm nível; 103 têm só nível). O endpoint passou a incluir também estações que venham a ter só vazão. Backend e front por SFTP; 213 testes OK.
- Monitoramento dos rios (30/11/2026, a pedido do usuário): novo filtro "Tendência" (múltipla escolha: Subindo / Descendo / Estável; vazio = todas) ao lado de "só em alerta ou acima", na tabela e no Compartilhar. Vale para a grandeza em uso (tendência do nível ou da vazão) e se combina com REDEC, alerta, rios e estações; no Compartilhar a escolha é lembrada e a da tela tem prioridade; "limpar escolhas" zera. `MonitoramentoRios.tsx`, `CompartilharRios.tsx`. Conferido em produção na tabela (176 → 17 estações em "Subindo"). Front por SFTP.
- Compartilhar dos rios (30/11/2026, a pedido do usuário): a imagem não dizia se era nível ou vazão nem a unidade. Agora o cabeçalho traz "Monitoramento dos rios — Nível (m)" ou "— Vazão (m³/s)", a coluna Atual vira "Atual (m)" / "Atual (m³/s)" e a legenda ganha "Nível em metros (m) · Tend. = variação em cm" (vazão: m³/s). `CompartilharRios.tsx`. Conferido em produção. Front por SFTP.

## 30/11/2026 - Monitoramento dos rios publico (/rios)

A pedido do usuario, a tabela "Monitoramento dos rios" (so ela) virou pagina publica **https://cemadenrj.preserve.rio.br/rios/** (sem login). Mesma tabela da aba Hidrologia (REDEC, rio, nivel/vazao, janelas 12/24/48 h, tendencia, cota de transbordo, filtros e Compartilhar), lendo o novo endpoint somente leitura `GET /api/publico/rios/?horas=` (`api/publico_rios_views.py`, cache de 2 min; sem coordenadas nem metadados internos; so estacoes automaticas INEA e ANA). O endpoint autenticado `/api/stations/rios-monitoramento/` continua exigindo login (403 verificado). Frontend: `MonitoramentoRios` ganhou a prop `publico`, nova `app/rios/page.tsx` e `PublicoRios.tsx`. Servidor: regra `RewriteRule ^rios/?$ /rios.html [L]` no `.htaccess` (copia `.htaccess.bak-rios`), backend por SFTP e front (123 arquivos). Testes `api.test_publico_rios` (2) passando; pagina verificada em producao (176 estacoes).

## 01/12/2026 - Risco hidrologico por municipio defasado (Barra do Piraí em Muito Alto)

**Sintoma:** o usuario viu o painel atrasado em relacao ao risco hidrologico. **Achado:** na fonte (integracao da Defesa Civil-RJ) a mensagem 64 da REDEC Sul I (**Barra do Piraí, MUITO ALTO, 30/11 23h29**) ja existia; o painel ainda mostrava Alto (21h30) ~1 h 15 min depois. **Causa:** `atualizacao_municipio_hidro.php` devolve 500 na maioria das chamadas; o sync tentava 10 vezes e **por ultimo** (depois dos downloads grandes de geologia), entao `hidrologico_municipio` falhava e so os dados por REDEC atualizavam (reproduzido em producao: `erros: 1`). **Correcao:** em `cemaden_rj_alertas.py` o hidrologico por municipio agora roda **primeiro**, com 40 tentativas e prazo proprio de 150 s (`_stream_rows`/`_fetch_municipio` aceitam `max_tentativas` e `prazo_s`). Enviado por SFTP; `sync_risk_alerts` rodado uma vez em producao (`erros: 0`, 167 s): Barra do Piraí passou a Muito Alto. Observacao: o municipio com Muito Alto na fonte e **Barra do Piraí**; Barra Mansa esta em Alto (21h54) tambem na fonte. Testes (215) passando.

## 01/12/2026 - Chuva 1 h de fonte horaria somava 2 leituras (Pico do Couto/INMET)
- Sintoma: estacao INMET (dado horario) mostrava Chuva 1 h = 55,2 mm (20h 30,6 + 21h 24,6); o correto e 24,6.
- Causa: em `StationViewSet` (api/views.py) as janelas por soma usavam `timestamp >= cutoff`; com a ancora na ultima leitura (tolerancia de atraso INMET/REDEMET/ANA/Wunderground), o limite caia exatamente sobre a leitura de 1 h antes e a incluia. Todas as janelas (1 h ate 96 h) vinham com 1 leitura a mais nessas fontes.
- Correcao: limite exclusivo (`>`). Testes: 215 OK.
- Verificacao em producao (01/12/2026, 26 estacoes INMET): Pico do Couto 1 h = 24,6 e 24 h = 83,4 (corretos). Recalculo independente a partir das leituras brutas (janelas 1, 2, 24 e 96 h ancoradas na ultima leitura): 1 h, 2 h e 24 h batiam em todas; 96 h divergia em 7 estacoes (ate 2,6 mm, ex. Tres Rios 62,4 x 60,0) porque o backend so carregava leituras desde agora-96 h, e a janela ancorada comeca ate 3 h antes. Correcao: carregar com folga da maior tolerancia de atraso (3 h). Reverificado: 0 divergencias (a estacao 186 nao tem leituras de chuva).
- Fontes atingidas pela mesma regra: INMET, REDEMET, ANA e Wunderground (tolerancia de atraso).

## 01/12/2026 - Filtros: opcao "Marcar todos"
- `MultiSelectFilter` (todos os filtros de Municipio/Tipo/Fonte/REDEC) ganhou o botao "Marcar todos" ao lado de "Limpar (mostrar todos)". Marca todas as opcoes da lista; so frontend, publicado.

## 02/12/2026 - Tabelas de chuva e faixas de aviso em celular, tablet e PC
- Tabelas Precipitacao, por fonte (RedeTable) e CEMADEN/MCTIC: Municipio virou 2a linha da celula Estacao (sem coluna propria); REDEC/Fonte/Atualizado/Origem depois dos numeros, em uma linha so; cabecalhos sem caixa alta; numeros tabulares.
- Fonte/espacamento em 4 degraus (lib/tabelaChuvaEstilo.ts): celular 11 px, tablet 12 px, notebook 13 px, monitor >=1536 px 14 px; larguras por degrau em useColumnWidths (novo tablet e largo). Chaves de largura salvas trocadas (v2/v3): larguras ajustadas a mao voltam ao padrao.
- Ordem padrao sempre pela maior chuva em 1 h (Precipitacao era 15 min); coluna 1 h em negrito e cabecalho ordenado em azul.
- Nomes: 5 min/1 h..., 168h -> 7 dias, 1 Mes/30d -> 30 dias, No Mes -> Mes, Pico -> Pico 24 h, Atualizado em -> Atualizado (01/12 22:24).
- Bug antigo corrigido: RedeTable nao reconhecia a coluna de 1 h/24 h (comparacao por instancia de funcao) no INMET/ANA/Plugfield/Wunderground - sem negrito/seta e sem bolinha de 24 h.
- Celular: faixas de previsao de amanha e de informativo em 1 linha (tocar expande), barra Filtros/Atualizar/CSV e sub-abas compactas; tabela comeca ~230 px do topo (antes ~385). Avisos de sirene nao foram encurtados (seguranca).
- Testado local (banco ficticio, copia do db.sqlite3) em 375, 768, 1280x720, 1366x768 e 1920x1080; modelo aprovado pelo usuario (docs/modelo-tabelas-chuva-02-12-2026.png). Publicado e conferido em producao (ordem por 1 h ativa).

## 02/12/2026 - ANA: UHE Ilha dos Pombos mandava chuva ACUMULADA (812 mm em 24 h no painel)
- Estacao ANA 58652000 (Uhe Ilha Dos Pombos Barramento, Carmo): Chuva_Adotada e um total que sobe ao longo do dia e zera ~01h (serie bruta conferida pela acao 'serie' do /api/admin/ana/: 4,00 -> 0,00 -> 0,8 -> 27,6 -> 40,4 -> 40,8... -> 41,8). Somado como balde dava 812 mm em 24 h e 2.105 mm em 96 h. Chuva real de 01/12: ~41,8 mm (quase toda entre 01h e 04h).
- Varredura das 76 estacoes ANA com chuva (72 h): so essa tem o padrao; as demais mandam chuva do intervalo (ponto 3 do conector, que estava 'a verificar', agora verificado).
- Correcao: ana_hidroweb.CHUVA_ACUMULADA (env ANA_HIDRO_CHUVA_ACUMULADA, padrao 58652000) + corrigir_chuva_acumulada() em pos_ingestao: recalcula a chuva de cada intervalo a partir de raw_payload['bruto'] (queda = contador zerou), idempotente, valor antigo auditado em BaldeCorrigido (modo 'acumulado'). Testes: ingestion/test_ana_chuva_acumulada.py; 226 OK.

## 02/12/2026 - Demais tabelas no mesmo padrao (celular/tablet/PC)
- Hidrologia > Estacoes hidrologicas reorganizada: Estacao(+Municipio) | Rio | Nivel (m, cor da cota) | Tend. | Vazao | chuva 15 min..Mes | REDEC | Bacia | Regiao | Fonte | Atualizado; nomes revistos; texto em 1 linha no fim.
- Meteorologicos (DataTable): Municipio sob a estacao e valores logo depois; Fonte/Tipo/REDEC/Atualizado no fim.
- Ventos e Sirenes: mesma fonte/espacamento/cabecalho sem caixa alta, data curta e larguras por tela (colunas mantidas).
- RedeTable: cabecalho 'Calc 24 h' quebrava no meio (DC Macae); agora 'Calc' / '24 h'. Sub-abas da Hidrologia compactas no celular.
- Publicado (front).

## 02/12/2026 - Meteorologicos sem estacoes so de nivel; Ventos no padrao novo
- Meteorologicos: nivel do rio e mare sairam de METEOROLOGICAL_READING_TYPES; estacoes que so medem nivel/mare deixam a tabela (no teste local 71 -> 60) e a coluna 'Nivel do rio' some. Pluviometricas com temperatura/umidade/vento continuam. Cabecalhos curtos (Temp. (°C), Umid. (%), Pressao NMM...), nome completo no title e no CSV.
- Ventos: Municipio sob a estacao; Rajada, Vento, Direcao e Situacao logo depois (no celular cabem sem rolar); Fonte/Tipo/REDEC/Atualizado no fim em uma linha; rodape fixo. Publicado (front).

## 02/12/2026 - Meteorologicos: cor da linha pela coluna ordenada
- Linha pintada com as MESMAS escalas do mapa conforme a coluna que ordena: temperatura atual/max/min e sensacao (FAIXAS_TEMP), umidade atual/max/min (FAIXAS_UMID), rajada (faixas da tabela Ventos), indice UV (nova FAIXAS_UV, categorias OMS, em lib/climaFaixas.ts). Vento medio sem cor (pedido do usuario). Colunas sem escala mantem a ultima escala escolhida; leitura > 3 h = cinza Atrasada; legenda da escala em uso no rodape.
- Modelo aprovado pelo usuario (docs/modelo-meteorologicos-cores-02-12-2026.png). Publicado (front).
- Conferido em producao: 182 estacoes, linhas coloridas pela temperatura, legenda no rodape, 17 cinzas (atrasadas). Achado: DC Macae 'Centro' com 209,9 °C (ultima leitura 01/12 20:47) - leitura espuria da fonte, nao investigada.

## 02/12/2026 - Consultas e conferencias do dia
- Radar de Petropolis (FTP): 937 PNGs (IRIS 'MAX', 587x587, transparentes) em ~/preserve.rio.br/radar_petropolis/Mapa_Morin/max_png desde 26/11 23:55, um a cada 5 min. Ainda nao entra no painel: falta o recorte geografico (limites lat/lon) e a escala de dBZ.
- Maiores acumulados por municipio de 29/11 (dia civil, sem Wunderground): docs/maiores-acumulados-por-municipio-29-11-2026.md. UHE Ilha dos Pombos Barramento (ANA, Carmo) com picos isolados (88,8 mm em 29/11, 155 mm em 02/12) - suspeita, nao usada.
- Ventos: 'Atualizar agora' disparado as 15h20 (producao); leituras em dia. Achado: Wunderground 'Sao Jose do Barreiro' (municipio de SP, cadastrada em Angra dos Reis) com rajada de 222 km/h - espuria.

## 02/12/2026 - Suspensao de estacoes por dado espurio (lista negra) - aguardando OK do modelo visual
- Pedido do usuario: marcar estacao (ou variavel) com dado invalido por um periodo (ex.: 24 h, um plantao) ou ate reativar (lista negra), e gerar a lista para o plantao.
- Decisoes do usuario: estacao suspensa continua VISIVEL nas tabelas, marcada; escolhe-se a variavel (ou a estacao inteira); calculos que ignoram: rankings/artes (maiores acumulados, calendario, limiares, mapa de calor, informativo, resumo) e gatilhos de sirene. NM automatico NAO usa a suspensao.
- Backend: modelo core.SuspensaoEstacao (migracao 0041; variavel, inicio, fim nulo = ate reativar, motivo, criado_por, encerrado_em/por, dados_reais); regras em core/suspensoes.py (agora = ids_suspensos; por periodo = excluir_leituras, que tira as leituras dentro de [inicio, fim efetivo) - inicio pode recuar ate 31 dias para limpar leituras ja gravadas; reativar com 'dados eram reais' devolve o periodo). API /api/suspensoes/ (GET/POST) e /api/suspensoes/<id>/reativar|prorrogar/ (usuario logado). Aplicado em _chuva_validas (acumulados, calendario, limiares), umidade dos limiares, resumo 24 h (chuva, temperatura, vento), mapa de calor, chuva atual e verificacao do informativo, gatilhos das sirenes (pluviometro suspenso = sem dado; campo chuva_suspensa). Admin registrado. Testes api/test_suspensoes.py; 232 OK.
- Front: sub-aba Dados > Suspensas (N) com lista, +24 h, Reativar, 'Dados eram reais', historico de 30 dias, busca para suspender e 'Copiar lista para o plantao' (cartoes no celular); formulario (variavel, prazo 6 h..7 dias ou lista negra, desde agora/1/3/6/24 h atras, motivos prontos); botao 'Suspender estacao' e faixa com Reativar no historico da estacao; tabelas Precipitacao, por fonte, CEMADEN/MCTIC, Hidrologicas, Meteorologicos e Ventos com a linha cinza, numeros riscados, selo 'Suspensa' e a estacao no fim; Sirenes com selo 'Chuva suspensa'; mapa esconde a estacao no modo da variavel suspensa (no modo por rede, so a suspensa inteira); compartilhar de Ventos ignora a suspensa.
- Testado so no banco local de layout (suspensoes de teste em ANGRA DOS REIS/INMET e Cambuci-Pitiribote). Modelo: docs/modelo-suspensao-1..5-02-12-2026.jpg. Aprovado pelo usuario em 03/12 e publicado (ver abaixo).

## 03/12/2026 - Suspensao publicada; duas estacoes na lista negra
- Modelo aprovado pelo usuario. Publicado: 11 arquivos do backend por SFTP, migracao 0041 aplicada (POST /api/admin/migrate/), front (123 arquivos), push dos commits.
- Conferido em producao: Dados > Suspensas (2), limiares e sirenes respondendo 200.
- Suspensas a pedido do usuario, ate reativar:
  - Wunderground 'Sao Jose do Barreiro' (ISOPAULO82; estacao em SP, cadastrada em Angra dos Reis): vento, desde 02/12 00h (rajada de 222 km/h).
  - ANA 'UHE Ilha dos Pombos Barramento' (58652000, Carmo): chuva, desde 24/11 00h (picos isolados de 115 mm em 25/11, 88,8 mm em 29/11 e 155 mm em 02/12).
- Achado: /api/resumo/ (Resumo 24 h) leva mais de 70 s e devolve 500 (tempo esgotado) em producao. Teste com a versao ANTERIOR do arquivo deu o mesmo resultado, entao nao e da suspensao. Mesmo assim, a exclusao das suspensas no resumo foi refeita para corrigir so as estacoes suspensas, uma a uma (sem mexer na consulta geral). Causa da lentidao nao investigada.

## 03/12/2026 - Compartilhar a chuva em todas as tabelas + pagina publica /chuva - aguardando OK do modelo visual
- Pedido do usuario: botao de compartilhar os dados de precipitacao, como na tabela de monitoramento dos rios, em todas as tabelas de todas as fontes, com legenda como nas imagens que o plantao ja envia; e um link publico com os dados das estacoes, como o da hidrologia (/rios).
- Front: componente CompartilharChuva (cartao padrao das artes, 3:4/1:1/4:3). Linhas pintadas pela chuva de 1 h com a legenda do portal de sirenes do CEMADEN-RJ (fraca/moderada/forte/muito forte/atrasada). Escolhas: REDEC, municipios, estacoes, colunas, ordenar por, maximo de estacoes, so com chuva, sem atrasadas; lembradas por tabela no navegador. Texto para WhatsApp com emoji da faixa e as janelas da ordem + 1 h, 24 h e 96 h (ate 30 estacoes). Estacoes suspensas nunca entram. Ligado em Precipitacao (todas as fontes, com coluna Fonte), CEMADEN/MCTIC e em cada rede com chuva (CEMADEN-RJ, INEA, Alerta Rio, INMET, ANA, Niteroi, Macae, Plugfield, Wunderground, Paracambi); REDEMET nao tem chuva.
- Pagina publica /chuva (sem login): mesma tabela da Precipitacao lendo /api/publico/chuva/ (novo; cache de 2 min; sem coordenadas, codigos e qualificacao; sem as suspensas; so estacoes com chuva nos ultimos 7 dias; REDEC calculada no servidor). Busca, REDEC, fonte, 'so com chuva em 24 h', atualizar, Compartilhar; atualiza sozinha a cada 5 min. Sem link para o historico (exige login). Precisa da regra RewriteRule ^chuva/?$ /chuva.html no .htaccess ao publicar.
- Teste api.test_suspensoes.PublicoChuvaTest. Modelos (dados ficticios do banco local): docs/modelo-compartilhar-chuva-1..2 e docs/modelo-chuva-publica-3..4-03-12-2026.jpg. NAO publicado: aguarda OK.

## 04/12/2026 - Porciuncula (ANA): cotas do SACE publicadas; estacao repetida (juncao aguardando OK)
- Relato do usuario (durante a cheia no Muriae/Carangola): Porciuncula repetida no mapa, uma em posicao errada, e 'sem cota definida' embora o SGB/CPRM tenha cotas.
- Cotas: em 03/11 o SACE nao publicava para Porciuncula nem Sao Fidelis; agora publica. Incluidas em COTAS_SACE (ana_hidroweb.py): Porciuncula 58934000 = atencao 300 / alerta 370 / inundacao 460 cm; Sao Fidelis 58880001 = 400 / 450 / 500 cm. Publicado (SFTP do conector + ingestao manual da ANA). Conferido em /api/publico/rios/: Porciuncula 3,85 m em ALERTA; Sao Fidelis 3,72 m normal. Demais estacoes do SACE ja estavam iguais.
- Repeticao: o inventario da ANA tem o codigo pluviometrico 2042027 (-20,9692/-42,0517, posicao errada no mapa) e o fluviometrico 58934000 (-20,9614/-42,0378, igual ao SACE), 1,7 km um do outro; a juncao dos pares arredondava coordenadas e os separou. Os dois recebiam a mesma serie (4.597 x 4.585 leituras, nenhum valor diferente, 14 so no repetido), entao a chuva de Porciuncula tambem aparecia em dobro. Era o unico caso no inventario.
- Correcao pronta e testada (235 OK), NAO publicada: juncao por distancia (ate 3 km, mesmo nome e operadora) + migracao 0042 que leva as 14 leituras para 58934000 e apaga o registro repetido (id 1567). Aguarda confirmacao do usuario por apagar registro.

## 04/12/2026 - Publicados: juncao da Porciuncula e compartilhar chuva + /chuva
- Usuario: 'Faca tudo' (apagar o registro repetido e publicar os dois pendentes).
- Porciuncula: enviado o conector e a migracao 0042 (aplicada OK). Conferido: so a estacao 58934000 (id 1670); o codigo 2042027 nao aparece mais.
- Chuva: backend (publico_chuva_views.py, urls.py), front (131 arquivos), regra 'RewriteRule ^chuva/?$ /chuva.html [L]' no .htaccess do servidor (copia anterior em .htaccess.bak-chuva). Conferido sem login: https://cemadenrj.preserve.rio.br/chuva abre, 717 estacoes, Compartilhar gera a imagem, sem coordenadas e sem a estacao com chuva suspensa; API respondeu em 7 s sem cache.
- Pendencia pequena: a estacao INEA 'Visconde de Mauá' (id 1454) esta sem municipio, entao fica sem REDEC.
- Commits enviados ao GitHub.

## 05/12/2026 - Compartilhar dos rios diferente da tela (corrigido e publicado)
- Relato do usuario (com imagens): tela com 'so em alerta ou acima' mostrava 8 estacoes e a imagem trazia 21; no Compartilhar, REDEC Noroeste oferecia so 3 rios.
- Causa: o Compartilhar filtrava por RIO (trazia todas as estacoes de qualquer rio com uma em alerta) e a tela por ESTACAO; a lista de rios tambem vinha desse filtro; alem disso as escolhas anteriores (alerta, tendencia, rios, estacoes) ficavam guardadas no navegador e voltavam sem aparecer na tela.
- Correcao: regra unica filtrarRios (CompartilharRios.tsx) usada pela tabela e pelo Compartilhar; o Compartilhar abre com exatamente os filtros da tela e nao guarda escolhas; aviso no modal lista os rios deixados de fora pelos filtros, com 'mostrar todos os rios'. A imagem continua com as colunas 1, 2, 3, 6 e 12 h.
- Publicado (front, 131 arquivos). Conferido em /rios: tela 7 estacoes = Compartilhar 7, as mesmas.

## 05/12/2026 - Resumo 24 h voltou a abrir
- Causa medida em producao (tempos por etapa): a consulta de temperatura e vento passava de 75 s porque nao filtrava por estacao e o indice das leituras comeca pela estacao (varria a tabela inteira). A chuva leva ~6 s.
- Correcao (api/resumo_views.py): consultas agregadas em lotes de 200 estacoes. Conferido: ultimas 24 h em 8 s; dias anteriores em 1,6 a 7 s; todos 200. 222 testes da api OK.
- INCIDENTE: o primeiro arquivo de medicao enviado ao servidor tinha erro de sintaxe e deixou a API inteira respondendo 500 por alguns minutos (05/12 a tarde); o original foi restaurado. Regra: compilar (py_compile) e importar localmente qualquer arquivo antes de enviar, e conferir uma rota publica logo depois do envio.
- Arquivo temporario de medicao (resumo_tempos.log) removido do servidor.

## 05/12/2026 - Compartilhar a chuva: escolher redes e intensidade (publicado)
- Pedido do usuario: na Precipitacao (todas as redes), escolher quais redes entram (ex.: todas menos Wunderground e Macae) e poder mandar so chuva fraca, moderada, forte ou muito forte.
- CompartilharChuva.tsx: botoes por rede (todos ligados; toca para tirar; 'todas'/'nenhuma'), lembrados no navegador; botoes de intensidade pela chuva de 1 h, com contagem (nenhum marcado = qualquer), nao lembrados; atrasadas ficam fora quando ha intensidade marcada; imagem e texto escrevem o filtro usado e o titulo vira 'redes selecionadas'. Intensidade vale tambem no compartilhar de cada rede; no /chuva publico tambem.
- Publicado (front). Conferido em /chuva: 435 estacoes; sem Wunderground e Macae 381; so fraca 292; celular ok.

## 05/12/2026 - URGENTE: compartilhamentos com horario no futuro (corrigido e publicado)
- Relato: imagens com 'Dados de 17:20' antes das 17h.
- Causa: o CEMADEN Nacional (getJson2.php) publicou leituras de 5 estacoes (Petropolis: Independencia2, Pedro do Rio, Nogueira; Nova Friburgo: Olaria; Cachoeiras de Macacu: Valerio) com hora ate 26 min a frente; o relogio do servidor e o fuso estao certos. O cabecalho usava a leitura mais nova da lista.
- Correcao no front: horaNoFuturo (lib/shareExport.ts, folga de 2 min). Chuva e rios: cabecalho ignora horas futuras; na imagem da chuva a hora dessas linhas sai '-' com nota. Ventos e historico da estacao tambem protegidos. Valores de chuva nao foram alterados. As tabelas na tela ainda mostram a hora informada pela fonte.
- Conferido em /chuva as 16h57: cabecalho 16:56, nenhuma hora futura na imagem.

## 06/12/2026 - Estacoes de outros estados e Visconde de Maua
- Decisoes do usuario: manter na tela a hora informada pela fonte; NAO suspender a temperatura do Jardim Botanico; compartilhar da chuva fica como esta; radar de Petropolis fica para a proxima sessao (lembrete salvo).
- Auditoria (poligonos do IBGE): estacoes do Wunderground em outros estados cadastradas com municipio do RJ: Cunha SP x6 (como Paraty), Sao Jose do Barreiro SP (Angra dos Reis), Juiz de Fora MG x5 (Comendador Levy Gasparian), Bocaina de Minas MG (Itatiaia), Pequeri MG e Passa-Vinte MG (Levy Gasparian/Barra Mansa), Mimoso do Sul ES (Bom Jesus do Itabapoana). A chuva delas somava ao municipio errado.
- Correcao: core/outros_estados.py (municipio e UF reais quando a coordenada nao cai no RJ; Wunderground grava uf em raw_metadata); INEA Visconde de Maua = Resende. Nenhuma estacao excluida. 16 testes OK. Enviado ao servidor; os nomes se atualizam na proxima coleta de cada fonte.
- Pendente: subdivisao alem das REDECs para essas estacoes (hoje ficam sem REDEC); proposta/modelo na proxima etapa.

## 07/12/2026 - Grupo 'Outros estados' - aguardando OK do modelo visual
- Conferido em producao: os municipios reais das estacoes de outros estados ja aparecem (Cunha, Juiz de Fora, Bocaina de Minas, Pequeri, Passa-Vinte, Mimoso do Sul, Sao Jose do Barreiro; Visconde de Maua = Resende).
- Pedido: grupo alem das REDECs para essas estacoes. Feito so local (commit pendente): grupos 'Outros estados · SP/MG/ES' (api.ts: OUTROS_ESTADOS, MUNICIPIOS_OUTROS_ESTADOS, REDECS_E_OUTROS); entram nos filtros de REDEC do Dashboard, do Compartilhar da chuva e da pagina /chuva; coluna REDEC das tabelas mostra 'Outros estados MG'; imagem usa 'Outros · MG'. REDECS (11) e as previsoes nao mudam. Backend: REDEC_EXTRA do /api/publico/chuva/ espelha a tabela.
- Decisao mantida: Patrocinio do Muriae e Carangola (Noroeste) e Matias Barbosa, Belmiro Braga, Simao Pereira e Juiz de Fora (Sul I) continuam nas REDECs, como o usuario definiu para os rios; sao a tabela MUNICIPIOS_MG_* em api.ts.
- Modelos (dados ficticios do banco local): docs/modelo-outros-estados-1..3-07-12-2026. NAO publicado.

## 07/12/2026 - Radar de Petropolis: dados recebidos
- O usuario enviou as capturas do software do radar (posicao -22,53968/-43,14883, altitude 1555 m, antena 25 m, alcance 100 km, escala de dBZ, configuracao da varredura). Salvos em docs/radar-petropolis/ com parametros.md (recorte geografico em hipotese: imagem 587 px = +-100 km centrada no radar).
- Achado: as imagens no servidor pararam em 05/12 17:40 (1702 arquivos); o envio por FTP do radar pode ter parado. Integracao ao painel ainda nao feita.

## 07/12/2026 - Outros estados publicado
- OK do usuario ao modelo. Publicados: backend (publico_chuva_views.py) e front. Conferido em /api/publico/chuva/: Cunha e Sao Jose do Barreiro em 'OUTROS ESTADOS · SP' (7), Bocaina de Minas, Pequeri e Passa-Vinte em 'OUTROS ESTADOS · MG' (3), Juiz de Fora segue em Sul I.

## 07/12/2026 - Radar de Petropolis no mapa - aguardando OK do modelo visual
- Backend (api/radar_petropolis_views.py, rotas /api/imagery/radar-petropolis/ e .../img/<arquivo>, settings.RADAR_PETROPOLIS_DIR): lista os ultimos N quadros da pasta do servidor onde o radar grava os PNGs; horario do nome = UTC; limites +-100 km a partir do radar; aviso se a ultima imagem tem mais de 30 min. Testes api.test_radar_petropolis OK.
- Front (MapView.tsx): novo radar 'CEMADEN-RJ — Petropolis (5 min, raio 100 km)' na Camada de imagem > Radar, produto 'Refletividade maxima (dBZ)', animacao dos 15 ultimos quadros, opacidade, legenda de dBZ com as cores da barra do radar; botao de gerar imagem escondido para esse radar (o gerador do Informativo ainda nao o conhece).
- Conferido localmente com os quadros reais do servidor (ultimos 18): o ponto cego do radar cai sobre Petropolis. Modelos: docs/modelo-radar-petropolis-1..2-07-12-2026.jpg. NAO publicado.

## 07/12/2026 - Radar de Petropolis publicado; Juiz de Fora no grupo Outros estados
- Pedido do usuario: mover Juiz de Fora para 'Outros estados · MG' (so as estacoes de chuva/tabelas; a aba Monitoramento dos rios segue com a REDEC do backend) e publicar o radar com a legenda de cores.
- Publicado: backend (radar_petropolis_views.py, urls.py, settings.py com RADAR_PETROPOLIS_DIR, publico_chuva_views.py) e front. A legenda de dBZ aparece no painel da camada (como nos radares do INEA) e tambem no botao Legenda do mapa (novo, vale para os radares que tem legenda).
- Conferido em producao: /api/imagery/radar-petropolis/ responde (3 quadros) e o PNG e servido (147 KB); o radar aparece na lista, com legenda e o aviso de atraso (ultima imagem de 05/12 14h40, envio parado). /api/publico/chuva/: Juiz de Fora em OUTROS ESTADOS · MG.

## 07/12/2026 — Compartilhar chuva: seleção em caixas, listas sem corte e prévia com rolagem
- Redes e intensidade (fraca/moderada/forte/muito forte) viraram caixas de seleção múltipla, iguais a REDEC/Municípios/Estações/Colunas (vazio = todas).
- `MultiSelectFilter` ganhou a opção `flutuante` (lista em posição fixa, sem ser cortada pela área com rolagem do modal; abre para cima se faltar espaço; fecha ao rolar).
- `ShareModal`: a prévia agora rola (no celular ocupa a largura toda e rola na vertical; no computador continua cabendo inteira). Vale para todos os compartilhamentos com prévia reduzida.
- Front publicado (build + SFTP). Sem mudança de backend.

## 09/12/2026 — Radar de Petrópolis no gerador de imagem (Mapa e Informativo)
- `lib/camadaImagem.ts`: radar "petropolis" no catálogo `RADARES` (produto "max", dBZ); busca o quadro mais recente em `/api/imagery/radar-petropolis/?anima=1` e carrega a imagem direto do nosso servidor (mesma origem, sem repasse).
- `MapView.tsx`: o botão "Gerar imagem" deixa de ficar escondido para Petrópolis e abre o gerador já com Petrópolis selecionado. O Informativo (aba de radar) também passa a listar o radar, pois usa o mesmo catálogo.
- Publicado (build + SFTP) e testado em produção: gerou "Radar Petrópolis (CEMADEN-RJ) - atualização de 23h25 (hora local)", recortado no estado (docs/radar-petropolis/teste-gerar-imagem-producao.jpg).

## 11/12/2026 — Produtos do WPC/NOAA (GDI, GDID, FRAM, GR02T) na Previsão numérica
- Investigação dos dois links pedidos (detalhes em docs/wpc-noaa-gdi-fram-gr02t-gdid.md). Primeira entrega aprovada pelo usuário: GDI, FRAM, GR02T e GDID.
- Backend: api/wpc_views.py + rota `imagery/wpc/` (enviados por SFTP; compilados e testados contra a NOAA antes; rota conferida: 403 sem login, site 200).
- Front: nova fonte "wpc" na Previsão numérica; publicado (build + SFTP) e testado em produção com login: os 4 produtos carregam, 4 rodadas do GDI e 2 dos demais (docs/teste-wpc-fram-producao.jpg).
- Observação: no teste, o quadro MONAN (CPTEC) ao lado mostrou "Fonte indisponível" (CPTEC intermitente; não relacionado).

## 12/12/2026 — ANA: cotas de atenção/alerta/inundação e atraso de ~1 h
- Pedido do usuário: várias estações da ANA apareciam "sem cota" no painel, mas o HidroWeb Mobile tem Atenção e Alerta (ex.: UHE Funil Rio Bananal 58286000: 187/206 cm); e o painel estava ~1 h atrás da ANA.
- **Cotas:** o HidroWeb Mobile usa o serviço aberto `https://ows.snirh.gov.br/ords/servicos/hidro/estacao_alerta/<código>` (itens Estiagem/Atenção/Alerta/Inundação do nível, em cm; outros endpoints do mesmo serviço: `hidro/estacao/24h|7d|30d|365d/<código>`). Conferido hoje: 25 das 127 estações da ANA no painel têm cotas lá; 17 estavam "sem cota" aqui. Agora o conector (`atualizar_cotas_publicas`, em `pos_ingestao`) cria a `CotaHidrologica` (responsável "ANA") onde não há cota e mantém em dia só as que ele criou; cota editada no Admin ou de outra fonte (INEA/SACE) nunca é sobrescrita. Até 12 consultas por rodada (e 10 s), cache de 7 dias em disco (`cache_ana/cotas_publicas.json`); falha da ANA não derruba a ingestão. Desliga com `ANA_COTAS_PUBLICAS=0`.
- **Atraso:** não era fuso (os horários batem: 86 de 107 estações com o mesmo horário do HidroWeb; o HidroWeb Mobile rotula como "Z" a hora de Brasília). Era o rodízio: a ANA só aceita 1 estação por consulta e o painel lia 40 por rodada do cron de 15 min (ciclo de ~45–60 min; 21 estações estavam 1–2 h atrás). Mudanças: 40 → 64 estações e orçamento 75 s por rodada (ciclo ~30 min); estações perto do alerta (nível ≥ 85% da atenção ou já em atenção/alerta/transbordo, até 20) são lidas em TODA rodada, antes do rodízio; o cursor passa a ser gravado a cada 10 estações.
- Testes: ingestion/test_ana.py (+5 testes, 21 OK). Publicado por SFTP (compilado antes); site 200.
- Produção (12/12, 4 rodadas manuais pelo gatilho `/api/admin/ana/ ingerir`, 63–115 s cada): UHE Funil Rio Bananal passou de "sem cota" a **alerta** (285 cm ≥ 206); estações da ANA na aba de rios: alerta 7, atenção 3, normal 10 (antes: 0/0/7). Faltaram 4 das 25 com cotas na ANA (Aperibé, Manuel de Morais, PCH Santa Rosa II Jusante, Santo Antônio de Pádua II) — entram nas próximas rodadas do cron (12 consultas por rodada). A 2ª rodada manual levou 115 s (consultas de cota iniciais), perto demais do limite de 120 s: limites reduzidos para 12 consultas/10 s de cotas e 75 s de leituras por rodada (publicado).

## 12/12/2026 — Belmiro Braga em Outros estados · MG; botão "texto curto" no Compartilhar chuva
- **Belmiro Braga** (estação Sobraji, ANA) aparecia como REDEC Sul I nas tabelas de chuva/Dados e no compartilhar. É município de MG: Belmiro Braga, Matias Barbosa e Simão Pereira passaram a **Outros estados · MG** (`MUNICIPIOS_OUTROS_ESTADOS` em api.ts e `REDEC_EXTRA` em publico_chuva_views.py). A aba Monitoramento dos rios NÃO mudou (usa a REDEC do próprio backend, Sul I, por causa da cheia do Paraibuna chegando a Três Rios — pedido de 29/11). Conferido em produção: `/api/publico/chuva/` devolve Belmiro Braga em OUTROS ESTADOS · MG.
- **Texto curto** (pedido do usuário, com modelos do plantão): novo `ShareData.textoCurto` e botões "📝 Copiar só texto curto" / "📤 Compartilhar só texto curto" no ShareModal (hoje só o Compartilhar da chuva preenche). Formato: "Acumulados pluviométricos em 1 hora. (47,2mm/1h). Registro de chuva FORTE em Varre-Sai.\n\nFonte: <rede da estação>". Janela = coluna que ordena; classe pelas faixas da legenda (como no modelo do plantão, que aplica 5,1–25 a 9,6 mm/15 min); vários municípios na mesma classe → "maior valor: X em Y"; sem chuva → "Sem registro de chuva…". O texto atual (imagem + lista) NÃO foi alterado. Publicado e conferido em produção (botão aparece; sem chuva no momento do teste).
- **Legenda da imagem**: modelo visual enviado ao usuário (legenda no topo, letra maior, com os valores de cada faixa); aguardando OK antes de publicar (regra: mostrar modelo antes).
- 12/12/2026 (a pedido): em "Compartilhar imagem + texto" (celular) da tabela de chuva, a legenda que vai junto com a imagem passou a ser o **texto curto**; "Copiar texto" e "Compartilhar texto" seguem com o texto longo. A imagem não mudou. Outras tabelas (sem texto curto) seguem como antes. Publicado.
- 12/12/2026 (correção pedida): **texto curto da chuva** — 1ª linha sempre `*Painel Integrado de Monitoramento - CEMADEN-RJ/SEDEC*` e rodapé com a fonte DA TABELA (não a da 1ª estação): rede única → nome da rede ("Fonte: DCM/Plugfield", "Fonte: CEMADEN-RJ"); Precipitação → "Fonte: Todas as fontes"; com redes tiradas → "Fonte: Todas as fontes, menos DCM/Wunderground e INEA" (ou, se sobraram até 3, só as que ficaram: "Fonte: AlertaRio e INEA"). A lista de locais passou a "A, B, C, D e outras". Na caixa **Redes** todas vêm marcadas: para tirar uma basta desmarcá-la (antes era preciso marcar as outras 10). Publicado e conferido em produção (Todas / menos 1 / menos 2).

## 17/12/2026 — Sirenes: coluna "1 Mês" do portal gravada como "no mês"
- Causa: MAPA_ACUMULADOS_OFICIAIS['cemaden_rj_sirenes'] ligava a coluna "1 Mês" do portal (30 dias corridos) a cumulado_mes_mm; o mês das sirenes ficava inflado (Barra do Piraí 297–520 mm contra ~200 mm da ANA).
- Correção: a coluna passa a alimentar cumulado_1mes_mm; o mês de calendário volta ao cálculo do painel. Publicado em api/views.py (py_compile OK, API pública 200, conferido em produção).

## 17/12/2026 — Mês reconstruído a partir dos acumulados oficiais de 24 h
- Problema: fontes balde (CEMADEN Nacional/MCTIC, INEA) perdem leituras; o mês ficava abaixo do oficial de 96 h (44 de 237 estações MCTIC, 11 do INEA).
- Solução: novo api/chuva_mes_reconstruido.py soma, por dia, o maior entre o acumulado oficial de 24 h lido logo após a meia-noite (AcumuladoOficial) e a nossa soma; hoje = maior entre a nossa soma e a janela oficial que cabe. Nunca abaixo do calculado; mes_reconstruido=True no item. Teste novo: api/test_chuva_mes_reconstruido.py (3 OK).
- Publicado (py_compile OK, API 200). Resultado: MCTIC com mês < 96h oficial caiu de 44 para 22; INEA de 11 para 0. Barra do Piraí MCTIC: 75,2 -> 141,0 e 63,6 -> 76,2 mm.

## 18/12/2026 — Radar x estações em São João da Barra (consulta, nada publicado)
- Radar de Macaé (INEA, 297 quadros/24 h), Pico do Couto (143) e mosaico INEA (145) analisados sobre o contorno do município (rj_municipios.geojson); 2 episódios com núcleos: 17/12 18h45–20h00 (até 38–43 dBZ) e 23h00–23h55 (até 38–43 dBZ).
- Estações: só 3 do CEMADEN (MCTIC) no município (G2-330500001A/2A/3A). Leituras gravadas no painel cobrem só uma fração do oficial de 24 h (perda de baldes da fonte).
- Imagens: docs/radar-sao-joao-da-barra-17-12-2026.png (Macaé), docs/radar-pico-do-couto-sao-joao-da-barra-17-12-2026.png, docs/mosaico-inea-sao-joao-da-barra-17-12-2026.png.

## 18/12/2026 — Auditoria da chuva gravada × oficial de todas as redes
- Teste `test_reconciliacao_corrige_sozinha_e_deixa_auditoria` falhava sozinho desde 07/12: dados fixos de 07/11 saíram da janela de 30 dias contada de "hoje". Corrigido fixando a data no teste (11 OK).
- Medição (nosso cálculo × oficial, todas as estações): CEMADEN Nacional 54% em 24 h e 46% em 96 h; INEA 74%/77% (30 dias 334%); Alerta Rio 93%/100% (mês 114%); sirenes 96–98%; Niterói 95–97%; Macaé e Plugfield 100%; Wunderground: 1 estação (id 135) duplicando o total do dia. Detalhes, causas e validação do método em docs/auditoria-chuva-gravada-18-12-2026.md.
- Publicado: rota só de leitura `POST /api/admin/auditoria-chuva/` (core/auditoria_chuva.py) e migração 0043 (tabela ChuvaDiaria) aplicada em produção.
- Pronto no repositório (aguardando publicação): core/reconciliacao_chuva.py (fechamento do dia pelo total oficial 48 h − 24 h / 24 h e ajuste das leituras do dia; variação do oficial de 24 h ao vivo no CEMADEN Nacional e INEA), ganchos de madrugada nos conectores CEMADEN Nacional, INEA, Alerta Rio, Niterói e sirenes, Wunderground pela diferença do total, ação `fechar_dias` (simular/aplicar) na rota de auditoria. Testes: api/test_reconciliacao_chuva.py.
- 18/12 (tarde): publicado (core/reconciliacao_chuva.py, ganchos dos conectores, Wunderground pela diferença, rota com `fechar_dias` e `wunderground_viradas`; py_compile OK, 259 testes OK, rotas públicas 200). Reprocessado 04/10–17/12: CEMADEN Nacional 113.093 leituras, INEA 21.281, Alerta Rio 15.673, Niterói 7.850, Wunderground 310 (−1.813 mm duplicados em 64 estações). "30 dias" do INEA saiu do mapa de oficiais (incoerente com o 24 h do próprio INEA). Resultado e conferências em docs/auditoria-chuva-gravada-18-12-2026.md.
- 18/12 (fim da tarde): Alerta Rio — causas do excesso: picos espúrios do próprio feed depois descartados (Barra/Itanhangá 350,6 mm em 5 min em 13/11 e 581,4 mm em 15 min em 04/12) e mistura de horários portal × JSON; conector corrigido (portal só no mesmo instante, 10 min pelo JSON, teto de 60 mm por intervalo) e publicado (testes api/test_alerta_rio_chuva.py). Ecowitt — dados gravados iguais ao histórico oficial da API (4 estações, dia a dia); o "mês" do aparelho saiu da tabela. Sirenes — achada no portal a "Consulta do Histórico dos Pluviômetros (Calculado)" (registros de 15 min desde a instalação); importador core/sirenes_historico.py publicado e aplicado em 04/10–17/12 nas 85 estações com pluviômetro (ação `sirenes_importar`).

## 18/12/2026 — ICON parado desde 01/12 (rotina "Grades dos modelos numéricos")

- Sintoma: o job `gerar (icon)` falhava em todas as execuções desde pelo menos 12/12 com "nenhuma rodada completa encontrada" (exit 1); os outros modelos e o `publicar` seguiam. O ICON publicado no mapa era a rodada 2026120100.
- Causa: o DWD desligou o caminho antigo dos dados abertos (`weather/nwp/icon/grib/HH/...`, arquivos `.grib2.bz2`, hoje 404). Os dados passaram para o layout v1: `weather/nwp/v1/m/icon/p/{VAR}/r/{AAAA-MM-DDTHH:00}/s/PT{hhh}H00M.grib2` (superfície) e `.../{VAR}/lvt1/100/lv1/{nível em Pa}/r/...` (isobárico), sem compressão bz2; CLAT/CLON no passo PT000H00M de cada rodada. A grade continua a icosaédrica de 2.949.120 células.
- Correção: `scripts/modelos/icon.py` ajustado ao novo layout (aceita GRIB com ou sem bz2). Teste local na rodada 2026121818, passos 0 e 6: 39 variáveis, T2m 17,7–29,3 °C e geopotencial de 500 hPa 5.868–5.922 m no Sudeste. Commit 4e5f7b1; execução manual da rotina disparada para conferir no GitHub.

## 18/12/2026 — Levantamento do app SeaSpot e aba Hidrologia → Praias e mar
- O quê: levantamento do app SeaSpot (OceanPact) a pedido do usuário — páginas da OceanPact, Google Play, App Store e 16 capturas de tela que ele fez no celular — comparado com o painel; checagem das boias do SiMCosta e da balneabilidade do INEA como fontes. Catálogo e recomendação em docs/seaspot-levantamento.md.
- Mudança: a sub-aba "Marés" saiu de Meteorologia e virou a sub-aba "Praias e mar" da Hidrologia (mesmo componente MaresPanel). Arquivos: frontend/src/components/Dashboard.tsx, MeteorologiaPanel.tsx, MaresPanel.tsx (comentário), DataTable.tsx (comentário); docs/mares-praia.md (local da tela).
- Verificação: `next build` sem erro; ESLint dos arquivos alterados igual ao do main. A tela não foi aberta no navegador (exige login).
- Pendências: confirmar de produção o id da boia RJ-4 na API do SiMCosta e criar o conector; baixar um boletim recente de balneabilidade do INEA para ver se os resultados vêm como texto; publicar o frontend depois do merge.

## 18/12/2026 — Publicada a sub-aba Hidrologia > Praias e mar (PR #11)

Resultado: a sub-aba Praias e mar está no ar em produção e a sub-aba Marés saiu da Meteorologia.

- Origem: PR #11 juntado à `main` no GitHub (commit a16e5ac); `main` local atualizada com `git pull`.
- Build: cópia limpa da `main` fora do Google Drive (`git archive a16e5ac frontend` em `C:\Users\antho\tmp-build\deploy-a16e5ac`), `npm ci` e `NEXT_PUBLIC_API_BASE_URL=https://cemadenrj.preserve.rio.br/api npm run build` (Next 16.3.5, 7 rotas estáticas). Como manda a regra de produção da Meteorologia, a arte e o Suporte (ainda sem aprovação) entraram como stubs só nessa cópia (`AcumuladosArte.tsx`, `AvisoArte.tsx`, `SuporteMeteorologia.tsx`) e `public/arte/` foi retirada; o repositório não foi alterado. A primeira tentativa de build falhou na checagem de tipos dos stubs (erro meu nos stubs, não no código do PR); corrigidos, o build passou.
- Conferências antes do envio: `grep "SIGA NOSSAS REDES" out` = 0; API compilada = produção (o `localhost:8000` que aparece é só o valor reserva do código); "Praias e mar" presente no pacote.
- Envio: `frontend/out/` por SFTP para `~/cemadenrj.preserve.rio.br/` (124 arquivos, 0 falhas).
- Conferência em produção: `/`, `/chuva/`, `/publico/`, `/tv/`, `/rios/`, `praias-rj.json`, `mares-2026.json` e a API respondem 200. No painel logado (Chrome, após recarregar sem cache por causa do service worker), Hidrologia mostra as 4 sub-abas e Praias e mar abre com a tábua do Porto do Rio de Janeiro de 18/12, condições, Sol e Lua e a previsão por hora. Print: docs/praias-e-mar-producao-18-12-2026.jpg.
- Quem estiver com o painel aberto pode precisar recarregar a página (Ctrl+Shift+R) para ver a versão nova.

## 18/12/2026 — Emulador de Android para o levantamento do SeaSpot (OceanPact)

Resultado: emulador Android 15 com Google Play pronto e aberto neste computador, aguardando o usuário entrar com a conta Google e instalar o SeaSpot.

- Sem Android Studio (exigiria instalação como administrador): ferramentas oficiais de linha de comando do Android em `C:\Users\antho\Android\Sdk` (cmdline-tools 24.0, platform-tools/adb 37.0.3, emulator 37.3.10) e JDK 21 da Microsoft em `C:\Users\antho\Android\jdk-21.0.13.1+2`. Downloads só de dl.google.com e aka.ms. Licenças do Android SDK aceitas com autorização do usuário.
- Imagem `system-images;android-35;google_apis_playstore;x86_64` (Android 15 com Google Play, r09) e aparelho virtual `SeaSpot_API35` (perfil Pixel 7, 4 GB de RAM, 8 GB de dados, Play Store ligada, dados guardados no próprio AVD em `C:\Users\antho\.android\avd\` para o login não se perder). Aceleração WHPX disponível (sem mudança de configuração do Windows).
- Obs.: o `sdkmanager.bat` quebra nomes de pacote com `;` quando chamado do bash; a imagem foi instalada pela CLI nova (`android sdk install system-images/android-35/google_apis_playstore/x86_64`).
- Para reabrir o emulador: `C:\Users\antho\Android\Sdk\emulator\emulator.exe -avd SeaSpot_API35`. adb: `C:\Users\antho\Android\Sdk\platform-tools\adb.exe`.
- Print da tela inicial: docs/seaspot/00-emulador-pronto.png. Login na Play Store e instalação do SeaSpot ficam com o usuário; o levantamento do app vai para docs/seaspot-levantamento.md.

## 18/12/2026 (noite) — Levantamento do SeaSpot no emulador

Resultado: app percorrido no emulador, 16 prints e o mapa das fontes de dados registrados em docs/seaspot-levantamento.md (seção 7).

- O usuário entrou na Play Store com a própria conta e instalou o SeaSpot 2.0.1.0; navegação por adb, sem fotografar telas de conta.
- O mapa ficava em branco com a GPU em software (SwiftShader); emulador reaberto com `-gpu host` (NVIDIA GTX 1650) e o mapa passou a aparecer.
- Lista de recursos da página lida pelo canal de depuração do Chrome via adb (só endereços e nomes de parâmetros). Fontes por trás do app: SiMCosta (10 boias; no RJ só a RJ-4 com dados), INMET (21 de 28 estações de vento), INEA (252 de 517 pontos de balneabilidade, com coordenadas).
- Prints em docs/seaspot/ (00 a 16, JPEG 540×1200); o print 00 do emulador passou de PNG para JPEG.

## 21/12/2026 — 19 itens do SeaSpot e do Mapa: código pronto e modelo visual (nada publicado)

Resultado: 18 dos 19 itens aprovados estão prontos e testados no painel local; o item 4 (balneabilidade do INEA em pontos) ainda não tem os dados; nada foi publicado, aguardando o OK do modelo visual.

- **Dados (backend, sem mudança visual):**
  - Boia RJ-4 do SiMCosta (FURG): `backend/ingestion/simcosta.py`, modelo `BoiaLeitura` (migração 0044), rota pública `/api/publico/boias/?horas=48`, carona no ciclo do INEA (só baixa se a última leitura tiver mais de 35 min) e ação admin `sync_simcosta`. Rota da fonte: `https://simcosta.furg.br/api/intrans_data?boiaID=12&type=json&time1=<unix>&time2=<unix>&params=...` (o `params` é obrigatório). RJ-1 e RJ-2 estão inativas. Grava os valores como a fonte manda (vento em m/s, direções no norte verdadeiro). Teste real: 89 leituras de 48 h.
  - Chuva no horário do quadro do radar: rota `/api/chuva-no-horario/?t=ISO&minutos=60` (só logado), soma das leituras `chuva_mm` em (t−60 min, t] por estação.
  - Testes: `api.test_simcosta` (3) e `api.test_chuva_horario` (3) passam.
- **Frente (`frontend/src`):**
  - Praias e mar: swell e onda do vento separados; cartão da boia mais próxima; cartão do vento medido no INMET mais próximo; previsão de 7 dias com gráfico de onda colorido pelo período e tabela colorida (hora a hora hoje, de 6 em 6 h depois).
  - Mapa → Estações: barra do tempo no rodapé (`components/mapa/BarraTempo.tsx`) com hora do quadro em destaque e escala de cores; painel de opções que fecha ao dar play ou mudar o quadro; estações em pontos pequenos durante a animação; opção "chuva de 1 h até a hora deste quadro" ao pausar num quadro antigo; coluna de controles à direita (filtros, camadas, legenda, localização); vento animado com partículas a partir das grades ICON/GFS/IFS/AIFS que o painel já gera.
  - Mapa → Mar (sub-aba nova, também dentro de Praias e mar): praias coloridas pelo risco das próximas 24 h (verde < 1,5 m; amarelo 1,5–2,5 m ou vento ≥ 37 km/h; vermelho ≥ 2,5 m), boia RJ-4 e camada de balneabilidade (sem dados ainda).
  - Faixas de aviso recolhidas numa linha só na aba Mapa (as faixas das sirenes ficam sempre visíveis); sub-abas do Mapa como pílulas com ícone.
- **Verificação:** tipos (tsc) sem erro; lint sem erros nos arquivos novos (os erros que restam em `Dashboard.tsx`, `MapView.tsx` e `MapaBolhas.tsx` já existiam). Painel local com banco SQLite de teste e dados reais de Alerta Rio, INEA, Niterói e da boia; o vento do INMET nas imagens é fictício (o banco local não tem a chave do INMET). Corrigidos durante o teste: atribuição do mapa escondida atrás da barra, gráfico de 7 dias ilegível no celular, mapa do Mar mal enquadrado no celular (agora abre no litoral inteiro e a legenda recolhe).
- **Modelo visual:** 8 imagens em `docs/modelo-mapa-21-12/` (PC e celular), enviadas ao usuário para OK antes de publicar.
- **Pendências:** item 4 (pontos de balneabilidade a partir do boletim semanal do INEA, que só traz mapas em imagem); publicar backend (migração 0044) e frente depois do OK; atualizar `fontes-de-dados.md` com o SiMCosta.

## 21/12/2026 — Publicação dos 19 itens (Mapa, Mar, Praias e mar, boia RJ-4)

Resultado: backend e painel publicados com o OK do usuário ao modelo visual; radar com barra do tempo, sub-aba Mar e Praias e mar novos estão no ar.

- Backend por SFTP: primeiro `core/models.py`, a migração `0044_boia_leitura` e `ingestion/simcosta.py`; migração aplicada por `POST /api/admin/migrate/` (sessão de administrador no Chrome; o servidor não tem shell); depois `api/publico_boias_views.py`, `api/chuva_horario_views.py`, `api/admin_views.py` e `api/urls.py`. Todos compilados antes do envio.
- Conferência: `/api/publico/chuva/` e `/api/publico/boias/` respondem 200; `/api/chuva-no-horario/` responde 403 sem login e 200 logado (564 estações na última hora).
- A ação `sync_simcosta` exige o segredo de administração, que não fica neste computador; a boia passa a ser preenchida pela carona no ciclo do INEA (a primeira passada busca 26 h).
- Frente: cópia limpa em `C:\Users\antho\tmp-build\deploy-2112`, com arte e Suporte da Meteorologia trocados pelos arquivos provisórios e sem `public/arte/`; `npm ci` e build com `NEXT_PUBLIC_API_BASE_URL=https://cemadenrj.preserve.rio.br/api` (7 rotas); `SIGA NOSSAS REDES` = 0; 125 arquivos enviados por SFTP.
- Conferência em produção: `/`, `/chuva/`, `/publico/`, `/tv/`, `/rios/` e `praias-rj.json` respondem 200; no painel logado (depois de limpar o service worker) aparecem as pílulas, a coluna de controles, "2 avisos" recolhidos e o radar Pico do Couto com a barra do tempo (print em `docs/modelo-mapa-21-12/09-producao-radar-barra.jpg`).
- Boia conferida em produção minutos depois: carona do INEA gravou a RJ-4 (última medição 00h21 de 21/12, onda 0,36 m, 13,3 s, água 24,4 °C; 10 medições nas últimas 6 h).
- Pendências: item 4 (balneabilidade em pontos); quem estiver com o painel aberto pode precisar recarregar com Ctrl+Shift+R.

## 21/12/2026 — Balneabilidade do INEA em pontos e clique na praia (publicado em 21/12)

Resultado: o boletim semanal do INEA passa a ser lido sozinho (279 de 279 pontos) e aparece no mapa do Mar e no detalhe da praia; o clique numa praia do mapa já troca a previsão de baixo.

- Pedido do usuário: fazer a balneabilidade do INEA (item 4) e, em Praias e mar, atualizar a parte de baixo ao clicar na praia, sem botão.
- Clique na praia: `MapaMar` ganhou `onSelecionarPraia` e `praiaSelecionada` (contorno azul na praia escolhida); em `MaresPanel` o mapa fica aberto e a seleção atualiza a maré, as condições, as medições e os 7 dias. Tocar num losango de balneabilidade seleciona a praia mais próxima (até 3 km), porque no celular o toque às vezes cai no losango.
- Leitor: `scripts/balneabilidade/ler_boletim.py` + `catalogo.json` (23 mapas, 279 pontos). Calibração com nomes identificados à mão em cada mapa e coordenadas pela grade impressa (16 mapas) ou por ajuste contra praias conhecidas (7 mapas). Ferramentas e dados da calibração em `scripts/balneabilidade/calibracao/`. Detalhes em `docs/balneabilidade-inea.md`.
- Robô: `.github/workflows/balneabilidade-inea.yml` (2 vezes por dia) publica no branch `dados-balneabilidade` e guarda o histórico de cada boletim. Só começa a rodar depois do push para o GitHub.
- Painel: `lib/balneabilidade.ts` lê do branch de dados (com reserva em `/balneabilidade-inea.json` do site); losangos no `MapaMar` (verde própria, vermelho imprópria, claro e tracejado se a coleta tem mais de 10 dias); cartão "Balneabilidade · INEA" em `PraiaMedicoes` com os pontos a até 1,5 km.
- Verificação: leitura 279/279 sem cor duvidosa, 23/23 mapas reconhecidos, datas de todas as regiões; caminho completo (página do INEA → PDF → JSON) em 10 s; segunda execução reconhece o boletim já publicado. Grade × ajuste concordam em 0,1–0,5 km onde há os dois. Zona Sul igual ao SeaSpot (Flamengo e Botafogo impróprias, Copacabana e Leme próprias). `tsc` e `eslint` limpos nos arquivos alterados; testado no painel local (PC e celular).
- Modelo visual em `docs/modelo-balneabilidade-21-12/` (5 imagens), aguardando o OK do usuário.
- Observação do teste local: o service worker do painel segurava a versão antiga mesmo com o servidor de desenvolvimento reiniciado; foi preciso desregistrar e limpar o cache.
- Pendências: OK do modelo visual → publicar a frente (com `balneabilidade-inea.json` na raiz do site como reserva); push para o robô começar a rodar.
- Publicação (21/12, com OK do usuário): frente gerada em cópia limpa (`tmp-build/deploy-2112`, com os arquivos provisórios da arte e do Suporte da Meteorologia) e enviada por SFTP (126 arquivos), com `balneabilidade-inea.json` (boletim de 18/12) na raiz do site como reserva. Conferido no painel logado: 279 losangos no mapa do Mar e clique na praia (Praia do Fadu) atualizando a maré, as condições e a tabela de baixo. O robô do GitHub só começa depois do push.

## 21/12/2026 — Ficha lateral (PC) e inferior (celular), mapa de fundo e boia RJ-4 completa (publicado)

Resultado: clicar numa estação, posto do Flood Hub, ponto do modelo, boia ou praia abre a ficha ao lado do mapa no PC (o mapa encolhe) e embaixo no celular (3 alturas); a coluna da direita ganhou Estações, Modelo numérico e Mapa de fundo; a boia RJ-4 tem histórico e página própria.

- Pedido do usuário (com telas do SIIA/INEA): detalhes da estação numa tela lateral sem cobrir o mapa, embaixo no celular com a tela dividida; botões de Modelo numérico e Estações na coluna da direita; troca do mapa de fundo (satélite etc.); página com todos os dados da boia RJ-4. Respostas: ficha empurra o mapa; 3 alturas; Esri e EOX; 12 meses de histórico da boia.
- Ficha (`components/mapa/FichaLayout.tsx`): PC = painel de 400–420 px à direita; celular = folha com espiada (30%), metade (56%) e tela cheia, arrastando a alça ou tocando nela; Esc e o botão voltar do celular fecham; o endereço ganha `?ficha=...` (link copiável; abrir o link já abre a ficha quando os dados chegam). Só uma ficha por vez; anel azul na estação escolhida e o mapa recentraliza.
- Conteúdo por tipo: estação (`FichaEstacao.tsx`) com chuva (barras 4 h/24 h/7 dias e acumulados), nível do rio (24/72/168 h com as cotas), temperatura e vento, sirene; Flood Hub (`FloodHubConteudo`, o mesmo conteúdo do antigo modal); ponto do modelo numérico (meteograma); boia (`FichaBoia.tsx`); praia e ponto de balneabilidade na sub-aba Mar. Os balões (popups) saíram do mapa de Estações e do Mar; Hidrologia → Praias e mar continua como antes.
- Coluna da direita (`ColunaControles.tsx`, agora genérica): Estações (modo das bolinhas), Filtros, Camadas, Modelo numérico, Mapa de fundo, Legenda e Localização. A etiqueta do modo fica pequena no canto esquerdo e abre o painel de Estações.
- Mapa de fundo (`lib/fundoMapa.ts`, `CamadaFundo.tsx`): Padrão (OSM), Cinza claro e Escuro (Esri Canvas), Topográfico (Esri), Relevo (OpenTopoMap), Satélite (Esri World Imagery com nomes) e Satélite aberto (EOX Sentinel-2 2024, CC BY-NC-SA). A escolha vale para os mapas e fica guardada no navegador. CARTO ficou de fora: hoje exige chave.
- Boia: `ingestion/simcosta.py` passou a guardar também Tp5, 2ª temperatura da água, salinidade, turbidez, clorofila e oxigênio, e ganhou `carregar_historico` (mês a mês) e `historico`. Rotas novas: `GET /api/publico/boias/<codigo>/?horas=` ou `?inicio&fim` (até 35 dias) e `POST /api/admin/boias/historico/` (só superusuário, até 4 meses por chamada). Página pública `/boia?codigo=RJ-4` com períodos, datas livres, gráficos de todas as variáveis, tabela e CSV.
- Verificação: 6 testes do SiMCosta passando; `tsc` e `eslint` limpos nos arquivos novos e alterados (os avisos que sobram em `MapView.tsx` e `MapaBolhas.tsx` já existiam). Testado no painel local em PC e celular: ficha de chuva e de rio, 3 alturas, link direto (`?ficha=`), satélite, painel de Estações, ficha e página da boia (30 dias carregados só no banco de teste local).
- Ajustes durante o teste: valor sem dado aparecia "— mm" (agora só "—"); texto de cota repetido; o link direto perdia o `?ficha=` antes de os dados chegarem; no celular a legenda do Mar cobria o mapa com a ficha aberta (agora recolhe).
- Modelo visual em `docs/modelo-ficha-21-12/` (9 imagens), aguardando o OK do usuário. No banco local os rios têm uma leitura só, então o gráfico de nível aparece como "Poucas leituras"; em produção mostra a linha.
- Pendências após o OK: enviar o backend (`ingestion/simcosta.py`, `api/publico_boias_views.py`, `api/admin_views.py`, `api/urls.py`; sem migração), carregar os 12 meses da boia em produção, regra `.htaccess` para `/boia`, publicar a frente e conferir.
- Publicação (21/12, com OK do usuário): backend da boia enviado por SFTP (4 arquivos, sem migração; rota `/api/publico/boias/RJ-4/` respondendo). Histórico de 12 meses da RJ-4 carregado em produção pela rota de administração (5 chamadas, 21/12/2025 até agora): 15.165 medições, 70 delas atualizadas com as variáveis novas. Regra `RewriteRule ^boia/?$ /boia.html [L]` adicionada ao `.htaccess` da raiz (cópia em `.htaccess.bak-boia`). Frente gerada em `tmp-build/deploy-2112` com os arquivos provisórios da arte e do Suporte e enviada (132 arquivos). Conferido no painel logado: ficha de rio (UHE Simplício Moura Brasil) aberta à direita com gráfico de nível de 72 h e chuva; página `/boia/?codigo=RJ-4` com gráficos e tabela. Prints `10-producao-ficha-rio.jpg` e `11-producao-pagina-boia.jpg` em `docs/modelo-ficha-21-12/`. Na primeira abertura o mapa mostrou "Rios · 0" por alguns segundos enquanto as estações carregavam (não é erro).

## 21/12/2026 — Radar de Petrópolis: o que chega pelo FTP

Resultado: o radar envia um único produto, o MAX em PNG transparente, de 5 em 5 minutos; não há outro produto, volume bruto ou pasta de radar no servidor.

- Pedido do usuário: verificar se o radar de Petrópolis manda mais algum dado pelo FTP além do que o painel já usa.
- Listagem só de leitura por SFTP de `preserve.rio.br/radar_petropolis` (raiz do FTP do radar): `index.html`, `.ftpquota` e `Mapa_Morin/max_png` com 4.662 arquivos `iris-focusAAMMDDhhmmss.MAX####_transparente.png` (198 MB, média de 42 KB), de 26/11 23h55 a 22/12 01h30 UTC. O número depois de `MAX` é um contador sequencial da varredura, não um produto diferente.
- Intervalo: 5 min em 4.616 casos. Lacunas acima de 1 h: 27/11–29/11 (59 h), 03/12 (4,7 h), 05/12–07/12 (44 h), 07/12–09/12 (51 h), 16/12 (1,4 h) e 16/12–18/12 (48 h).
- Procurei também arquivos de radar (IRIS/RAW, volume, HDF5, CAPPI, PPI) em `public_ftp`, nos sites `monitoramento.preserve.rio(.br)`, em `public_html`, `tmp` e nos uploads do WordPress: nada.

## 22/12/2026 — Filtro de fonte nos rios, nomes no mapa do NM, limiar nas bolinhas, zoom único nas imagens e "Tempo" (nada publicado)

Resultado: itens 1, 2, 3, 5 e 6 do pedido de 22/12 prontos e testados no painel local; 4, 7 e 8 aguardam decisão sobre as propostas.

- Pedido do usuário (8 itens, com prints): (1) filtro por fonte em Hidrologia → Monitoramento dos rios; (2) desligar os nomes dos municípios no mapa do NM; (3) esconder estações abaixo de um valor (chuva 1 h/24 h, rajada e outros); (4) área maior dos modelos numéricos; (5) mesmo zoom/ampliar em todas as imagens da Meteorologia, com várias janelas ao mesmo tempo; (6) sub-aba Clima → Tempo; (7) temperatura e chuva animadas como o vento e escala de temperatura até 45 °C; (8) valor junto do cursor no modelo numérico.
- (1) `MonitoramentoRios.tsx`: filtro "Fonte" (múltipla escolha, montado das fontes presentes); vale também para o Compartilhar.
- (2) `monitoramento/MapaNiveis.tsx`: botão "nomes NM 3+" na coluna de zoom alterna NM 3+ → NM 4+ → sem nomes; `CompartilharNM.tsx`: escolha "Nomes no mapa" (NM 3+, NM 4+, nenhum) na imagem 1.
- (3) `lib/mapaLimiar.ts` + painel Estações (`ConteudoModosMapa`) + `MapView.tsx`: "Mostrar só a partir de" (chuva 1 h, chuva 24 h, rajada, temperatura, máxima, umidade máxima) e "Mostrar só até" (mínima, umidade mínima); com o filtro ligado, as sem leitura (—) também somem; a contagem da etiqueta acompanha; guardado por modo no navegador.
- (5) `components/ui/ImagemZoom.tsx`: zoom na própria imagem (+, −, ⟲, duplo clique, Ctrl + roda, pinça, arrastar) e "Ampliar" em janela separada do navegador (várias ao mesmo tempo; cabem em outro monitor); no celular ou com a janela bloqueada, abre por cima da tela. Aplicado em: cartas do INMET, quadros de imagem da Previsão numérica (o COSMO passou a ocupar o quadro todo), meteogramas (Marinha e INMET), sondagens (CPTEC, INMET, MONAN; saiu o "abrir em tela cheia") e sub-aba Tempo. As cartas da Marinha já eram mapa com zoom.
- (6) `MeteorologiaPanel.tsx` e `ClimaPanel.tsx`: rótulo e título "Tempo".
- Teste local: `tsc` limpo e `eslint` sem erros novos. Para testar no banco local (só teste) foram gravadas leituras fictícias de chuva, rajada e temperatura em 107 estações e níveis de NM fictícios em 44 municípios. Ajuste durante o teste: os botões da imagem mudavam de lugar quando o ⟲ aparecia (o 2º clique caía no −); agora ficam fixos. A janela separada ganhou enquadramento inicial com margem para o título.
- Modelo visual em `docs/modelo-melhorias-22-12/`, aguardando o OK do usuário.
- Ajuste pedido depois (22/12): a opção do Flood Hub "Incluir postos não verificados pelo Google" tinha ido para o topo do painel Estações (difícil de achar). Voltou para logo abaixo da etiqueta do modo, no canto do mapa, junto do resumo dos eventos, como era antes de 21/12 (`EtiquetaModoMapa` em `MapaBolhas.tsx`); continua também no painel. Testado no PC e no celular: marcar a opção recarrega os postos com `?todos=1`. Imagens `07a` e `07b` em `docs/modelo-melhorias-22-12/`.

## 22/12/2026 — Levantamento: nowcasting hidrológico, Belmiro Braga e bases de bacias (nada alterado)

Resultado: proposta enviada ao usuário; nenhuma mudança no código.

- Pedido: mudar o texto do Nowcasting da hidrologia (modelo "SEDEC-RJ / CEMADEN-RJ / NOWCASTING HIDROLÓGICO – REDEC 5"), mapa e card de imagem dos informes, Nota Hidrológica, Belmiro Braga como MG, e mapa de bacias/rios na Hidrologia (fontes ANA BHO 6, BHB250, IBGE BC250, INEA).
- Belmiro Braga: nas tabelas de chuva já é "Outros estados · MG" desde 12/12; na Hidrologia (Monitoramento dos rios e Nowcasting) continua REDEC 5 de propósito, pela decisão de 29/11 (`MG_SUL_I` em `core/rios_monitoramento.py`, que também vale para Matias Barbosa, Simão Pereira e Juiz de Fora; Carangola e Patrocínio do Muriaé ficam na REDEC 11 por `MG_NOROESTE`).
- Fontes conferidas: o GeoServer da INDE responde WFS em GeoJSON para o INEA (`INEA:bacias_hidrograficas_50k`, 146 polígonos e 25 bacias, ~5 MB; `INEA:regioes_hidro_rj_50k`; `INEA:gpl_rh_2024_25`; hidrografia linear 1:25.000 por RH, `INEA:gln_trecho_drenagem_rh_*_25`). Os nomes chegam com acentuação quebrada e precisam de correção. BHO 6 da ANA só existe como arquivo nacional (nível 5 = 1,1 GB, nível 6 = 2,6 GB, curso d'água = 2,9 GB, trecho de drenagem = 4,1 GB), sem serviço de recorte; BHB250 nível 4 = 25 MB. Nenhum arquivo foi baixado.

## 22/12/2026 — Publicado: filtro de fonte nos rios, nomes no mapa do NM, filtro de valores no painel Camadas, zoom único nas imagens, "Tempo" e Flood Hub

Resultado: no ar; painel enviado ao servidor (131 arquivos) e páginas conferidas (/, /publico/, /boia/, balneabilidade).

- Aprovados pelo usuário: itens 1, 2, 5 e 6 e o ajuste do Flood Hub. O item 3 (mostrar só a partir de um valor) foi movido, a pedido, do painel Estações para o painel **Camadas**, logo depois de "Camada das estações" (`FiltroLimiar` em `MapaBolhas.tsx`, usado por `PainelCamadas` em `MapView.tsx`); sem modo com filtro, o painel explica que é preciso escolher chuva, vento, temperatura ou umidade no botão Estações. Imagem `docs/modelo-melhorias-22-12/03b-pc-limiar-no-painel-camadas.jpg`.
- Build em `tmp-build/deploy-2112` com os stubs da arte e do Suporte da Meteorologia. O `balneabilidade-inea.json` ficou fora do envio de propósito: agora ele é atualizado pelo robô e não pode ser trocado por uma cópia mais antiga.
- BHO 6 da ANA: download autorizado e iniciado em `C:\Users\antho\dados-geo\bho6` (ottobacias nível 6, 2,6 GB, e cursos d'água, 2,9 GB), fora do repositório.

## 22/12/2026 — Nowcasting hidrológico refeito, MG, resumo, situação, Nota Hidrológica, mapa e card (só local)

Resultado: itens 1 a 7 da proposta da hidrologia prontos e testados no painel local; aguardando o OK do modelo visual para publicar.

- Texto do informe no modelo pedido: "SEDEC-RJ / CEMADEN-RJ / NOWCASTING HIDROLÓGICO – REDEC n", sem "INFORME OPERACIONAL" e sem "COMDEC e REDEC seguem monitorando!"; a linha da estação ganhou a cota de referência e o horário da leitura ("nível 3,63 m (alerta 3,50 m · transbordo 4,00 m) · estável · leitura 02:30"); opção "negrito do WhatsApp" (`core/nowcasting_hidrologia.py`).
- MG: município de outro estado continua agrupado na REDEC que recebe a água (decisão de 29/11), mas aparece como "MG" no texto ("NOWCASTING HIDROLÓGICO – MG", "Município: Belmiro Braga/MG") e "MG · a montante da REDEC 5" no card. Novo campo `uf` em `core/rios_monitoramento.py` (com cotas de atenção/alerta/extrema e posição da estação).
- Resumo do monitoramento (vários municípios, escolhidos com caixas), Situação detalhada por município (pico e mínimo de 7 dias, subida/queda, cotas; rota `/api/stations/nowcasting-hidrologia/situacao/`), Nota Hidrológica com rascunho dos fatos por REDEC e registro nº/AAAA + atualizações (modelo `NotaHidrologica`, migração 0045, `api/nota_hidrologica_views.py`, rotas `/api/notas-hidrologicas/` e `/rascunho/`).
- Tela (`NowcastingHidrologia.tsx`): abas Informes / Resumo / Nota Hidrológica; mapa das estações dos informes (`mapa/MapaInformes.tsx`) à esquerda no PC e em cima no celular (recolhível), clique no ponto leva ao card; card de imagem 1:1, 3:4 e 4:3 com mapinha e estações (`CompartilharNowcasting.tsx`).
- A migração 0045 vinha com um "rename index" da boia por diferença de nome; o nome do índice foi fixado no modelo para a migração só criar a tabela nova.
- Testes: 15 passando (`api.test_nowcasting_hidrologia`, `api.test_rios_monitoramento`); `tsc` limpo. Dados fictícios de cota e nível só no banco local de teste (5 estações do INEA e a Sobraji/MG). Imagens em `docs/modelo-hidrologia-22-12/`.

## 22/12/2026 — Bacias e rios (Hidrologia), camadas no Mapa e bacia na ficha (só local)

Resultado: itens 8 a 11 da proposta da hidrologia prontos no painel local; aguardando o OK do modelo visual para publicar.

- Download autorizado da BHO 6 da ANA (ottobacias nível 6, cursos d'água e trechos de drenagem, ~9,6 GB) em `C:\Users\antho\dados-geo\bho6` (fora do repositório). Camadas do INEA (RH 2024 e bacias 1:50 mil) pelo WFS do INDE.
- Arquivos novos em `frontend/public/geo/` (~2,4 MB no total): `rh-inea.geojson`, `bacias-rj-inea.geojson`, `otto4.geojson` (bacias fora do RJ com nome do rio principal), `otto6.geojson` (base do cálculo a montante), `rios-principais.geojson` (72 rios da ANA com área ≥ 300 km²), `estacoes-otto.json` (189 estações hidrológicas ligadas ao trecho de rio da ANA; 153 pelo nome do rio, as demais pelo trecho mais próximo). Scripts e passo a passo em `scripts/bacias/`.
- Sub-aba nova Hidrologia → **Bacias e rios** (`BaciasRios.tsx`, contas em `lib/bacias.ts`): RH, bacias do RJ e de fora, rios principais e estações na cor da cota; clique na estação = área a montante desenhada, área oficial da ANA (km²), estações a montante (pelo código Otto) e chuva média em 24 h e 72 h das estações de chuva dentro da área (média simples, sem as inválidas). Mapa à esquerda no PC, em cima no celular.
- Mapa → Estações, modo Rios: a opção "Mostrar bacia e rios (Muriaé)" virou "Mostrar bacias e rios", com as camadas novas.
- Ficha da estação hidrológica: linha "Bacia · RH · área a montante".
- Cuidado registrado: a área desenhada usa ottobacias nível 6 (aproximada); estações a mais de 1 km do trecho da ANA aparecem com "≈". O arquivo de ligação usa o id da estação em produção; no teste local foi gerada uma cópia com os ids do banco de teste só na pasta de build local.

## 22/12/2026 — Modelos numéricos: América do Sul, IFS 0,1° no Sudeste, partículas, transição e cruz (só local)

Resultado: itens 4, 7 e 8 prontos e testados no painel local; aguardando o OK do modelo visual. O gerador só passa a produzir as áreas novas depois do push (GitHub Actions).

- `scripts/modelos/gerar_grades.py`: modelos novos `gfs_as` e `ifs_as` (5°N–45°S, 85°W–20°W, 0,5°, passo de 6 h até 168 h, 15 variáveis sinóticas) e `ifs01` passou do RJ para o Sudeste. A busca da rodada tenta de novo quando o servidor do ECMWF fecha a conexão (aconteceu duas vezes no teste). Workflow `modelos-grades.yml` com os dois modelos novos na matriz.
- Testado localmente: rodadas curtas de `gfs_as`, `ifs_as`, `ifs01`, `ifs` e `gfs` geradas e servidas ao painel local (`NEXT_PUBLIC_DADOS_MODELOS=/_modelos` só no ambiente de teste).
- Frontend: seletor "Área" (`UiModelo.tsx`), escalas próprias da América do Sul e t2m de -5 a 45 °C (`lib/modelosGrade.ts`), fontes novas na Previsão numérica (`lib/previsaoNumerica.ts`), partículas dentro do painel do Modelo numérico seguindo a hora (`CamadaVentoParticulas.tsx`, `PainelModeloMapa.tsx`, `MapaModelo.tsx`; a opção saiu do painel Camadas em `MapView.tsx`), transição suave e cruz com valor/marcador arrastável (`CamadaGradeCanvas.tsx`).
- `tsc` limpo; lint sem erros novos (restam só os antigos do `MapView.tsx`).
- Imagens: `docs/modelo-melhorias-22-12/20` a `24`.

## 22/12/2026 — Publicado: hidrologia (Nowcasting, Nota Hidrológica, Bacias e rios) e modelos (América do Sul, IFS 0,1° Sudeste, partículas, cruz)

- Aprovação do usuário às 15 imagens (`docs/modelo-hidrologia-22-12/01..11`, `docs/modelo-melhorias-22-12/20,21,23,24`).
- Backend enviado por SFTP (compilado antes): `core/rios_monitoramento.py`, `core/nowcasting_hidrologia.py`, `core/models.py`, `core/migrations/0045_nota_hidrologica.py`, `api/views.py`, `api/nota_hidrologica_views.py`, `api/urls.py`. Migração `core.0045_nota_hidrologica` aplicada sem erro.
- Rotas conferidas logado: `/api/notas-hidrologicas/` (200, lista vazia) e `/api/notas-hidrologicas/rascunho/` (200, rascunho nº 01/2026 gerado com as cotas atuais). Rotas públicas seguem 200.
- Painel publicado (sem arte/Suporte da Meteorologia; sem dados de teste `_modelos`/`.env.local`), com `public/geo/` (RH, bacias INEA, otto4/otto6, rios principais e `estacoes-otto.json` com IDs de produção). Nenhuma página nova, sem mudança no `.htaccess`.
- Conferido em produção: Bacias e rios → clique em UHE Rosal Montante 2 mostra Bacia do Itabapoana, RH IX, 998 km² a montante e chuva média 24/72 h; Nowcasting mostra 5 municípios em Alerta no formato novo, com mapa e card. Prints `docs/modelo-hidrologia-22-12/12-producao-nowcasting.jpg` e `13-producao-bacias.jpg`.
- Modelos: o seletor "América do Sul" mostra "Dados do modelo indisponíveis" até a primeira rodada do robô (GitHub Actions) publicar `gfs_as`/`ifs_as` no branch `dados-modelos`, o que só acontece depois do push.

## 22/12/2026 — Filtros do Mapa: listas não abriam direito; vento animado de volta ao Camadas (só local)

- Pedido do usuário (prints do celular): no painel Filtros do Mapa, as listas de Município/Tipo/Fonte/REDEC abriam por cima umas das outras, eram cortadas pela borda do painel e não fechavam; e o vento animado no painel do Modelo numérico "não ficou legal" — voltar para onde estava.
- `MultiSelectFilter.tsx`: causa — o painel do mapa (Leaflet) interrompe a propagação dos cliques, então o "fechar ao clicar fora" nunca disparava e várias listas ficavam abertas, flutuando por cima dos campos seguintes. Correção: fechar-ao-clicar-fora na fase de captura e no evento `click` (no mousedown o painel encolhia antes de soltar o dedo e o toque na caixa seguinte se perdia); só uma lista aberta por vez; novo contexto `MultiSelectEmbutido` — dentro do painel Filtros do Mapa a lista abre no fluxo, empurrando os campos de baixo, e rola junto com o painel.
- `MapView.tsx`: volta "Vento animado (previsão do modelo)" com a escolha do modelo (ICON/GFS/IFS/AIFS) no painel Camadas, como antes de 22/12. `PainelModeloMapa.tsx`: sai o "Partículas de vento por cima" do painel do Modelo numérico do Mapa (continua só na Previsão numérica da Meteorologia). A cruz com o valor e a transição suave entre horas continuam.
- Testado no celular simulado (375×812): Município abre, um toque em Fonte fecha Município e abre Fonte, marcar INEA filtra 88 de 402 e a lista continua aberta; Camadas mostra o vento animado com legenda (GFS). Prints `docs/modelo-melhorias-22-12/30-celular-filtros-lista-no-fluxo.jpg` e `31-celular-camadas-vento-animado.jpg`. Checagem de tipos limpa; lint sem erro novo.
- Publicado no servidor em 22/12/2026 após o OK do usuário (build sem arte/Suporte da Meteorologia; conferido que o JS publicado tem a correção).

## 22/12/2026 — INEA: estações paradas desde 10h15 (dados.xml saiu do ar)

- **Sintoma:** as 95 estações do INEA no painel ficaram com a última leitura em 22/12 às 10h15 (BRT); as demais redes seguiam normais.
- **Causa:** o INEA reorganizou o site do Alerta de Cheias. O arquivo `alertadecheias/dados.xml`, de onde o conector lia as leituras, passou a responder **404**, e o endereço reserva por IP (`200.20.53.8`) não responde. Os dados continuam publicados nas 9 tabelas por Região Hidrográfica (`/dados/<regiao>.php`), com as mesmas colunas do XML (último 15 min, 1h, 4h, 24h, 96h, 30d e nível).
- **Correção (`ingestion/connectors/inea.py`):**
  - Tenta o XML primeiro (tempo de espera menor); se falhar, lê as 9 tabelas por região, automaticamente.
  - Mantém o código antigo do XML em `codigo_inea` (usado no inventário) e guarda o novo em `codigo_pagina_inea`; `fonte_leituras` diz de onde veio a leitura.
  - Estação que já era Plu/Flu continua Plu/Flu quando a tabela mostra "-" no nível por falha momentânea.
  - O cache do conector é zerado no início de cada rodada (não reaproveita leitura antiga em processo longo).
  - Nomes do mapa com barra escapada ("Niterói \/ BPRV") passaram a casar com a tabela.
  - Teste novo: `ingestion/test_inea_regioes.py` (3 testes).
- **Publicado às 22h05 (1ª versão)**; a rodada das 22h16 trouxe 79 das 95 estações de volta (leitura de 22h00).
- **16 estações sem dado no site novo:** Araras, Barão do Rio Branco, Itamarati, LNCC, Alto da Serra (Petrópolis), Cantagalo, Eletrobrás e Realengo (Rio), Raiz da Serra, Santo Antônio de Pádua, Japuíba, Ipiíba, Niterói/BPRV, Haras Vitória, Duques e Glicério. O mapa do INEA as marca como "Estação desatualizada" (última leitura 08/01/2026 para a maioria) e a página de cada uma mostra "Dado Nulo" nos últimos 30 dias. Mas o XML antigo trazia chuva coerente até 22/12 10h15 (Araras: 26,6 mm em 16/12, 13 mm em 17/12, nos mesmos dias de chuva de Paracambi). Conclusão: falha do site novo do INEA para essas estações, não dado errado nosso. Nenhuma leitura falsa foi gravada (a tabela traz "-").
- **Problema da 1ª versão:** criou 6 estações paradas há meses no site do INEA (ids 1705–1710: Escola União, Estrada da Conceição, GBM Nova Iguaçu, Guapiaçu Cascataí, Ponte Tanguá, São Gonçalo), algumas com uma única leitura antiga (Ponte Tanguá em 04/03/2024). **2ª versão:** linha com última leitura há mais de 3 dias não vira leitura, não grava acumulado oficial e não cria estação nova. 2ª versão publicada às 23h35; a rodada das 23h46 gravou leitura de 23h30 e não criou nenhuma estação nova (total segue 104, maior id 1710). Remoção das 6 estações aguarda OK do usuário (ação `delete_stations` exige o segredo de administração do servidor).
- **Efeito na rede (site do INEA):** a fonte passa a listar **101 estações**: 8 novas no site do INEA (Escola União, Estrada da Conceição, GBM Nova Iguaçu, Guapiaçu Cascataí, Haras MZC, Ponte Tanguá, São Gonçalo, Yacht Club Lagoa de Cima) e 2 que saíram do site (Alto da Serra e Mumbuca, que ficam no painel sem leitura nova).
- **Lacuna:** as leituras de 15 min entre 10h15 e a volta não foram gravadas; o fechamento diário pelo acumulado oficial de 24 h corrige o total do dia.

## 22/12/2026 — Memória institucional

- Criado `docs/memoria-institucional.md` a pedido do usuário: documento vivo com as instituições (CEMADEN nacional × CEMADEN-RJ) e a área de atuação. Sem senhas nem contatos pessoais.

## 23/12/2026 — Estações do INEA em acompanhamento

- Decisão do usuário: **não apagar** as 6 estações 1705–1710; acompanhá-las a cada 3 meses.
- Criado `docs/estacoes-em-acompanhamento.md` (as 6 paradas + as 16 sem dado no site novo, como revisar e histórico) e linkado em `docs/memoria-institucional.md`.
- Criada tarefa agendada no app (dia 23 de mar/jun/set/dez, 9h) que confere o site do INEA e o painel e anota no histórico, sem apagar nem publicar.

## 23/12/2026 — Preenchimento da lacuna do INEA de 22/12

- Conferido às 8h04: o `dados.xml` do INEA continua fora do ar (404; o IP reserva não responde). As tabelas por região seguem funcionando.
- Pedido do usuário: preencher as leituras de 15 min que faltaram em 22/12 (~10h15 a 22h00).
- A página de cada estação (`/dados/regiao/<código>.html`) traz 30 dias com as mesmas colunas da tabela ao vivo (chuva último, 1h, 4h, 24h, 96h, 30d e nível), então cada linha vira a leitura que o conector teria gravado na hora.
- Código novo: `backend/ingestion/inea_preenchimento.py` e a rota de superusuário `POST /api/admin/inea/preencher/` (sessão + CSRF; `inicio`/`fim` em horário de Brasília, `aplicar`, `offset`, `limite`).
  - Só grava onde não há leitura do mesmo tipo a até 7 min; "Dado Nulo" não vira leitura; nunca troca leitura existente.
  - A chuva nova passa pelo ajuste ao vivo (variação do oficial de 24 h) e pela qualidade; o dia 22/12 é fechado de novo no total oficial do INEA.
  - Linhas de hora cheia gravam também o `AcumuladoOficial`. Rastro: `raw_payload["_preenchimento"] = "pagina_estacao_23-12-2026"`.
- Teste novo: `ingestion/test_inea_preenchimento.py` (4 testes, passando). Conferido com a página real de Paracambi (49 linhas na lacuna).
- **Publicado e rodado em 23/12** (envio autorizado pelo usuário): simulação das 104 estações e depois a gravação, de 22/12 10h00 a 22h15.
  - Gravadas **3.327 leituras de chuva**, **2.684 de nível** e **3.393 acumulados oficiais** de hora cheia. Nenhum erro.
  - Chuva na lacuna em 10 estações (70,6 mm somados): Portal Silva Jardim 15,6; Visconde de Mauá 14,0; Rialto 10,2; Guandu Seropédica 9,6; Fazenda Escola UBM 9,6; Cachoeiras de Macacu 7,0; Piller 1,6; Independência 1,6; Guandu Dutra 1,2; Paracambi 0,2.
  - O fechamento provisório de 22/12 tinha jogado a chuva da lacuna nas leituras de antes e depois (ex.: Portal Silva Jardim somava 31,4 mm antes de refechar). Refechado, cada dia volta a somar o oficial de 24 h do INEA (Portal Silva Jardim 15,6 mm; Rialto 11,6; Visconde de Mauá 16,4).
  - Independência (id 1703, criada em 22/12 22h16) ficou sem retrato da meia-noite para refechar; a soma do dia ficou nos valores da página (1,6 mm). O fechamento definitivo desta madrugada tenta de novo.
  - 25 estações não tinham dado na lacuna (as 16 sem dado no site novo, as 6 em acompanhamento e mais Haras MZC, Yacht Club Lagoa de Cima, Pico Caledônia e Mumbuca). Conselheiro Paulino e Alto da Serra não têm código da página.
  - Repetição da simulação depois da gravação: 0 leituras a criar (não duplica).

## 23/12/2026 — API nova do INEA (api.alertadecheias.com.br) investigada

- Link recebido pelo usuário: `https://api.alertadecheias.com.br/stations/meta`. É uma API FastAPI ("INEA Telemetria API" 3.1.0) com documentação aberta em `/docs` e `/openapi.json`, atrás da CDN GoCache, em domínio `.com.br` (não `.gov.br`).
- Rotas de leitura: `/stations/latest`, `/stations/meta`, `/stations/geojson`, `/stations/inventario`, `/stations/{id}/observations`, `/stations/{id}/full`, `/monitoramento/output.json`, `/monitoramento/all_est.json`, `/monitoramento/plu.json`. Há também um `PATCH /stations/{id}/status` (escrita): **não foi chamado**.
- `/stations/meta` sem `limit` dá 504 depois de 60 s; com `limit` responde.
- **Os valores não batem com o site oficial** (comparação de 23/12, 17h, com as tabelas por região e a página de Portal Silva Jardim):
  - "chuva" é um contador bruto, que em Portal Silva Jardim alterna 0 e 331,4 entre leituras seguidas; a diferença entre leituras somou 678,6 mm em 2 dias contra 15,8 mm no site.
  - O nível vem sem conversão em várias estações (Guandu Seropédica 0,06 m × 5,69 m no site; Paracambi 0,01 × 0,80; Portal Silva Jardim 0,02 × 1,93).
  - `/full` de Paracambi dá 382,4 mm em 4 h, 24 h e 96 h (site: 0,4 mm em 24 h). `/monitoramento` traz Capela Mayrink com 105 mm em 1 h e Javary a 637% da cota.
- O inventário (142 estações, com tipo, rio, cota de transbordo, código ANA, situação, fatores e coordenadas) parece útil para conferência, mas não foi usado.
- `/health` expõe o endereço do banco de dados da API.
- **Decisão: nada muda no painel.** O conector continua nas tabelas por região do site oficial. Reavaliar se o INEA confirmar que a API é oficial e os valores passarem a bater.
- **Comparação da tarde de 23/12 (12h00–17h30), a pedido do usuário:** `docs/inea-api-nova-comparacao-23-12.md` (resumo, quadro por horário, quadro por estação e exemplos) e `docs/inea-api-nova-comparacao-23-12.csv` (todas as 2.438 linhas). A API entregou 51% das leituras esperadas; nível igual ao site em 45% dos horários comparáveis e ÷100 em 49%; chuva como contador em 604 de 1.090 horários. Até 14h00 há dois formatos intercalados (correto nos :00/:30, bruto nos :15/:45); depois de 14h15 a chuva correta praticamente some e 39 estações param na API.

## 23/12/2026 — Avisos e alertas: área própria de inserção (em teste, só local)
- Levantamento do painel antigo da GridLab só por leitura, com login feito pelo usuário; nada foi gravado lá. Resultado e modelagem em `docs/avisos-alertas-modelagem.md`.
- Backend: modelos `AvisoRisco`, `AvisoRiscoAtualizacao` e `BoletimRisco` (migração 0046), regras em `core/avisos_risco.py`, rotas `/api/avisos-risco/` e testes em `api/test_avisos_risco.py`.
- Tela Produção → "Avisos e alertas (teste)". Não alimenta a aba Alertas, o Nível de Monitoramento nem as páginas públicas.
- Testado no banco local (PC e celular); imagens em `docs/modelo-avisos-23-12/`. **Não publicado:** aguarda aprovação do visual.
- **Telegram e Usuários (mesmo dia):** telas do painel antigo abertas a pedido do usuário, só leitura, com tokens e dados pessoais mascarados; formulários de mensagem nova e de atualização abertos com o envio travado e fechados sem salvar. Na nossa versão: canais por REDEC com envio simulado, cadastro de usuários com senha provisória e permissão por perfil (migração 0047, `core/avisos_telegram.py`, `api/usuarios_views.py`, `api/test_usuarios_telegram.py`). Só local. **Publicar as migrações antes do restante** (o login consulta a tabela nova).
- **24/12 — Tipos de acesso no sistema inteiro:** Usuários virou aba própria em Produção (só administrador); oito tipos de acesso com permissão de gravação por área no servidor (`api/permissoes.py`) e nas telas (`lib/permissoes.tsx`); administrador pode "agir como" outro tipo. Regras em `docs/tipos-de-acesso.md`. Só local, não publicado.
- **24/12 — Tipos de acesso, ajuste do usuário:** Operador CEMADEN-RJ passa a editar só o Nível de Monitoramento (vê o resto travado); Técnico em Meteorologia passa a editar Meteorologia, Geologia, Hidrologia, informativos, checklist, Livro de Ocorrências e Nível de Monitoramento, sem Usuários nem Telegram. Testes ajustados (`api/apoio_testes.py`). Só local, não publicado.
- **24/12 — Tipos de acesso, confirmação do usuário:** Técnico em Meteorologia também lança avisos e alertas; Operador CEMADEN-RJ e todos os especialistas podem suspender e reativar estações. Só local, não publicado.
- **24/12 — Usuários:** contas antigas sem nome ou e-mail agora podem trocar de tipo de acesso (antes a edição era recusada). O usuário definiu o tipo das 3 contas de produção; aplicar logo após a publicação. Só local.

## 24/12/2026 — Balneabilidade pelo portal SEIRHI e águas interiores no mapa (publicado em 24/12, 23h32)

- **Por quê:** o robô do GitHub falhou nas 6 execuções desde 22/12 (não conecta a `www.inea.rj.gov.br`). O usuário indicou as duas páginas públicas do SEIRHI e pediu as águas interiores na mesma aba, com modelo antes de subir.
- **O quê:** `backend/ingestion/seirhi.py` lê as duas páginas a cada 3 h, de carona no cron de Niterói; a aba Mapa → Mar passou a se chamar **Hidrologia** e reúne praias, rios e lagoas e bacias, com botões e legenda no padrão do mapa de estações (ajuste pedido depois do primeiro modelo); nova aba Hidrologia → Rios, lagoas e reservatórios; o detalhe da praia ganhou o histórico de 12 meses. O robô do PDF ficou só manual.
- **Verificado:** testes `api` e `ingestion` em Python 3.9; telas no navegador com dados lidos do portal em 24/12 (299 praias e 100 dos pontos interiores); estações de rio com valores fictícios.
- **Aprovação:** o usuário confirmou o segundo modelo e autorizou a publicação em 24/12 às 23h20.
- **Publicação (24/12):** servidor primeiro, por SFTP (`ingestion/seirhi.py`, `config/settings.py`, `api/admin_views.py`; os dois últimos estavam iguais aos do GitHub e receberam só as linhas deste PR). O servidor alcança `seirhi.inea.rj.gov.br`: leitura das 23h30 sem erros, com 229 praias classificadas, 70 sem classificação e 315 pontos interiores. Depois o site (141 arquivos), sem a arte e o Suporte da Meteorologia, no ar às 23h32; páginas públicas respondendo 200.
- **Conferido em produção (24/12, painel logado):** as três fontes de Mapa → Hidrologia (299 praias, 315 pontos de águas interiores, 190 estações nas bacias) e a aba Rios, lagoas e reservatórios (315 pontos; 250 sem os atrasados). Em 25/12, às 06h28, o usuário testou e confirmou que tudo funciona.
- **Modelo aprovado:** `docs/modelo-hidrologia-24-12/01` a `06` (praias e águas com dados reais, águas só em parte; estações da imagem de bacias fictícias).
- **Fora desta publicação:** o trabalho local em perfis e usuários (publicado depois, em 25/12).
- **Para desfazer:** desde 25/12 há publicações mais novas por cima. Reverter o commit `ec1a9b5` na `main` e publicar de novo; não voltar pelas cópias antigas (`backup-pr12`; `deploy-2112\out` já foi substituída), que apagariam o que veio depois.
- **Observações:** a lista pública de chuva levou cerca de 11 s para responder, sem medida anterior para comparar; no navegador de teste o registro do `sw.js` falhou, causa não descoberta.

## 24/12/2026 — Artes novas de acumulados e aviso, e registro de dado tirado da publicação (publicado em 24/12)

- **O quê:** modelo B das duas artes (escolhido pelo usuário); a imagem do aviso é um resumo editável ao lado dela e a legenda leva sempre o texto original; nos acumulados, "Tirar da publicação" deixa um dado suspeito fora só daquela publicação e puxa o próximo, sempre com 10. O banco guarda quem tirou e quem devolveu (`RetiradaAcumulado`). Detalhes em `meteorologia-producao.md`.
- **Aprovação:** o usuário aprovou as telas e autorizou a publicação em 24/12 às 23h44, pedindo o registro de quem tira o dado.
- **Verificado antes:** suíte do servidor inteira (292 testes) e as telas no navegador, com dados fictícios.
- **Publicação:** arquivos da API em produção conferidos (iguais aos da `main`, última migração 0045); migração `0046_artes_meteorologia` aplicada pela sessão de administrador (a primeira chamada passou de 45 s e a saída se perdeu; a repetição respondeu "No migrations to apply"); depois `admin`, `meteorologia_views` e `urls`; por fim o site (161 arquivos), com stub **só** no Suporte.
- **Conferido em produção:** acumulados, registro de retiradas, avisos (49, todos com `resumo`), limiares e `/api/publico/chuva/` respondendo 200; as duas telas abertas no painel logado. Não foi testado em produção tirar/devolver um dado nem salvar um resumo, para não gravar registro falso.
- **Atenção às próximas migrações:** a 0046 em produção é `0046_artes_meteorologia`. As dos PRs 13, 14 e 17 e a `0046_avisos_risco_teste` da pasta local (perfis e usuários) precisam vir depois dela.
- **Para desfazer:** API em `C:\Users\antho\tmp-build\backup-pr16` e site em `C:\Users\antho\tmp-build\deploy-pr12\frontend\out`. A coluna `resumo` fica no banco e o código antigo pode falhar ao criar avisos: tratar a coluna antes de voltar a API.

## 25/12/2026 — Tipos de acesso, Usuários e "Avisos e alertas (teste)" publicados (02h41)

- **O quê:** 8 tipos de acesso valendo no painel todo (`api/permissoes.py`), aba Produção → Usuários (só administrador) e área Avisos e alertas (teste), com Telegram só simulado. A aba Alertas continua lendo a fonte antiga.
- **Aprovação:** o usuário testou no painel local e autorizou a publicação e a troca das contas em 25/12.
- **Falha no caminho:** às 02h23 o primeiro envio de `core/models.py` saiu da pasta local, que estava atrás da `main`, e apagou no servidor o que o PR 16 tinha publicado (`RetiradaAcumulado`). A API respondeu 500 por cerca de 2 minutos, até 02h25. Correção: `models.py` da `main` devolvido e as duas migrações retiradas (ainda não aplicadas). Nenhum dado do banco foi alterado.
- **Causa:** não foi feito `git fetch` nem a comparação do servidor com a `main` antes do envio.
- **Regra a partir de agora:** antes de publicar, `git fetch`, partir da `origin/main` e comparar cada arquivo do servidor com ela; se for diferente, parar.
- **Junção:** trabalho refeito sobre a `main` 0bd3410 (PRs 12, 16 e 18). Migrações renumeradas para `0051_avisos_risco_teste` (depois da `0046_artes_meteorologia`) e `0052_telegram_e_perfis`, porque 0047 a 0050 estão em PRs abertos. As rotas de "Tirar da publicação" entraram na área Meteorologia, e os botões só aparecem para quem edita.
- **Verificado antes:** 318 testes e build com stub só no Suporte da Meteorologia.
- **Publicação:** modelos e migrações, `migrate`, resto do servidor e site (161 arquivos). Contas: `tecnico` → Técnico em Meteorologia, `guijarro` → Usuário avançado, `anthony` continua Administrador.
- **Conferido em produção:** páginas públicas em 200, abas do painel sem erro, leituras chegando e nenhum erro novo no servidor. Não foi feito lançamento de teste em produção.
- **Para os PRs 13, 14 e 17:** a primeira migração precisa depender da `0052_telegram_e_perfis`, e toda rota nova de gravação precisa ser classificada em `api/permissoes.py`, senão a gravação é recusada (403).
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-acessos` e site em `C:\Users\antho\tmp-build\deploy-pr16\frontend\out`. A pasta `deploy-2112\out`, citada como volta do PR 12, foi substituída por esta versão.

## 25/12/2026 — Símbolos oficiais novos nas artes da Meteorologia (publicado de madrugada, PR 18; registrado depois)

- **O quê:** `public/arte/orgaos.png` refeito com os arquivos enviados pelo usuário (Corpo de Bombeiros, Defesa Civil e Governo do Estado, cerca de 110 px cada, ampliados 3× com fundo transparente). Vale para as artes de acumulados e de aviso. Sem mudança de código nem de banco.
- **Aprovação:** o usuário enviou os arquivos e pediu a troca em 25/12 às 02h16.
- **Publicação:** só esse arquivo foi trocado no servidor; PR mesclado às 02h27 (`0bd3410`).
- **Conferido em produção:** o arquivo do site é idêntico ao do GitHub, inclusive depois da publicação das 02h41, e o usuário gerou uma arte com os símbolos novos.
- **Falha de registro:** esta entrada não foi feita na hora; incluída no mesmo dia, depois da cobrança do usuário.
- **Para desfazer:** `C:\Users\antho\tmp-build\simbolos\orgaos-anterior.png`.

## 25/12/2026 — Documentação do mapa da Hidrologia conferida e completada

- **Por quê:** o usuário perguntou se a regra de registrar tudo na documentação foi seguida na publicação de 24/12.
- **O que já estava, no próprio PR 12:** este diário, `balneabilidade-inea.md` e `fontes-de-dados.md`.
- **O que faltava e entrou agora:** a carona do SEIRHI em `operacao-cron-e-producao.md`, a linha no índice (`docs/README.md`), as imagens do modelo aprovado, a conferência final em produção e a forma certa de desfazer.
- **Verificado:** só documentação; nenhum código, servidor ou site foi alterado.

## 25/12/2026 — Laje do Muriaé fora do mapa dos acumulados e nomes oficiais dos municípios no painel inteiro (PR 20)

- **Problema:** na arte de 25/12 (24 h até as 6h), Laje do Muriaé era o 1º lugar, com 51,4 mm, e não aparecia no mapa. Achado pelo usuário.
- **Causa:** a arte comparava os nomes direto, e a lista do painel tinha grafias diferentes das do mapa (IBGE): "Laje de Muriaé" e "Cachoeira de Macacu". Só esses dois ficavam sem marca. Lista, valores e texto estavam certos.
- **Correção da arte:** `AcumuladosArte.tsx` passou a usar `normalizeMunicipioName`, como os outros mapas.
- **Nomes oficiais (pedido do usuário):** "Laje do Muriaé" e "Cachoeiras de Macacu" em `core/municipios.py`, `municipios-canonical.ts`, `municipio_redec.json`, contatos e planilha de recomendações. "Varre-Saí" virou "Varre-Sai" junto: era o único outro nome diferente do mapa do IBGE (escolha nossa, avisada ao usuário). As grafias antigas continuam aceitas na entrada e viram a oficial.
- **Dados já gravados:** `normalize_municipios` passou a trocar os três nomes em todas as tabelas com município, inclusive nos históricos, porque as telas filtram pelo nome. Textos já redigidos e o conteúdo bruto das fontes não mudam. Rota nova, só para administrador: `POST /api/admin/normalizar-municipios/` (simula por padrão; `{"simular": false}` grava). Sem migração. Outro banco (o local, por exemplo) precisa rodar `python manage.py normalize_municipios` uma vez.
- **Cuidado encontrado:** o MySQL trata "Saí" e "Sai" como iguais, e a limpeza de alertas duplicados poderia apagar a própria linha ao trocar só o acento. A comparação passou a ser feita em Python e a linha é excluída da busca.
- **Verificado antes:** suíte do servidor inteira, `makemigrations --check`, tsc e ESLint; os 92 nomes iguais aos do mapa; arte gerada no navegador com os valores do dia.
- **Aprovação:** o usuário pediu a publicação, o merge, a documentação e a atualização da pasta local em 25/12 às 06h51.
- **Publicação (25/12):** 07h00, 9 arquivos do servidor (antes, conferidos iguais à `main` baac018); 07h01, troca dos nomes gravados; 07h02, site (161 arquivos, stub só no Suporte da Meteorologia).
- **Linhas trocadas (contagem da simulação):** NivelMonitoramentoRegistro 264, Station 21, RecomendacaoAlarme 14, FloodHubGauge 7, RiskAlert 6, NivelMonitoramento 3, GatilhoPluviometrico 1, MunicipioComSirene 1. Em Station e RiskAlert a gravação contou 19 das 27; o mais provável é que a sincronização automática, que usa a mesma correção, tenha trocado as outras 8 no intervalo (não confirmado em log). A simulação repetida não achou mais nada.
- **Conferido em produção:** chuva pública, acumulados, avisos, riscos e estações em 200 e sem grafia antiga; Laje do Muriaé com o número 1 no mapa da arte do dia; mapas de contatos, de risco e de nível de monitoramento sem município em branco.
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-pr20` e site em `C:\Users\antho\tmp-build\deploy-2112\out`. Os nomes no banco não têm cópia: voltar exigiria a troca inversa.
- **Pendência:** há estações com município "Campo Dos Goytacazes" (o certo é Campos dos Goytacazes) e "Jacarepaguá" (bairro do Rio de Janeiro); corrigido na entrada seguinte.

## 25/12/2026 — Convite por e-mail para usuário novo e botão de instalar no celular (publicado às 07h54)

- **O quê:** (1) e-mail padrão de boas-vindas com confirmação do cadastro e criação da senha; entrada também pelo e-mail; "Reenviar convite" em Usuários. Regras em `tipos-de-acesso.md`. (2) Botão "Instalar aplicativo" na tela de entrada (`InstalarApp.tsx`). (3) Ícone do iPhone com fundo opaco e ícone próprio para o recorte redondo do Android.
- **Por quê:** pedido do usuário; em parte dos celulares a opção de instalar não aparece no menu do navegador.
- **Instalação:** no Android o botão abre a instalação do navegador; se ele não oferecer, ou se o painel estiver dentro de outro aplicativo, mostra os passos. No iPhone a Apple não permite que um site abra a instalação: o botão mostra os passos.
- **Verificado:** testes do convite (`api/test_convite_usuario.py`), fluxo completo no navegador com pessoa fictícia e e-mail gravado em arquivo (nada enviado), e instalação de verdade num Android 15 emulado, com o ícone na tela inicial. Não testado em iPhone real.
- **Aprovação:** o usuário aprovou o texto do e-mail e a publicação em 25/12.
- **Publicação:** trabalho juntado à `main` 1db29cf (327 testes). `SENHA_PADRAO_USUARIOS` acrescentada ao `.env` do servidor; 6 arquivos da API, conferidos antes iguais à `main`; site com 161 arquivos (stub só no Suporte). Sem migração.
- **Conferido em produção:** páginas e API em 200, tela de entrada com o botão e os passos, critérios de instalação do Chrome sem erro, link de convite inválido recusado, aba Usuários abrindo e as três contas existentes inalteradas. **Nenhum convite real foi enviado ainda**, então o envio pelo servidor não foi testado.
- **Contas do painel antigo:** 17 ativas lidas em 25/12 e entregues ao usuário no chat para conferir (há contas genéricas e uma pessoa repetida). Os nomes não ficam aqui: o repositório é público.
- **Para desfazer:** API em `C:\Users\antho\tmp-build\backup-convite-servidor` (e apagar `core/convite_usuario.py`) e site em `C:\Users\antho\tmp-build\backup-convite-site`.
- **PRs 13, 14 e 17:** já continham a `main` de então (baac018; depois entrou a 1db29cf); suítes completas passaram em cada um (332, 337 e 359 testes). **Atenção:** a migração `0060_robo_avisos` (PR 14) e a `0053_livro_duas_secoes` (PR 13) dependem ambas da 0052. Quem entrar em segundo lugar na `main` precisa mudar a dependência para a última do outro, senão o `migrate` recusa por haver duas pontas. Há também conflito de texto em `docs/README.md` e `docs/meteorologia-producao.md`.

## 25/12/2026 — Últimos nomes de município fora do padrão do IBGE

- **Pedido:** o usuário pediu, em 25/12 às 07h10, todos os nomes conforme o IBGE.
- **Levantamento em produção:** 1.130 estações e 228 alertas conferidos. A lista dos 92 municípios do RJ está igual à da API do IBGE. Sobravam 5 estações: 1591 "Campo Dos Goytacazes" → Campos dos Goytacazes; 1519 (aeroporto SBJR) "Jacarepaguá" → Rio de Janeiro; 1698 "Juiz De Fora" → Juiz de Fora; 1688 "Patrocínio Do Muriaé" → Patrocínio do Muriaé; 114 "Passa-Vinte" → Passa Vinte. Outras 19, de MG, SP e ES, já estavam certas.
- **Causa:** a ANA e a REDEMET mandam o nome em maiúsculas e o painel devolvia "De" e "Do"; "Campo" vem errado da ANA e a coordenada cai cerca de 40 m fora do polígono de Campos; Jacarepaguá é a "cidade" que a REDEMET informa.
- **Correção na entrada, para a coleta não gravar errado de novo:** apelidos em `core/municipios.py` e `municipios-canonical.ts`; `canonico_ou_original` reconhece também os municípios de outros estados de `core/outros_estados.py`; o conector da ANA deixa as preposições em minúsculas (vale também para o nome da estação); nomes das estações do Wunderground "Barra Do Piraí", "Rio De Janeiro", "São José Do Barreiro", "São Pedro Da Serra" e "Passa-Vinte" acertados.
- **Dados já gravados:** os 5 nomes entraram em `RENOMEADOS` (`core/municipios_fix.py`), pela mesma rota de administrador. Sem migração.
- **Verificado antes:** 328 testes do servidor, já com o convite de usuários junto (PR 22), `makemigrations --check` e tsc.
- **Aprovação e publicação (PR 21, commit 20ece7d):** aprovado pelo usuário às 07h55. 08h02, 6 arquivos do servidor (antes, conferidos iguais à `main` 844c207) e troca dos 5 nomes no banco, só na tabela Station; 08h03, site (162 arquivos, stub só no Suporte).
- **Conferido em produção:** as 5 estações com o nome certo; fora dos 92 do RJ só restam os 12 municípios de MG, SP e ES, com o nome do IBGE; 716 estações na chuva pública antes e depois, com os mesmos grupos; convite de usuários funcionando.
- **Pendência:** conferir os nomes depois da próxima rodada da ANA e da REDEMET. Nomes de estação da ANA com "Do" ou "De" maiúsculo só mudam quando o cadastro da ANA for lido de novo.
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-pr21` (nomes antigos em `dados-antes.txt`) e site em `C:\Users\antho\tmp-build\backup-pr21-site`.

## 25/12/2026 — Perfil do CEMADEN-RJ no rodapé das artes

- **Pedido:** o usuário notou que as artes citavam só o perfil da Defesa Civil Estadual, embora o produto seja do CEMADEN-RJ.
- **O quê:** `PERFIS` em `ArteComum.tsx` (`@cemadenrj` e `@defesacivil_rj`), usado nos acumulados e no aviso, que não citava nenhum perfil. O briefing usa a mesma lista no PR 17.
- **Verificado antes:** as duas artes geradas no navegador, sem corte de texto.
- **Aprovação e publicação:** o usuário confirmou o @cemadenrj às 07h55; no ar às 08h03, com o PR 21. Conferido em produção nas duas artes.

## 25/12/2026 — Contas do painel antigo criadas no painel novo, com convite por e-mail

- **O quê:** 14 contas criadas em Produção → Usuários, cada uma com o convite enviado. Tipos: 4 geólogos, 4 hidrólogos, 4 meteorologistas, 1 técnico em meteorologia e 1 usuário avançado.
- **Aprovação:** o usuário conferiu a lista no chat, corrigiu três tipos de acesso e qual das duas contas de uma pessoa repetida usar, e autorizou o envio.
- **Ficaram de fora:** duas contas genéricas ativas do painel antigo (uma parece sobra de teste de segurança, com perfil de administrador) e a conta repetida.
- **Conferido:** as 14 aparecem como "aguardando confirmação do e-mail", e o servidor de e-mail aceitou os 14 envios. A chegada à caixa de cada pessoa não dá para confirmar daqui. Os links vencem em 01/01/2027; depois disso, usar "Reenviar convite".
- Nomes e e-mails não ficam aqui: o repositório é público.

## 25/12/2026 — Informativo: botão "Enviar ao Telegram" (PR 15, publicado em 28/12/2026 às 11h15)

- **Pedido do usuário:** ao terminar o informativo, apertar um botão e a mensagem ir sozinha para o grupo do Telegram; se possível, também para um canal do WhatsApp.
- **O quê:** ação `telegram` em `api/informativo_views.py`, envio em `core/telegram.py`, botão com confirmação no `InformativoPanel.tsx`. Sem migração. Muda a regra antiga "o painel não envia nada", só para o Telegram e só quando alguém aperta o botão.
- **Configuração:** `AVISOS_TELEGRAM_BOT_TOKEN` (o mesmo dos avisos de risco) e `TELEGRAM_INFORMATIVO_CHAT_ID` no `.env`. Sem os dois, o botão não aparece. Passo a passo em `envio-telegram.md`.
- **WhatsApp:** não há conexão oficial para publicar em canais; a de grupos aceita até 8 participantes. Nada foi feito; sugestão registrada na lista de tarefas.
- **Junção:** `main` f67beae trazida para o branch; nos conflitos (`config/settings.py`, `.env.example` e este registro) os dois lados foram mantidos.
- **Verificado:** depois da junção, a suíte completa do servidor (334 testes) passa, com o Telegram simulado. Tela conferida no navegador (recusa, nova tentativa e envio) antes da junção.
- **Aprovação:** o usuário criou o robô e o grupo de teste e aprovou a publicação em 28/12 às 10h57.
- **Publicação (28/12):** código do commit 3337395. 11h13, 3 arquivos do servidor (`core/telegram.py` novo, `config/settings.py` e `api/informativo_views.py`; os dois existentes foram conferidos antes, iguais à `main` f67beae). 11h14 a 11h15, site (162 arquivos, stub só no Suporte). Sem migração. As duas variáveis já estavam no `.env`, com formato correto.
- **Conferido em produção:** páginas públicas e API em 200, nenhum erro 500 e o texto do botão presente no site. A área com login não foi aberta.
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-pr15` (devolver os dois arquivos e depois retirar `core/telegram.py`) e site em `C:\Users\antho\tmp-build\backup-pr15-site`.
- **Pendências:** primeiro envio real, para o grupo de teste (mostra se o token vale e se a HostGator alcança `api.telegram.org`); depois, trocar o número pelo do grupo oficial.

## 28/12/2026 — Livro de ocorrências em duas seções, no formato dos e-mails da equipe (PR 13, feito em 24 e 25/12, publicado em 28/12 às 11h31)

- **O quê:** o livro passa a gerar o e-mail como a equipe escreve: seções 07h-19h e 19h-07h, assunto com a data do turno, linhas em ordem de hora, Obs. e assinatura. Informativos, avisos, Idap e marcas do checklist entram sozinhos e continuam entrando depois de salvo. Regras em `meteorologia-producao.md`.
- **Por quê:** o livro publicado em 03/11 não usava os e-mails reais (`livro-ocorrencias-base-conhecimento.md`). Na leitura do código apareceram quatro problemas: o texto parava de receber ocorrências depois de salvo; o assunto saía com a data do envio; o "SMS enviado" marcado por região não entrava; as linhas saíam agrupadas por tipo.
- **Decisões do usuário:** Etapa 1 autorizada em 24/12 e os demais itens decididos um a um: número do briefing e da tendência digitado pelo técnico (a numeração já existe; os dois produtos serão feitos no painel, PR 17); hora do Instagram opcional; aviso do que falta antes do envio, sem bloquear; registro de envio de SMS, SMS+TV e Cell Broadcast sem informativo; pendências técnicas com histórico; no lugar da escala, o nome padrão é o do usuário logado, editável, porque o login compartilhado do técnico vai acabar.
- **Onde:** servidor em `core/livro.py` (novo), `core/plantao.py`, `core/models.py`, `core/admin.py`, `api/meteorologia_views.py`, `api/urls.py` e `api/permissoes.py`; telas em `producao/Livro.tsx`, `producao/Plantao.tsx`, `producao/RegistrarEnvio.tsx` e `producao/PendenciasTecnicas.tsx` (novas) e `lib/producaoMet.ts`. Migrações 0053 a 0056.
- **Junção com a `main`:** as migrações nasceram como 0046 a 0048 e foram renumeradas duas vezes, porque a `0046_artes_meteorologia` e as 0051 e 0052 foram publicadas antes. As rotas de pendências entraram na área Meteorologia de `api/permissoes.py`.
- **Verificado antes:** 348 testes do servidor (14 novos), build do site e as telas no navegador com dados fictícios, inclusive na largura de celular; o e-mail do teste ficou só no terminal. As migrações e os testes da Meteorologia também rodaram em um MariaDB local, com um livro antigo no banco: o texto antigo ficou intacto.
- **Nome do campo (pedido do usuário, 25/12 às 07h58):** "Operador" virou "Técnico em Meteorologia" na tela, no texto do e-mail, no aviso do que falta e no Admin, para não confundir com o tipo de acesso Operador CEMADEN-RJ. No banco as colunas continuam `operador` e `operador_noite`; e-mails já salvos no formato antigo não mudam.
- **Aprovação:** "publicar agora", do usuário, em 28/12 às 11h03.
- **Publicação (28/12):** código do commit e25dc5d, já com o botão do Telegram (PR 15). Os 6 arquivos existentes no servidor foram conferidos antes, iguais à `main` 0fd7144. 11h29, migrações 0053 a 0056 aplicadas pela sessão de administrador; em seguida 7 arquivos do servidor (`core/models.py`, `core/plantao.py`, `core/livro.py`, `core/admin.py`, `api/permissoes.py`, `api/meteorologia_views.py`, `api/urls.py`); 11h30 a 11h31, site (162 arquivos, stub só no Suporte).
- **Conferido em produção, só por leitura:** páginas e API pública em 200; as rotas do livro e das pendências sem login recusam com 403; Plantão e Livro abertos com login no turno atual, em 25/12 (sem registro) e em 21/12 (formato antigo, texto preservado). **Não testado em produção:** salvar, marcar checklist, registrar envio ou pendência e enviar e-mail, para não gravar dado fictício.
- **Pendências:** cadastrar a assinatura em Admin → Configuração do plantão (o e-mail está saindo sem ela); preencher o nome completo dos usuários (sem ele aparece o login, como "anthony"); num turno passado sem registro, conferir o nome sugerido, que é o de quem abriu a tela; decidir se o e-mail do painel substitui o do técnico.
- **Para desfazer:** site em `C:\Users\antho\tmp-build\backup-pr13-site` (sem enviar o `htaccess.copia`) e servidor em `C:\Users\antho\tmp-build\backup-pr13`: devolver `api/urls.py` primeiro e `core/models.py` por último, depois retirar `core/livro.py`. As colunas novas não aceitam vazio e o código antigo não as preenche: ao voltar o código, salvar um livro ou marcar o checklist pode falhar enquanto as migrações não forem desfeitas também.

## 28/12/2026 — Robô de avisos: previsão atrasada, livro de ocorrências e checklist (PR 14, feito em 24 e 25/12, publicado em 28/12 às 11h41)

- **Por quê:** o usuário pediu, em 24/12, um robô que avise quando a previsão do tempo atrasar e diga por quê (adiada no painel ou esquecida) e, depois, que acompanhe também o envio do livro de ocorrências e o checklist.
- **O quê:** `core/pontualidade_previsao.py` avisa às 16h30 e às 18h e quando a previsão atrasada é concluída; `core/fechamento_plantao.py` confere às 07h30 o plantão que terminou e manda um e-mail só se houver pendência; `core/avisos_robo.py` faz o envio. O clique em "Lembrar em 30 min" e o primeiro e o último acesso de cada usuário no dia passam a ser gravados. Regras em `robo-de-avisos.md`.
- **Decisões do usuário:** aviso por e-mail agora, Telegram depois. **Ainda a confirmar:** prazo de 16h (o checklist diz 15h30), um só aviso por plantão e tolerância de 30 minutos.
- **Equipe da previsão:** contas ativas dos tipos Meteorologista e Técnico em Meteorologia. A rota nova `previsao-adiar` está na área Meteorologia de `api/permissoes.py`.
- **Verificado antes:** 367 testes do servidor e build do site, já com os PRs 13 e 15. Banco de teste SQLite.
- **Aprovação:** o usuário autorizou a publicação em 28/12 às 11h17 e definiu um único destinatário, por enquanto. O e-mail fica só no Admin: o repositório é público.
- **Publicação (28/12):** código do commit 79da10c. Os 6 arquivos existentes no servidor foram conferidos antes, iguais à `main` 415a2a9. 11h39, `core/models.py` e migração `0060_robo_avisos` (depende da `0056_pendencia_tecnica`), aplicada pela sessão de administrador; em seguida `core/avisos_robo.py`, `core/pontualidade_previsao.py`, `core/fechamento_plantao.py`, `api/permissoes.py`, `core/admin.py`, `api/views.py`, `api/auth_views.py` e `api/admin_views.py`; 11h40 a 11h41, site (162 arquivos, stub só no Suporte); 11h41, configuração criada no Admin. Crontab e `.env` não mudaram.
- **Conferido em produção:** páginas e API públicas em 200; adiar sem login recusado com 403; painel abrindo e gravando a presença; primeira rodada do robô às 11h43, com o fechamento de 27/12 gravado (livro não enviado pelo painel e 19 itens do checklist sem marca) e o e-mail aceito pelo servidor.
- **Não conferido:** o aviso de previsão atrasada, que só pode sair a partir das 16h30, e o botão "Lembrar em 30 min" com login, para não gravar dado fictício.
- **Para desfazer:** API em `C:\Users\antho\tmp-build\backup-pr14`: devolver `api/admin_views.py` primeiro e `core/models.py` por último, depois retirar os três módulos novos de `core`; as tabelas novas podem ficar. Site em `C:\Users\antho\tmp-build\backup-pr14-site`, sem enviar o `htaccess.copia`. Para só parar os avisos, desmarcar "Ativo" em Admin → Configuração dos avisos do robô.

## 28/12/2026 — Previsão às 16h no checklist e avisos do robô no grupo do Telegram (PR 24, publicado às 12h10)

- **Pedido:** o usuário decidiu, em 28/12 às 12h05, mudar o item do checklist para 16h, como o robô, e mandar os avisos também para o grupo do Telegram do painel.
- **O quê:** em `core/plantao.py`, "Revisar e enviar a previsão" passa de 15h30 para 16h, e "Salvar a previsão no documento" de 15h40 para 16h10, para vir depois (escolha nossa, avisada ao usuário). `core/avisos_robo.py` manda também ao grupo de `TELEGRAM_ROBO_CHAT_ID` (`.env` do servidor), com a função `core.telegram.enviar_texto` do PR 15.
- **Sem nomes no grupo (escolha nossa, avisada ao usuário):** quem adiou, quem entrou e quem marcou vão só no e-mail.
- **Verificado antes:** testes do servidor com o Telegram simulado. Sem migração e sem mudança no site.
- **Publicação (28/12):** código do commit e86d383. Os 5 arquivos do servidor foram conferidos antes, iguais à `main` cedaa84. 12h10, `config/settings.py`, `core/avisos_robo.py`, `core/pontualidade_previsao.py`, `core/fechamento_plantao.py` e `core/plantao.py`; em seguida, a linha `TELEGRAM_ROBO_CHAT_ID` no `.env`.
- **Grupo:** PainelIntegradoCemadenRJ, hoje o mesmo de `TELEGRAM_INFORMATIVO_CHAT_ID`. O robô é membro e o grupo deixa os membros escreverem.
- **Conferido em produção:** API em 200, arquivos do servidor iguais ao commit e o checklist com 16h00 e 16h10.
- **Uso real (28/12):** avisos das 16h33 (atrasada) e das 16h53 (concluída) recebidos no grupo, confirmados pelo usuário com imagem. A HostGator alcança o Telegram.
- **Para desfazer:** `C:\Users\antho\tmp-build\backup-pr24` (lista em `volta.txt`; a cópia do `.env` tem senhas). Para parar só o Telegram, retirar `TELEGRAM_ROBO_CHAT_ID` do `.env`.

## 28/12/2026 — Contas dos técnicos em meteorologia

- **O quê:** 5 contas novas de Técnico em Meteorologia, com convite enviado, e reenvio do convite a uma técnica cadastrada em 25/12 que ainda não tinha confirmado. Lista e envio pedidos pelo usuário.
- **Conferido:** o servidor de e-mail aceitou os 6 envios. Os links vencem em 04/01/2027.
- **Situação dos 14 convites de 25/12, antes do reenvio:** 10 confirmados e 4 aguardando; os links desses vencem em 01/01/2027.
- **Pendência:** desativar a conta compartilhada `tecnico` quando todos os técnicos tiverem confirmado (decisão do usuário).

## 28/12/2026 — Contatos das Defesas Civis cifrados no banco, aba de atualização e mapa com zoom (PR 25, publicado às 13h49)

- **Pedido:** contatos no banco, criptografados, com uma aba na Produção para atualizar por regional a cada 3 meses, a autonomia de SMS e de Cell Broadcast editável, e o mapa de Contatos igual aos outros (zoom, ficha lateral no computador e embaixo no celular).
- **O quê:** `contatosData.ts` e `ContatosMap.tsx` retirados; tabelas novas (migração 0061), API, Produção → Contatos e Mapa → Contatos. Regras e passos em `contatos-defesas-civis.md`.
- **Decisões do usuário (28/12, 13h34):** editam Administrador, Técnico em Meteorologia e Operador CEMADEN-RJ; todas as contas com login consultam. Rio de Janeiro, Angra dos Reis e Petrópolis são autônomos nos dois canais; os demais não são autônomos no Cell Broadcast. No SMS continua a lista que já existia, de 44 municípios.
- **Verificado:** suíte do servidor (382 testes, 11 novos) em Python 3.9 com SQLite; build do site conferido; telas no navegador com dados fictícios, em computador e celular; importação dos dados reais ensaiada num banco local descartado.
- **Aprovação:** o usuário aprovou a publicação em 28/12 às 13h34.
- **Publicação (28/12):** código do commit cdb7473. Os arquivos do servidor foram conferidos antes, iguais à `main` e1998d9. 13h45, `CONTATOS_CHAVE` no `.env`; 13h46 a 13h47, 12 arquivos do servidor e migração 0061; 13h47, carga de 92 municípios e 11 REDECs; 13h48 a 13h49, site (163 arquivos, stub só no Suporte); 13h56, arquivos do site de versões anteriores retirados do servidor. O service worker passou a v4, para os aparelhos descartarem o site anterior.
- **Biblioteca:** nada foi instalado; o servidor já tinha a `cryptography` 36.0.1.
- **Falha passageira:** às 13h46 uma chamada à API deu erro durante a troca de `core/models.py`; não se repetiu.
- **Conferido em produção:** páginas e API pública respondendo; lista, registro e ficha de contatos recusados sem login (403).
- **Não conferido:** abrir, editar e conferir ficha com login, e o mapa de Contatos com login.
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-pr25`: `api/urls.py` primeiro, `municipio_redec.json` junto com `monitoramento_views.py` e `livro.py`, `core/models.py` por último. Não devolver o site anterior. As tabelas podem ficar.

## 28/12/2026 — Informativo: reenviar informativos passados ao Telegram (PR 23, publicado às 14h15)

- **Pedido do usuário (28/12, 11h34):** botão de envio ao Telegram também nos informativos passados, para reenvio e para não esperar um informativo novo para testar.
- **O quê:** botão no Histórico e no informativo aberto. A ação `telegram` aceita `reenviar: true` para o que já foi enviado ou venceu. Sem migração.
- **Decisão nossa, avisada ao usuário:** o reenvio sai com "🔁 REENVIO" na primeira linha e, se vencido, "FORA DA VALIDADE" e a data de emissão, para ninguém no grupo tomar um informativo antigo pelo atual. A data de envio não muda, então ele não volta a ser o vigente nem à página pública. Há espera de 1 minuto contra clique repetido.
- **Verificado:** suíte completa do servidor (384 testes, já com a `main` 28cc77b) e tela conferida no navegador, com o Telegram simulado: envio, reenvio, informativo vencido e clique repetido.
- **Aprovação:** o usuário aprovou a publicação às 11h44 e confirmou por escrito às 13h37.
- **Publicação (28/12):** código do commit b00fad0, em clone novo, depois do PR 25. 14h14, `api/informativo_views.py` (antes, conferido igual à `main` 28cc77b); 14h14 a 14h15, site (163 arquivos, stub só no Suporte). Sem migração.
- **Conferido em produção:** páginas públicas e API em 200, os 163 arquivos do site iguais aos compilados, texto "Reenviar ao Telegram" presente, `sw.js` em v4, nenhum dado de contatos nos arquivos e nenhum erro novo no servidor. A área com login não foi aberta.
- **Para desfazer:** API em `C:\Users\antho\tmp-build\backup-pr23b` e site em `C:\Users\antho\tmp-build\backup-pr23b-site` (sem devolver o `.htaccess` nem os três `.json` da balneabilidade). **Não usar** `deploy-pr23` nem `backup-pr23-site`: são de antes do PR 25 e contêm os contatos.
- **Pendência:** primeiro envio real, pelo usuário, no grupo PainelIntegradoCemadenRJ.

## 28/12/2026 — Histórico do repositório reescrito

- **O quê:** `git filter-repo` retirou um arquivo de dados do histórico de 12 branches. Pedido do usuário em 28/12 às 13h34.
- **Efeito:** o número dos commits mudou. Os citados neste diário antes desta entrada valem para o histórico antigo; a tabela de equivalência (antigo e novo) está nos arquivos do projeto. O conteúdo atual de cada branch é o mesmo, fora o arquivo retirado.
- **Regra:** não fazer push de clones anteriores a 28/12/2026, 14h20. Clonar de novo, ou `git fetch` e `git reset --hard origin/<branch>` depois de guardar o que não foi enviado.
- **Conferido:** clone novo sem o arquivo em nenhum branch; quantidade de commits igual, antes e depois, em cada um.
- **Para desfazer:** cópia completa de antes da mudança no computador do usuário (`tmp-build\backup-git-antes-da-limpeza.git`).

## 28/12/2026 — Contas dos oficiais e dos operadores

- **O quê:** criadas em produção 12 contas pedidas pelo usuário: 4 de oficiais, como Usuário avançado, e 8 de praças, como Operador CEMADEN-RJ. Uma conta que já existia e estava confirmada passou de Usuário avançado para Administrador.
- **Por quê:** cada pessoa entra com a própria conta, e o painel mostra quem fez cada lançamento.
- **Onde:** Produção → Usuários (banco de produção). Sem mudança de código. Nomes e e-mails não são anotados aqui, porque o repositório é público.
- **Como foi verificado:** antes, a lista de contas foi lida para não repetir ninguém; depois, a lista tinha 34 contas, com os tipos pedidos. O servidor de e-mail aceitou os 12 convites; a chegada à caixa de entrada não pode ser vista daqui.
- **Pendências:** os links dos convites valem 7 dias (até 04/01/2027). Quem não confirmar precisa de "Reenviar convite".

## 28/12/2026 — Informativo: enviar a imagem ao Telegram (PR 28, publicado às 23h45)

- **Pedido do usuário (28/12, 18h47):** o envio pelo botão funcionou, mas saiu o texto, e o que a equipe manda nos grupos é a imagem. Enviar a imagem na composição, na tela Compartilhar e no reenvio.
- **O quê:** os botões do Telegram abrem a arte, e o envio sai de lá com a imagem mostrada, no computador e no celular. No celular, "Compartilhar imagem" continua, para o WhatsApp. A ação `telegram` aceita `imagem` (PNG ou JPEG, até 10 MB) e usa `sendPhoto`. Sem migração.
- **Decisões nossas:** o primeiro envio sai sem legenda; o reenvio leva o aviso na legenda; informativo vencido abre em "só texto", porque o radar da arte é o de agora.
- **Onde:** `core/telegram.py`, `api/informativo_views.py`, `ShareModal.tsx`, `PublicarInformativo.tsx`, `InformativoPanel.tsx`, `lib/informativo.ts`, `lib/shareExport.ts`.
- **Verificado:** testes do servidor e tela no navegador (computador e celular), com o Telegram e o radar simulados: envio, recusa, clique repetido, reenvio e informativo vencido.
- **Aprovação:** o usuário autorizou a publicação por escrito às 23h29.
- **Publicação (28/12):** código do commit 061398a, em clone novo. 23h37, `core/telegram.py` e `api/informativo_views.py` (antes, conferidos iguais à `main` ad409f1); 23h44 a 23h45, site (163 arquivos, stub só no Suporte). Sem migração.
- **Conferido em produção:** páginas públicas e API em 200, os 2 arquivos do servidor e os 163 do site iguais aos enviados, texto novo presente, nenhum dado de contatos nos arquivos e nenhum erro novo no servidor. As telas com login não foram abertas.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr28` (`api/informativo_views.py` primeiro, `core/telegram.py` depois) e site em `backup-pr28-site` (sem devolver o `.htaccess` nem os três `.json` da balneabilidade).
- **Envio real da imagem:** confirmado pelo usuário em 29/12, 1h41.

## 28/12/2026 — Robô de avisos: motivo do atraso não muda mais depois do aviso (PR 27, publicado às 23h51)

- **Problema:** no primeiro uso real, o aviso das 16h33 disse "Painel aberto após o prazo, sem adiar" e a conclusão das 16h53 disse "Começou e não terminou", porque o motivo era recalculado enquanto a equipe preenchia.
- **Correção:** em `core/pontualidade_previsao.py`, vale o motivo do momento do aviso; só um adiamento posterior ou o segundo aviso o atualiza. Dois testes novos. Sem migração e sem mudança no site.
- **Histórico:** a linha de 29/12 em "Pontualidade da previsão" ficou com o motivo errado; não foi alterada.
- **Aprovação:** o usuário autorizou a publicação por escrito às 23h30.
- **Publicação (28/12, 23h51):** só `core/pontualidade_previsao.py`, conferido igual à `main` antes do envio.
- **Conferido em produção:** arquivo igual ao enviado, API pública em 200 e coleta do CEMADEN Nacional atualizando depois das passadas das 23h53 e 23h58. Suíte do servidor com 388 testes, sem falha.
- **Pendência:** ver a regra agir na próxima previsão atrasada; não houve disparo de teste.
- **Uso real (29/12):** o e-mail de fechamento do plantão saiu às 07h33, com texto correto e sem acusar falha no Telegram.
- **Para desfazer:** reenviar o arquivo de `C:\Users\antho\tmp-build\backup-pr27`.

## 29/12/2026 — Telegram: vários grupos, revisão da direção e botão em todas as telas de imagem (PR 29, publicado às 3h44)

- **Pedido do usuário (29/12):** enviar a vários grupos e escolher o que vai para onde. O grupo 00 e o canal Sala de Situação recebem tudo; avisos e tendência passam antes pelo grupo 10; briefing, boletins e acumulados, pelo 06; "Aprovado pela direção" é marcado pela direção ou pelo técnico.
- **O quê:** tela Produção → Telegram (Envios e aprovação; Destinos) e botão "Enviar ao Telegram" em todas as telas que geram imagem. Regras em `envio-telegram.md`.
- **Decisões nossas:** o usuário avançado também pode marcar a aprovação; sem grupos marcados, o informativo segue para o grupo do `.env`; o servidor não guarda as imagens.
- **Onde:** `core/difusao.py`, `core/telegram.py`, `core/models.py`, migração `0064_destinos_telegram`, `api/telegram_views.py`, `api/informativo_views.py`, `api/permissoes.py`, `api/urls.py`; na tela, `EnvioTelegram.tsx`, `producao/Telegram.tsx`, `lib/telegram.ts` e as telas de compartilhar.
- **Verificado:** suíte do servidor (401 testes, sem falha) e navegador com o Telegram simulado: cadastro dos grupos, acumulados com revisão, aprovação, divulgação com falha e repetição, informativo, radar, rios, chuva, vento, e previsão em carrossel, post e tabela; no celular, só a abertura da tela Envios e aprovação. Sirenes, Nível de Monitoramento, recomendação, mapas de risco, gráficos, nowcasting e aviso usam os mesmos componentes, mas não foram testados no navegador. Nada foi enviado aos grupos reais.
- **Aprovação:** o usuário autorizou a publicação por escrito às 3h31.
- **Publicação (29/12):** código do commit 952c161, em clone novo. Os 5 arquivos existentes no servidor foram conferidos antes, iguais à `main` a752648. 3h37, `core/models.py` e a migração; 3h38, migração `0064_destinos_telegram` aplicada (só ela) por `/api/admin/run/`; 3h39, `core/telegram.py`, `core/difusao.py`, `api/telegram_views.py`, `api/permissoes.py`, `api/informativo_views.py` e, por último, `api/urls.py`; 3h44, site (163 arquivos, stub só no Suporte). `.env` e crontab não mudaram.
- **Conferido em produção:** páginas públicas e API em 200, rotas novas em 403 sem login, os 8 arquivos do servidor e os 163 do site iguais aos enviados, texto novo presente, nenhum contato, token ou número de grupo nos arquivos e nenhum erro novo no servidor. As telas com login não foram abertas e nada foi enviado ao Telegram.
- **Segredo de administração:** o `ADMIN_TRIGGER_SECRET` do `.env` da pasta local está desatualizado (401 na primeira chamada). Foi usado o da cópia do `.env` do servidor guardada no computador no PR 25.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr29` (`api/urls.py` primeiro, `core/models.py` por último; a migração fica) e site em `backup-pr29-site` (sem devolver o `.htaccess` nem os três `.json` da balneabilidade).
- **Pendências:** o usuário cadastrar os grupos e marcar a tabela; primeiro envio real a cada um; corrigir o segredo no `.env` local. O PR 17 põe as suas migrações 0062 e 0063 depois da 0064.

## 29/12/2026 — Pane da API (HTTP 500, das 15h49 às 16h08) e chuva do acompanhamento reaproveitada (PR 32, publicado às 16h28)

- **O que aconteceu:** quase todas as chamadas da API devolveram a página de erro 500 da HostGator, sem chegar ao Django (56 de 57 no minuto das 16h). As coletas do cron também falharam. O usuário avisou às 15h53. A API voltou sozinha às 16h09, sem nenhuma mudança nossa.
- **Causa provável, não confirmada:** excesso de processos ao mesmo tempo. O volume do painel era o de sempre (perto de 70 chamadas por minuto), mas as chamadas passaram a demorar até 3 minutos. `/api/informativos/acompanhamento/` (cerca de 220 por hora) levava 10 s ou mais em 3 de cada 4 chamadas já antes da pane: o cache era na memória do processo, e na hospedagem cada chamada é um processo novo. Robôs fizeram cerca de 690 acessos a outros sites da mesma conta das 15h48 às 15h55. O cPanel não mostra processos, memória nem CPU.
- **Sem sinal de relação com o PR 29:** os arquivos do servidor estavam iguais à `main` e a API funcionou das 9h03 às 15h49 com ele no ar.
- **Correção:** a chuva atual por REDEC fica guardada em arquivo por 2 minutos, para todas as chamadas. Vencida, uma só recalcula, e as outras recebem a anterior, de no máximo 5 minutos. Suspender ou reativar estação apaga o valor. Se o arquivo falhar, calcula como antes. Sirenes não passam por aqui.
- **Onde:** `core/calculo_compartilhado.py` (novo), `core/informativo_apoio.py`, `api/suspensoes_views.py`, `config/settings.py` (cache "arquivo", na pasta `cache_arquivo/` do backend). Sem migração e sem mudança no site.
- **Verificado:** suíte do servidor (406 testes, sem falha).
- **Aprovação:** o usuário autorizou por escrito às 16h24 a publicação e a volta do cron das sirenes a 2 minutos.
- **Publicação (29/12, 16h27 a 16h28):** código do commit 9db88c9, em clone novo. Os 3 arquivos existentes foram conferidos antes, iguais à `main` 50d7a9a. Ordem: `core/calculo_compartilhado.py`, `config/settings.py`, `core/informativo_apoio.py`, `api/suspensoes_views.py`.
- **Cron das sirenes:** estava em `*/21`; desde as 16h28 em `*/2`, com o mesmo comando e limite de 60 s. Continuam 13 linhas, as outras 12 idênticas. Sete execuções seguidas em 200, das 16h30 às 16h42.
- **Medido no log de acesso** (demora mínima estimada, pois o log não traz a duração): na hora antes da pane, 252 consultas, 71% acima de 10 s; das 16h09 às 16h27, 60 consultas, 95% acima de 10 s; com a correção, das 16h28 às 16h43, 46 consultas, 9% acima de 10 s. Amostra curta.
- **Conferido em produção:** arquivos iguais aos enviados, API pública em 200, `cache_arquivo/` criada fora do site público e renovada, nada novo no `cgi_error.log`. As telas com login não foram abertas.
- **Para desfazer:** `C:\Users\antho\tmp-build\backup-pr32`, com os 3 originais (reenviar na ordem inversa) e o crontab de antes e depois. Os arquivos do crontab contêm segredo: não compartilhar.
- **Pendências:** perguntar à HostGator se a conta atingiu limite de processos; reconferir o cron das sirenes, que já voltou sozinho outras vezes; 500 repetidos nos minutos da `sync_risk_alerts` (18 falhas do cron até as 16h e mais uma às 16h40), causa a investigar.
- **Mesmo defeito em outros lugares:** os demais usos do cache padrão (`cache.get` em `api/`) também não passam de uma chamada para outra. Avaliar depois de medir.

## 29/12/2026 — Alertas oficiais de risco: rodadas perdidas por queda da conexão com o banco (PR 33, publicado às 17h15)

- **Problema:** a `sync_risk_alerts` falhou em 20 das 31 execuções das 9h10 às 16h40 (maior intervalo sem sucesso: 2h15, das 9h40 às 11h55). Uma mudança de risco podia demorar mais de 2 horas para aparecer no painel.
- **Causa provável:** a conexão com o MySQL ficava aberta e parada durante o download da fonte da Defesa Civil, que falha muito e é tentado de novo por até 2 minutos e meio, e já tinha caído na hora de gravar. A resposta de erro tem 84 bytes, tamanho que bate com "Lost connection to MySQL server during query"; o texto do erro não foi visto.
- **Correção:** fechar a conexão antes de cada download; o Django abre outra ao gravar. Só `ingestion/connectors/cemaden_rj_alertas.py`, sem migração, sem mudança no site nem no cron.
- **Verificado:** suíte do servidor (407 testes, sem falha), com um teste novo que falha sem a correção.
- **Limite:** não deixa a fonte mais rápida nem mais estável.
- **Aprovação:** o usuário autorizou a publicação por escrito às 17h08.
- **Publicação (29/12, 17h15):** só esse arquivo, do commit af6de15, em clone novo; o do servidor foi conferido antes, igual à `main` 91f609a. Depois, arquivo idêntico ao enviado, API pública em 200 e nada novo no `cgi_error.log`.
- **Para desfazer:** reenviar o arquivo de `C:\Users\antho\tmp-build\backup-pr33`.
- **Pendências:** conferir nas execuções seguintes se os erros somem.

## 25/12/2026 — Panorama, briefing e tendência produzidos no painel (PR 17, publicado em 29/12/2026 às 17h32)

- **Por quê:** pedido do usuário em 24/12. Em 25/12 ele definiu a estrutura do briefing e pediu artes mais leves, iguais às do aviso e dos acumulados, com a das 06 h diferente da das 18 h.
- **O quê:** três telas novas em Produção → Meteorologia, já preenchidas com os dados do painel. O **panorama** (06 h, 18 h ou outro horário) tem cenário atual e futuro. O **briefing** reúne panorama, ressaca, avisos, mapas de incêndio, severidade, hidrologia e geologia, rios com transbordo e os textos de próximas horas do hidrólogo e do geólogo. A **tendência** é uma primeira versão, a rever com o usuário.
- **Número:** da equipe, digitado pelo técnico. A marca de enviado é a mesma do checklist e do livro de ocorrências. As artes do briefing e da tendência vão ao Telegram só pelo botão.
- **Validação:** cada especialista grava só a sua parte (`api/permissoes.py`); número e envio são da Meteorologia.
- **Artes do briefing:** modelo de `ArteComum.tsx`, manhã com faixa laranja e noite com faixa azul. A da tendência foi refeita em 29/12 (abaixo).
- **Ajustes pedidos pelo usuário (25/12, 07h14):** com dois briefings recentes como modelo, a capa deixou de ter sol ou lua fixos e a lista do conteúdo. Agora leva uma chamada e a imagem do tempo do cenário futuro. O panorama ganhou a escolha da imagem de cada cenário, a chamada e as chuvas do cenário atual. O perfil do CEMADEN-RJ entrou ao lado do da Defesa Civil, nas artes e nos textos.
- **Muitos municípios e limite do Instagram (pedidos do usuário em 25/12, 07h42 e 07h54):** o texto trocava listas de mais de 12 municípios por "N municípios nas regiões…", e o campo cortava em 700 letras. Agora todos os nomes entram (campo de 2.000 letras). Cerca de 50 nomes cabem no card do mapa; acima disso, um só card a mais. O carrossel nunca passa de 16 cards, e o aplicativo aceita 20. Testado no navegador com 24, 30, 40, 50, 55 e 92 municípios, três níveis no mesmo dia, 44 rios em transbordo e tudo isso junto: nenhum nome cortado.
- **Onde:** `core/panorama.py`, `core/briefing.py`, `api/briefing_views.py`, migração `0065_briefing_tendencia` (só tabelas novas, depois da `0064_destinos_telegram`; chamava-se 0062 até o PR 29 ser publicado), `lib/briefing.ts` e `components/producao/`. Regras em `docs/briefing-e-tendencia.md`.
- **Verificado:** suíte do servidor inteira (438 testes, SQLite), build com e sem a variável das artes e telas no navegador com dados fictícios: os dois horários, textos no tamanho máximo e o acesso de um hidrólogo.
- **Aprovação das artes do briefing:** pelo usuário em 28/12/2026, às 11h08; deixaram de ficar escondidas. Imagens em `docs/modelo-briefing-28-12/`. Antes de publicar, ele testou no computador dele.
- **Defeito achado no teste local (28/12):** ao voltar para o Briefing, "Baixar as artes" travava com "Há texto que não cabe na arte". A arte era medida antes de o mapa aparecer. `MapaRiscoBriefing.tsx` agora nasce com o mapa já carregado; repetido no navegador, travava em 5 de 5 aberturas e passou a funcionar em 5 de 5.
- **Artes no Telegram (pedido do usuário em 29/12, 02h16):** baixar todas no computador para depois postar pelo celular dá trabalho. O briefing ganhou **Enviar ao Telegram** (álbuns de até 10 imagens) e, no celular, **Compartilhar do celular**, sem Telegram. Regras em `docs/envio-telegram.md`. Nada foi enviado ao grupo real.
- **Tendência refeita (29/12, 03h02):** o usuário pediu para vê-la e mandou o texto e a arte da nº 104/2026. O texto do painel passou a sair igual ao dela, exceto o fecho, que cita os dois perfis; dia sem texto não entra e a tela avisa. A arte foi redesenhada no visual do briefing, no mesmo formato vertical. Às 03h15 o usuário perguntou se ela ficaria cortada no story: não corta, mas o perfil cobriria o logo e o número. O conteúdo desceu 250 px (conferido só em simulação; falta ver num celular real). A primeira versão tinha faixas coloridas no alto e ele não gostou (03h20): fizemos alto e rodapé todos em laranja, mas não era isso (03h25). A cor lisa é só na faixa que o perfil cobre, com 170 px; o resto voltou ao que era. Quatro opções para o alto em `docs/modelo-tendencia-29-12/opcoes-do-alto.jpg`, e ele escolheu a 4, azul claro (03h37). Conferido no navegador com a nº 104, com 5 dias e resumo longo, e com 1 dia.
- **Botões do radar (pedido do usuário em 29/12, 03h45):** antes de publicar, briefing e tendência ganharam os mesmos botões do compartilhamento do radar (baixar, copiar imagem, copiar texto), além do Telegram e do celular.
- **Telegram pela tela de destinos (29/12):** com o PR 29 no ar, o envio próprio do briefing (rota, campos, migração `0063` e variável de ambiente, nunca publicados) saiu. Os dois usam o caminho comum, com revisão no grupo 06 (briefing) e 10 (tendência). `core/difusao.py` passou a aceitar mais de 10 imagens, em mais de um álbum, e a opção de mandar como arquivo. Conferido no navegador com um Telegram simulado: 13 artes em dois álbuns, como arquivo, e a tendência como foto; imagem e texto copiados; compartilhamento do celular. A falha do segundo álbum está nos testes do servidor.
- **Aprovação da tendência e da publicação:** por escrito, em 29/12/2026, às 17h09 ("tudo aprovado até o momento, pode publicar as novas implementações"). A arte da tendência deixou de ficar escondida; só o Suporte continua atrás da variável.
- **Publicação (29/12):** código do commit e877da9, em clone novo. Os 8 arquivos existentes no servidor foram conferidos antes, iguais à `main` deefc69. 17h30min24s, `core/models.py` e a migração; 17h30min29s, `0065_briefing_tendencia` aplicada, só ela; até 17h30min49s, `core/telegram.py`, `core/difusao.py`, `core/panorama.py`, `core/briefing.py`, `core/admin.py`, `api/telegram_views.py`, `api/briefing_views.py`, `api/meteorologia_views.py`, `api/permissoes.py` e, por último, `api/urls.py`; 17h32, site (165 arquivos, stub só no Suporte). `.env` e crontab não mudaram.
- **Conferido em produção:** os 12 arquivos do servidor e os 165 do site iguais aos enviados; páginas públicas em 200; rotas novas em 403 sem login. Algumas chamadas deram 500 por segundos enquanto o `models.py` era gravado; depois, nada novo no registro de erros. As telas com login não foram abertas, e nada foi enviado ao Telegram nem criado no banco.
- **Aprendizado:** o envio por SFTP grava em cima do arquivo em uso, e uma chamada pode lê-lo pela metade. Avaliar enviar com nome provisório e renomear.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr17` (`api/urls.py` primeiro, `core/models.py` por último; a migração fica) e site em `backup-pr17-site` (sem devolver o `.htaccess` nem os três `.json` gerados pelo servidor).
- **Pendências:** abrir as telas com login; registrar a tendência nº 104 no turno de 28/12, para o painel sugerir a 105; cadastrar os grupos 06 e 10 em Destinos; primeiro envio real das artes, comparando foto e arquivo; compartilhamento em Android e iPhone reais.

## 29/12/2026 — Estações pluviométricas: posição do CEMADEN Nacional, INEA, nomes do Wunderground e UHE Ilha dos Pombos (PR 34, publicado às 22h33)

- **Pedido do usuário (29/12, 17h24):** estações do CEMADEN Nacional ausentes ou no lugar errado no mapa (exemplo: Angra dos Reis), inclusive as de outros tipos; situação do INEA; "subnome" por bairro no Wunderground; situação da estação suspeita.
- **CEMADEN Nacional, achado:** nenhuma das 387 estações da fonte faltava no painel; todas estavam empilhadas no centro do município (as 33 de Angra num só ponto). Erro mediano de 8,2 km; 145 a mais de 10 km; máximo de 42 km (Baixa Grande, Campos). O RJ tem 10 hidrológicas e 25 geotécnicas no mapa interativo, já no painel como "Outro", e nenhuma Acqua.
- **CEMADEN Nacional, correção:** posição exata lida dos arquivos do mapa interativo (`fontes-de-dados.md`); tipo "Hidrológica (só chuva)" e "Geotécnica (só chuva)" na ficha e no detalhe da estação. As posições gravadas mudam sozinhas na primeira coleta.
- **INEA:** o XML antigo voltou e está em uso desde as 15h00 de 29/12; a API nova está fora do ar. Correção: a regra de ignorar linha com mais de 3 dias, que só valia nas tabelas por região, passa a valer no XML. Revisão das estações em `estacoes-em-acompanhamento.md`.
- **Wunderground:** 109 estações com nome único, por bairro (`redes-sensiveis-plugfield-macae-wunderground.md`). As de coordenada muito arredondada ou sem bairro no mapa levam o código.
- **UHE Ilha dos Pombos Barramento:** segue suspensa (sensor mede muito menos que as vizinhas). Correção na conversão: queda passageira do total não conta mais duas vezes (25/11: 115,2 mm viram 57,6) e, de 03/12 em diante, o valor da fonte é usado como veio. Na primeira coleta, o histórico dessa estação é recalculado; os valores antigos ficam em `BaldeCorrigido` (modo "acumulado").
- **Onde:** `ingestion/connectors/cemaden_rj_pluviometros.py`, `inea.py`, `wunderground.py`, `ana_hidroweb.py`, `ingestion/wunderground_bairros.py` (novo), `api/serializers.py`; na tela, `lib/api.ts`, `mapa/FichaEstacao.tsx`, `StationHistoryPanel.tsx`. Sem migração e sem mudança no cron.
- **Verificado:** suíte do servidor (448 testes, já com o PR 17, sem falha) e compilação do site. As fontes foram conferidas pelo navegador do usuário, só leitura.
- **Aprovação:** o usuário escolheu "Publicar" no cartão da conversa em 29/12, às 22h18.
- **Publicação (29/12):** código do commit d7c17ab, em clone novo. Os 5 arquivos existentes no servidor tinham o mesmo código da `main` 90d4ceb (três com outro fim de linha). 22h28min02s a 04s, servidor, 6 arquivos, cada um enviado com nome provisório e renomeado, para nenhuma chamada ler arquivo pela metade; 22h33min05s a 44s, site (165 arquivos, stub só no Suporte). `.env`, crontab e `.htaccess` não mudaram. Às 22h30, o PR 35 enviou `cemaden_rj_alertas.py`, que não faz parte deste.
- **Conferido em produção:** os 6 arquivos do servidor e os 165 do site iguais aos enviados; páginas e API públicas em 200; nenhum erro 5xx desde 22h28 e nada novo no `cgi_error.log`. No painel, às 22h48: 392 estações do CEMADEN Nacional em 391 pontos (só as duas Euclidelândia, de Cantagalo, dividem o mesmo); as 34 de Angra em 34 pontos; Banqueta em -22,96894, -44,28112; 109 do Wunderground sem nome repetido.
- **Coletas:** CEMADEN Nacional às 22h33, 22h38 e 22h43 em 200, todas em até 8 s (limite de 120 s). INEA, Wunderground e ANA em 200.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr34` (`api/serializers.py` primeiro; `wunderground_bairros.py` pode ficar) e site em `backup-pr34-site` (sem o `.htaccess` nem os três `.json` gerados pelo servidor). Nomes e posições voltam na coleta seguinte; a chuva da UHE, pelos valores guardados em `BaldeCorrigido`.
- **Pendências:** conferir se o histórico da UHE foi recalculado; comparar a UHE com as vizinhas após a próxima chuva forte. Cinco estações antigas do CEMADEN, que já não estão na fonte (3742, 13759, 3724, 9655 e 3558), continuam no centro do município.
- **Achado, anterior a este envio:** algumas leituras do CEMADEN Nacional chegam com horário à frente do relógio (23h20, visto às 22h24). Causa não investigada.

## 29/12/2026 — Alertas oficiais de risco: a rodada cabe no tempo da hospedagem (PR 35, publicado às 22h30)

- **Efeito do PR 33:** das 17h25 às 18h25, 4 de 5 execuções deram certo, e a resposta de 84 bytes não apareceu mais. A das 17h55 foi cortada perto de 180 s, com resposta vazia (404).
- **Causa do corte:** o hidrológico por município. Em duas rodadas medidas do computador do usuário, o endereço `atualizacao_municipio_hidro.php` falhou em 18 de 20 chamadas, cerca de 8,5 s cada; a que dá certo leva perto de 25 s (117 MB). As outras cinco fontes somaram de 7 a 17 s. O prazo de 150 s contava só essa fonte, que rodava primeiro.
- **Correção:** as cinco fontes rápidas rodam antes, e os prazos contam do início da rodada: as rápidas param de insistir em 60 s, e o hidrológico por município não começa tentativa nova depois de 135 s. Se ele falhar, vale o alerta anterior. Só `ingestion/connectors/cemaden_rj_alertas.py`, sem migração, sem mudança no site nem no cron.
- **Verificado:** suíte do servidor sem falha, com testes novos de ordem, prazo e fonte fora do ar.
- **Limite:** a fonte continua instável, e em algumas rodadas o risco hidrológico por município não será atualizado. A solução definitiva depende da Defesa Civil.
- **Aprovação:** o usuário autorizou por escrito às 22h20 ("pode publicar o que falta aqui").
- **Publicação (29/12, 22h30):** só esse arquivo, do commit 6039a03; o do servidor foi conferido antes, igual à `main`. Depois, arquivo idêntico ao enviado e API pública em 200. Foi durante a publicação do PR 34, sem arquivo em comum.
- **Para desfazer:** reenviar o arquivo de `C:\Users\antho\tmp-build\backup-pr35`.
- **Pendências:** conferir as execuções seguintes; avisar a Defesa Civil sobre as falhas do endereço.

## 29/12/2026 — Livro: autônomos conforme o canal do envio (PR 30, publicado às 22h57)

- **Pedido do usuário (29/12, 3h41):** no registro de envio por SMS, deixar de fora os 44 municípios autônomos no SMS. Antes, a tela usava para todo canal a lista de 3 do Cell Broadcast.
- **O quê:** em "Registrar envio", o texto de quem fica de fora muda com o canal: lista do SMS para "Idap (SMS)" e "Idap (SMS+TV)", lista do Cell Broadcast para "Cell Broadcast". As duas são editáveis em Produção → Contatos.
- **Decisão nossa:** "Idap (SMS+TV)" segue a lista do SMS, por sair pela mesma Idap.
- **Onde:** `core/livro.py`, `api/meteorologia_views.py` (campo novo `autonomos_sms`), `RegistrarEnvio.tsx`, `Livro.tsx`, `lib/producaoMet.ts`. Sem migração. Registros já salvos não mudam.
- **Verificado:** suíte do servidor em Python 3.9 (451 testes, já com a `main` fe32262), build do site e tela no navegador, computador e celular: 44 municípios no SMS e no SMS+TV, 3 no Cell Broadcast.
- **Aprovação:** o usuário autorizou a publicação por escrito às 22h21.
- **Publicação (29/12):** código do commit 04bcd91, em clone novo. Os 2 arquivos do servidor foram conferidos antes, iguais à `main` fe32262. 22h56, `core/livro.py` e depois `api/meteorologia_views.py`, enviados com nome provisório e renomeados; 22h56 a 22h57, site (165 arquivos, stub só no Suporte). Sem migração; `.env` e crontab não mudaram.
- **Conferido em produção:** arquivos iguais aos enviados, páginas e API pública em 200, `/api/plantao/livro/` e `/api/contatos/` em 403 sem login, texto novo presente e nada novo no registro de erros. A tela com login não foi aberta.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, site em `backup-pr30-site` primeiro (sem devolver o `.htaccess` nem os três `.json` gerados pelo servidor) e servidor em `backup-pr30` depois.
- **Pendência:** o usuário conferir com login a troca da lista conforme o canal.

## 29/12/2026 — Cópias antigas de trabalho apagadas do computador do usuário

- **O quê:** 24 pastas antigas de `C:\Users\antho\tmp-build`, a pedido do usuário (29/12, 3h41): cópias de publicação até o PR 25, os sites guardados `backup-pr13-site`, `backup-pr14-site`, `backup-pr15-site`, `backup-pr21-site`, `backup-pr23-site` e `backup-pr25-site`, e a cópia do histórico anterior a 28/12.
- **Efeito:** as instruções "para desfazer" deste diário que citam essas pastas não valem mais. Para voltar o site a um desses pontos, gerar de novo a partir do commit correspondente da `main`, nunca anterior ao PR 25.
- **Mantido:** os backups dos arquivos do servidor e os dos PRs 27, 28 e 29.
- **Conferido antes:** o que diferia da `main` eram etapas já superadas, arquivos provisórios e registros de publicação.
- **Pendência:** `tmp-build\cemaden-rj-painel`, em uso por outra sessão.

## 29/12/2026 — Segunda pane, efeito do PR 35 e aviso de risco desatualizado (PR 36, publicado em 30/12 às 0h14)

- **Segunda pane:** a API voltou a dar 500 das 20h25 às 20h42 e se recuperou sozinha (às 20h37 falharam as 59 chamadas do minuto). Como na das 15h49 às 16h08, coincidiu com varreduras de robôs em outros sites da mesma conta. Às 16h14 houve varredura parecida sem pane: a causa (excesso de processos) continua provável, não confirmada. Texto de chamado para a HostGator entregue ao usuário.
- **Efeito do PR 35:** as 4 execuções seguintes de `sync_risk_alerts` (22h40 às 23h25) terminaram em 200, de 110 a 143 s. Em 3 delas, pela demora, o hidrológico por município pode não ter sido renovado: a resposta só traz contagens.
- **Aviso no painel:** o painel mantém o último risco quando a fonte falha, e a tela mostrava só a hora do navegador. Agora, se o risco de uma aba (por REDEC ou por município) não é lido na fonte há mais de 45 min (três rodadas), aparece uma faixa com a hora da última leitura e o pedido de confirmar na Defesa Civil. A imagem e o texto compartilhados levam o mesmo aviso, no lugar de "Atualizado em". `RiscoDefasado.tsx` (novo), `AlertsPanel.tsx`, `RiscosOverviewPanel.tsx`, `ExportMapButton.tsx`, `lib/api.ts`; no servidor, `RiskAlertSerializer` passa a devolver `ingested_at`, que já existia.
- **Página pública da chuva:** `/api/publico/chuva/` levava de 13 a 15 s por chamada, sem login, porque o cache de 2 min se perdia a cada processo. Passa a usar o cache em arquivo, como no PR 32; suspender ou reativar uma estação refaz a tabela na hora. `publico_chuva_views.py`, `suspensoes_views.py`.
- **Verificado:** 452 testes do servidor, com um novo para o cache; tipos do site; e a tela no navegador com dados simulados (atrasado mostra a faixa, em dia não mostra). O texto copiado não foi conferido na tela.
- **Decisão nossa:** limite de 45 min. **Limite conhecido:** a aba Nível de Monitoramento usa os mesmos riscos e não mostra o aviso.
- **Aprovação:** o usuário autorizou por escrito em 30/12, à 0h05 ("pode publicar o pr36").
- **Publicação (30/12):** código do commit 011ddb3, em clone novo, sem migração. Servidor e site conferidos antes, iguais à `main` 1e99b97. 0h13, servidor (3 arquivos, com nome provisório e renomeados); 0h14, site (165 arquivos, stub só no Suporte). `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** arquivos do servidor e do site iguais aos enviados; páginas e API pública em 200; `/api/risk-alerts/` em 403 sem login; nada novo no registro de erros. A faixa não foi vista com login.
- **Efeito na página da chuva:** 6 chamadas seguidas: 13,1 s na primeira e de 0,8 a 1,7 s nas demais. Cada vez que os 2 min vencem, uma chamada volta a levar uns 13 s; as simultâneas recebem a tabela anterior, se tiver menos de 5 min.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, site em `backup-pr36-site` primeiro (sem devolver o `.htaccess` nem os três `.json` gerados pelo servidor) e servidor em `backup-pr36` depois.
- **Pendências:** abrir o chamado; avisar a Defesa Civil; levar o aviso à aba Nível de Monitoramento, se o usuário quiser.

## 30/12/2026 — Zoom nos mapas de risco, na tela e na imagem compartilhada (PR 37, publicado em 30/12 às 0h25)

- **Pedido do usuário (30/12, 0h01):** ter na Visão Geral e nas abas por risco o mesmo zoom do mapa de Nível de Monitoramento, na tela e ao compartilhar, e também em Produção → Avisos e alertas, onde faltavam os botões Compartilhar e Enviar ao Telegram.
- **O quê:** zoom pela roda do mouse, por arrastar e pelos botões +, − e "todo"; botão de nomes dos municípios (sem nomes, Alto+, Moderado+, todos). O Compartilhar abre com o zoom e os nomes da tela, e os dois podem ser mudados ali. Buscar um município ou REDEC recomeça o zoom.
- **Avisos e alertas:** o mapa sai marcado "EM TESTE, sem validade operacional" na imagem, no título e no texto, porque os grupos de "Mapas de risco" são os oficiais. Decisão nossa. Sem boletim vigente, o botão fica desligado.
- **Celular:** nos mapas de risco, os botões ficam numa barra abaixo do mapa, para não cobri-lo.
- **Nível de Monitoramento:** passa a usar o mesmo código de zoom. A roda do mouse não rola mais a página junto, e trocar os nomes na imagem não desfaz o zoom.
- **Sem mudança:** páginas públicas de risco e modo TV continuam sem zoom nos mapas de risco.
- **Onde:** `components/mapa/zoomSvg.tsx` (novo), `RiskChoroplethMap.tsx`, `ExportMapButton.tsx`, `MapaNiveis.tsx`, `CompartilharNM.tsx`, `AlertsPanel.tsx`, `RiscosOverviewPanel.tsx`, `producao/AvisosRisco.tsx`, `lib/geo.ts`. Só o site: sem servidor nem migração.
- **Verificado:** build do site e navegador automático, em tamanho de computador e de celular, com dados fictícios: zoom, arrastar, clique no município, imagem baixada, formatos 1:1 e 4:3 e envio ao Telegram simulado. Nada foi enviado de verdade.
- **Imagens:** `docs/modelo-zoom-risco-30-12/`.
- **Aprovação:** o usuário autorizou por escrito em 30/12, à 0h13 ("autorizo a publicar o pr37").
- **Publicação (30/12):** código do commit d3e3a34, já com a `main` bef488d (PR 36), em clone novo. O site no ar foi conferido antes, igual ao do PR 36. 0h25min44s a 59s, 165 arquivos, as páginas `.html` por último, stub só no Suporte. Servidor, `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** os 165 arquivos iguais aos enviados; páginas e API pública em 200; textos novos presentes; nada novo no registro de erros até 0h35. O zoom e o Compartilhar não foram testados com login, e nada foi enviado ao Telegram.
- **Ocorrência:** depois do envio, o servidor recusou conexões SFTP de cerca de 0h26 a 0h35 e voltou sozinho. Causa não confirmada; pode ser bloqueio temporário por muitas conexões seguidas.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, reenviar `backup-pr37-site` (sem o `.htaccess` nem os três `.json` gerados pelo servidor).
- **Pendências:** o usuário conferir com login o zoom e o Compartilhar, e dizer se a marca "EM TESTE" fica.

## 30/12/2026 — Dias anteriores e Histórico iguais em toda a Produção, e páginas mais leves (PR 38, publicado em 30/12 às 2h15)

- **Pedido do usuário (30/12, 0h12):** todas as abas da Produção com uma forma de ver os dias anteriores, voltar ao atual e ter um histórico, como já havia no Livro, nos Acumulados e no Informativo; melhorar o desempenho no computador e no celular; testar localmente antes da produção.
- **O quê:** mesma barra de datas e mesmo Histórico nas abas da Meteorologia; Histórico também no Telegram; busca no do Informativo; escolha do dia e busca no do Nível de Monitoramento. No celular, as abas ficam em uma linha que rola para o lado e as listas viram cartões. Cada aba só é baixada quando aberta; logo e ícone menores.
- **Onde:** servidor: `api/historico_producao.py` (novo), `api/urls.py`, `api/monitoramento_views.py` (filtro `dia`). Site: `BarraDias.tsx`, `Historico.tsx`, `lib/historicoProducao.ts`, `lib/tela.tsx` (novos) e as telas da Produção. Sem migração. Regras e medidas em `docs/meteorologia-producao.md`.
- **Verificado:** 459 testes do servidor (com a `main` bef488d), tipos e build do site; no navegador, computador e celular, com dados fictícios: as 8 abas da Meteorologia, o Telegram e o Nível de Monitoramento, abrir um item do Histórico, voltar para hoje e buscar. Botões de baixar, copiar, compartilhar e enviar do briefing e da tendência conferidos de novo, com o Telegram simulado.
- **Decisões nossas, vistas pelo usuário no painel de teste:** faixa âmbar ao ver outro dia; Contatos e Usuários sem histórico; busca limitada a 12 meses.
- **Aprovação:** o usuário testou no painel local e autorizou por escrito em 30/12, às 2h00 ("pode publicar o pr 38 ficou excelente").
- **Publicação (30/12):** código do commit 9b134e2, já com a `main` 5d7d3e3 (PR 37), em clone novo, sem migração. Servidor e site conferidos antes, iguais à `main` e ao PR 37. 2h13, servidor (3 arquivos, com nome provisório e renomeados, `urls.py` por último); 2h14 a 2h15, site (211 arquivos, páginas por último, stub só no Suporte). `.env`, crontab e `.htaccess` não mudaram. Os arquivos antigos de `_next/static` ficaram no servidor, para quem estava com o painel aberto.
- **Conferido em produção:** arquivos iguais aos enviados; páginas públicas e logo leve em 200; Histórico e briefing em 403 sem login; tela de login sem erro; `sw.js` instala; registro de erros sem novidade. As telas com login não foram abertas.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, site em `backup-pr38-site` primeiro (sem o `.htaccess` nem os três `.json` gerados pelo servidor) e servidor em `backup-pr38` depois (`api/urls.py` primeiro).
- **Pendências:** o usuário abrir o Histórico com login, no computador e no celular. Briefing, Tendência e Panorama começam quase vazios: só guardam o que foi registrado no painel desde 29/12.

## 30/12/2026 — Nomes em "Muito alto" e "todos" nos mapas de risco, e Compartilhar em Produção → Nível de Monitoramento (PR 40, publicado em 30/12 às 4h03)

- **Pedido do usuário (30/12, 2h18):** nos mapas de risco, poder mostrar os nomes dos municípios em risco muito alto e os de todos; e ter o botão Compartilhar em Produção → Nível de Monitoramento, principalmente depois de registrar um NM.
- **Nomes:** o botão que trocava a cada clique virou uma lista com todas as opções à vista: sem nomes, Muito alto (só ele, nova), Alto e muito alto, Moderado ou mais, todos. "Alto+" e "Moderado+" já incluíam o muito alto, mas o rótulo não deixava isso claro. As mesmas opções estão na imagem compartilhada. No celular, a lista ocupa uma linha própria abaixo do mapa.
- **Compartilhar o NM:** botão no alto da tela da Produção e também na mensagem de registro concluído. É a mesma janela de Alertas → Nível de Monitoramento (duas imagens, texto e Telegram). Antes de abrir, o nível é buscado de novo no servidor, para a imagem trazer o que acabou de ser registrado; se a busca falhar, a janela não abre e o erro aparece.
- **Onde:** `RiskChoroplethMap.tsx`, `mapa/zoomSvg.tsx`, `ProducaoPanel.tsx`, `monitoramento/LancarNivel.tsx`. Só o site: sem servidor nem migração.
- **Verificado:** build do site e navegador automático, em tamanho de computador e de celular, com dados fictícios: quantidade de nomes em cada opção, registro simulado e imagem aberta em seguida já com o nível novo. Nenhum NM foi registrado de verdade.
- **Aprovação:** o usuário autorizou por escrito em 30/12, às 3h50 ("Autorizo publicar a PR40 em produção e o que mais tiver para publicar faltando").
- **Publicação (30/12):** código do commit 92e60f1, em clone novo. O site no ar foi conferido antes, igual ao do PR 38. 4h02min46s a 4h03min36s, 210 arquivos, páginas por último, stub só no Suporte. Servidor, `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** os 210 arquivos iguais aos enviados; páginas e API pública em 200; textos novos presentes; tela de login sem erro; registro de erros sem novidade até 4h05. As telas com login não foram abertas, nenhum NM foi registrado e nada foi enviado ao Telegram.
- **O que mais faltava publicar:** nada mesclado na `main` a50cb85 falta no servidor; as diferenças são testes, scripts de apoio e `requirements.txt` (sem a linha `cryptography==36.0.1`, que a HostGator já traz). O PR 39 (alerta de ressaca) ficou de fora: tem migração e decisões em aberto do usuário. Os 35 testes dele e do Telegram passaram com a `main` a50cb85.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, reenviar `backup-pr40-site` (sem o `.htaccess` nem os três `.json` gerados pelo servidor).
- **Pendências:** o usuário conferir com login a lista de nomes e o Compartilhar.

## 30/12/2026 — Compartilhar logo após registrar em Avisos e alertas (PR 42, publicado em 30/12 às 4h24)

- **Pedido do usuário (30/12, 3h56):** depois de registrar um aviso novo em Produção → Avisos e alertas, ter um botão para compartilhar a atualização ou enviá-la a um grupo já cadastrado, por exemplo o 00 Operações. A ideia dele é que o registro também saia sozinho para um grupo.
- **O quê:** botão Compartilhar na confirmação do registro, no aviso (hidrológico e geológico) e no boletim (severidade meteorológica e incêndio). Abre a imagem do mapa já atualizado; no aviso, o texto é o do próprio lançamento. O Enviar ao Telegram, na mesma janela, mostra os grupos de "Mapas de risco" para marcar e desmarcar. O botão só liga depois que o mapa foi relido com o lançamento novo.
- **Continua valendo:** imagem e texto marcados como teste, e o envio automático aos canais das REDECs só simulado (`core/avisos_telegram.py`, `MODO` de teste).
- **Onde:** `producao/AvisosRisco.tsx`, `ExportMapButton.tsx`. Só o site: sem servidor nem migração.
- **Verificado:** build do site e navegador automático, em tamanho de computador e de celular, com dados fictícios: registrar aviso, mapa e texto do lançamento na imagem, envio simulado ao Telegram, emitir boletim e compartilhar.
- **Achado:** a foto enviada pelo usuário mostra uma versão do painel anterior ao PR 29 (29/12): o aplicativo no celular ficou aberto com o código antigo. Fechar e abrir de novo resolve.
- **Aprovação:** o usuário autorizou por escrito em 30/12, às 4h06 ("Pode publicar ou compartilhar dos avisos. Pode publicar tudo dessa aba."). Isso não foi lido como ordem para ligar o envio automático, que segue simulado.
- **Publicação (30/12):** código do commit 76d691f, em clone novo. O site no ar foi conferido antes, igual ao do PR 40. 4h23min51s a 4h24min37s, 210 arquivos, páginas por último, stub só no Suporte. O servidor recusou a conexão às 4h12, antes de qualquer envio, e voltou às 4h21 (causa não confirmada). Servidor, `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** os 210 arquivos iguais aos enviados; páginas e API pública em 200; API de avisos em 403 sem login, como deve; registro de erros sem novidade. As telas com login não foram abertas, nenhum aviso foi registrado e nada foi enviado ao Telegram.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, reenviar `backup-pr42-site` (sem o `.htaccess` nem os três `.json` gerados pelo servidor).
- **Pendências:** o usuário conferir o botão com login; e decidir quando o envio automático passa a valer, para quais grupos e a partir de que nível.

## 30/12/2026 — Robô de avisos: mensagem também quando está tudo certo (PR 41, publicado às 4h45)

- **Pedido do usuário (30/12):** receber uma mensagem curta nos dias sem atraso. Antes, o silêncio podia ser "tudo certo" ou "robô parado".
- **O quê:** previsão no prazo gera uma confirmação por volta das 16h05; previsão concluída entre 16h e 16h30, que antes só ia para o histórico, gera a mensagem de conclusão com o atraso; plantão sem pendência gera "tudo certo" por volta das 7h33. Saem por e-mail e no grupo do Telegram, sem nomes.
- **Onde:** `core/pontualidade_previsao.py` e `core/fechamento_plantao.py`. Sem migração e sem mudança no site.
- **Verificado:** 462 testes do servidor, sem falha.
- **Aprovação:** o usuário autorizou a publicação por escrito às 4h07.
- **Publicação (30/12, 4h45):** os dois arquivos, conferidos iguais à `main` antes do envio.
- **Conferido em produção:** arquivos iguais aos enviados, API pública em 200 e coleta do CEMADEN Nacional atualizando.
- **Pendência:** ver a primeira mensagem em uso real (plantão às 7h33, previsão às 16h05).
- **Para desfazer:** reenviar os arquivos de `C:\Users\antho\tmp-build\backup-pr41`.

## 30/12/2026 — Menus que correm para o lado em todo o painel (PR 43, publicado em 30/12 às 7h14)

- **Pedido do usuário (30/12, 4h03):** os menus do alto, que na Hidrologia correm para o lado, quebravam em até 4 linhas nas outras abas e tiravam espaço da tela. Fazer uma varredura e deixar todo o sistema igual, no celular e no computador.
- **Varredura:** navegador automático em 65 telas do painel, em largura de celular (412 px): 57 tinham alguma barra em mais de uma linha. Depois, nenhum menu de abas quebra. Em 26 telas ainda há algo em mais de uma linha: título com os botões na linha de baixo, cartões e escolhas de formulário (ex.: sistemas atuantes no Cadastro), deixados à vista de propósito.
- **O quê:** um componente único, `components/ui/BarraDeslizante.tsx`: uma linha só, que corre com o dedo, arrastando com o mouse, pela roda do mouse, por setas nas pontas (só com mouse) e pelo teclado. A ponta esmaece quando há mais itens, e a aba escolhida vem para o meio.
- **Onde:** menu principal do computador; sub-abas de Mapa, Meteorologia, Dados, Geologia, Hidrologia, Alertas, Produção (todas as áreas, inclusive o Guia do Plantão) e Resumo; barras de filtros e botões dessas abas; detalhe da estação; páginas públicas da chuva, dos rios e da boia.
- **Mudanças que aparecem:** as sub-abas da Meteorologia voltam a mostrar o nome no celular (desde 19/11 eram só ícones). Na Geologia, "tocando agora" vem antes de online e offline, para ficar à vista. Na barra de filtros do celular, a contagem de estações vai para o fim, depois de Compartilhar e CSV. No Briefing, a escolha Noite ou Manhã fica em linha própria no celular.
- **Regra para telas novas:** menu ou barra de botões usa `BarraDeslizante`, nunca `flex-wrap`. Lista que abre dentro da barra precisa de posição fixa (`MultiSelectFilter` já faz isso sozinho).
- **Verificado:** tipos e build do site; no navegador, com dados fictícios, em 412, 768 e 1280 px: dedo, arrastar sem trocar de aba, roda, setas, clique, lista de REDEC aberta inteira, janela Compartilhar. Não testado em aparelho real nem com os dados de produção.
- **Imagens:** `docs/modelo-menus-deslizantes-30-12/`.
- **Aprovação:** o usuário autorizou por escrito em 30/12, às 7h06 ("Pode publicar o PR43").
- **Publicação (30/12):** código do commit a7f8fbf, já com a `main` ae2131d (PRs 41 e 42), em clone novo. O site no ar foi conferido antes, igual ao do PR 42. 7h14min04s a 7h14min49s, 213 arquivos, páginas por último, stub só no Suporte. Servidor, `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** os 213 arquivos iguais aos enviados; páginas e API pública em 200; barras deslizantes vistas nas páginas da chuva, dos rios e da boia; tela de login sem erro; registro de erros sem novidade até 7h17. As telas com login não foram abertas.
- **Observação:** no navegador da conferência, o `sw.js` (aplicativo instalado) não registrou. O arquivo responde 200 e é igual ao que já estava no ar; causa não confirmada.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, reenviar `backup-pr43-site` (sem o `.htaccess` nem os três `.json` gerados pelo servidor).
- **Pendências:** o usuário conferir os menus com login, no computador e no celular, e abrir o aplicativo instalado uma vez.

## 30/12/2026 — Assinatura com logotipo e nome do técnico no e-mail do livro (PR 44, publicado às 13h25)

- **O quê:** o e-mail do Livro de ocorrências passa a terminar com o logotipo do CEMADEN-RJ, o nome do técnico, o endereço, o e-mail institucional e o telefone, como nos e-mails que a equipe já envia. As linhas saem como lista. O texto que se copia da tela continua em texto puro.
- **Por quê:** a assinatura estava vazia no Admin e o usuário passou o texto e o modelo em 30/12 às 07h02.
- **Nome do técnico:** a marca `<nome do técnico>` na assinatura vira sempre o nome de quem está logado e envia (decisão do usuário, 30/12 às 13h19). O servidor confere, para o caso de a tela ter ficado aberta por outra pessoa.
- **Logotipo:** o padrão do painel, a pedido do usuário (30/12 às 07h09), sobre o fundo escuro do cabeçalho, porque o nome é branco e sumiria no fundo claro. Vai dentro da mensagem, sem depender de imagem externa.
- **Onde:** `core/livro_email.py` e `core/data/assinatura-cemadenrj.png` (novos), `api/meteorologia_views.py`, `core/admin.py`, `lib/producaoMet.ts` e `producao/Livro.tsx`. Sem migração.
- **Verificado:** 463 testes do servidor (1 novo), build do site e o e-mail aberto no navegador com dados fictícios. Nenhum e-mail enviado nessa etapa.
- **Aprovação:** "corrija isso e dps publique o que falta", do usuário, em 30/12 às 13h19, depois de escolher "Publicar e enviar um teste" às 07h11.
- **Publicação (30/12):** código do commit 2098336. 13h23, 4 arquivos do servidor (`core/data/assinatura-cemadenrj.png`, `core/livro_email.py`, `core/admin.py`, `api/meteorologia_views.py`; os dois existentes foram conferidos antes, iguais à `main` fb223b3); 13h24 a 13h25, site (213 arquivos, stub só no Suporte). Assinatura gravada em Admin → Configuração do plantão; nenhum outro campo mudou.
- **Conferido em produção:** arquivos idênticos, páginas e API pública em 200, assinatura na tela com o nome de quem está logado e um "Enviar teste" às 13h28, só para o e-mail de teste do Admin. O painel confirmou o envio; a chegada e o logotipo na caixa ainda não foram conferidos.
- **Pendências:** conferir o teste na caixa de entrada; preencher o nome completo de quem não tem (assina com o login).
- **Para desfazer:** servidor em `C:\Users\antho\tmp-build\backup-pr44` (os dois arquivos novos podem ficar), site em `C:\Users\antho\tmp-build\backup-pr44-site` (sem `.htaccess` nem os três `.json` do INEA/SEIRHI) e esvaziar a assinatura no Admin.

## 30/12/2026 — Nomes dos códigos de acionamento das sirenes (gravados em produção às 21h50, sem publicação)

- **O quê:** no Admin, em "Tipos de acionamento de sirene": código 2 = Retorno à normalidade, 3 = Aviso de simulado, 5 = Teste de manutenção, 8 = Teste de Angra dos Reis. Os códigos 3, 5 e 8 foram para a categoria "Teste de manutenção"; o 2 ficou em "Outro / a confirmar". Os códigos 0, 1 e 6 já estavam certos.
- **Por quê:** quatro códigos apareciam como "nome a confirmar". O usuário pediu a correção pelas mensagens do grupo (30/12, 20h47).
- **Como:** 3.493 acionamentos do banco (23/09 a 30/12) comparados com 195 mensagens de sirene do grupo, por município e horário, com até 40 minutos de diferença. Resultado por código em `fontes-de-dados.md`, seção "Toques de sirene".
- **Correção do termo (30/12, depois das 22h01):** o código 2 foi gravado primeiro como "Desmobilização" e trocado por "Retorno à normalidade", termo atual do protocolo, a pedido do usuário. Tabela relida depois.
- **Código 4:** de "Retorno à normalidade" para "Em espera", como no portal, porque tinha o mesmo nome do 2. A categoria continua "Normal". Autorizado por escrito em 30/12 às 22h14; tabela relida depois.
- **Código 2:** fora da categoria "Normal" de propósito, porque a leitura ignora os códigos normais e o toque deixaria de ser registrado.
- **Aprovação:** por escrito, do usuário, em 30/12 às 21h49, com os quatro nomes. Os códigos 2 e 8 valem pela confirmação dele; os outros, também pelo cruzamento.
- **Conferido em produção:** tabela relida depois de gravar, com os oito códigos. O nome vale também para os acionamentos antigos, porque o painel busca pelo código. Nenhum arquivo do servidor ou do site mudou.
- **Pendências:** 8 de 139 linhas de aviso de chuva do grupo não têm acionamento no banco; provável toque curto entre duas leituras, não confirmado. O Log das Ações do portal tem a hora de cada comando e pode resolver isso (proposta, não feita). Falta uma categoria própria para o retorno à normalidade, que exige mudança no código.
- **Para desfazer:** no Admin, voltar 2, 3, 5 e 8 para "Acionamento código N (nome a confirmar)", categoria "Outro / a confirmar", e o 4 para "Retorno à normalidade". Valores antigos em `D:\Projetos\Claude\historico-telegram\sirenes-codigos\tipos_antes_30-12-2026.csv`.

## 30/12/2026 — Briefings e tendências antigos, do Telegram para o painel (código publicado em 30/12 às 22h12, PR 46; registros carregados em 31/12 às 6h03)

- **Pedido do usuário (30/12, 3h52 e 13h20):** aproveitar o histórico do grupo do Telegram para completar os briefings no painel, e também as tendências.
- **O quê:** comando que lê a exportação do Telegram Desktop, separa os dois produtos e grava o texto como saiu, somente leitura. Histórico com escolha do ano e busca desde o começo.
- **Onde:** `core/importacao_telegram.py`, comando `importar_telegram` e `api/test_importar_telegram.py` (novos); `core/models.py`, migração `0066_texto_original_telegram`; `core/briefing.py`, `api/briefing_views.py`, `api/historico_producao.py`, `api/admin_views.py`; no site, `TextoImportado.tsx` (novo), `Briefing.tsx`, `Tendencia.tsx`, `Historico.tsx`. Regras em `docs/briefing-e-tendencia.md`.
- **Simulação com o arquivo real (30/12):** 1.281 briefings (557 de 2025 e 724 de 2026) e 248 tendências (80 de 2022, 39 de 2023, 42 de 2024, 75 de 2025 e 12 de 2026). O arquivo limpo não tem telefone nem remetente.
- **Grupo 10, exportado pelo usuário às 16h16:** traz mais 120 tendências, 118 em texto, a 80/2026 (número conferido pela arte) e a 85/2025 (transcrita da arte). A regra que completa quase descartou 10 registros do grupo principal; a simulação mostrou a diferença, e nada chegou a ser gravado errado.
- **O que falta (corrigido depois da avaliação):** tendências 1 a 6/2022 e 22/2024; briefings 1, 17, 23, 131, 245, 247 e 533/2025 e 115, 266 e 697/2026.
- **Verificado:** testes do servidor, tipos e build do site; no navegador, computador e celular.
- **Decisões nossas:** guardar o texto inteiro, sem refazer os campos nem os mapas; não mexer no checklist nem no livro.
- **Avaliação dos repetidos (30/12, à noite):** 8 números aparecem em dois registros, todos com textos diferentes; ficam os dois. Em 11 correções da equipe, ficou a última versão. As artes do grupo 10 cobrem 111 tendências, todas com texto; o nº 85/2025 foi transcrito da arte. As fotos do grupo 00 não vieram na exportação.
- **Pendências na época:** sim do usuário para carregar; feito, como está no fim deste arquivo.

## 30/12/2026 — Memória dos alertas por SMS e Cell Broadcast, dos grupos do Telegram

- **Pedido do usuário (30/12, 17h33):** separar os alertas enviados pela Idap, principalmente SMS e Cell Broadcast, em arquivos `.md` no repositório, para um relatório, para consulta e para uso futuro no painel. Depois, investigar as mensagens para ver o que falta no painel.
- **O quê:** pasta `docs/historico-telegram/`, com 908 envios (466 SMS, 141 deles também na TV, e 442 Cell Broadcast), por mês e em CSV. À parte, 17 simulados, 10 recomendações e 14 confirmações sem texto.
- **Como:** leitura das exportações dos grupos 00 e 10 no computador do usuário; as exportações não saíram dele. Regra do que conta como envio e limites no `README.md` da pasta.
- **Conferência:** SMS e Cell Broadcast comparados por horário com a exportação oficial da Idap (até 01/12/2026), só para medir. O grupo não tem todos os envios; para contar, usar a oficial. Ela não entrou no repositório.
- **Privacidade:** varredura por nomes de remetentes, telefones, e-mails, links e números de identificação, no computador do usuário, e outra, sem a lista de nomes, depois do envio; sem dados pessoais da equipe. Ficaram nomes de ruas, escolas e pontos de apoio, que fazem parte do texto público.
- **Pendências:** 44 SMS de 2021 a 2024 sem confirmação de envio e 123 Cell Broadcast sem o órgão; dezembro de 2026 sem conferência.
- **Segunda parte, no mesmo dia:** inventário do que a equipe produz pelos dois grupos (`produtos-da-equipe.md`), comparado com o código do painel, e a lista do que falta ou precisa de acerto (`o-que-falta-no-painel.md`, resumida em `docs/lista-de-tarefas.md`, item 4). Só documentação; nada mudou no painel.

## 30/12/2026 — Panorama em branco, com a sugestão à parte (PR 46, publicado em 30/12 às 22h12)

- **Pedido do usuário (30/12, 20h45):** o panorama já abria preenchido, e a Meteorologia tinha de apagar valores, principalmente de estações fora do padrão. Fazer como no informativo: sugestão em um quadro azul, separada, com um botão para preencher.
- **O quê:** o panorama abre em branco. O quadro mostra a chuva de agora por região, o valor sugerido para cada campo e a estação de onde veio. "Preencher o panorama" completa só os campos vazios; "Usar" leva um de cada vez; dá para desfazer.
- **Decisão nossa:** o briefing também deixa de usar a sugestão quando ninguém validou o panorama. Ele avisa que falta validar e não gera as folhas dos cenários em branco.
- **Corrigido junto:** a lista de regiões do campo "Chuvas" era cortada em 100 letras e podia sair incompleta; agora cabe inteira.
- **Onde:** `core/panorama.py`, `core/briefing.py`; no site, `SugestaoPanorama.tsx` e `ChipsChuva.tsx` (novos), `Panorama.tsx`, `Briefing.tsx`, `BriefingArte.tsx`, `ApoioChuva.tsx` e `lib/briefing.ts`. Sem migração. Vai no PR 46, junto com os briefings e as tendências antigos.
- **Pendências:** a equipe usar as telas que gravam; elas não foram testadas em produção.

## 30/12/2026 — Número do briefing e da tendência gerado pelo painel (PR 46, publicado em 30/12 às 22h12)

- **Pedido do usuário (30/12, 20h53):** o número do briefing não precisa ser digitado; com o histórico no painel, o sistema gera o correto.
- **O quê:** a tela já abre com o número seguinte ao último registrado, diz de onde ele veio e tem "Corrigir". Se falta alguma saída no painel, ela entra na conta e a tela mostra qual é. O item marcado no checklist também recebe o número.
- **Decisão nossa, a confirmar:** a tendência segue a mesma regra.
- **Corrigido junto:** sem nenhuma leitura de chuva no período, a sugestão do panorama dizia "não houve registro significativo de chuva". O erro apareceu no painel de teste, que está sem leituras recentes. Agora esses campos ficam de fora, e o quadro avisa que falta a chuva.
- **Onde:** `core/briefing.py` (`proximo_numero`, `numerar_item`), `core/panorama.py`, `api/meteorologia_views.py`; no site, `BarraProduto.tsx`, `Briefing.tsx`, `useProduto.ts`, `SugestaoPanorama.tsx` e `lib/briefing.ts`. Sem migração. Vai no PR 46: o número certo depende dos briefings antigos, que entram na mesma publicação.
- **Verificado:** 479 testes do servidor, tipos e build do site; no navegador, computador e celular: gerar, corrigir, apagar, enviar, checklist e tendência.
- **Pendências:** a equipe usar as telas que gravam; elas não foram testadas em produção.
- **Histórico real:** a regra acertou 719 de 724 briefings e 104 de 104 tendências de 2026. Das 5 diferenças, uma é número repetido pela equipe, duas são briefings extras no mesmo turno e duas vêm de um registro de teste.
- **Aprovação:** por escrito, em 30/12, às 21h47 ("em questão ao panorama já pode publicar"; sobre o número, "a gente poderia colocar").
- **Publicação do PR 46 (30/12):** código do commit afefb76. Servidor e site conferidos antes, iguais à `main` ce2039c, fora dois testes. 21h58, migração `0066_texto_original_telegram` e 12 arquivos do servidor. A hospedagem recusou a conexão às 21h59; o site (213 arquivos, páginas por último) foi às 22h12. `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** arquivos iguais aos enviados; páginas públicas em 200; Produção em 403 sem login; registro de erros sem novidade. Com login, só leitura: panorama com a sugestão à parte, briefings 725 a 729 em sequência, próximo nº 730.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, site em `backup-pr46-site` (páginas por último) e servidor em `backup-pr46` (`api/urls.py` primeiro). Manter o `core/models.py` novo: sem ele, criar briefing ou tendência pode falhar, porque as colunas da 0066 continuam no banco.

## 30/12/2026 — Resumo das condições observadas, das 06h30 (PR 48)

- **Pedido do usuário (30/12, 21h02):** o painel sugere, em um quadro azul separado, o que aconteceu na noite, na madrugada e na manhã cedo; o técnico passa para o formulário e envia só o texto ao grupo 00, sem revisão. O envio marca o checklist e lança no livro.
- **O quê:** aba "Condições observadas", com formulário em branco, sugestão por período, envio só de texto e Histórico. Frases tiradas de 2.011 mensagens antigas, lidas no computador do usuário; as exportações não saíram dele.
- **Onde:** `core/resumo_observado.py`, `api/resumo_observado_views.py`, `core/difusao.py`, migração 0067; no site, `Resumo0630.tsx`, `SugestaoResumo.tsx` e `lib/resumoObservado.ts`. Feito sobre o PR 46.
- **Verificado:** 498 testes do servidor, tipos e build do site; no navegador, com dados fictícios e Telegram simulado: abrir, passar a sugestão, enviar e ver o resultado, no computador e no celular.
- **Ajustes do usuário (22h04):** aba passa a se chamar "Condições observadas"; o vento forte entra no texto sugerido; o Histórico recebe as mensagens antigas (`core/importacao_resumos.py`).
- **Aprovação:** por escrito, em 30/12, às 22h23: "pode publicar o PR 48 e carregar os resumos antigos".
- **Publicação do PR 48 (31/12):** código do commit a553c82. Servidor conferido antes, igual à `main` 3ff3b42, fora dois testes. 01h11, migração `0067_resumo_observado`; 01h12, outros 12 arquivos do servidor; 01h20, site (214 arquivos, páginas por último). `.env`, crontab e `.htaccess` não mudaram.
- **Antigos:** 2.019 resumos importados, de 25/03/2021 a 30/12/2026; nova simulação deu 0 novos. O arquivo foi apagado do servidor às 01h13 e fica só no computador do usuário.
- **Conferido em produção:** arquivos iguais aos enviados; páginas abrem; API do resumo recusa quem não tem login; histórico desde março de 2021; registro de erros sem novidade. Destinos do resumo: 00 CEMADEN-RJ Operações e PainelIntegradoCemadenRJ. Nada foi enviado ao Telegram.
- **Pendência:** primeiro envio real pela equipe.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr48` (`api/urls.py` primeiro) e site em `backup-pr48-site` (páginas por último). A tabela nova pode ficar no banco; os antigos têm `importado=True`.

## 31/12/2026 — Carga dos briefings e das tendências antigos em produção

- **Pedido do usuário (31/12, 3h17):** "pode carregar os antigos sem apagar nada do que havia".
- **O quê:** 1.278 briefings (03/2025 a 12/2026) e 369 tendências (02/2022 a 12/2026). Os briefings nº 725, 727 e 728 já estavam no painel e ficaram como a equipe fez.
- **Como:** arquivo limpo enviado a `core/data/telegram_produtos.json`, simulação e carga por `/api/admin/importar-telegram/` com a sessão do usuário, e arquivo apagado às 6h03. Envio e carga entre 6h01 e 6h03.
- **Conferido em produção:** 49 textos iguais aos originais; os 5 briefings feitos no painel e 7 dias de checklist sem mudança; segunda simulação sem nada novo; próximo briefing nº 731, próxima tendência nº 105.
- **Cópia do banco:** não foi feita antes da carga. Ela só criou registros.
- **Para desfazer:** apagar os registros de `Briefing` e `Tendencia` com `criado_por = "Grupo do Telegram"`.
- **Pendências:** os números que não foram achados no Telegram; artes das tendências (sem resposta).

## 30/12/2026 — Avisos e alertas de outros órgãos na aba Alertas (PR 49)

- **Pedido do usuário (30/12, 21h13):** levar "Avisos de mau tempo" da Meteorologia para Alertas, com o nome "Avisos e alertas de outros órgãos", e juntar INMET, Marinha e Cemaden Nacional (cartões e mapa), mais a previsão de riscos geo-hidrológicos. Sem perder a ressaca automática. Só no ambiente de teste.
- **O quê:** sub-aba nova em Alertas; a antiga saiu da Meteorologia. Alertas do Cemaden Nacional por município (RJ ou Brasil) e boletim de previsão com texto e mapas.
- **Ajuste (30/12, 22h12):** o usuário aprovou a tela no teste ("ficou excelente") e pediu a previsão de riscos geo-hidrológicos em aba própria, com foco no RJ. Aba "Previsão de riscos geo-hidrológicos", com um mapa do estado por risco, montado das regiões que o texto do Cemaden cita, e o boletim completo embaixo.
- **Ressaca:** a coleta da Marinha, o briefing, o Resumo 24h e o PR 39 usam o banco, não a tela; nada disso mudou.
- **Onde:** ver `docs/avisos-outros-orgaos.md`. Sem migração. Variável nova no `.env`: `CEMADEN_NACIONAL_ALERTAS_LIGADO` (desligada por padrão).
- **Verificado:** testes do servidor, build do site e telas no navegador em 1366 e 412 px, com a leitura real do Cemaden Nacional (22 alertas, nenhum no RJ) e com exemplos fictícios para o RJ, o INMET e a Marinha.
- **Aprovação:** por escrito, em 31/12, às 8h35: "Pode publicar o pr49", com os alertas do Cemaden Nacional ligados, "visto que como somos o Cemaden-RJ e temos acordo de cooperação técnica ativo com eles".
- **Publicação (31/12):** código do commit aeedc84. Servidor conferido antes, igual à `main` 7abf1cb nos arquivos alterados. 8h41, 5 arquivos do servidor, `api/urls.py` por último, e a linha `CEMADEN_NACIONAL_ALERTAS_LIGADO=1` no `.env`; 8h42 a 8h43, site (216 arquivos, 62 enviados, páginas por último). Sem migração; crontab e `.htaccess` não foram alterados.
- **Conferido em produção:** arquivos iguais aos gerados; páginas públicas em 200; rotas novas em 403 sem login. Com login: 20 alertas no Brasil, nenhum no RJ; boletim de 31/12 com as duas partes; aviso da Marinha 873/2026 chegando como antes. Registro de erros sem novidade.
- **Pendências:** ver a tela com um alerta real no RJ.
- **Correção (31/12, no ar às 11h04):** o aviso de calor 28999 do INMET saía em dois cartões, porque o INMET manda o aviso de vários dias nas listas "hoje" e "futuro". `fetchAvisosInmetRJ` passa a manter um por número, o de hoje. O defeito já existia na tela antiga. PR 56, só site; aprovado por escrito em 31/12, às 10h19: "Pode publicar o pr 56". Código do commit 0f4489d, 48 arquivos enviados, páginas por último. Conferido com login: a onda de calor em um cartão só. Para desfazer: `C:\Users\antho\tmp-build\backup-pr56-site`.
- **Para desfazer:** só os alertas, tirar a linha do `.env`. Tudo: em `C:\Users\antho\tmp-build`, `backup-pr49` (`api/urls.py` e `config/settings.py` primeiro) e depois `backup-pr49-site` (páginas por último).

## 30/12/2026 — Boletim extraordinário produzido no painel (PR 47, publicado em 31/12)

- **Pedido do usuário (30/12, 20h53):** produzir o boletim no painel e deixar no ambiente de teste, com número, data e hora automáticos, cenários do panorama, os quatro riscos, acumulados conferidos pela meteorologia e histórico.
- **O quê:** aba nova em Produção → Meteorologia, do rascunho ao envio, com o texto no modelo do nº 43/2026. Regras e origem de cada parte em `docs/boletim-extraordinario.md`.
- **Decisões nossas, a confirmar:** um município por linha, com a estação de maior valor; um rascunho por vez; revisão no grupo 06 antes de divulgar.
- **Decisão do usuário (30/12, 21h44), depois de ver no teste:** por enquanto, só texto, sem arte.
- **Preparado para depois:** sirenes e alertas usam o que o painel já guarda e têm um ponto único de troca cada um.
- **Onde:** `core/boletim.py`, `api/boletim_views.py`, `core/difusao.py`, `core/telegram.py`, `core/livro.py`, `api/historico_producao.py`, comando `importar_boletins`, migração `0068_boletim_extraordinario`; no site, `Boletim.tsx` e `lib/boletim.ts`. Depende do PR 46.
- **Verificado:** testes do servidor, tipos e build do site; no navegador, computador e celular, com dados fictícios: abrir, tirar dado, validar, trocar para 1 hora, corrigir texto, marcar como enviado e consultar o histórico.
- **Não verificado:** envio real ao Telegram.
- **Aprovação:** por escrito, em 31/12, às 8h46: "Pode publicar o pr 47", depois de ver no painel de teste.
- **Publicação (31/12):** código do commit b88c89b. Servidor conferido antes, igual à `main` dceecb8 nos arquivos alterados. 8h55, migração `0068_boletim_extraordinario`; 8h56, outros 13 arquivos do servidor, `api/urls.py` por último; 8h57, site (217 arquivos, 57 enviados, páginas por último). `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** arquivos iguais aos gerados; páginas públicas em 200; `/api/boletins/` em 403 sem login; sirenes atualizando; registro de erros sem novidade. Com login, só leitura: a aba abre com o próximo nº 44/2026, e as outras telas da Meteorologia, o Livro e o Telegram continuam abrindo.
- **Não conferido:** boletim de verdade em produção, envio ao Telegram e tela no celular em produção.
- **Antigos e grupos (31/12, 10h18 e 10h19):** o usuário escolheu, em cartão, carregar os antigos e marcar os grupos. 41 boletins de 2026 no Histórico, com os textos iguais aos originais; nova simulação deu 0 novos; arquivo apagado do servidor. Em Destinos, só a linha do boletim mudou: revisão no 06; divulgação no 00 e na Sala de Situação. Nada foi enviado. Próximo número: 44.
- **Desfazer a carga:** apagar os boletins com `criado_por = "Grupo do Telegram"` e desmarcar os três grupos.
- **Pendências:** primeiro boletim e primeiro envio reais pela equipe; gravar os nº 35, 36 e 37 nos antigos de 16/10, 08/11 e 23/11 (confirmados pelo usuário em 31/12, 10h25), pelo admin do painel.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr47` (`api/urls.py` primeiro) e site em `backup-pr47-site` (páginas por último). A tabela nova pode ficar no banco. Não houve cópia do banco: a migração só criou uma tabela.

## 31/12/2026 — Mensagens de sirene, com a hora do portal, e consulta por período (PR 50, publicado em 02/01/2027)

- **Pedido do usuário (30/12, 22h24):** hora exata pelo registro do portal, texto pronto para conferir e enviar, e histórico por período, no ambiente de teste.
- **O quê:** aba Geologia → Mensagens de sirene; leitura do Log das Ações junto com a das sirenes, sem operador nem IP; textos nos modelos do grupo de operações; envio só de texto ao Telegram; consulta de até um ano, com planilha. Regras em `docs/mensagens-de-sirene.md`.
- **Muda também:** o boletim extraordinário passa a contar as sirenes pela mesma base.
- **Título "SIRENES - RETORNO À NORMALIDADE":** aprovado pelo usuário em 31/12, 8h38.
- **Decisões nossas, a confirmar:** texto sem asteriscos; "desligada" é a sirene que parou depois de mobilizada.
- **Onde:** `core/sirenes.py`, `api/sirenes_views.py`, `ingestion/connectors/cemaden_rj_sirenes_log.py`, migração `0070_acao_sirene`; no site, `MensagensSirene.tsx` e `lib/acionamentosSirene.ts`. Depende do PR 47.
- **Verificado:** testes do servidor, tipos e build do site; telas no computador e no celular, com dados fictícios. O formato do log foi conferido em quatro dias reais.
- **Conferido com dados reais, no computador do usuário:** 264 comandos de 15/12 e 205 de 24 a 31/12 lidos do portal, sem repetição; em 27/12, Barra Mansa, 10 sirenes às 15h42 no log e 15h45 na mensagem do grupo. A conferência achou três mobilizações falsas (sirene que saiu do ar e voltou ainda mobilizada), corrigidas e com teste.
- **Não verificado:** envio real ao Telegram.
- **Painel de teste:** instalado em 31/12, 1h40, com 225 sirenes e os toques até 30/12; tela conferida.
- **Aprovação:** por escrito, em 02/01/2027, às 0h47: "pode publicar o pr50".
- **Publicação (02/01/2027):** código do commit cd4e991. Servidor conferido antes, igual à `main` 03eec78. 0h56, migração `0070_acao_sirene` e `core/models.py`; 0h57, outros 9 arquivos, `api/urls.py` por último; 0h59, site (217 arquivos, 80 enviados, páginas por último). `.env`, `.htaccess` e crontab não mudaram. O código 2 passou da categoria "outro" para "retorno".
- **Conferido em produção:** leitura das sirenes sem erro, com 63 comandos novos do log (1,8 s antes, 2,3 s depois, uma medida de cada); em 01/01, 31 avisos de chuva no portal (Teresópolis 23, Magé 8) e 31 no painel, que antes do log tinha 29; rota em 403 sem login; a aba nova, Sirenes, Boletim e Telegram abrem; registro de erros sem novidade, nem operador nem IP.
- **Não conferido em produção:** envio real ao Telegram, celular, botão de copiar e planilha.
- **Pendências:** decidir se "Acionar Áudio Personalizado" entra no painel (ver 02/01/2027, carga desde 2025). O teste `test_proximo_aviso_depois_da_importacao` falha desde a virada do ano, também na `main` anterior.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr50` (`api/urls.py` primeiro) e site em `backup-pr50-site` (páginas por último; `_next/static/media` está em `backup-pr56-site`). Manter a migração e o `core/models.py`, e voltar o código 2 para "Outro / a confirmar" no Admin. Só a leitura do log: voltar `ingestion/connectors/cemaden_rj_sirenes.py`.

## 31/12/2026 — Marinha na faixa "Fontes" (saúde das fontes) (PR 58)

- **Motivo:** ao conferir a publicação do PR 56, vimos que a tela de saúde das fontes não incluía a Marinha. Se a coleta parasse, a ressaca automática pararia sem aviso.
- **O quê:** a coleta passa a registrar a hora e o erro em `Source` (`marinha_avisos`), e a faixa acende após 90 min sem coleta boa. Aviso que o leitor não entende também conta como falha.
- **Onde:** `ingestion/connectors/marinha_avisos.py`, `api/saude_views.py`, `api/test_saude_marinha.py`. Só servidor, sem migração. A leitura e a gravação dos avisos não mudaram.
- **Ao publicar:** a Marinha entra na faixa na primeira coleta depois do envio (até 30 min).
- **Aprovação:** por escrito, em 02/01/2027, às 0h50: "pode publicar o pr58". Na mesma mensagem, aprovou restringir o acesso a duas cópias antigas do `.env` no servidor.
- **Publicação (02/01/2027, 1h06):** três arquivos do servidor, código do commit 2c3bade, `api/saude_views.py` por último. Antes, servidor igual à `main` ba90356. As duas cópias antigas do `.env` passaram de 644 para 600.
- **Conferido em produção:** a coleta de 1h30 entrou na faixa (limite 90 min, sem atraso, sem erro). API normal e registro de erros sem novidade. A faixa acendendo por falha da Marinha só foi vista nos testes.
- **Página da Marinha em 02/01, 1h34:** atualizada em 01/01/2027, 8h51, sem aviso em vigor. Ela ainda lista o 859/2026, vencido em 17/12 (área Sul Oceânica, fora do RJ); a primeira leitura tomou isso por página antiga, e não era.
- **Limite:** a faixa não percebe se a Marinha deixar de atualizar a página, só se a leitura falhar. A data "Atualizado em" da página serviria para isso.
- **Para desfazer:** `C:\Users\antho\tmp-build\backup-pr58`.

## 31/12/2026 — Raios no Mapa, com quatro fontes à escolha (PR 52, publicado em 02/01/2027, à 1h44)

- **Pedido do usuário (30/12, 22h02 e 22h09):** sair do Xweather, procurar outras fontes de raios e oferecer várias opções, como no radar e no satélite. Às 22h17 escolheu "Criar já com todas", para avaliar antes de publicar.
- **O quê:** opção **Raios** em Mapa → Camadas, com RINDAT, INPE (GOES-19), NOAA e REDEMET, hora, animação e legenda na barra do rodapé, e imagem pronta para enviar (INPE e NOAA).
- **Onde:** `lib/raios.ts`, `mapa/CamadaRaios.tsx`, `MapView.tsx`, `lib/camadaImagem.ts`, `informativo/useRadar.tsx`, `informativo/GerarImagemCamada.tsx`, `lib/api.ts`; no servidor, `api/redemet_raios_views.py`, `api/test_redemet_raios.py` e `api/urls.py`. Sem migração.
- **Verificado:** testes do servidor (6 novos) e build do site; no navegador, em 1280 e 412 px, com dados reais de INPE (tempestade de 27/12, 18h10), RINDAT e NOAA, e dados fictícios da REDEMET. A posição da imagem do INPE bateu com o arquivo original do satélite.
- **Não verificado antes da publicação:** resposta real da REDEMET; RINDAT e NOAA com raios sobre o estado.
- **Imagens:** `docs/modelo-raios-31-12/`. Detalhes: `raios.md`.
- **Painel de teste (31/12, 1h59):** instalado por merge, com cópia do banco antes e as mesmas contagens em todas as tabelas depois. Às 6h04, RINDAT e INPE mostravam raios reais em MS e PR, nas mesmas áreas; a NOAA carregou 12 quadros, sem raios na área que ela cobre (RJ e arredores). A REDEMET não funciona ali: falta a chave, e a API do teste ainda não foi religada com a rota nova.
- **Aprovação:** por escrito, em 02/01/2027, à 0h51: "pode publicar o pr 52".
- **Publicação (02/01/2027, 1h44):** código do commit c5c80d3, sobre a `main` 6247907. Servidor: `api/redemet_raios_views.py` e, por último, `api/urls.py`. Site: 52 arquivos, páginas por último. Sem migração; `.env`, crontab e `.htaccess` não mudaram.
- **Conferido em produção:** arquivos iguais aos enviados, páginas públicas em 200, rota nova em 403 sem login, registro de erros sem novidade. Com login, só leitura: RINDAT, INPE e NOAA mostraram a mesma tempestade no sul do estado e na divisa com Minas, na mesma região do radar e do satélite. Tempo de resposta (mediana de 5 medidas, antes e depois): inicial 0,18 e 0,16 s; chuva 0,80 e 0,81 s; monitoramento 0,68 e 0,84 s; previsão 0,69 e 0,70 s.
- **REDEMET não funciona:** a rota responde 502 e a tela diz "Sem imagem disponível agora". Causa não confirmada; a provável é o formato da resposta ser diferente do documentado.
- **Pendências:** descobrir a causa na REDEMET; pedido de autorização à RINDAT; consulta ao CPTEC sobre a licença.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr52` (`api/urls.py`) e site em `backup-pr52-site` (páginas por último).

## 02/01/2027 — Correção da REDEMET no mapa de raios (PR 61, publicado às 2h33)

- **Por quê:** depois da publicação do PR 52, a fonte REDEMET respondia 502.
- **Causa:** na documentação do DECEA o horário vem só como "14:58", sem data, e a nossa leitura recusava esse formato. Falha nossa na primeira versão. Confirmada: com a correção, a rota passou a responder.
- **O quê:** a rota completa a data e, se o formato ainda for outro, diz o que veio de diferente.
- **Onde:** `api/redemet_raios_views.py` e `api/test_redemet_raios.py`. Só servidor; sem migração e sem mudança no site.
- **Verificado:** testes do servidor, com o horário da documentação, a virada do dia e os dois fusos.
- **Aprovação:** por escrito, em 02/01/2027, às 2h31: "pode publicar o pr 61".
- **Publicação (02/01/2027, 2h33):** um arquivo do servidor, `api/redemet_raios_views.py`, código do commit 8c1e47d. Sem reinício, sem mudança no site, no banco ou no `.env`.
- **Conferido em produção, com login, só leitura:** status 200 em 1,3 s; 12 quadros, o mais novo de 9 minutos antes; 93 núcleos às 2h24, na mesma região do radar, do INPE e da RINDAT. Horário certo: em três quadros, de 92% a 97% dos núcleos ficaram a até cerca de 25 km de raios do INPE na mesma hora, e no máximo 1 núcleo na comparação com 3 h antes. Sem login, 403. Registro de erros sem novidade.
- **Para saber:** o número de núcleos na tela conta uma área bem maior que o estado (do litoral do Paraná ao Triângulo Mineiro); dos 93, só 25 estavam no estado ou bem perto.
- **Para desfazer:** repor `C:\Users\antho\tmp-build\backup-pr61\api\redemet_raios_views.py`.

## 02/01/2027 — Carga do histórico do Log das Ações das sirenes em produção (1h23 às 1h31)

- **Aprovação:** por escrito, à 1h23: "pode carregar o histórico das sirenes".
- **O quê:** 9.381 comandos, de 23/09 a 31/12/2026, pela rota `/api/admin/importar-log-sirenes/`, em blocos de 3 a 16 dias, um por vez. Setembro 514, outubro 2.181, novembro 3.692, dezembro 2.994. Cada bloco levou de 2 a 7 s, sem erro.
- **Conferido:** o portal tem 9.390 linhas no período. As 9 de diferença são 8 repetidas no mesmo segundo e 1 da estação "UPA Centro" (Petrópolis), sem cadastro no painel. Nenhuma ação desconhecida e nenhum toque contado em dobro nos dias conferidos. Leitura das sirenes e registro de erros normais.
- **Limites:** basta um comando visto só pelo painel para a ocorrência inteira sair com hora aproximada. No período de 23/09 a 31/12/2026, os testes de Angra vieram só do painel.
- **Pendências na hora:** o portal tem registros desde pelo menos janeiro de 2015; o usuário escolheu carregar desde 2025 (entrada seguinte).
- **Para desfazer:** apagar de `core_acaosirene` as linhas com instante anterior a 01/01/2027 (horário de Brasília). Os `AlertEvent` não mudaram.

## 02/01/2027 — Histórico das sirenes desde 01/01/2025 em produção (2h31 às 3h40)

- **Aprovação:** por escrito, às 2h30: "carregue as sirenes desde 01/01/2025".
- **O quê:** 46.241 comandos, de 01/01/2025 a 22/09/2026, em 63 blocos de até 10 dias, com pausas. Com a carga anterior, são 55.622 comandos desde 2025. 2025: 25.297; 2026 até 22/09: 20.944.
- **Conferido:** nenhum bloco com erro. O portal tem 46.626 linhas no período; as 385 de diferença são 293 de ação não reconhecida, 56 de sirene sem cadastro (Petrópolis: Ponte Fones 21, Duas Pontes 19, UPA Centro 16) e 36 repetidas no mesmo segundo. Consulta de um ano em cerca de 1 s. Leitura das sirenes em dia e registro de erros sem linha nova.
- **Ações não reconhecidas:** "Requisitar Dados dos Sensores" (148, Angra), "Acionar Áudio Personalizado" (144, Petrópolis e Angra; 89 em janeiro de 2025) e "Movimentar Cancela" (1).
- **Correção:** Angra dos Reis aparece, sim, no log (testes até maio de 2026 e 14 mobilizações em fevereiro de 2026). O comentário no topo de `cemaden_rj_sirenes_log.py` ainda diz o contrário; acertar na próxima mudança de código.
- **Pendências:** decidir sobre o áudio personalizado (exige código e nova carga dos dias afetados); cadastrar ou não as três estações de Petrópolis.
- **Para desfazer:** apagar de `core_acaosirene` as linhas anteriores a 23/09/2026 (só esta carga) ou a 01/01/2027 (as duas).

## 02/01/2027 — Chuva antiga que voltava todo dia no CEMADEN Nacional (PR 62, publicado às 6h39)

- **Pedido do usuário (02/01, 6h20):** comparar com radar e satélite a chuva das últimas 24 h em Rio Bonito, Maricá e Niterói.
- **Achado:** a chuva era falsa. Desde a segunda quinzena de dezembro, o painel repetia no mesmo horário a chuva de 16 a 20/12 (Rio Bonito: 18,869 mm às 16h20, todo dia). A fonte informava 24 h sem chuva, e o radar do INEA não mostrava chuva nas estações. Às 6h30, 68 estações tinham chuva em 24 h no painel e nenhuma na fonte; 50 com 1 mm ou mais, em 33 municípios.
- **Causa, reproduzida em teste:** o cálculo ao vivo de 18/12 (variação do oficial de 24 h mais o que saiu da janela) contava como chuva nova a chuva que a fonte já tinha tirado da janela em outra leitura. O valor voltava a cada 24 h.
- **Por que a madrugada não corrigia:** o fechamento trata 60 estações por rodada, e as paradas (169 das 392 sem leitura em 24 h) gastavam esse limite, porque a lista de já tentadas ficava na memória de um processo que termina a cada rodada. Reproduzido em teste; não conferido no servidor.
- **Correção:** `core/reconciliacao_chuva.py`. A parte do que saiu da janela só entra enquanto a nossa soma de 24 h couber no oficial; a subida do oficial nunca é cortada. O fechamento só olha quem transmitiu perto da meia-noite e guarda a lista em arquivo. Vale também para o INEA, que usa o mesmo cálculo.
- **Limpeza (passo separado):** `core/limpeza_chuva_repetida.py`, ação `chuva_repetida` em `POST /api/admin/auditoria-chuva/`. Simula por padrão; guarda o valor antigo em cada leitura e tem `desfazer`. Detalhes em `auditoria-chuva-gravada-18-12-2026.md`, seção 7.
- **Verificado:** 8 testes novos; suíte do servidor sem falha nova (`test_proximo_aviso_depois_da_importacao` já falhava na `main` desde a virada do ano). Em simulação de 150 séries sorteadas, com 15.623 mm reais, a regra antiga gravou 68.022 mm e a nova 17.236 mm, antes do fechamento diário, sem dia com chuva a menos.
- **Aprovação:** por escrito, em 02/01/2027, às 6h34: "pode publicar o pr 62". Cobre o código, não a limpeza dos valores gravados.
- **Publicação (02/01/2027, 6h39):** três arquivos do servidor, código do commit 484d149, `api/admin_views.py` por último. Antes, servidor igual à `main` 7fd44b7. Sem migração, site, crontab ou `.env`. Sintaxe conferida pela gramática do Python 3.9, sem executar nessa versão.
- **Conferido em produção:** site, chuva e monitoramento públicos em 200; a coleta do CEMADEN Nacional das 6h43 terminou sem erro; registro de erros sem novidade.
- **Ainda não visto em produção:** a regra nova com chuva caindo e o fechamento da madrugada (0h às 3h).
- **Simulação da limpeza desde 18/12 (6h40, nada gravado):** CEMADEN Nacional, 186 de 392 estações, 12.116 leituras, 10.292,0 mm a menos no saldo (10.415,5 a menos e 123,5 a mais); INEA, 66 de 104 estações, 1.540 leituras, 49,0 mm a menos (56,2 e 7,2). Rio Bonito 307,5 mm a menos, Espraiado 319,3 e Ititioca 365,2, cada dia de 18/12 a 01/01 igual ao oficial. Palhada (Nova Iguaçu) mantém a chuva real de 01/01 (75,5 mm).
- **Aumentos:** em 19 estações algum dia sobe mais de 1 mm, para chegar ao oficial; em duas (965, 20/12, e 1703, 23/12) não há oficial para conferir.
- **Dias sem total oficial:** 94 dias em 27 estações do CEMADEN Nacional (133,3 mm a menos) e 20 dias em 5 do INEA (19,3 mm a menos) dependem só do recálculo.
- **Falta:** autorização do usuário para aplicar a limpeza. Até lá, os valores falsos já gravados continuam nos totais.
- **Para desfazer a publicação:** repor `C:\Users\antho\tmp-build\backup-pr62`, `api/admin_views.py` primeiro e `core/reconciliacao_chuva.py` depois.

## 02/01/2027 — Cancelas e áudio personalizado na consulta das sirenes (PR 64, publicado em 02/01/2027, às 7h37)

- **Por quê:** o usuário perguntou pelas três sirenes de Petrópolis sem cadastro; são cancelas, que o leitor descartava. O áudio personalizado também era ignorado.
- **O quê:** os dois passam a ser guardados e mostrados na consulta, identificados. Cancelas ficam fora da contagem de sirenes, das mensagens prontas e do boletim.
- **Onde:** `core/sirenes.py`, `ingestion/connectors/cemaden_rj_sirenes_log.py`, migração `0072_sirenes_cancela_audio`, `MensagensSirene.tsx`.
- **Aprovação:** por escrito, em 02/01/2027, às 7h26: "pode publicar o PR 64 e reler o histórico das sirenes desde 01/01/2025".
- **Publicação:** código do commit 57b5ba4. Servidor conferido antes contra a `main` 1159d3b. 7h35, migração `0072` e `core/models.py`; 7h36, outros 4 arquivos; 7h37, site (217 arquivos, 45 enviados, páginas por último).
- **Conferido em produção:** arquivos iguais ao commit; leitura das sirenes sem erro; 15/12 com os mesmos totais; registro de erros sem linha nova.
- **Para desfazer:** `backup-pr64` e `backup-pr64-site` em `C:\Users\antho\tmp-build`. O código antigo não lê comando sem estação: apagar antes as linhas de cancela e de áudio, ou manter o `core/sirenes.py` novo.

## 31/12/2026 — Texto original dos informativos antigos, do grupo do Telegram (PR 53, código publicado em 02/01/2027)

- **Pedido do usuário (30/12, 20h45):** completar o texto dos informativos antigos. Às 22h34 escolheu começar por ele.
- **O quê:** separa os informativos da exportação do Telegram, sem as conversas, e completa os importados da planilha; corrige datas digitadas erradas e inclui os que faltam na planilha. Casos duvidosos não entram: ficam em uma lista.
- **Onde:** `scripts/separar_textos_informativos.py`, `core/importacao_textos_informativos.py`, comando `importar_textos_informativos`, rota `/api/admin/importar-textos-informativos/`, `InformativoPanel.tsx` e `lib/informativo.ts`. Sem migração. Regras em `informativo-meteorologico.md`.
- **Aprovação:** só para o painel de teste. A escolha foi do assistente, com o usuário ausente, por ser reversível. Produção depende de autorização escrita.
- **Painel de teste (31/12, 1h40 às 2h):** planilha (1.818) e textos carregados: 1.260 com o texto original, sendo 1.111 só com o texto, 16 com número trocado, 31 com data corrigida, 7 que estavam sem data e 95 que não estavam na planilha. Nenhum erro. 59 postagens ficaram na lista de dúvidas; 635 informativos são anteriores ao primeiro do grupo (25/03/2021).
- **Comparação com a produção (31/12, só leitura, pedida às 3h54):** 1.937 informativos lidos. Dos importados, só o 193/2026 tem texto gravado, igual ao do Telegram: nenhum texto seria trocado. 31 datas seriam corrigidas. As regiões ou a chuva prevista diferem do texto em 343, e 43 precisam de leitura. Decisão do usuário (31/12, 10h22): nos 343 vale o Telegram; o valor da planilha fica no histórico. Depois da conferência ficaram 329, gravados no painel de teste às 11h06. Em 02/01/2027, 7h34, confirmou o mesmo para os 11 com SMS em região que o texto não cita.
- **Aprovação para produção:** por escrito, em 02/01/2027, às 7h34: "pode publicar o PR 53 e carregar os textos".
- **Publicação do código (02/01/2027):** commit 1022339. Antes, servidor e site conferidos iguais à `main` 385dd47. Servidor às 7h45 (cinco arquivos, `api/urls.py` por último, sem migração) e site às 7h47. Conferido: arquivos iguais aos do commit, páginas públicas abrindo, registro de erros sem novidade e filtro "Importados" na tela.
- **Carga dos textos em produção (02/01/2027, 8h28):** 1.259 informativos receberam o texto do Telegram: 1.164 já estavam no painel (31 com a data corrigida, 16 com número trocado e 7 que estavam sem data) e 95 foram incluídos. Em 329, regiões e chuva passaram a ser as do texto. O 193/2026 já tinha texto e ficou como estava. O painel passou de 1.939 para 2.034 informativos.
- **Conferido na carga:** nenhum importado havia mudado desde 31/12; simulação com os números esperados; repetir não muda nada; 660 registros lidos um a um, entre eles os 329, as datas corrigidas, os 95 incluídos e os 113 feitos no painel, iguais a antes; 3.146 regiões com SMS, como antes; arquivo apagado do servidor; registro de erros sem novidade.
- **Não conferido na carga:** dos 1.110 que receberam só o texto, uma amostra foi comparada com o original; nos demais, número, data, regiões e SMS pela lista. A tela nova não foi aberta no celular em produção.
- **Para desfazer o código:** em `C:\Users\antho\tmp-build`, `backup-pr53` (`api/urls.py` primeiro) e `backup-pr53-site`. São anteriores ao PR 66: não devolver `api/urls.py`, `api/admin_views.py` nem o site dali sem juntar o que entrou depois.
- **Pendências:** decidir os casos duvidosos e se as séries de Petrópolis, Costa Verde e Especial (2022) devem ser guardadas.
- **Para desfazer a carga:** no painel de teste, a cópia do banco. Em produção, a cópia dos informativos de antes da carga está no computador do usuário (`historico-telegram\informativos-antigos\producao\copia-antes-pr53`); a volta exige preparar uma rotina.

## 02/01/2027 — Escala do dia (PR 66, publicado em 02/01/2027, às 8h15)

- **Pedido do usuário (31/12/2026, 8h56, e 02/01/2027, 7h37 a 7h44):** ter no painel a escala que o operador faz todo dia. Preenche o Operador CEMADEN-RJ; sai em texto, no modelo atual, para o grupo 00; por enquanto diária, depois mensal com validação das substituições. Já abre com a equipe da mesma turma, com os nomes dos usuários cadastrados; quadro na aba Resumo; aviso a partir das 7h30.
- **O quê:** aba Produção → Escala do dia, texto pronto, envio ao Telegram, histórico com busca por nome, quadro "Quem está de serviço" na aba Resumo e faixa de aviso. Migração `0073_escala_dia`. Regras em `escala-do-dia.md`.
- **Verificado:** testes novos em `api/test_escala.py`; suíte do servidor sem falha nova (`test_proximo_aviso_depois_da_importacao` já falhava na `main` desde a virada do ano); telas no computador e no celular com nomes inventados. O Telegram foi sempre simulado.
- **Aprovação das telas:** por escrito, em 02/01/2027, às 8h02; posto e graduação suspensos por enquanto.
- **Autorização para publicar:** por escrito, em 02/01/2027, às 8h03: "sim... sao 4 dias voltando. pode publicar o pr 66".
- **Publicação:** código do commit 754f4b9. Servidor conferido antes contra a `main` 80d8713. 8h13, migração `0073` e os outros 8 arquivos, `api/urls.py` por último; 8h15, site (215 arquivos, 63 enviados, páginas por último).
- **Conferido em produção:** arquivos iguais ao commit; `/api/escala/` recusa sem login e abre com login; páginas públicas e chuva em 200; registro de erros sem linha nova; destino no Telegram só o grupo 00. `.env`, crontab e `.htaccess` não mudaram.
- **Não testado em produção:** salvar e enviar uma escala (o primeiro uso real será o teste).
- **Pendências:** primeiro envio real; 2ª etapa.
- **Para desfazer:** `backup-pr66` (`api/urls.py` primeiro) e `backup-pr66-site` em `C:\Users\antho\tmp-build`. A tabela nova pode ficar; não é usada por mais nada.

## 02/01/2027 — Releitura do histórico das sirenes para as cancelas e o áudio (até 8h24)

- **Aprovação:** por escrito, às 7h26: "reler o histórico das sirenes desde 01/01/2025".
- **O quê:** de 08/05/2026 em diante, todos os dias; antes, os 38 dias em que o portal tem comando de cancela ou de áudio, para não pesar no painel. Entraram 201 comandos: 79 de cancela (Ponte Fones 29, Duas Pontes 28, UPA Centro 22) e 122 de áudio em sirenes (Petrópolis 99, Angra 23).
- **Conferido:** mesmos números do portal; totais de sirenes por mês sem mudança; em 23/11/2026, Petrópolis com 21 sirenes em aviso de chuva e a UPA Centro à parte, como cancela; leitura das sirenes sem erro.
- **Lentidão:** entre 8h e 8h25 o painel ficou mais lento (chuva pública chegou a 23 s uma vez). A releitura pode ter contribuído, mas a causa não está confirmada.

## 02/01/2027 — Raios: contagem da REDEMET no estado, e produtos e histórico da RINDAT (PR 65, publicado em 02/01 às 8h35)

- **Pedidos do usuário (02/01):** às 7h31, contar na REDEMET só os núcleos próximos do estado e ter as últimas 7 leituras da RINDAT. Às 7h55, recusou os 4 quadros de 15 min e pediu uma segunda opção de produtos, como no radar, e o histórico copiado, transitório, na barra do play.
- **Autorização:** informou que há termo de cooperação que permite usar, gerar imagens e divulgar nos grupos, com o crédito da fonte.
- **O quê:** REDEMET conta o estado e até 20 km dele. RINDAT ganha dois produtos, 7 leituras na barra e imagem para enviar.
- **Onde:** `ingestion/rindat_historico.py` e teste (novos), `api/admin_views.py` (carona no cron de Niterói), `lib/raios.ts`, `mapa/CamadaRaios.tsx`, `MapView.tsx`, `lib/camadaImagem.ts`. Sem migração nem cron novo.
- **Verificado:** testes do servidor, tipos e build; coleta real de uma leitura da RINDAT; no navegador, barra com 7 quadros (6 cópias da mesma leitura, só para o teste), os dois produtos e a imagem para enviar (com um bloco copiado para cima do estado, só para o teste).
- **Imagens:** `docs/modelo-raios-02-01/`.
- **Aprovação:** por escrito, em 02/01/2027, às 8h23: "pode publicar o pr 65". O usuário informou também que já enviou à RINDAT o pedido de autorização.
- **Publicação (02/01, 8h33 a 8h35):** código do commit 3d6b2f4. Servidor: `ingestion/rindat_historico.py` e, por último, `api/admin_views.py`. Site: 51 arquivos, páginas por último. Sem migração, `.env` ou cron novo.
- **Conferido em produção:** o servidor lê a RINDAT e o cron guardou sozinho as leituras das 8h30 e 8h45; os dois produtos abrem; a imagem para enviar sai com legenda e crédito (sem raios no estado na hora); a REDEMET responde, com 12 quadros e a contagem do estado. Páginas em 200, registro de erros sem novidade.
- **Para saber:** os blocos guardados vão até o oeste de São Paulo, e a imagem aparece cortada ali com o mapa afastado. A rota de chuva levou 8,3 s e 5,9 s em duas medidas (normal: 1 a 1,5 s); picos parecidos já apareciam antes.
- **Pendências:** conferir as 7 leituras completas e uma imagem com raios sobre o estado; resposta da RINDAT.
- **Para desfazer:** em `C:\Users\antho\tmp-build`, servidor em `backup-pr65` (`api/admin_views.py`) e site em `backup-pr65-site` (páginas por último).
