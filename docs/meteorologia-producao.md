# Produção da Meteorologia (03/11/2026)

Entrega dos itens 1 a 8 pedidos em 03/11/2026 a partir do levantamento de protocolos (`docs/protocolos-meteorologia-levantamento.md`). O painel **não envia sozinho** (Idap, e-mail, redes): entrega texto/arte prontos e registra o que a equipe fez. A exceção é o Telegram, quando alguém aperta o botão, no informativo e no briefing (`envio-telegram.md`).

## O que foi feito

| # | Item | Onde | Estado |
|---|---|---|---|
| 1 | Calendário de dias com chuva ≥ 10 mm/dia, por REDEC | Resumo 24 h → Mensal | publicado |
| 2 | Aviso da previsão de amanhã às **16 h** (era 15 h 30) | faixa âmbar (`PrevisaoAmanhaBanner`) | publicado |
| 3 | Alertas de limiar | faixa no Resumo 24 h e em Produção → Meteorologia → Plantão | publicado |
| 4 | Suporte de Meteorologia (Idap, Cell Broadcast, severidade) | Produção → Meteorologia → Suporte | **só local** (ver `docs/suporte-meteorologia-proposta.md`) |
| 5 | Arte dos 10 maiores acumulados em 24 h (base 06 h) | Produção → Meteorologia → Acumulados | tabela/texto publicados; arte nova publicada em 24/12/2026 |
| 6 | Aviso meteorológico (nº/AAAA, vigência, SMS/TV Idap) | Produção → Meteorologia → Aviso | registro publicado; arte nova publicada em 24/12/2026 |
| 7 | Livro de ocorrências e passagem de plantão | Produção → Meteorologia → Livro de ocorrências | publicado; versão em duas seções no ar desde 28/12/2026 |
| 8 | Checklist do plantão 07 h → 07 h, compartilhado | Produção → Meteorologia → Plantão | publicado |
| 9 | Panorama meteorológico, briefing e tendência | Produção → Meteorologia → Panorama, Briefing e Tendência | no ar desde 29/12/2026 (ver `docs/briefing-e-tendencia.md`) |
| 10 | Resumo das condições observadas, das 06h30 | Produção → Meteorologia → Condições observadas | no ar desde 31/12/2026 (ver `docs/resumo-das-06h30.md`) |

Desde 24/12/2026 só o **Suporte** fica atrás da variável. "Só local" = atrás da variável `NEXT_PUBLIC_MET_EXPERIMENTAL=1` (definida apenas no `frontend-local` do `.claude/launch.json`). Sem ela, o build de produção nem inclui o código (import condicional com `lazy`).

## Regras

