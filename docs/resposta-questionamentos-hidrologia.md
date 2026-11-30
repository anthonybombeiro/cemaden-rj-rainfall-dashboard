# Resposta aos questionamentos sobre o monitoramento hidrológico

Levantamento feito em 29/11/2026 a partir do que o painel CEMADEN-RJ tem hoje em produção. **Nada foi implementado para este documento**: é só diagnóstico do que existe, do que existe em parte e do que não existe.

Legenda: ✅ atende · 🟡 atende em parte · ❌ não temos hoje

| # | Questionamento | Situação |
|---|---|---|
| 1 | Níveis atuais dos rios e tendência de elevação ou redução | ✅ |
| 2 | Cotas de atenção, alerta, inundação e transbordamento | ✅ para as estações do INEA/CPRM; 🟡 para as demais |
| 3 | Tempo estimado de propagação das ondas de cheia | ❌ (há base de dados para estimar) |
| 4 | Localização de barragens e hidrelétricas, com condições operacionais | 🟡 |
| 5 | Manchas de inundação e estimativa da população exposta | ❌ (só o Google Flood Hub, em eventos de grande porte) |
| 6 | Histórico de inundações dos últimos dez anos | ❌ |
| 7 | Municípios e comunidades que poderão ser atingidos nas próximas horas | 🟡 (municípios sim; comunidades não) |

---

## 1. Níveis atuais dos rios e tendência de elevação ou redução — ✅

- **Aba Hidrologia → Monitoramento dos rios**: tabela por REDEC e por rio, com o nível atual (em metros), a série das últimas horas (1 h, 2 h, 3 h… até 12 h; 24 h e 48 h também) e a **tendência** (sobe, desce ou estável, com a variação em cm em relação a 3 h antes).
- Cobre estações automáticas do **INEA** e da **ANA** (cerca de 175 estações com dado nos últimos 7 dias), incluindo as estações de usinas (UHE, PCH, CGH, UEL, UGH), que também mostram **vazão (m³/s)**, com alternância Nível/Vazão e tendência da vazão.
- A tabela tem filtro por REDEC (várias ao mesmo tempo) e botão **Compartilhar**, que gera a imagem e o texto para WhatsApp/Telegram, escolhendo REDECs, rios e estações.
- Atualização: INEA a cada 15 min; ANA em rodízio (cerca de 1 h por estação).
- **Limite:** estações manuais (leitura de régua pela COMDEC ou Defesa Civil) ainda não entram; está previsto para depois.

## 2. Cotas de atenção, alerta, inundação e transbordamento — ✅ / 🟡

- Cada estação pode ter cota de **atenção, alerta, inundação (transbordo) e extrema**, cadastradas no sistema e editáveis pelo Admin. A célula do nível é pintada pela cota atingida (normal, atenção, alerta, transbordo, extrema), e a coluna "Transb." mostra a cota de transbordamento.
- As cotas vieram das planilhas oficiais do INEA/CPRM e foram conferidas com o site do INEA (67 estações casadas).
- **Lacunas, para dizer com franqueza:**
  - Há estações do INEA **sem cota definida** na planilha de origem (por exemplo Capela Mayrink, Duas Barras, Quizanga, Soarinho, Tatu); aparecem sem pintura.
  - As estações da **ANA** recém-incluídas (Paraibuna, usinas) **não têm cotas de alerta** cadastradas. Aparecem só com o nível e a tendência. Se a ANA, o INEA ou o CPRM fornecerem esses valores, o cadastro é rápido.
  - Em época seca, algumas estações apareceram em "atenção" por diferença de referência do zero da régua; a validação de cota por cota continua em aberto.
- O sistema também gera **sugestão** de Nível de Monitoramento a partir da cota (atenção → NM 1; alerta → NM 2; transbordo ou extrema → NM 3) e o rascunho do **informe operacional de hidrologia** ("Nowcasting da hidrologia", por município, no modelo da REDEC 10). Ambos são sugestão; a decisão é do plantão.

## 3. Tempo estimado de propagação das ondas de cheia — ❌

Hoje o painel **não calcula nem exibe** o tempo de propagação entre pontos do rio.

O que já existe e serviria de base:
- Séries horárias de nível e vazão de estações em sequência no mesmo rio (por exemplo, no Paraíba do Sul e no Paraibuna: Sobragi, Monte Serrat, Santa Fé, Três Rios, Itatiaia, Volta Redonda…).
- A previsão de **vazão do Google Flood Hub** em pontos de rio (modelo do Google, sem relação com o nosso cálculo).

O que seria possível construir:
- **Estimativa empírica** do atraso entre estação de montante e de jusante, comparando os picos passados (correlação entre as séries). Vale como estimativa, com margem de erro, e melhora conforme o histórico cresce.
- Para rios sem histórico suficiente, usar valores de referência informados pela hidrologia (estudos do INEA/ANA ou experiência da equipe) e cadastrá-los por trecho.

## 4. Localização de barragens e hidrelétricas, com condições operacionais — 🟡

