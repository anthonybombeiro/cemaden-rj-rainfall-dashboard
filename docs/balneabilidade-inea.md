# Balneabilidade e qualidade da água do INEA no painel

Desde 24/12/2026 (pedido do usuário) o painel lê o portal público **SEIRHI**, do INEA, no lugar do PDF do boletim:

| | Praias | Águas interiores (rios, lagoas, baías, reservatórios) |
|---|---|---|
| Página | https://seirhi.inea.rj.gov.br/publico | https://seirhi.inea.rj.gov.br/publico/aguas-interiores |
| Lido em 24/12/2026 | 299 pontos: 120 próprias, 109 impróprias, 70 sem classificação (39 sem coleta) | 448 pontos; cerca de 250 com coleta em 12 meses; 35 com IQA NSF e 14 com IQA CCME |
| Arquivo gerado | `balneabilidade-inea.json` | `aguas-interiores-inea.json` |

## Como a leitura funciona

`backend/ingestion/seirhi.py`, de carona no cron de Niterói (`source=niteroi`, bloco em `api/admin_views.py`). Não cria cron, senha nem migração.

1. A cada 3 h (30 min depois de uma falha) baixa as duas páginas. O portal não tem API pública ("Em breve"): os pontos vêm no próprio HTML,
   nos blocos `self.__next_f.push(...)`, na lista `"pontos"`.
2. Grava os dois arquivos na pasta pública do site (`SEIRHI_DIR`), de uma vez só, para o painel nunca ler um arquivo pela metade.
3. Se a página mudar de formato ou vier com menos de 150 praias classificadas ou 200 pontos interiores, **o arquivo anterior fica** e o erro
   vai para `seirhi-estado.json` (`tentado_em`, `erros`). O painel avisa quando a última leitura tem mais de 2 dias.

Regras do dado:

- Praia sem classificação no INEA aparece em cinza, nunca como própria ou imprópria.
- Ponto interior com coleta de mais de 1 ano entra, em cinza, e pode ser escondido (65 em 24/12/2026). O que nunca teve coleta não aparece
  (133, contados em `sem_coleta`).
- **Posição das praias:** a página só traz `x` e `y` (0 a 100) sobre um retângulo fixo: longitude -44,8893 a -40,961 e latitude -23,3676 a
  -20,7659. A conversão foi conferida nos 448 pontos interiores, que trazem também latitude e longitude: diferença zero. Se o INEA mudar o
  retângulo do mapa, as praias saem do lugar: conferir de novo.
- **IQA NSF** usa nove medições da mesma coleta; **IQA CCME** usa os resultados de 12 meses. O INEA avisa que não são comparáveis. A cor segue
  o NSF e, sem ele, o CCME; a ficha mostra os dois. Nenhum deles diz se a água é própria para banho.
- O cadastro do INEA tem pelo menos uma posição errada na origem (RF0001, Lagoa Rodrigo de Freitas, longitude -43,3924). O painel não corrige.

## No painel

- **Mapa → Hidrologia** (antes "Mar"): três fontes, escolhidas no botão "O que mostrar" da coluna à direita, como no mapa de estações.
  O botão "Camadas" liga e desliga camadas, tipos de ponto e dados atrasados. A legenda fica numa linha presa embaixo do mapa, muda com a fonte e tem
  a versão completa no botão "Legenda". No celular, a ficha do ponto ocupa o lugar dela.
  - Praias: losango verde (própria), vermelho (imprópria) ou cinza (sem classificação). Coleta com mais de 10 dias aparece clara.
  - Rios, lagoas e reservatórios (e baías): quadrado verde (Boa), amarelo (Média/Regular) ou vermelho (Ruim); pequeno e cinza-escuro quando só há
    medições; cinza-claro quando a coleta tem mais de 1 ano.
  - Bacias e rios: as mesmas camadas e a mesma análise da área a montante de Hidrologia → Bacias e rios. Estação sem leitura há mais de 6 h em cinza.
