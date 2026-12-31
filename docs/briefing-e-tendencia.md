# Panorama, briefing e tendência no painel (24 e 25/12/2026)

Produção → Meteorologia → **Panorama**, **Briefing** e **Tendência**. O painel monta o texto e as artes; a equipe confere, publica e marca como enviado. As artes do briefing e da tendência podem ser baixadas, copiadas, compartilhadas pelo celular ou enviadas ao Telegram para revisão, quando alguém aperta o botão (`envio-telegram.md`). Nada é publicado no Instagram pelo painel.

## Panorama meteorológico (previsão de curto prazo)

Estrutura definida pelo usuário em 25/12/2026. É do meteorologista e serve sozinho, como nowcasting, ou dentro do briefing.

* Horários fixos: **06 h** (vale até as 18 h) e **18 h** (vale até as 06 h). "Outro horário" abre um panorama com início e fim livres, de até 24 h.
* **Cenário atual:** o momento e o que acabou de acontecer. De manhã, a madrugada; no resto do dia, as últimas 3 h. **Cenário futuro:** do início ao fim da validade.
* **Abre em branco** (pedido do usuário, 30/12/2026: a Meteorologia tinha de apagar valores de estações fora do padrão). Um quadro azul, à parte, traz a **sugestão pelas estações e pela previsão do dia**, com a estação e o município de onde veio cada valor.
  * **Preencher o panorama** completa só os campos vazios, como no informativo. **Usar** leva um campo, mesmo que já tenha texto. **Desfazer** volta atrás. **Atualizar** lê as estações de novo.
  * Depois de validado, o quadro abre recolhido.
* "Validar" grava com nome e hora. O briefing do mesmo horário copia o texto **validado**. Sem validação, o briefing avisa e sai sem os cenários e sem a imagem da capa: a sugestão não vai para ele sozinha.

| Campo sugerido | Fonte |
|---|---|
| Temperatura e umidade atuais | extremos das últimas 12 h em INMET, REDEMET e Alerta Rio; ficam de fora estações suspensas, leituras suspeitas e temperaturas fora de -5 a 48 °C. Antes do meio-dia, a mínima; depois, a máxima |
| Chuva recente | três maiores acumulados do período, um por município, com as mesmas estações da arte dos acumulados |
| Chuva de agora | maior chuva de 1 h por REDEC, só até 4 h do início |
| Chuvas do cenário atual | maior classe de chuva de agora e as regiões, ou "Sem chuva significativa" |
| Imagem do cenário futuro | a mais frequente na previsão das REDECs (empate: a mais severa) |
| Imagem do cenário atual | a prevista para o dia, com ou sem chuva conforme a medição; o painel não mede nuvens, então precisa ser conferida |
| Chamada da capa | frase curta tirada da imagem do cenário futuro; com máxima de 37 °C ou mais, fala do calor |
| Cenário futuro | previsão das REDECs e texto geral do dia em que a validade termina; mínima se virar a noite, senão a máxima |

Os ventos do cenário atual são digitados. Sem nenhuma leitura de chuva no período, o painel não diz que não choveu: deixa o campo de fora da sugestão e avisa que falta.

**Imagens do tempo (pedido do usuário em 25/12/2026):** cada cenário tem a imagem que melhor o representa, escolhida entre as 11 da previsão do painel. A do cenário futuro vai na capa do briefing. São desenhos vetoriais (`IconeTempo.tsx`), porque as originais têm 91 px; à noite, o sol vira lua.

## Briefing

Reúne o que vale nas 12 h seguintes, nesta ordem. Seção sem texto não entra.

| Folha | Quem valida | De onde vem |
|---|---|---|
| Cenário atual e cenário futuro | meteorologista (no Panorama) | panorama do mesmo horário |
| Aviso de ressaca | meteorologista | avisos da Marinha que valem em algum momento das 12 h |
| Aviso meteorológico | meteorologista | avisos emitidos que valem no período |
| Risco de incêndio florestal (mapa) | meteorologista | risco por REDEC, de moderado para cima |
| Severidade meteorológica (mapa) | meteorologista | severidade por REDEC, de moderada para cima |
| Risco hidrológico (mapa) | hidrólogo | moderado por REDEC; alto e muito alto com os municípios |
| Hidrologia: próximas horas | hidrólogo | texto digitado |
| Rios com transbordo | hidrólogo | estações com leitura de até 3 h na cota de transbordo ou acima |
| Risco geológico (mapa) | geólogo | municípios de moderado para cima |
| Geologia: próximas horas | geólogo | texto digitado |

