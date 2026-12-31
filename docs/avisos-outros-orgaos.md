# Avisos e alertas de outros órgãos (30/12/2026) — EM TESTE

Alertas → **Avisos e alertas de outros órgãos**. Pedido do usuário em 30/12/2026, às 21h13: tirar "Avisos de mau tempo" da Meteorologia, trocar o nome e juntar
INMET, Marinha e Cemaden Nacional (geológico e hidrológico), em cartões e no mapa, mais a previsão de riscos geo-hidrológicos.

## O que cada fonte traz
| Fonte | De onde | Como chega à tela | Atualização |
|---|---|---|---|
| Cemaden Nacional, alertas | `painelalertas.cemaden.gov.br/wsAlertas2` (JSON do painel oficial, Brasil inteiro) | nosso servidor lê e guarda por 5 min para todos | 5 min com a tela aberta |
| Cemaden Nacional, previsão | `gov.br/cemaden/pt-br/assuntos/riscos-geo-hidrologicos` | nosso servidor lê e guarda por 15 min; os dois mapas abrem direto do gov.br | ao abrir a tela |
| INMET | API pública de avisos | navegador, direto (como antes) | 5 min (antes, só ao abrir) |
| Marinha | tabela `AvisoMauTempo`, gravada pelo servidor (como antes) | rota `/api/avisos-mau-tempo/` | 5 min (antes, só ao abrir) |

* No mapa: marcador **H** (hidrológico) ou **G** (geológico) na cor do nível, e o município do RJ pintado; INMET e Marinha seguem como áreas.
* Os alertas abrem no RJ; o botão **Brasil** mostra todos. As cores do nível são as do nosso painel, não as do painel oficial.
* Fonte que não responde aparece como "não respondeu agora", nunca como "nenhum aviso".

## Limites
* O painel oficial só informa alertas **abertos**: não há encerramento nem histórico. Nada é gravado no nosso banco (sem migração).
* A fonte diz "Risco Hidrológico" e "Movimentos de Massa"; não separa enxurrada de inundação, como faz a mensagem do Telegram.
* A hora dos alertas vem sem fuso; a tela a repete como a fonte manda. Conferir com uma mensagem do grupo.
* "O texto cita o Rio de Janeiro" é uma busca pelas palavras Rio de Janeiro, RJ e fluminense: um município citado sem o estado passaria.

## Ressaca e o que não mudou
A mudança é só de tela. A coleta da Marinha (`ingestion/connectors/marinha_avisos.py`, ação `sync_avisos_mau_tempo` do cron), a tabela `AvisoMauTempo`, a rota
`/api/avisos-mau-tempo/`, a ressaca no briefing (`core/briefing.py`), os avisos do Resumo 24h (`api/resumo_views.py`) e o alerta de ressaca em teste (PR 39) leem o
banco, não a tela, e não foram alterados. O teste `test_ressaca_da_marinha_segue_igual` confere a rota e o briefing.

## Ligar os alertas do Cemaden Nacional
A leitura vem **desligada**: `CEMADEN_NACIONAL_ALERTAS_LIGADO=1` no `.env` do servidor liga. Motivo: o `robots.txt` do painel oficial pede que robôs não o leiam
(`Disallow: /`) e não achamos regra que autorize a leitura automática. Recomendado pedir a concordância do Cemaden antes de ligar em produção. A previsão, no gov.br,
não tem essa restrição e funciona sempre. Falta testar, a partir do servidor de produção, o acesso aos dois endereços.

## Arquivos
`backend/ingestion/connectors/cemaden_nacional_alertas.py`, `backend/api/cemaden_nacional_views.py`, `backend/api/test_cemaden_nacional.py`,
`frontend/src/components/OutrosOrgaosPanel.tsx`, `PrevisaoRiscoCemaden.tsx`, `AvisosMapa.tsx`, `frontend/src/lib/cemadenNacional.ts`. Imagens: `docs/modelo-outros-orgaos-30-12/`.