* **Limiares** (`api/meteorologia_views.py`): chuva **> 25 mm em 1 h** em qualquer estação ("reportar no 00 e avisar a meteorologista"); **3 ou mais estações com 40 mm ou mais em 24 h** ("fazer a tabela de acumulados"; o protocolo escrito dizia 30 mm); umidade **< 30 %** (último valor da última hora e meia). Soma das leituras (não usa o valor oficial da fonte). Só estações com município de alguma REDEC do RJ. Cache de 2 min. `GET /api/meteorologia/limiares/`.
* **Calendário de chuva:** `GET /api/resumo/chuva-calendario/?mes=AAAA-MM&limiar=10`. Dia civil local (o dia é calculado somando o deslocamento de fuso à hora UTC, sem depender de tabelas de fuso do MySQL); soma por estação e dia; mostra o dia se alguma estação (do estado ou da REDEC escolhida) somou o limiar. Cores pela maior chuva (≥ 10, ≥ 30, ≥ 70 mm, como o Resumo). Clique no dia lista as estações.
* **Acumulados:** `GET /api/meteorologia/acumulados/?ref=AAAA-MM-DDTHH:MM&n=10`. Janela de 24 h que termina às 06 h (padrão: a última 06 h já passada), leitura das 06 h inclusive. Um município por linha (estação de maior valor). Rótulos da arte: INMET, ANA, INEA, Alerta Rio, CEMADEN/MCTIC, CEMADEN-RJ, "DC <município>" (Plugfield e redes municipais). **Weather Underground fica de fora** (a arte é pública e os termos proíbem redistribuir). Municípios sem REDEC (ex.: estações de MG do Muriaé) ficam de fora. Aviso "3+ estações > 40 mm: tabela recomendada". Janelas passadas usam só a soma das leituras (o valor oficial da fonte só existe para a janela que termina agora).
* **Dado suspeito nos acumulados (24/12/2026):** cada linha tem "Tirar da publicação". A estação fica fora **só da imagem e do texto daquela janela** (modelo `RetiradaAcumulado`) e entra a próxima do mesmo município ou o próximo município, sempre com 10. **Não é uma suspensão:** mapa, limiares, informativo e sirenes continuam usando o dado. As tiradas aparecem em "Fora desta publicação", com "Colocar de volta". Vale para todos os usuários e só para aquela janela; a seguinte começa sem nada tirado. **O banco guarda quem tirou, quando, o valor e quem devolveu**, e nada disso é apagado: consulta em "Registro de dados tirados" na própria aba (90 dias) ou no admin do Django (tudo, só leitura). Rotas: `GET/POST /api/meteorologia/acumulados/retiradas/` e `POST …/<id>/devolver/`. Estação já suspensa no painel continua fora da conta, como sempre.
* **Aviso meteorológico:** `core.AvisoMeteorologico`; nº reservado ao criar (reinicia por ano; número cancelado não é reaproveitado); rascunho → emitido → (reaberto) / cancelado com motivo; emitido só aceita edição dos dados do Idap; SMS ≤ 146 e TV ≤ 62 caracteres (validado no backend); registro do envio Idap (enviado, municípios, protocolo). Endpoints `/api/avisos-meteorologicos/`.
* **Checklist:** itens e horários em `core/plantao.py` (do protocolo 2026; trocar o protocolo = trocar a lista). Turno identificado pela data em que começou às 07 h (antes das 07 h vale o turno de ontem). Marca compartilhada (`ItemPlantao`: quem e quando). Itens condicionais ("se houver": acumulados) não contam como pendência. Segunda e quinta mostram "Tendência"; dia 10 mostra o simulado das 10 h. Pendências do turno anterior no topo. `GET/POST /api/plantao/checklist/`.
* **Livro de ocorrências:** `core.OcorrenciaPlantao` (um por turno), no formato dos e-mails reais (`docs/livro-ocorrencias-base-conhecimento.md`): duas seções (07h-19h e 19h-07h), assunto `Ocorrências Gerais - dd/mm/aaaa - 07h / 07h.` com a data do turno, Obs. e assinatura fixa. **Os e-mails dos destinatários não estão no código**: ficam, com a assinatura, em Admin → Configuração do plantão. `GET/POST /api/plantao/livro/`.
  * Linhas automáticas (`core/livro.py`): informativos, avisos, Idap (validação do informativo, marca "SMS enviado" por região e aviso) e marcas do checklist. Continuam entrando depois de salvo: o banco guarda só as correções do técnico (`ajustes`, por linha: hora, texto, ocultar), não o texto congelado.
  * Marca do checklist feita fora do turno entra sem hora, para o técnico informar (a hora do clique não é a do envio).
  * Briefing e tendência: o painel gera o número (`docs/briefing-e-tendencia.md`), que o técnico pode corrigir na tela de cada um ou no item já marcado do checklist (`ItemPlantao.numero`) e, se quiser, a hora do Instagram (`instagram_hora`); sem número, a linha avisa.
  * Antes do envio, a tela e a confirmação listam o que falta (`pendencias_do_turno` e `pendenciasLivro`); só avisa, não bloqueia. Os dois briefings do dia seguem a mesma sequência de números; a tendência tem a sua.
  * Envio sem informativo nem aviso: "Registrar envio" cria uma linha livre com `envio` {canal, assunto, regioes, municipios} (sem tabela própria). Em "municípios não autônomos de regiões", a tela mostra quem fica de fora conforme o canal: a lista de autônomos no SMS para "Idap (SMS)" e "Idap (SMS+TV)", a do Cell Broadcast para "Cell Broadcast" (`autonomos_sms` e `autonomos` na resposta de `/api/plantao/livro/`; editáveis em Produção → Contatos). A Capital não entra na escolha por região: o único município dela é autônomo.
  * Pendências técnicas (`core.PendenciaTecnica`, `/api/plantao/pendencias/`): entram no e-mail de todo turno, a partir do registro, até serem resolvidas; o turno em que foi resolvida informa a solução. Gravam na hora, sem "Salvar registro do turno". Nada é apagado; correção de texto só no Admin.
  * Técnico em Meteorologia (na tela e no e-mail; colunas `operador` e `operador_noite`; não usar "Operador", que é o tipo de acesso Operador CEMADEN-RJ): em branco, a tela sugere o usuário logado (`usuario_atual`, só para quem edita a Meteorologia); no turno em andamento, à noite, sugere no campo da noite se for outra pessoa. Os campos de nome oferecem os usuários ativos do tipo Técnico em Meteorologia.
  * E-mail (`core/livro_email.py`): sai em texto puro e em HTML, com o logotipo do CEMADEN-RJ (`core/data/assinatura-cemadenrj.png`, dentro da mensagem) acima da assinatura do Admin. A marca `<nome do técnico>` na assinatura vira o nome de quem está logado e envia, conferido no servidor. Texto que não termina com a assinatura do Admin (livro antigo) vai inteiro, sem logotipo.
  * Vocabulário: "Idap (SMS)", "Idap (SMS+TV)" e "Cell Broadcast" (DCA).
  * Livros anteriores (`formato` 1) aparecem com o texto como foi salvo; o botão "Refazer em duas seções" converte.
