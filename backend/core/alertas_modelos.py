"""Mensagens prontas de alerta com que o painel começa (migração 0069). Depois disso valem as do banco, editáveis em Produção → Alertas → Mensagens prontas.

`validado` = mensagem que a equipe já usa (grupo do Telegram, 2025 e 2026) ou que o usuário mandou. As demais são proposta do painel, marcadas na tela até
alguém conferir. As recomendações do vendaval são as do usuário (30/12/2026); as das outras categorias são proposta."""

FINAIS = "Acompanhar os alertas e as orientações dos órgãos oficiais;\nLigar para a Defesa Civil (199) ou para o Corpo de Bombeiros (193) em situações de emergência."
VENTO = (
    "Evitar áreas próximas a árvores, postes, placas, coberturas, andaimes e estruturas metálicas;\nNão estacionar veículos debaixo de árvores;\nManter portas e janelas fechadas;\n"
    "Evitar deslocamentos desnecessários durante os períodos de vento mais intenso;\nNão tocar em cabos elétricos caídos;\nAcompanhar os alertas e as orientações dos órgãos oficiais;\n"
    "Ligar para o Corpo de Bombeiros pelo número 193 em situações de emergência."
)
CHUVA = (
    "Evitar deslocamentos durante a chuva forte;\nNão atravessar ruas alagadas, a pé ou de carro;\nFicar longe de árvores, postes, placas e cabos elétricos;\n"
    "Com raios, sair de áreas abertas, praias, rios e piscinas;\nObservar sinais de deslizamento em encostas, como trincas, muros inclinados e água barrenta, e sair de casa se aparecerem;\n" + FINAIS
)
GRANIZO = "Procurar abrigo em local coberto e ficar longe de janelas;\nNão se abrigar debaixo de árvores ou de coberturas frágeis;\nParar o veículo em local seguro e coberto;\n" + FINAIS
INUNDACAO = (
    "Sair das áreas baixas e das margens de rios e canais;\nNão atravessar ruas ou pontes alagadas, a pé ou de carro;\nDesligar a energia elétrica se a água ameaçar entrar em casa;\n"
    "Levar documentos e remédios em saco plástico;\nEvitar contato com a água da enchente;\n" + FINAIS
)
DESLIZAMENTO = (
    "Sair das áreas de risco e ir para o ponto de apoio ou outro local seguro;\nObservar trincas no chão e nas paredes, muros e árvores inclinados e água barrenta: são sinais de deslizamento;\n"
    "Avisar vizinhos e ajudar crianças, idosos e pessoas com deficiência;\nNão voltar para casa antes da liberação da Defesa Civil;\n" + FINAIS
)
ENXURRADA = "Sair de rios, cachoeiras e poços de banho e ir para um lugar alto;\nNão atravessar o rio, mesmo com a água baixa;\nObservar água barrenta, folhas e galhos e aumento do barulho: são sinais de cabeça d'água;\n" + FINAIS
CALOR = "Beber água durante o dia, mesmo sem sede;\nEvitar sol e exercícios físicos entre 10h e 16h;\nUsar roupas leves e protetor solar;\nDar atenção a crianças, idosos, doentes e animais;\n" + FINAIS
SECO = "Beber bastante água;\nEvitar exercícios físicos ao ar livre à tarde;\nUmidificar o ambiente;\nNão fazer queimadas;\n" + FINAIS
FRIO = "Usar agasalhos e manter o corpo aquecido;\nDar atenção a crianças, idosos, doentes e pessoas em situação de rua;\nNão usar fogareiro ou braseiro em ambiente fechado;\n" + FINAIS
RESSACA = "Não entrar no mar;\nFicar longe de costões, pedras, mirantes e calçadões atingidos pelas ondas;\nEvitar navegação e pesca;\nEm emergência no mar, procurar o guarda-vidas mais próximo ou ligar para o 193."
FOGO = "Não fazer fogueira, queimada ou queima de lixo;\nNão jogar pontas de cigarro em terrenos ou estradas;\nAo ver fumaça ou fogo, afastar-se e ligar para o 193;\nFechar portas e janelas se houver fumaça;\n" + FINAIS

