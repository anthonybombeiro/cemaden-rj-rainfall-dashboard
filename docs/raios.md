# Raios no Mapa

Pedido do usuário (30/12/2026): substituir os prints do Xweather (281 em 60 dias no grupo do Telegram) por uma opção no painel, com várias fontes à escolha, como no radar e no satélite. O acesso ao Xweather é uma cortesia que vai acabar.

**Onde:** Mapa → Estações → botão Camadas → **Raios** → *Fonte dos raios*. A hora, a animação e a legenda ficam na barra do rodapé.

## Fontes

| Fonte | O que mostra | Atualização | Histórico | Caminho | Gerar imagem |
|---|---|---|---|---|---|
| **RINDAT** (CEMIG, FURNAS, INPE e SIMEPAR) | Raios no solo na última hora, cor por faixa de 15 min. Precisão média de 0,5 a 2 km (dado da rede) | 15 min | não | navegador → `rindat.com.br/tms/1.0.0/{faixa}/{z}/{x}/{y}.png` (TMS, zoom 5 a 8); hora em `/riak/rindat/dataatualizacao/` | sim, pela cópia guardada |
| **INPE** (GOES-19, sensor GLM) | Raios no solo e na nuvem, vistos do espaço. Posição de 8 a 14 km | 5 min | 12 quadros (1 h) | navegador → `ftp.cptec.inpe.br/goes/goes19/broadcast/glm/GLM_AAAAMMDDHHMM.jpg` (UTC, 4096×4096, 0,02°) | sim |
| **NOAA nowCOAST** (rede de solo GLD360) | Densidade de raios em quadros de 8 km. Acaba em 25°S | 15 min | 12 quadros (3 h) | navegador → WMS `nowcoast.noaa.gov/geoserver/observations/lightning_detection/ows`, camada `ldn_lightning_strike_density` | sim |
| **REDEMET** (STSC) | Núcleos de tempestade achados por radar, por raios ou pelos dois. Não é cada raio | 2 a 6 min | 12 quadros | servidor → `/api/imagery/raios-redemet/` → `/produtos/stsc` (exige `REDEMET_API_KEY`) | não |

As três primeiras são lidas direto pelo navegador e não ocupam o servidor. INPE e NOAA liberam CORS; os blocos da RINDAT não, por isso só podem ser exibidos no mapa, sem entrar na imagem para enviar. A da REDEMET é guardada por 3 min em arquivo (`core/calculo_compartilhado.py`).

## Regras de uso

- **RINDAT:** nas páginas lidas não há regra sobre mostrar o mapa em outro sistema. Em 02/01 o usuário informou que há termo de cooperação que permite o uso e a divulgação com crédito.
- **INPE:** licença destas imagens não encontrada. O painel já usa outras imagens do CPTEC. Sempre com crédito.
- **NOAA:** sem restrição de acesso (`AccessConstraints: NONE`), mas a NOAA avisa que o produto não serve para plano de segurança contra raios. O aviso aparece na tela.
- **REDEMET:** a mesma API do radar e do satélite; os termos não foram lidos.

## Código

- `frontend/src/lib/raios.ts`: fontes, busca, legendas e o recorte da imagem do INPE (Sudeste, fundo preto vira transparente).
- `frontend/src/components/mapa/CamadaRaios.tsx`: desenho no mapa. `MapView.tsx`: opção no painel Camadas.
- `frontend/src/lib/camadaImagem.ts`: imagem para enviar (INPE e NOAA), com o crédito da fonte no rodapé.
- `backend/api/redemet_raios_views.py` e `api/test_redemet_raios.py`. Sem migração, cron ou variável nova.

## Fontes avaliadas e deixadas de fora

- **Xweather:** sem contrato. **Blitzortung:** as regras proíbem o uso em sistema de aviso de tempestade.
- **Lightning API (WarPulse):** não informa a origem dos dados; a partir de 01/01/2027 cada raio conta uma consulta das 5 mil grátis do mês; exige autorização escrita para sistemas que possam interferir em segurança de emergência.
- **Arquivo bruto da NOAA (GOES-19):** cerca de 180 MB por hora, pesado para a hospedagem.
- **LightningCast (CPTEC):** probabilidade de raios, não raios ocorridos.
- **Cemaden nacional:** contratou uma rede que cobre o país em 2024; possível pedido institucional de acesso.

## Situação (02/01/2027)

No ar, com as quatro fontes conferidas em produção durante a mesma tempestade.

**Horário da REDEMET:** vem só com hora e minuto, sem data nem fuso. A data é completada pelo relógio do servidor, com a leitura (UTC ou Brasília) em que o quadro mais novo tem até 90 min; se nenhuma servir, a rota recusa e diz o motivo, sem a chave. Conferido com os raios do INPE: sem deslocamento de 3 h. Os quadros saem em intervalos irregulares, de 2 a 6 min.

**Contagem de núcleos (NÃO publicado):** o mapa continua desenhando todo o recorte, e o texto passa a contar só os do estado ou a até 20 km dele.

## Histórico e produtos da RINDAT (02/01/2027, NÃO publicado)

- **Autorização:** o usuário informa que o CEMADEN-RJ tem termo de cooperação que permite o uso interno dos produtos e a geração e divulgação de imagens nos grupos, com o crédito da fonte (02/01, 7h55).
- **Produtos:** "Raios por tempo (última hora)" e "Intensidade de ocorrências" (`raio_interpolado`), os dois do site da RINDAT.
- **Histórico:** as 7 últimas leituras, uma a cada 15 min, na barra do play. A fonte só publica a leitura atual, então o servidor copia os blocos (`ingestion/rindat_historico.py`), de carona no cron de Niterói, sem cron novo. A leitura nova apaga a mais antiga.
- **Onde fica:** `rindat-historico/` na pasta pública do site (`SEIRHI_DIR`). É gerada no servidor: **não apagar nem enviar por cima ao publicar o site**. Só os blocos com raios são gravados (zoom 7, 5×4 blocos em volta do estado).
- **Sem histórico** (coleta parada há mais de 45 min, ou painel de teste): o mapa mostra só a leitura atual, direto da fonte, e não gera imagem.
- **Imagem para enviar:** liberada para a RINDAT, com a legenda das cores e o crédito.
- **A conferir em produção:** se o servidor consegue ler `rindat.com.br` (o site usa proteção da Cloudflare). O histórico começa vazio e completa em cerca de 1h30.

**Guarda de imagens nas outras fontes:** o painel não guarda. INPE (cerca de 8 dias na fonte, o painel mostra 1 h) e NOAA (cerca de 5 h, o painel mostra 3 h) são lidas direto; a REDEMET fica 3 min em cache. A documentação da REDEMET tem um parâmetro de data (`data=AAAAMMDDHH`), não testado.
