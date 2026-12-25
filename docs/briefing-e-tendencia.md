# Panorama, briefing e tendência no painel (24 e 25/12/2026)

Produção → Meteorologia → **Panorama**, **Briefing** e **Tendência**. O painel **não envia nada**: monta o texto e as artes; a equipe confere, copia, envia e marca como enviado.

## Panorama meteorológico (previsão de curto prazo)

Estrutura definida pelo usuário em 25/12/2026. É do meteorologista e serve sozinho, como nowcasting, ou dentro do briefing.

* Horários fixos: **06 h** (vale até as 18 h) e **18 h** (vale até as 06 h). "Outro horário" abre um panorama com início e fim livres, de até 24 h.
* **Cenário atual:** o momento e o que acabou de acontecer. De manhã, a madrugada; no resto do dia, as últimas 3 h. **Cenário futuro:** do início ao fim da validade.
* Abre preenchido pelo painel; "Validar" grava com nome e hora. O briefing do mesmo horário copia o texto.

| Campo sugerido | Fonte |
|---|---|
| Temperatura e umidade atuais | extremos das últimas 12 h em INMET, REDEMET e Alerta Rio; ficam de fora estações suspensas, leituras suspeitas e temperaturas fora de -5 a 48 °C. Antes do meio-dia, a mínima; depois, a máxima |
| Chuva recente | três maiores acumulados do período, um por município, com as mesmas estações da arte dos acumulados |
| Chuva de agora | maior chuva de 1 h por REDEC, só até 4 h do início |
| Cenário futuro | previsão das REDECs e texto geral do dia em que a validade termina; mínima se virar a noite, senão a máxima |

Os ventos do cenário atual são digitados.

## Briefing

Reúne o que vale nas 12 h seguintes, nesta ordem. Seção sem texto não entra.

| Folha | Quem valida | De onde vem |
|---|---|---|
| Cenário atual e cenário futuro | meteorologista (no Panorama) | panorama do mesmo horário |
| Aviso de ressaca | meteorologista | avisos da Marinha que valem em algum momento das 12 h |
| Aviso meteorológico | meteorologista | avisos emitidos que valem no período |
| Risco de incêndio florestal (mapa) | meteorologista | risco por REDEC, de moderado para cima |
| Severidade meteorológica (mapa) | meteorologista | severidade por REDEC, de moderada para cima |
| Risco hidrológico (mapa) | hidrólogo | moderado por REDEC; alto e muito alto com os municípios |
| Hidrologia: próximas horas | hidrólogo | texto digitado |
| Rios com transbordo | hidrólogo | estações com leitura de até 3 h na cota de transbordo ou acima |
| Risco geológico (mapa) | geólogo | municípios de moderado para cima |
| Geologia: próximas horas | geólogo | texto digitado |

* **Ressaca:** o começo vem do "A PARTIR DE DDHHMMZ" do boletim (UTC, convertido); sem isso, vale desde a emissão. Entra do primeiro briefing cujas 12 h alcançam o começo até o último antes do fim.
* **Validação por área:** cada área grava só a sua parte (`Briefing.partes`), com nome e hora; as outras não são tocadas. Sem validação, a parte acompanha o painel. Se o painel mudar depois, a tela avisa. Só valida quem edita a área (`docs/tipos-de-acesso.md`): meteorologista, hidrólogo, geólogo ou, nas três, o técnico em meteorologia e o administrador. Número, envio, panorama e tendência são da Meteorologia; os demais só consultam.
* **Marcar como enviado** exige o número, avisa o que não foi validado (sem impedir) e guarda tudo como saiu. "Desfazer" volta ao vivo o que ninguém validou.
* **Mapa:** cinza = a fonte não informa o nível. Na hidrologia, REDEC em alto com municípios listados não pinta os outros municípios dela.
* **Texto:** mais de 12 municípios no mesmo nível viram "N municípios nas regiões…"; os nomes ficam no mapa.

## Número e checklist (briefing e tendência)

* O número é o da equipe e quem digita é o técnico (decisão do usuário em 24/12/2026). O painel mostra o maior já usado no ano e avisa, sem impedir, se repetir.
* O briefing das 06 h pertence ao turno que começou na véspera; a data e o ano do número são os do dia em que ele sai.
* A marca de enviado é a mesma do checklist, nos dois sentidos, e a linha do livro de ocorrências sai dela.

## Tendência

Segunda e quinta; pode ser feita em outro dia. Quatro dias a partir do seguinte ao turno; aceita de 1 a 5, sempre seguidos. Os dias com previsão cadastrada vêm preenchidos; o resumo é digitado. **Será revista com o usuário depois do briefing.**

## Modelos

* **Texto do briefing:** cabeçalho e fechamento de um briefing de julho de 2025, na ordem definida em 25/12/2026.
* **Texto da tendência:** `docs/protocolos-meteorologia-levantamento.md` §4.4. As frases finais são as do briefing (a confirmar).
* **Artes do briefing:** 1080×1350, carrossel, no modelo aprovado para o aviso e os acumulados (`ArteComum.tsx`), a pedido do usuário em 25/12/2026. O das 06 h tem faixa laranja e sol ("Manhã"); o das 18 h, faixa azul e lua ("Noite"). Nos mapas, cada nível vira etiqueta colorida; linha escrita fora do formato "Risco ALTO: …" sai como foi digitada.
* **Arte da tendência:** 1080×1920, ainda no desenho antigo; será refeita na revisão da tendência.
* A letra se ajusta e o texto nunca é cortado. As artes só aparecem com `NEXT_PUBLIC_MET_EXPERIMENTAL=1` até serem aprovadas.

## Código

* API: `/api/panoramas/`, `/api/briefings/`, `/api/briefings/<met|hidro|geo>/`, `/api/tendencias/` e `POST …/envio/` (`api/briefing_views.py`). Regras: `core/panorama.py` e `core/briefing.py`. Testes: `api/test_briefing.py`.
* Banco: `core/0057_briefing_tendencia` (tabelas novas `PanoramaMeteorologico`, `Briefing` e `Tendencia`), depois de `0056_pendencia_tecnica`.
* Front: `lib/briefing.ts` (textos e ordem das folhas), `components/producao/{Panorama,Briefing,Tendencia}.tsx`; artes em `BriefingArte.tsx`, `MapaRiscoBriefing.tsx`, `TendenciaArte.tsx` e `Folhas.tsx`.

## Em aberto

* Aprovação das artes e do texto.
* Revisão da tendência.
* Numeração automática.