# nome, categoria, nível, ação ("" = a do nível), descrição, recomendações, SMS, TV, com_sirene, validado
MODELOS = [
    ("Chuva com raios", "Chuvas Intensas", 2, "", "Há previsão de pancadas de chuva moderada a forte, com raios, {periodo}.", CHUVA,
     "Pancadas de chuva moderada a forte com raios {periodo}. Emergência, ligue 199", "Pancadas de chuva moderada a forte com raios ({data})", False, True),
    ("Chuva com raios e rajadas de vento", "Chuvas Intensas", 2, "", "Há previsão de pancadas de chuva moderada a forte, com raios e rajadas de vento, {periodo}.", CHUVA,
     "Pancadas de chuva moderada a forte com raios e rajadas de vento {periodo}. Emergência, ligue 199", "Pancadas de chuva com raios e rajadas ({data})", False, True),
    ("Chuva com possibilidade de granizo", "Chuvas Intensas", 2, "", "Há previsão de pancadas de chuva moderada a forte, com raios, rajadas de vento e possibilidade de granizo, {periodo}.", CHUVA,
     "Pancadas de chuva moderada a forte com raios e rajadas {periodo}. Possibilidade de granizo. Emergência, ligue 199", "Pancadas de chuva com raios, rajadas e granizo ({data})", False, True),
    ("Chuva forte chegando (Cell Broadcast)", "Chuvas Intensas", 4, "Abrigar-se", "Chuva forte, com raios e rajadas de vento, se aproxima de {municipio}. A Defesa Civil orienta a população a se abrigar em local seguro.", CHUVA,
     "DCRJ: Chuva forte acompanhada de raios. Abrigue-se. Emergência 199 e 193", "Chuva forte com raios. Abrigue-se. Ligue 199", False, True),
    ("Rajadas de vento previstas", "Vendaval", 2, "", "Há previsão de rajadas de vento moderado a forte {periodo}.", VENTO,
     "Previsão de rajadas de vento moderado a forte {periodo}. Emergência, ligue 193 ou 199.", "Rajadas de vento moderado a forte ({data})", False, True),
    ("Vento forte chegando (Cell Broadcast)", "Vendaval", 4, "Abrigar-se", "Rajadas de vento forte devem atingir {municipio} nas próximas horas. A Defesa Civil orienta a população a procurar abrigo.", VENTO,
     "ERJ ALERTA para rajadas de vento nas próximas horas. Em caso de Emergência ligue 199, 193, procure ABRIGO", "Rajadas de vento forte. Procure abrigo. Ligue 199", False, True),
    ("Granizo chegando (Cell Broadcast)", "Granizo", 4, "Abrigar-se", "Tempestade com granizo e rajadas de vento se aproxima de {municipio}. A Defesa Civil orienta a população a se abrigar em local coberto.", GRANIZO,
     "ERJ ALERTA: granizo e rajadas de vento em {municipio}. ABRIGUE-SE em local coberto. Emergência 199 e 193", "Granizo e rajadas de vento. Abrigue-se. Ligue 199", False, False),
    ("Tornado (Cell Broadcast)", "Tornado", 5, "Abrigar-se", "Tornado confirmado em {municipio}. Abrigue-se agora, em local fechado e longe de janelas.", GRANIZO,
     "ERJ ALERTA: tornado em {municipio}. ABRIGUE-SE agora em local fechado, longe de janelas. Emergência 199 e 193", "Tornado. Abrigue-se agora. Emergência 199 e 193", False, False),
    ("Risco muito alto previsto", "Inundações", 3, "", "Devido ao alto acumulado de chuva, há risco muito alto de inundações, alagamentos e enxurradas. A Defesa Civil orienta a população a tomar medidas preventivas.", INUNDACAO,
     "Devido ao alto acumulado de chuva, há Risco Muito Alto para inundações, alagamentos e enxurradas. Emergência, ligue 199 ou 193", "Risco muito alto para inundações, alagamentos e enxurradas", False, True),
    ("Rio transbordando em até 2 horas (Cell Broadcast)", "Inundações", 4, "Evacuar", "Provável transbordo do rio {rio}, em {municipio}. A Defesa Civil orienta a população das áreas baixas a ir para local seguro.", INUNDACAO,
     "ERJ ALERTA: risco de inundação do rio {rio} em {municipio}. SAIA das áreas baixas e procure local seguro. Emergência 199 e 193", "Risco de inundação. Saia das áreas baixas. Ligue 199", False, False),
    ("Inundação em curso (Cell Broadcast)", "Inundações", 5, "Evacuar", "Inundação em curso em {municipio}. Saia agora das áreas baixas e vá para um lugar alto e seguro.", INUNDACAO,
     "ERJ ALERTA: inundação em curso em {municipio}. SAIA AGORA das áreas baixas e vá para um lugar alto. Emergência 199 e 193", "Inundação. Saia agora das áreas baixas. Ligue 199", False, False),
    ("Alagamentos na cidade (Cell Broadcast)", "Alagamentos", 4, "Abrigar-se", "Elevado acumulado de chuva em 1 hora em {municipio}, com risco de alagamentos. A Defesa Civil orienta a população a tomar medidas preventivas.", INUNDACAO,
     "DCRJ: Devido às fortes chuvas, há risco de alagamentos em {municipio}. Não atravesse ruas alagadas. Emergência 199 e 193", "Risco de alagamentos. Não atravesse ruas alagadas", False, False),
    ("Cabeça d'água em rio (Cell Broadcast)", "Enxurradas", 4, "Evacuar", "Chuva forte na cabeceira do rio {rio}, em {municipio}, com risco de cabeça d'água. A Defesa Civil orienta os banhistas a sair do rio.", ENXURRADA,
     "ALERTA para risco de Enxurrada (cabeça d'água) no rio {rio}. PREPARE-SE para se retirar dos poços de banho. Emergência 199 e 193", "Risco de cabeça d'água. Saia dos rios. Ligue 199", False, True),
    ("Risco muito alto previsto", "Deslizamentos", 3, "", "Devido ao alto acumulado de chuva, há risco muito alto de deslizamentos. A Defesa Civil orienta quem mora em área de risco a ficar atento e a se preparar para sair.", DESLIZAMENTO,
     "Devido ao alto acumulado de chuva, há Risco Muito Alto para deslizamentos. Fique atento às encostas. Emergência, ligue 199 ou 193", "Risco muito alto para deslizamentos. Ligue 199", False, False),
    ("Mobilização de sirene (Cell Broadcast)", "Deslizamentos", 4, "Evacuar", "Elevado acumulado de chuva na região de {bairro}, em {municipio}, com risco de deslizamentos. A Defesa Civil orienta a população das áreas de risco a ir para o ponto de apoio.", DESLIZAMENTO,
     "ERJ ALERTA deslizamentos em {municipio} ({bairro}). Evite areas de risco. FIQUE ATENTO e procure o PTO APOIO {ponto}", "Risco de deslizamentos. Vá ao ponto de apoio. Ligue 199", True, True),
    ("Área de risco sem sirene (Cell Broadcast)", "Deslizamentos", 4, "Evacuar", "Elevado acumulado de chuva na região de {bairro}, em {municipio}, com risco de deslizamentos. A Defesa Civil orienta a população das áreas de risco a ir para local seguro.", DESLIZAMENTO,
     "ERJ ALERTA: risco de deslizamentos em {municipio} ({bairro}). SAIA das áreas de risco e procure local seguro. Emergência 199 e 193", "Risco de deslizamentos. Procure local seguro. Ligue 199", False, False),
    ("Deslizamentos ocorrendo (Cell Broadcast)", "Deslizamentos", 5, "Evacuar", "Deslizamentos em curso na região de {bairro}, em {municipio}. Saia agora das áreas de risco.", DESLIZAMENTO,
     "ERJ ALERTA: deslizamentos ocorrendo em {municipio} ({bairro}). SAIA AGORA e procure local seguro. Emergência 199 e 193", "Deslizamentos. Saia agora das áreas de risco. Ligue 199", False, False),
    ("Umidade abaixo de 30%", "Baixa Umidade do Ar", 2, "Evitar", "A umidade do ar pode ficar abaixo de 30% {periodo}.", SECO,
     "Umidade do ar pode ficar abaixo de 30% na tarde de hoje ({hoje}). Evite exercícios físicos ao ar livre a tarde e hidrate-se", "", False, True),
    ("Temperaturas elevadas", "Onda de Calor", 2, "Evitar", "Há previsão de temperaturas elevadas {periodo}.", CALOR, "Há previsão de temperaturas elevadas {periodo}. Hidrate-se. Emergência, ligue 193", "", False, True),
    ("Temperaturas baixas", "Onda de Frio", 2, "Preparar", "Há previsão de temperaturas baixas {periodo}.", FRIO, "Há previsão de temperaturas baixas {periodo}. Agasalhe-se e cuide de crianças e idosos. Emergência, ligue 193", "", False, False),
    ("Ressaca", "Ressaca", 2, "Evitar", "Há previsão de ressaca, com ondas altas na orla, {periodo}.", RESSACA,
     "Previsão de ressaca {periodo}. EM CASO DE EMERGÊNCIA: Procure imediatamente um guarda-vidas. Ligue 193", "", False, True),
    ("Risco de incêndio em vegetação", "Incêndio Florestal", 2, "Evitar", "Há risco elevado de incêndio em vegetação {periodo}, por causa do tempo seco.", FOGO, "Risco elevado de incêndio em vegetação {periodo}. Não faça fogueiras nem queimadas. Emergência, ligue 193", "", False, False),
]


def semear(AlertaModelo) -> int:
    """Cria as mensagens iniciais se a tabela estiver vazia."""
    if AlertaModelo.objects.exists():
        return 0
    chaves = ("nome", "categoria", "nivel", "acao", "descricao", "recomendacoes", "texto_sms", "texto_tv", "com_sirene", "validado")
    AlertaModelo.objects.bulk_create([AlertaModelo(ordem=i, **dict(zip(chaves, m))) for i, m in enumerate(MODELOS)])
    return len(MODELOS)
