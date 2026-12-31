# Avisos e alertas de outros órgãos (PR 49) — no ar desde 31/12/2026

Alertas → **Avisos e alertas de outros órgãos**. Pedido do usuário em 30/12/2026, às 21h13: tirar "Avisos de mau tempo" da Meteorologia, trocar o nome e juntar
INMET, Marinha e Cemaden Nacional (geológico e hidrológico), em cartões e no mapa. Às 22h12, depois de testar, o usuário pediu a previsão de riscos
geo-hidrológicos em **aba própria**, com foco no Rio de Janeiro se possível: Alertas → **Previsão de riscos geo-hidrológicos**.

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

## Previsão geo-hidrológica: o foco no RJ
* O Cemaden publica um boletim à tarde, para o dia seguinte, e uma atualização de madrugada: texto e dois mapas do Brasil em imagem. Não há mapa só do RJ.
* O texto localiza o risco por **Região Geográfica Intermediária** do IBGE. O RJ tem cinco: Rio de Janeiro, Volta Redonda - Barra Mansa, Petrópolis, Campos dos
  Goytacazes e Macaé - Rio das Ostras - Cabo Frio. `resumo_rj` acha essas regiões na frase e o nível dela, e a tela pinta os municípios da região, um mapa por risco.
* A região só é pintada quando está na lista de regiões de uma frase com nível. Se o texto cita o estado sem dizer a região, a tela avisa e mostra o trecho, sem pintar.
* A região inteira fica pintada, mesmo que o risco seja em um só município: o próprio boletim diz "ao menos um município".
* Os títulos "Risco Hidrológico" e "Risco Geológico" são aceitos com erro de digitação (o boletim da tarde de 27/12/2026 saiu com "Hidológico"). Se ainda assim
  uma parte não for achada, a tela avisa e manda ler o texto completo.
* Conferido com 45 boletins de 01/11 a 11/12/2026: todos com as duas partes encontradas. Nos que citam o RJ, as regiões foram comparadas com o texto.
* Se o Cemaden mudar o modo de escrever, a tela diz "não foi possível separar esta parte" ou "não diz qual região"; o boletim completo continua embaixo.

## Ressaca e o que não mudou
A mudança é só de tela. A coleta da Marinha (`ingestion/connectors/marinha_avisos.py`, ação `sync_avisos_mau_tempo` do cron), a tabela `AvisoMauTempo`, a rota
`/api/avisos-mau-tempo/`, a ressaca no briefing (`core/briefing.py`), os avisos do Resumo 24h (`api/resumo_views.py`) e o alerta de ressaca em teste (PR 39) leem o
banco, não a tela, e não foram alterados. O teste `test_ressaca_da_marinha_segue_igual` confere a rota e o briefing.

## Ligar os alertas do Cemaden Nacional
A leitura depende de `CEMADEN_NACIONAL_ALERTAS_LIGADO=1` no `.env` do servidor; sem a variável, fica desligada. Motivo: o `robots.txt` do painel oficial pede que robôs
não o leiam (`Disallow: /`). Em 31/12/2026, às 8h35, o usuário autorizou por escrito ligar em produção, informando que o CEMADEN-RJ tem acordo de cooperação técnica
ativo com o Cemaden Nacional. A previsão, no gov.br, não tem essa restrição e funciona sempre. O servidor de produção lê os dois endereços (conferido em 31/12, 8h44: 0,8 s e 2,2 s).

## Arquivos
`backend/ingestion/connectors/cemaden_nacional_alertas.py`, `backend/api/cemaden_nacional_views.py`, `backend/api/test_cemaden_nacional.py`,
`frontend/src/components/OutrosOrgaosPanel.tsx`, `PrevisaoRiscoCemaden.tsx`, `AvisosMapa.tsx`, `frontend/src/lib/cemadenNacional.ts`, `regioesIntermediariasRJ.ts`. Imagens: `docs/modelo-outros-orgaos-30-12/`.