* **Robô de avisos (PR 14, no ar desde 28/12/2026):** avisa por e-mail e no grupo do Telegram se a previsão de amanhã atrasar e, às 07h30, se o livro não foi enviado ou o checklist ficou pendente. Ver `docs/robo-de-avisos.md`.
* **Artes (modelo B, aprovado em 24/12/2026):** 1080×1350, fonte Poppins, PNG em 2×. Partes comuns em `components/producao/ArteComum.tsx`. O tamanho da letra se ajusta sozinho (`ajustarArte`); se nem no mínimo couber, o botão de baixar trava: **nunca se corta texto**. Os símbolos do Corpo de Bombeiros, da Defesa Civil e do Governo (`public/arte/orgaos.png`) foram montados em 25/12/2026 com os arquivos enviados pelo usuário (cerca de 110 px cada, ampliados 3× com fundo transparente). Se aparecerem originais maiores, basta trocar esse arquivo, na mesma proporção (370×118). Os perfis das redes (`PERFIS`, em `ArteComum.tsx`) saem em todas as artes: CEMADEN-RJ e Defesa Civil Estadual.
* **Arte dos acumulados:** mapa com os municípios numerados, maior acumulado em destaque e os 10 maiores com barras. O município é ligado ao mapa por `normalizeMunicipioName` (`lib/api.ts`), que aceita outras grafias, nunca comparando o nome direto.
* **Arte do aviso:** é um **resumo** (`AvisoMeteorologico.resumo`: título, frase, até 4 itens de "O que esperar" e 3 de "O que fazer"). O **texto original** (`texto`) continua sendo o oficial e vai **sempre na legenda da publicação**: o botão "Baixar imagem e copiar legenda" entrega os dois juntos, e a arte não sai sem o texto original. O resumo é editado no quadro "Editar o resumo da imagem", ao lado da arte, que muda enquanto se digita. "Sugerir a partir do texto" monta um rascunho com frases do próprio aviso e as orientações do protocolo, para conferir (`lib/resumoAviso.ts`). Limites em `LIMITES_RESUMO` e `_resumo_aviso` (manter iguais): acima deles nada é salvo nem baixado. O resumo pode ser editado depois de emitido; o texto oficial, não. Ícone novo: `calor`.

## Dias anteriores e Histórico (no ar desde 30/12/2026, PR 38)

Pedido do usuário: todas as abas da Produção com a mesma forma de ver dias anteriores, voltar ao atual e consultar o histórico. Telas em `docs/modelo-historico-30-12/`.

| Aba | Barra de datas (◀ data ▶ · Hoje) | Histórico |
|---|---|---|
| Plantão, Panorama, Briefing, Tendência, Acumulados, Livro | sim | por mês, com busca |
| Aviso, Telegram | não (são por número ou envio) | por mês, com busca |
| Informativo | não | o que já existia, agora com busca e em cartões no celular |
| Nível de Monitoramento | no próprio Histórico | últimas 24 h, 7 dias ou um dia, com busca |
| Contatos, Usuários | não se aplica | não se aplica |

* Fora do dia atual aparece uma faixa âmbar com o dia aberto e "Voltar para hoje", para ninguém alterar o dia errado sem perceber.
* "Hoje" é o plantão em andamento (antes das 07 h, o da véspera); no Panorama e nos Acumulados é o dia em que o produto sai.
* **Rota:** `GET /api/producao/historico/?tipo=plantao|panorama|briefing|tendencia|acumulados|aviso|livro|telegram&mes=AAAA-MM&busca=` (`api/historico_producao.py`, só com login, só leitura). Sem busca, devolve o mês; com busca, os últimos 12 meses (nos briefings e nas tendências, desde o registro mais antigo), sem distinguir acento nem maiúscula. Até 100 itens.
* **"Só no checklist":** briefing ou tendência feitos fora do painel. Há só o número e a hora marcados, não o texto.
* **Acumulados:** o Histórico lista os dias marcados no checklist. A tabela não é guardada: é recalculada ao abrir. Qualquer outro dia abre pela barra.
* **Código:** `components/producao/BarraDias.tsx`, `components/producao/Historico.tsx` e `lib/historicoProducao.ts`. Aba nova da Produção deve usar esses componentes. Testes: `api/test_historico_producao.py`.

## Banco

Migração `core/0035_meteorologia_producao`: `AvisoMeteorologico`, `OcorrenciaPlantao`, `ItemPlantao`, `ConfiguracaoPlantao`. Todas novas, nada alterado nas existentes.

