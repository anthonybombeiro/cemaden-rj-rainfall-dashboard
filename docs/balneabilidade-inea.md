# Balneabilidade do INEA no painel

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

## Por onde o robô baixa o PDF

O robô do GitHub nunca conseguiu conectar a `www.inea.rj.gov.br`: as 6 execuções de 22 a 25/12/2026 pararam por tempo
esgotado ao abrir a conexão. Por isso há dois caminhos, nesta ordem:

1. **Direto do INEA**, com espera de 30 s.
2. **Cópia no servidor do painel**, em `https://cemadenrj.preserve.rio.br/balneabilidade/` (`boletim.pdf` e `estado.json`).
   Quem baixa é `backend/ingestion/balneabilidade.py`, de carona no cron de Niterói: confere o INEA a cada 6 h (1 h depois de
   uma falha) e só baixa o PDF quando ele muda. Não precisa de cron, segredo, migração nem biblioteca nova.

O robô confere se a cópia chegou inteira (SHA-256) e a recusa se o servidor estiver há mais de 3 dias sem falar com o INEA.
Para saber se o servidor alcança o INEA, abra `estado.json`: `verificado_em` é a última vez que deu certo e `erro` é o
motivo da última falha.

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
