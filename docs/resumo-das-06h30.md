# Resumo das condições observadas, das 06h30

Produção → Meteorologia → **Resumo 06h30**. Conta o que aconteceu enquanto só o técnico monitorava. O painel sugere; o técnico escreve, confere e envia. Telas em `modelo-resumo-0630-30-12/` (dados fictícios).

## Regras do usuário (30/12/2026)

* O formulário abre **em branco**. A sugestão fica em um quadro azul separado, e quem a passa para o formulário é o técnico.
* **Noite:** 18h à meia-noite. **Madrugada:** meia-noite às 4h. **Manhã cedo:** 4h às 6h30.
* **Chuva significativa:** 2 mm ou mais no período, em alguma estação da REDEC.
* Sai pelo Telegram **só como texto**, no modelo de sempre, direto ao grupo 00, sem revisão.
* O envio marca o item `resumo_plantao` do checklist, de onde sai a linha do livro de ocorrências.

## Modelo do texto

Tirado de 2.011 mensagens do grupo 00 (04/2021 a 12/2026). Sem emoji, negrito, fonte ou assinatura; nunca traz mm nem km/h; cita REDEC, não município.

    CEMADEN-RJ

    RESUMO DAS CONDIÇÕES METEOROLÓGICAS OBSERVADAS

    Data: 30/12/2026
    Hora: 06h30

    Durante a noite de ontem (29/12), a madrugada e manhã de hoje (30/12), não houve registro de chuva significativa no estado.

* Períodos seguidos com o mesmo resultado vão na mesma frase. A Capital vem sem "REDEC". Da chuva mais forte para a mais fraca.
* **Vento:** nenhuma mensagem de 2025 ou 2026 cita vento (só quatro, em 2021 e 2022). Por isso fica fora do texto sugerido, em uma linha à parte, com "Usar".
* Granizo, raios e nevoeiro o painel não mede: o técnico acrescenta.

## Escolhas nossas, a confirmar

* **Intensidade:** pela hora mais chuvosa da REDEC, na escala única do painel: fraca = "fraca"; moderada = "fraca a moderada"; forte = "moderada a forte"; muito forte = "forte a muito forte". Conta só estação com chuva significativa no período.
* **Vento forte:** rajada de 52 km/h ou mais (classe Forte da tabela Ventos).
* Redes amadoras (Weather Underground) ficam de fora, como na arte dos acumulados. Estação suspensa ou leitura inválida também.
* Período sem nenhuma leitura não vira "não houve chuva": sai do texto e o quadro avisa.
* Envio só do resumo do dia, a partir das 04h. Reenviar é possível; a mensagem anterior continua no grupo e o checklist mantém a primeira hora.
* Se o Telegram falhar, o texto fica salvo e o checklist não é marcado.

## Código

* `core/resumo_observado.py` (regras e frases), `api/resumo_observado_views.py` (`GET/POST /api/resumo-observado/`, `POST …/envio/`), migração `0067_resumo_observado`, testes em `api/test_resumo_observado.py`.
* A migração marca, em Destinos, o grupo cujo nome começa por "00 " e o PainelIntegradoCemadenRJ, que recebe tudo o que o robô envia. Muda-se em Produção → Telegram → Destinos.
* `core/difusao.py` passou a aceitar mensagem sem imagem.
* Site: `Resumo0630.tsx`, `SugestaoResumo.tsx`, `lib/resumoObservado.ts`.

## Falta

* Conferência do usuário e autorização para publicar; primeiro envio real.
* Trazer as mensagens antigas para o Histórico (etapa seguinte).