* **Ressaca:** o começo vem do "A PARTIR DE DDHHMMZ" do boletim (UTC, convertido); sem isso, vale desde a emissão. Entra do primeiro briefing cujas 12 h alcançam o começo até o último antes do fim.
* **Validação por área:** cada área grava só a sua parte (`Briefing.partes`), com nome e hora; as outras não são tocadas. Sem validação, a parte acompanha o painel. Se o painel mudar depois, a tela avisa. Só valida quem edita a área (`docs/tipos-de-acesso.md`): meteorologista, hidrólogo, geólogo ou, nas três, o técnico em meteorologia e o administrador. Número, envio, panorama e tendência são da Meteorologia; os demais só consultam.
* **Marcar como enviado** exige o número, avisa o que não foi validado (sem impedir) e guarda tudo como saiu. "Desfazer" volta ao vivo o que ninguém validou.
* **Mapa:** cinza = a fonte não informa o nível. Na hidrologia, REDEC em alto com municípios listados não pinta os outros municípios dela.
* **Texto:** cita todos os municípios de cada nível, em ordem alfabética.
* **Muitos municípios (pedido do usuário em 25/12/2026):** há dias com mais de 50 no mesmo nível, na hidrologia e na geologia ao mesmo tempo. Até 20 nomes, vão corridos embaixo do mapa; até cerca de 50, em colunas no mesmo card, com o mapa menor; acima disso, em um só card seguinte, onde cabem os 92.
* **Limite do Instagram (pedido do usuário em 25/12/2026):** o aplicativo aceita 20 imagens por carrossel; a publicação por ferramentas externas (API), 10. O pior dia dá 16 cards: 13 folhas mais um segundo card na hidrologia, na geologia e nos rios com transbordo (acima de 14 linhas). Card novo no briefing precisa caber nessa conta. Fontes: [MacRumors, 08/08/2024](https://www.macrumors.com/2024/08/08/instagram-20-photos-carousel-posts/) e [AdaptlyPost, que cita a Central de Ajuda e a documentação da Meta](https://adaptlypost.com/blog/instagram-carousel-limit).

## Número e checklist (briefing e tendência)

* **O painel gera o número (pedido do usuário em 30/12/2026; antes, o técnico digitava).** Conta a partir do último que saiu antes deste no mesmo ano e mostra de onde veio. "Corrigir" abre o campo; apagar o número e salvar volta ao gerado. Número repetido é avisado, sem impedir. O pedido foi para o briefing; a tendência segue igual por decisão nossa, a confirmar.
* **O número só é gravado** ao salvar, marcar como enviado, enviar ao Telegram ou marcar o item no checklist. Até lá, é recalculado.
* **Saída que não está no painel:** entra na conta (dois briefings por dia; tendência às segundas e quintas) e a tela diz qual falta. Nesse caso, o item marcado no checklist fica sem número, para a pessoa conferir.
* **Briefing extra no mesmo turno** (como os nº 433 e 442/2026, à tarde) não entra na conta: o técnico corrige o número seguinte à mão.
* **O painel não supõe o número**, e a pessoa digita, quando faltam mais de seis saídas no intervalo ou quando o número já foi usado em um produto mais novo. Todo ano recomeça do 1.
* O briefing das 06 h pertence ao turno que começou na véspera; a data e o ano do número são os do dia em que ele sai.
* A marca de enviado é a mesma do checklist, nos dois sentidos, e a linha do livro de ocorrências sai dela.

## Tendência

Segunda e quinta; pode ser feita em outro dia. Quatro dias a partir do seguinte ao turno; aceita de 1 a 5, sempre seguidos. Os dias com previsão cadastrada vêm preenchidos; o resumo é digitado. Dia sem texto não entra na mensagem, e a tela avisa.

## Registros antigos, trazidos do Telegram (código no ar desde 30/12/2026; registros ainda não carregados em produção)

* **Origem:** exportação do grupo de operações pelo Telegram Desktop (JSON), feita pelo usuário. O robô não lê mensagens antigas.
* **Privacidade:** a exportação tem conversas da equipe e **não sai do computador de quem exportou**. O comando separa só os briefings e as tendências, sem remetente, e só esse arquivo limpo vai ao servidor (`core/data/telegram_produtos.json`, fora do repositório, apagado depois).
* **O que fica guardado:** o texto como saiu (`texto_original`), o número, o turno e a hora da postagem. Nada é reescrito nem deduzido para os campos do painel, e os mapas não são refeitos.
* **Na tela:** somente leitura, com "Importado do Telegram" e "Copiar texto". No Histórico desses dois produtos há escolha do ano, e a busca vai até o registro mais antigo, em todos os anos ou em um só. As marcas `*` e `_` do Telegram não aparecem na tela, mas vão no "Copiar texto".
* **Data e período do briefing:** vêm do texto e são conferidos com a postagem. Se não baterem, vale a postagem, e o caso vai para o relatório de dúvidas. Na tendência, vale o turno da postagem.
* **Repetições:** no mesmo turno vale a última versão. Briefing extra da tarde (nº 433 e 442/2026) e duas tendências no mesmo turno (28/02/2025) ficam juntos, em um só registro. Número usado em dois turnos diferentes fica nos dois, com aviso na tela.
* **O que já está no painel não é tocado**, e o checklist e o livro não mudam. A importação pode ser repetida.
* **Grupo da meteorologia (10):** muitas tendências só estão nele. O comando aceita mais de um arquivo: o primeiro (operações) é o principal, e dos outros entra só o número que falta, na última versão. O que existe só como arte é transcrito à mão e entra por `--extras`, com o aviso no próprio texto. A anotação interna para a arte, no fim de cinco delas (nº 50 a 54/2026), é retirada.
* **Fora:** roteiros de vídeo, o briefing do simulado de sirenes e as tendências só para Petrópolis (02/2022).
* **Uso:** `manage.py importar_telegram result.json` simula; `--json produtos.json` gera o arquivo limpo; `--gravar` grava. No servidor: `POST /api/admin/importar-telegram/` (superusuário; `{"dry_run": true}` só conta). Regras em `core/importacao_telegram.py`; testes em `api/test_importar_telegram.py`; migração `0066_texto_original_telegram`.

## Modelos

* **Texto do briefing:** cabeçalho e fechamento de um briefing de julho de 2025, na ordem definida em 25/12/2026.
* **Texto da tendência:** o da nº 104/2026, enviada pelo usuário em 29/12/2026. A frase das temperaturas é montada pelo painel e entra antes da umidade e dos ventos; se o texto do dia já traz graus, ela não se repete. O fecho cita os dois perfis (o da nº 104 citava só o da Defesa Civil).
* **Artes do briefing:** 1080×1350, carrossel, no modelo aprovado para o aviso e os acumulados (`ArteComum.tsx`), a pedido do usuário em 25/12/2026. Faixa do título laranja às 06 h e azul às 18 h. Nos mapas, cada nível vira etiqueta colorida; linha escrita fora do formato "Risco ALTO: …" sai como foi digitada.
* **Capa:** precisa convidar a pessoa a ver o resto, não listar o conteúdo. Leva a chamada, a imagem e a temperatura do cenário futuro e até 4 destaques, do mais grave para o menos: risco muito alto e transbordo, avisos, riscos altos.
* **Cenário atual:** de manhã mostra chuvas; à noite, umidade. É como estão os dois briefings que o usuário enviou como modelo em 25/12/2026 (nº 709, de 20/12, 18 h, e nº 718, de 25/12, 06 h).
* **Perfis nas artes e nos textos:** @cemadenrj e @defesacivil_rj (`PERFIS`, em `ArteComum.tsx`). Endereço do CEMADEN-RJ confirmado pelo usuário em 25/12/2026.
* **Arte da tendência:** imagem única de 1080×1920, como a da equipe, no visual do briefing. As temperaturas ficam só ao lado da imagem do tempo. Sai como story: os primeiros 170 px são só uma faixa azul clara, sem texto (escolha do usuário em 29/12/2026, entre quatro opções), porque o Instagram mostra o perfil por cima (a Meta recomenda 14% livres, mas para anúncios); na base ficam só os perfis e os símbolos. Comparação com a divulgada em `docs/modelo-tendencia-29-12/`. Aprovada pelo usuário em 29/12/2026.
* A letra se ajusta e o texto nunca é cortado. As artes do briefing foram aprovadas pelo usuário em 28/12/2026 (`docs/modelo-briefing-28-12/`).

## Código

* API: `/api/panoramas/`, `/api/briefings/`, `/api/briefings/<met|hidro|geo>/`, `/api/tendencias/` e `POST …/envio/` (`api/briefing_views.py`). Regras: `core/panorama.py` e `core/briefing.py`. O envio ao Telegram usa a rota comum (`api/telegram_views.py`). Testes: `api/test_briefing.py` e `api/test_telegram_destinos.py`.
* Dias anteriores: barra de datas e Histórico, iguais aos das outras abas (`docs/meteorologia-producao.md`).
* Banco: `core/0065_briefing_tendencia` (tabelas novas `PanoramaMeteorologico`, `Briefing` e `Tendencia`), depois de `0064_destinos_telegram`.
* Front: `lib/briefing.ts` (textos e ordem das folhas), `components/producao/{Panorama,SugestaoPanorama,Briefing,Tendencia}.tsx`; artes em `BriefingArte.tsx`, `MapaRiscoBriefing.tsx`, `TendenciaArte.tsx` e `Folhas.tsx`.

## Em aberto

* Carregar os 1.650 registros antigos em produção: falta o sim do usuário, depois do retorno sobre os repetidos.
* Confirmar com o usuário se o número automático vale também para a tendência.