- **Hidrologia → Rios, lagoas e reservatórios:** mapa e lista com busca, tipo e filtro de atrasados, do pior índice para o melhor.
- **Hidrologia → Praias e mar:** o mapa mostra só as praias, com os mesmos botões e a mesma legenda.
- **Detalhe da praia:** pontos a até 1,5 km, com a parcela de boletins "própria" em 12 meses.
- Código: `frontend/src/lib/balneabilidade.ts`, `frontend/src/lib/aguasInteriores.ts`, `components/mapa/MapaHidrologia.tsx`, `components/mapa/CamadaAguas.tsx`,
  `components/mapa/PartesBacias.tsx`, `components/AguasPanel.tsx`.

## Como publicar (nesta ordem)

1. Servidor: `ingestion/seirhi.py`, depois `config/settings.py` e `api/admin_views.py` (os dois últimos podem ter mudanças locais: juntar, não sobrescrever).
2. Cerca de 5 minutos depois, abrir `https://cemadenrj.preserve.rio.br/seirhi-estado.json`. Só seguir se `erros` estiver vazio.
3. Só então publicar o site. Antes disso, a camada de balneabilidade ficaria vazia. Ao publicar, não apagar os três arquivos gerados.

Publicado em 24/12/2026. O servidor de hospedagem alcança `seirhi.inea.rj.gov.br` (primeira leitura às 23h30, sem erros).

---

# Reserva: leitura do boletim em PDF (até 24/12/2026)

Não alimenta mais o painel. O robô do GitHub falhou nas 6 execuções desde 22/12 por não conseguir conectar a `www.inea.rj.gov.br` e agora só roda à mão.
O texto abaixo descreve essa leitura como era.

Resultado: o painel lê o boletim semanal do INEA sozinho e mostra 279 pontos de coleta (própria ou imprópria) no
mapa do Mar e no detalhe de cada praia. Leitura de 21/12/2026: 279 de 279 pontos lidos, 140 próprios e 139 impróprios.

## De onde vem o dado

- Página: https://www.inea.rj.gov.br/ar-agua-e-solo/balneabilidade-das-praias/
- O INEA publica toda semana o **Boletim Semanal de Balneabilidade do Estado do RJ** em PDF (cerca de 35 MB, 16 páginas).
  As páginas 4 a 15 têm 23 mapas com alfinetes: **verde = própria**, **vermelho = imprópria**. Abaixo de cada mapa vem a
  data da "Última Amostragem" daquela região.
- O boletim não tem tabela nem coordenadas. A planilha de dados brutos do portal (`Dados-brutos_Praias_Portal...xlsx`)
  tem os enterococos por código de estação, mas sem coordenadas e parada em 22/10/2026, por isso não serve para a situação semanal.

## Como a leitura funciona

`scripts/balneabilidade/ler_boletim.py`:

1. Acha o link do PDF na página do INEA e baixa.
2. Extrai os mapas (pymupdf) e detecta os alfinetes pela cor (vermelho ~(220,45,55), verde ~(84,138,82)).
3. Reconhece cada mapa pela "impressão digital": tamanho da imagem e posição dos alfinetes. Se menos de 80% dos
   alfinetes do catálogo estiverem no lugar, o mapa inteiro é descartado e aparece em `mapas_nao_lidos`.
4. Lê a cor de cada ponto do catálogo numa janela 5×5 logo acima da ponta do alfinete. Só aceita verde ou vermelho
   claros; qualquer dúvida vira `nao_lidos`. **Nenhum ponto é adivinhado.**
5. Pega a data da "Última Amostragem" de cada mapa pela posição do texto na página.
6. Gera `balneabilidade-inea.json`: `{boletim, url, pdf_modificado, lido_em, fonte, pontos[], nao_lidos[], mapas_nao_lidos[], mapas_no_pdf}`.
   Cada ponto: `codigo, praia, municipio, regiao, lat, lon, propria, data`.

Se o boletim já publicado for o mesmo (mesmo link e mesma data de modificação do PDF), o script não faz nada.

## Catálogo (calibrado uma vez)

`scripts/balneabilidade/catalogo.json` guarda, por mapa: título, tamanho, posições dos alfinetes e, para cada ponto,
nome, município, coordenadas e o pixel onde ler a cor. Foi montado com o boletim de 18/12/2026:

- **Nomes:** cada alfinete foi identificado à mão nos mapas anotados (`calibracao/catalogo_nomes.py`). Os alfinetes da
  legenda ficam de fora. Alfinetes sobrepostos (Itaipu, Pontal de Sernambetiba, Campista, Balneário Lagamar) foram
  separados à mão.
