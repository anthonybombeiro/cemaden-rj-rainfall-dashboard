# Raios no Mapa

Pedido do usuário (30/12/2026): substituir os prints do Xweather (281 em 60 dias no grupo do Telegram) por uma opção no painel, com várias fontes à escolha, como no radar e no satélite. O acesso ao Xweather é uma cortesia que vai acabar.

**Onde:** Mapa → Estações → botão Camadas → **Raios** → *Fonte dos raios*. A hora, a animação e a legenda ficam na barra do rodapé.

## Fontes

| Fonte | O que mostra | Atualização | Histórico | Caminho | Gerar imagem |
|---|---|---|---|---|---|
| **RINDAT** (CEMIG, FURNAS, INPE e SIMEPAR) | Raios no solo na última hora, cor por faixa de 15 min. Precisão média de 0,5 a 2 km (dado da rede) | 15 min | não | navegador → `rindat.com.br/tms/1.0.0/{faixa}/{z}/{x}/{y}.png` (TMS, zoom 5 a 8); hora em `/riak/rindat/dataatualizacao/` | não, até haver autorização |
| **INPE** (GOES-19, sensor GLM) | Raios no solo e na nuvem, vistos do espaço. Posição de 8 a 14 km | 5 min | 12 quadros (1 h) | navegador → `ftp.cptec.inpe.br/goes/goes19/broadcast/glm/GLM_AAAAMMDDHHMM.jpg` (UTC, 4096×4096, 0,02°) | sim |
| **NOAA nowCOAST** (rede de solo GLD360) | Densidade de raios em quadros de 8 km. Acaba em 25°S | 15 min | 12 quadros (3 h) | navegador → WMS `nowcoast.noaa.gov/geoserver/observations/lightning_detection/ows`, camada `ldn_lightning_strike_density` | sim |
| **REDEMET** (STSC) | Núcleos de tempestade achados por radar, por raios ou pelos dois. Não é cada raio | a conferir | 12 quadros | servidor → `/api/imagery/raios-redemet/` → `/produtos/stsc` (exige `REDEMET_API_KEY`) | não |

As três primeiras são lidas direto pelo navegador e não ocupam o servidor. INPE e NOAA liberam CORS; os blocos da RINDAT não, por isso só podem ser exibidos no mapa, sem entrar na imagem para enviar. A da REDEMET é guardada por 3 min em arquivo (`core/calculo_compartilhado.py`).

## Regras de uso

- **RINDAT:** nas páginas lidas não há regra sobre mostrar o mapa em outro sistema. O usuário decidiu incluir já (30/12, 22h17); o pedido de autorização ainda não foi enviado.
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

No ar. RINDAT, INPE e NOAA foram conferidas em produção com a mesma tempestade sobre o estado.

**REDEMET, correção ainda não publicada (02/01/2027):** em produção a rota respondia 502. Causa muito provável: a documentação do DECEA mostra o horário só com hora e minuto (`"anima": ["14:58"]`), e a nossa leitura exigia também a data. Agora a data é completada pelo relógio do servidor. Como a fonte não diz o fuso, vale a leitura (UTC ou Brasília) em que o quadro mais novo tem até 90 min; se nenhuma servir, a rota recusa. Se o formato ainda for outro, a mensagem da rota diz o que veio de diferente, sem a chave.

**A conferir depois de publicar:** a resposta real, e a posição dos núcleos comparada com o radar.
