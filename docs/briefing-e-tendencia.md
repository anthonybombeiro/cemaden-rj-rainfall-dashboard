# Briefing e tendência no painel (24/12/2026)

Produção → Meteorologia → **Briefing** e **Tendência**. O painel **não envia nada**: monta o texto (e a arte), o técnico copia, envia no grupo e marca como enviado.

## Regras

* **Número:** é o da equipe e quem digita é o técnico (decisão do usuário em 24/12/2026). O painel mostra o maior número já usado no ano (checklist e telas) e avisa, sem impedir, se o número digitado já apareceu. Marcar como enviado exige o número.
* **Briefing:** dois por turno, 18 h (`noite`) e 06 h (`dia`). O das 06 h pertence ao turno que começou na véspera; a data e o ano do número são os do dia em que ele sai (o das 06 h de 1º de janeiro já conta no ano novo).
* **Tendência:** segunda e quinta; pode ser feita em outro dia. Quatro dias a partir do seguinte ao turno; aceita de 1 a 5, sempre seguidos.
* **Uma marca só:** "Marcar como enviado" marca o item do checklist, e marcar, desmarcar ou numerar no checklist atualiza o produto (`core/briefing.py`). A linha do livro de ocorrências sai do checklist, como antes.
* Sem nada salvo, a tela abre preenchida com a sugestão abaixo. Depois de salvo vale o texto da equipe; "Usar os dados do painel" traz a sugestão de novo.

## De onde vem a sugestão

| Campo | Fonte |
|---|---|
| Temperatura e umidade atuais | extremos das últimas 12 h em INMET, REDEMET e Alerta Rio (as redes da planilha de Tmax/Tmin); ficam de fora estações suspensas, leituras suspeitas e temperaturas fora de -5 a 48 °C |
| Chuva atual | maior chuva de 1 h por REDEC, só quando o briefing é o do momento (até 4 h) |
| Cenário futuro | previsão das REDECs e texto geral do dia seguinte ao do turno; à noite a mínima, de manhã a máxima |
| Aviso, ressaca | avisos emitidos que valem no período; avisos da Marinha para o RJ |
| Severidade e riscos | níveis de risco atuais, de moderado para cima |
| Tendência | previsão já cadastrada de cada dia (faixa de temperatura, imagem mais comum, texto geral) |

O painel não sugere os ventos do cenário atual nem o resumo da tendência: são digitados. A tela lista o que falta.

## Modelos

* **Texto do briefing:** segue um briefing de julho de 2025. A forma atual (2026) precisa ser confirmada pela equipe.
* **Texto da tendência:** `docs/protocolos-meteorologia-levantamento.md` §4.4. As três frases finais são as do briefing (a confirmar).
* **Artes:** desenho das que a equipe faz hoje (briefing 1080×1350, uma folha por seção; tendência 1080×1920). A arte da manhã foi derivada da noite. Só aparecem com `NEXT_PUBLIC_MET_EXPERIMENTAL=1` até serem aprovadas.

## Código

* API: `GET/POST /api/briefings/`, `/api/tendencias/` e `POST …/envio/` (`api/briefing_views.py`). Testes: `api/test_briefing.py`.
* Banco: `core/0049_briefing_tendencia` (tabelas novas `Briefing` e `Tendencia`), depois de `0048_item_plantao_instagram`.
* Front: `lib/briefing.ts` (textos), `components/producao/{Briefing,Tendencia}.tsx`, `BarraProduto.tsx`, `useProduto.ts`; artes em `BriefingArte.tsx`, `TendenciaArte.tsx` e `Folhas.tsx`.

## Em aberto

* Numeração automática (o painel sugerir ou preencher o próximo número).
* Aprovação das artes e do texto.
