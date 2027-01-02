# Boletim extraordinário

Situação: no ar desde 31/12/2026 (PR 47). Tela em **Produção → Meteorologia → Boletim extraordinário**. Migração `0068_boletim_extraordinario`.

## Regras pedidas pelo usuário (30/12/2026)

- Número, ano, data e hora automáticos, continuando a numeração da equipe. O último antes do painel é o nº 43/2026.
- Cenário atual e futuro vêm do panorama. Riscos vêm do painel: hidrológico, deslizamento, severidade meteorológica e incêndio florestal. Risco novo em `briefing.RISCOS` entra sozinho.
- Acumulados: por padrão em 24 horas, em duas faixas (acima de 100 mm; de 50 a 100 mm). Pode trocar para acima de 40 mm em 1 hora.
- A meteorologia confere cada acumulado e pode tirar um dado suspeito **só deste boletim**. A estação não é suspensa e o resto do painel continua usando o dado.
- Sirenes e alertas ficam prontos para receber os registros próprios, feitos em outras frentes.
- Por enquanto sai só em texto, sem arte (decisão de 30/12, 21h44, depois de ver no teste).

## De onde vem cada parte

| Parte | Origem |
|---|---|
| Número | Maior número do ano mais um. Recomeça a cada ano. "Corrigir número" não aceita repetido |
| Data e hora | Momento em que o rascunho é aberto; "Atualizar para agora" refaz |
| Cenários | Último panorama **validado** que cobre a hora do boletim. Sem ele, a tela avisa e leva ao Panorama |
| Riscos | Mesmos textos do briefing, de moderado para cima, com a cor do nível. Abaixo de um nível mais alto, "todo o estado" vira "demais municípios" |
| Acumulados | Mesmas estações e somas da aba Acumulados; um município por linha, com a estação de maior valor. Tirada a estação, entra a seguinte do mesmo município, se também passar |
| Alerta via Idap e DCA | Envios marcados nos informativos e alertas avulsos do livro, nas últimas horas (`JANELA_ATIVIDADE`) |
| Toque e mobilizadas | Acionamentos guardados pelo painel, contados por município. Teste, simulado e retorno à normalidade não entram; código sem nome confirmado vira aviso na tela |
| Fonte | CEMADEN-RJ e as redes que aparecem nos acumulados |

Seção sem conteúdo não sai no texto. Riscos, sirenes e alertas têm "Corrigir", e dá para voltar ao texto do painel.

## Passos

1. **Novo boletim** abre o rascunho e reserva o número. Só há um rascunho por vez; "Descartar" devolve o número.
2. **Validar acumulados** fixa os valores. Leitura que chega depois não muda o boletim: a tela avisa. Tirar, devolver ou trocar o período pede nova validação.
3. **Enviar para revisão** (grupo 06) e, aprovado, divulgar, como no briefing: `docs/envio-telegram.md`. Só aparece com grupo marcado. "Copiar texto" serve para mandar à mão.
4. **Marcar como enviado** guarda o texto como saiu e põe a linha no livro de ocorrências. Se faltar algo, a tela diz o quê e pede confirmação.

**Histórico**: por mês e com busca, igual às outras abas. Os antigos do Telegram aparecem como saíram, só para consulta.

## Boletins antigos

`python manage.py importar_boletins arquivo.json` simula; com `--gravar`, grava. Pode repetir sem duplicar. No servidor: enviar o arquivo como `core/data/telegram_boletins.json`, chamar `POST /api/admin/importar-boletins/` (administrador; `{"dry_run": true}` simula) e apagar o arquivo. Os arquivos ficam só no computador do usuário.

## Onde trocar quando os registros próprios existirem

- Sirenes: `sirenes()` em `core/boletim.py`, ligada a `core/sirenes.py` (log do portal e leitura do painel; ver `mensagens-de-sirene.md`).
- Alertas (SMS, Cell Broadcast, DCA): `alertas()` em `core/boletim.py`.

As duas devolvem os textos por seção e uma nota para a tela. Nada mais precisa mudar.

## Código

`core/boletim.py` (regras), `api/boletim_views.py`, `core/difusao.py` (tipo `boletim`, só texto); no site, `producao/Boletim.tsx` e `lib/boletim.ts`. Testes: `api/test_boletim.py`.

## Antigos sem número

Os três boletins sem número no Telegram (16/10, 08/11 e 23/11/2026) são os nº 35, 36 e 37, confirmado pelo usuário em 31/12/2026. Depois de gravar esses números no painel, uma nova carga precisa de um arquivo que também os tenha: a carga reconhece repetidos por número, data e hora.

## Migração renumerada (31/12/2026)

A migração nasceu como `0067_boletim_extraordinario` e virou `0068_boletim_extraordinario`, dependendo da `0067_resumo_observado`, publicada antes. Em produção só existe a 0068, aplicada em 31/12/2026.

No banco de **teste**, onde a antiga 0067 já foi aplicada, passar assim, com a API parada e uma cópia do banco feita. Nenhum boletim é apagado: só muda a lista de migrações aplicadas.

1. Juntar o código novo.
2. Ver o que está aplicado: `python manage.py dbshell` ou `shell`, tabela `django_migrations`, app `core`, de 0067 em diante. Anotar.
3. Apagar dessa tabela a linha `0067_boletim_extraordinario` e as das migrações que dependem dela, se já aplicadas (ressaca, alertas, sirenes). A `0067_resumo_observado` fica, se estiver lá.
4. `python manage.py migrate core 0067_resumo_observado`: cria a tabela do resumo, ou não faz nada se já existe.
5. `python manage.py migrate core 0068_boletim_extraordinario --fake`: só registra, porque a tabela já existe.
6. Para cada dependente anotada no passo 2, `migrate core <nome novo> --fake`. As que não estavam aplicadas entram com `migrate` normal.
7. Conferir: `migrate --plan` sem pendências e a mesma quantidade de boletins de antes.

Testado em uma cópia SQLite com dados fictícios, até o passo 5.