- **Coordenadas:**
  - 16 mapas pela **grade de coordenadas** impressa na borda (latitude e longitude das marcas), com um ajuste de
    similaridade que aceita mapa girado (Paquetá, Unamar, Barra de São João, São João da Barra e São Francisco de
    Itabapoana têm o norte para a direita).
  - 7 mapas sem grade (Paraty, Angra, Mangaratiba/Itaguaí, Ilha do Governador, Araruama, Rio das Ostras, Macaé) por
    **ajuste robusto** entre a posição dos alfinetes e coordenadas conhecidas das praias com o mesmo nome
    (`frontend/public/praias-rj.json` e geocodificação do OpenStreetMap/Nominatim em `calibracao/geocache.json`),
    descartando as referências que não batem.
  - Conferência: nos mapas que têm as duas coisas, grade e ajuste concordam em 0,1 a 0,5 km. Em 3 mapas (Arraial do
    Cabo, Iguaba/São Pedro, São João da Barra) o ajuste errava e a grade corrigiu; a barra de escala impressa confirmou a grade.
  - Atenção: a barra de escala do boletim está errada em pelo menos 2 mapas (Mangaratiba/Itaguaí e Farol de São Tomé);
    por isso ela não é usada no cálculo.
- **Precisão:** as posições são aproximadas (da ordem de 100 a 500 m). O painel avisa isso no balão e no cartão.

### Quando refazer a calibração

Quando o INEA mudar o desenho de um mapa (o GitHub Actions passa a avisar "Mapa não reconhecido"):

1. Baixar o PDF novo e extrair as imagens (`calibracao/detecta.py`, `calibracao/anota.py` geram os mapas anotados com o índice de cada alfinete).
2. Atualizar `calibracao/catalogo_nomes.py` (nomes por índice; `LEG` para a legenda; `Nome|Município` se o município for outro).
3. Rodar `calibracao/geocode.py` (só consulta nomes novos; respeita 1 consulta/s do Nominatim), `calibracao/georef.py`
   (grades em `grade()`; mapas sem grade pelo ajuste) e `calibracao/monta_catalogo.py`.
4. Conferir no mapa e rodar `ler_boletim.py --pdf boletim.pdf --saida pasta` (tem que ler 100% dos pontos).

## Publicação automática

- Workflow `.github/workflows/balneabilidade-inea.yml`: roda às 08h15 e 18h15 (BRT) todos os dias e quando disparado à mão.
- Publica `balneabilidade-inea.json` no branch **`dados-balneabilidade`** (separado do `dados-modelos`, que é sobrescrito
  com force-push) e guarda cada boletim novo em `historico/AAAA-MM-DD.json`, base para estatísticas futuras.
- Se nenhum ponto for lido, o job falha (o GitHub avisa por e-mail) e o painel continua com o último boletim publicado.
- O painel (`frontend/src/lib/balneabilidade.ts`) lê de
  `https://raw.githubusercontent.com/anthonybombeiro/cemaden-rj-rainfall-dashboard/dados-balneabilidade/balneabilidade-inea.json`
  (variável `NEXT_PUBLIC_DADOS_BALNEABILIDADE`). Se não conseguir, usa `/balneabilidade-inea.json` do próprio site.

## No painel

- **Mapa do Mar** (Mapa → Mar e Hidrologia → Praias e mar): losango verde (própria) ou vermelho (imprópria), para não
  confundir com o círculo de risco das praias. Coleta com mais de 10 dias aparece clara e com borda tracejada.
  O balão mostra praia, município, data da coleta e a fonte.
- **Praias e mar, detalhe da praia:** cartão "Balneabilidade · INEA" com os pontos a até 1,5 km da praia escolhida.
- Em Praias e mar, tocar numa praia do mapa (ou num losango) já troca a previsão de baixo para aquela praia.

## Conferência feita em 21/12/2026

- Leitura: 279/279 pontos, nenhuma cor duvidosa, 23/23 mapas reconhecidos, datas de todas as regiões.
- Detector de cor: 319 de 320 alfinetes do boletim classificados igual à cor detectada (o único que falha é um alfinete da legenda).
- Comparação com o app SeaSpot (que também usa o INEA): Flamengo e Botafogo impróprias, Copacabana e Leme próprias,
  boletim de 14/12, igual ao painel.
