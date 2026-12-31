# O que falta ou precisa de acerto no painel

Resultado da comparação entre os grupos do Telegram e o painel, em 30/12/2026. É proposta: a ordem é do usuário. Números e modelos em [produtos-da-equipe.md](produtos-da-equipe.md).

## Falta fazer

1. **Registro dos alertas à população (SMS, TV e Cell Broadcast).** Hoje o painel guarda só a frase do livro. Falta: texto enviado, nível, categoria, vigência e município, consulta por período e a lista do dia do Defesa Civil Alerta pronta. Os 908 alertas desta pasta podem entrar como histórico.
2. **Mensagens de sirene prontas.** Toque, mobilizada, desligada e teste, a partir do estado que o painel já lê. O painel já guarda cada mudança de estado (`AlertEvent`) e o Resumo 24h conta por município; faltam a consulta por período e o texto pronto.
3. **Boletim extraordinário.** Próximo produto combinado. Depende dos itens 1 e 2 para trazer sozinho alertas e sirenes; riscos e acumulados já existem.
4. **Resumo das 06h30.** Texto no modelo da equipe, a partir da chuva e do vento medidos. Pronto em 30/12/2026, não publicado (`docs/resumo-das-06h30.md`).
5. **Boletim especial, boletim hidrológico, previsão por regiões hidrográficas e roteiro de vídeo da tendência.**
6. **Alertas e cenário de risco do Cemaden nacional.** Antes, confirmar se há fonte que o painel possa ler.
7. **Raios.** Depende de fonte e de licença. É o print mais enviado que o painel não substitui.

## Precisa de acerto

- **Informativos antigos sem texto:** 1.818 vieram da planilha sem o texto; o grupo tem 1.279 números que podem completar.
- **Numeração do briefing e da tendência:** o painel já mostra número repetido; falta avisar número pulado. O informativo já avisa.
- **Avisos de risco e severidade:** seguem em teste, por REDEC; a equipe divulga também por município.
- **INMET, Marinha e INEA:** falta o texto pronto para enviar e, no INMET, guardar o histórico.
- **Nota hidrológica:** falta o envio ao Telegram.
- **Suporte da Meteorologia** (modelos e contador de caracteres do SMS): pronto, só local, aguarda o OK.

## Cuidados

- As conversas e as escalas da equipe ficam fora do repositório e de qualquer importação.
- Toda importação passa por simulação e conferência antes de gravar.
- O painel não dispara alerta: só registra e prepara o texto.