Migração `core/0046_artes_meteorologia` (24/12/2026): campo `resumo` em `AvisoMeteorologico` e tabela `RetiradaAcumulado`. Rodar **antes** de subir o código novo.

Migrações do livro em duas seções (PR 13, aplicadas em produção em 28/12/2026), em cadeia depois da `0052_telegram_e_perfis`:

* `0053_livro_duas_secoes`: em `OcorrenciaPlantao`, `formato`, `operador_noite`, `ajustes`, `observacao` e `texto_enviado`; em `ConfiguracaoPlantao`, `assinatura_lo`. Os livros já salvos ficam com `formato` 1 e não mudam.
* `0054_item_plantao_numero` e `0055_item_plantao_instagram`: `numero` e `instagram_hora` em `ItemPlantao`.
* `0056_pendencia_tecnica`: tabela `PendenciaTecnica`.

Migração `core/0068_boletim_extraordinario`: tabela `BoletimExtraordinario` (`docs/boletim-extraordinario.md`). Aplicada em produção em 31/12/2026.

## Testes

`api/test_meteorologia.py` (19 testes: acumulados, calendário no fuso local, limiares, aviso, checklist, livro). Suíte completa: 149 testes OK. Local: banco de teste SQLite e navegador com dados fictícios; nada gravado em produção.

Livro em duas seções (25/12/2026): 14 testes novos no mesmo arquivo (`LivroLinhasTest`). Os testes de `test_importar_informativos` precisam do pacote `openpyxl`, que não está no `requirements.txt`.

## Decisões em aberto

* Livro de ocorrências: se o e-mail do painel substitui o do técnico ou se os dois seguem juntos por um tempo.

* Hora do item "Revisar e enviar a previsão" no checklist: decidida pelo usuário em 28/12/2026, 16 h (era 15 h 30, do protocolo escrito), igual ao aviso. "Salvar a previsão no documento" passou de 15 h 40 para 16 h 10, para vir depois.
* Nomes das regiões na arte: oficiais de 11 REDECs (Sul I, Sul II…), não "Sul" como no modelo antigo.
* Fonte na arte: "CEMADEN/MCTIC" desde 24/12/2026, como nas artes de 26/11 e 01/12/2026.
* Rajada "muito forte" (76 × 100 km/h) e escalas de chuva únicas (`lib/limiares.ts`): seguem pendentes.

## Como publicar sem o Suporte (enquanto não for aprovado)

O `lazy` atrás de `NEXT_PUBLIC_MET_EXPERIMENTAL` impede que o Suporte apareça, mas o bundler ainda gera o código dele num pacote separado (nunca carregado). Para o código nem subir, no **build de produção** (cópia em `C:/Users/antho/tmp-build/.../frontend`) substituir antes de compilar **só** `SuporteMeteorologia.tsx` por um stub (`export default function Stub(_props: Record<string, unknown>) { return null; }`); depois do deploy, copiar de volta o original. **Não** substituir mais `AcumuladosArte.tsx` e `AvisoArte.tsx` nem apagar `public/arte/`: as artes foram aprovadas em 24/12/2026.
As artes do briefing (aprovadas em 28/12/2026) e da tendência (29/12/2026) saem no build normal.

## Desempenho (aprendizado)

Consultas em `Reading` **sem filtro de estação** varrem a tabela inteira no MySQL (o índice é por estação + tipo + hora): o calendário levou 84 s e os limiares passaram de 100 s. Com `station_id__in=<estações do RJ>` caíram para ~1 s (calendário de um mês cheio: ~12 s). Sempre filtrar por estação.

**Peso do site (no ar desde 30/12/2026, PR 38).** O código de quase todas as abas vinha na abertura. Agora cada uma chega quando é aberta, por `tela()` (`lib/tela.tsx`). Celular lento simulado (150 ms, 1,6 Mbit/s, processador 4 vezes mais lento), mediana de 3 aberturas em ambiente local:

| | Antes | Depois |
|---|---|---|
| Tela de login pronta | 3,7 s, 783 KB | 2,2 s, 322 KB |
| Painel aberto, com login | 3,8 s | 2,7 s |

* Com login, o total baixado até o mapa ficar pronto não caiu (604 KB antes, 642 KB depois): o painel aparece antes, e o mapa termina de chegar em seguida.
* **Logo:** cabeçalho, rodapé e login usam `logo-cemadenrj-leve.webp` (31 KB). As artes e as imagens compartilhadas seguem com o `logo-cemadenrj.png` original (275 KB), pela qualidade.
* **Ao publicar:** quem está com o painel aberto pode pedir um arquivo que já saiu do servidor. Nesse caso a aba mostra "Recarregar o painel". Tela pesada nova deve entrar por `tela()`.
