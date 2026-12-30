# Estações em acompanhamento

Estações que **não devem ser apagadas** e precisam ser revistas de tempos em tempos, **de preferência a cada 3 meses**.
Cada revisão é anotada no histórico no fim deste arquivo.

## 1. INEA: 6 estações paradas no site do INEA (criadas no painel em 22/12/2026)

Entraram no painel na coleta das 22h16 de 22/12/2026, quando o conector passou a ler as tabelas por região
do site novo do Alerta de Cheias (o `dados.xml` saiu do ar). No site do INEA elas aparecem com a última
leitura antiga. **Decisão do usuário (23/12/2026): não apagar; acompanhar.**

| id no painel | Estação | Município (site do INEA) | Última leitura no site do INEA (em 22/12/2026) |
|---|---|---|---|
| 1705 | GBM Nova Iguaçu | Nova Iguaçu | 10/03/2026 17h30 |
| 1706 | Escola União | Guapimirim | 08/01/2026 14h45 |
| 1707 | Estrada da Conceição | Magé | 20/06/2026 06h30 |
| 1708 | Ponte Tanguá | Tanguá | 04/03/2024 19h30 |
| 1709 | Guapiaçu Cascataí | Cachoeiras de Macacu | 15/09/2020 01h30 |
| 1710 | São Gonçalo | São Gonçalo | 07/10/2026 13h57 |

Desde a 2ª versão do conector (23h35 de 22/12/2026), linha com última leitura de mais de 3 dias não vira
leitura nem cria estação nova. Se alguma delas voltar a transmitir, o painel passa a gravar sozinho.

## 2. INEA: 16 estações sem dado no site novo (mediam até 22/12/2026 10h15)

Mediam normalmente pelo XML antigo e, no site novo, aparecem como "Estação desatualizada" (última leitura
08/01/2026 para a maioria) e "Dado Nulo" na página da estação. Falha do site do INEA, não dado nosso.

Araras, Barão do Rio Branco, Itamarati, LNCC e Alto da Serra (Petrópolis); Eletrobrás e Realengo (Rio de Janeiro);
Cantagalo; Raiz da Serra (Magé); Santo Antônio de Pádua; Japuíba (Cachoeiras de Macacu); Ipiíba (São Gonçalo);
Niterói / BPRV; Haras Vitória (Tanguá/Itaboraí); Duques (Tanguá); Glicério (Macaé).

## Como revisar

1. Site do INEA: tabelas por região em `https://alertadecheias.inea.rj.gov.br/dados/<regiao>.php` (coluna "Última Leitura")
   e o mapa `https://alertadecheias.inea.rj.gov.br/mapa.php` ("Estação desatualizada").
2. Painel: `https://cemadenrj.preserve.rio.br/api/publico/chuva/` (campo `updated_at` das estações `inea`) ou a ficha da estação no Mapa.
3. Anotar abaixo: data da revisão, quais voltaram, quais continuam paradas. **Não apagar estação** sem decisão do usuário.

## Histórico de revisões

- **23/12/2026** — registro inicial (as 6 paradas + as 16 sem dado no site novo).
- **29/12/2026, por volta das 17h30** — o `dados.xml` antigo voltou ao ar (101 estações, leituras até 17h15) e é lido pelo painel desde
  as 15h00; das 22h16 de 22/12 até então, valeram as tabelas por região. A API nova (`api.alertadecheias.com.br`) está fora do ar (erro 502/552).
  - **As 6 paradas:** nenhuma voltou.
  - **Das 16 sem dado:** voltaram Ipiíba, Niterói / BPRV e Haras Vitória. Continuam em 08/01/2026: Araras, Barão do Rio Branco, Itamarati, LNCC,
    Eletrobrás, Realengo, Cantagalo, Raiz da Serra, Santo Antônio de Pádua e Japuíba. Duques parou em 08/12/2026 e Glicério em 28/10/2026.
    Alto da Serra não aparece na fonte.
  - **Outras paradas:** Pico Caledônia (24/08/2026), Yacht Club Lagoa de Cima (28/10/2026) e Haras MZC (27/11/2026).

## 3. ANA: UHE Ilha dos Pombos Barramento (58652000, Carmo) — chuva suspensa desde 24/11/2026

Revisão de 29/12/2026: **manter suspensa**. Até 02/12 a fonte mandava o total acumulado, com quedas falsas; de 03/12 em diante manda a chuva do
intervalo, mas mede muito menos que as vizinhas (UHE Ilha dos Pombos – Rio Paquequer e INMET Carmo):

| Dia | Barramento (mm) | Vizinhas (mm) |
|---|---|---|
| 10/12 | 4,7 | 16,8 e 15,2 |
| 11/12 | 6,5 | 19,6 e 20,6 |
| 13/12 | 0,9 | 18,4 e 16,8 |
| 16/12 | 2,7 | 19,6 e 19,4 |
| 17/12 | 1,7 | 8,8 e 20,4 |
| 19/12 | 5,9 | 5,2 e 6,4 |

Só 19/12 conferiu. Não chove no local desde 21/12: comparar de novo depois da próxima chuva forte.