- **Localização:** as estações de usina da ANA (UHE, PCH, CGH, UEL, UGH) aparecem com coordenadas no mapa e na tabela de rios (por exemplo Funil, Santa Cecília, Ilha dos Pombos, Simplício, Santa Fé I, Monte Serrat, Paciência).
- **Condição operacional (parcial):** para essas estações temos **nível e vazão** medidos (montante/barramento e jusante). Isso mostra se há aumento de vazão, mas **não** é informação operacional completa.
- **Não temos hoje:** volume útil do reservatório, nível de operação, vazão turbinada e vertida, defluência programada, e comunicações dos operadores (ONS, concessionárias). Também não há um cadastro de barragens (por exemplo, do cadastro nacional da ANA) com classe de risco e dano potencial.
- **Caminho possível:** a ANA publica dados de reservatórios (SAR) e de segurança de barragens; o ONS publica dados de operação. Precisa de levantamento e de avaliar o que é aberto e o que depende de convênio.

## 5. Manchas de inundação e estimativa da população exposta — ❌ / 🟡

- **Não temos** mapas de mancha de inundação por tempo de retorno nem cruzamento com população (setores censitários, edificações) no painel.
- **O que existe (limitado):** o **Google Flood Hub** está integrado, e o mapa mostra áreas de "inundação significativa" e "chuva repentina" com área (km²) e população **estimada pelo Google**, mas só quando o Google emite o evento (hoje nenhum no RJ). Os "mapas de inundação" do Google (`inundationMapSet`) ainda não foram integrados.
- **Caminho possível:** usar manchas já produzidas por órgãos oficiais (INEA, CPRM/SGB nas cartas de suscetibilidade e de áreas de risco, ANA, defesas civis municipais) e cruzar com a grade de população do IBGE (Censo 2022) para estimar a população por polígono. Depende de obter os arquivos geográficos oficiais; o cruzamento em si é viável.

## 6. Histórico de inundações dos últimos dez anos — ❌

- O painel guarda leituras das estações desde que as fontes foram integradas (**a partir de setembro/2026**), e o histórico de validação do Flood Hub começou em 16/10/2026. **Não há 10 anos de dados de nível nem um registro de eventos de inundação.**
- O sistema tem o histórico de **previsões do tempo** desde 2010 e dos informativos meteorológicos, mas isso não é registro de inundação.
- **Fontes possíveis para montar o histórico:**
  - Séries históricas de nível e vazão da **ANA (HidroWeb)**, acessíveis pelo serviço que o painel já usa.
  - Dados do **INEA** (séries das estações e registros de cheias).
  - Registros de ocorrência da Defesa Civil do estado (REDEC/COMDEC) e o L.O. do CEMADEN-RJ.
  - Banco de desastres do **S2iD** (Defesa Civil Nacional) e do **Atlas Digital de Desastres**, que trazem decretos e danos por município.
- Com as séries da ANA e do INEA, seria possível listar os dias em que cada estação passou das cotas de alerta ou transbordo nos últimos 10 anos, onde a série existir.

## 7. Municípios e comunidades que poderão ser atingidos nas próximas horas — 🟡

- **Municípios — o que temos:**
  - Cada estação está ligada a um município e a uma REDEC; o painel mostra quais já estão em cota de atenção, alerta, transbordo ou extrema, e a tendência.
  - O **Nível de Monitoramento por município** (NM 0 a 5) e os **mapas de risco hidrológico** (por município, emitidos pela Defesa Civil-RJ) mostram onde há risco previsto.
  - O **Flood Hub** traz previsão de vazão em pontos do rio, em dias à frente, e o **informe operacional** (Nowcasting da hidrologia) lista os municípios com estação em alerta.
- **Municípios — o que falta:** uma regra que indique, a partir de uma estação de montante que está subindo, **quais municípios a jusante** serão atingidos e **em quantas horas**. Isso depende do item 3 (propagação) e de um cadastro de "o que fica a jusante de cada estação".
- **Comunidades:** **não temos** cadastro de comunidades ou áreas de risco por estação. Dependeria de dados das defesas civis municipais e do mapeamento oficial de áreas de risco (SGB/CPRM, municípios) e da definição de qual estação serve de referência para cada comunidade.

---

## Resumo para a resposta

**O que já podemos afirmar:** monitoramos em tempo quase real o nível e a vazão de cerca de 175 estações do INEA e da ANA no estado, com tendência, cotas de referência (onde existem), alertas por município, informe operacional e compartilhamento de imagem e texto para a REDEC e a Defesa Civil.

**O que ainda não temos e dá para construir:** estimativa de tempo de propagação (com os dados que já coletamos), integração de dados de reservatórios (ANA/ONS), histórico de cheias a partir das séries da ANA e do INEA, e cruzamento de manchas oficiais com a população do IBGE.

**O que depende de dados externos ou de definição da equipe:** cotas das estações da ANA, mapas de mancha de inundação, cadastro de comunidades em risco e informações operacionais das usinas.
