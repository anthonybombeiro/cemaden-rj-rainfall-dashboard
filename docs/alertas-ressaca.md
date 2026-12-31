# Alerta de ressaca por município (30/12/2026) — EM TESTE, DESLIGADO

Pedido do usuário (30/12/2026): avisos de ressaca ou mar agitado, por praia ou município, para guarda-vidas e Defesas Civis. É a ideia do
SeaSpot que faltava (docs/seaspot-levantamento.md, seção 5, item 3).

## Como funciona

1. **O que dispara:** de hora em hora, o robô consulta a previsão de onda e de vento das próximas 24 h (Open-Meteo, o mesmo do mapa das praias)
   em 90 pontos de praia de 22 municípios do litoral (18 podem gerar alerta; veja "Ficam de fora"). Cada município fica com o pior caso dos seus pontos e ganha um nível, com os
   **mesmos limiares do mapa das praias** (`riscoPraia`, em `frontend/src/lib/condicoesPraia.ts`):
   - **Ressaca / risco alto:** onda ≥ 2,5 m;
   - **Atenção (mar agitado):** onda de 1,5 a 2,5 m, ou vento ≥ 37 km/h (20 nós);
   - **Mar calmo a moderado:** abaixo disso (não gera mensagem).
2. **Sem repetir:** um município só entra numa mensagem nova quando passa a Atenção ou a Alto pela primeira vez, quando sobe de Atenção para Alto,
   ou, se continua no mesmo nível, depois de 24 h (lembrete diário). Quando a previsão volta a mar calmo, o alerta do município se encerra
   (sem mensagem). Todos os municípios novos da mesma passada vão numa mensagem só.
3. **Canal:** Telegram, pelo mesmo robô e pelo mesmo fluxo das outras mensagens com revisão (docs/envio-telegram.md). Tipo novo: **Alerta de
   ressaca** (`ressaca` em `core/difusao.py`), só texto.
4. **Quem revisa:** a mensagem vai **só ao grupo de revisão** marcado para "Alerta de ressaca" em Produção → Telegram → Destinos. Os demais
   grupos só recebem depois de alguém marcar **Aprovado pela direção** e apertar **Divulgar agora**, em Produção → Telegram → Envios e aprovação.
5. **Para quem:** os grupos marcados na coluna de divulgação do "Alerta de ressaca" na mesma tela. Nenhum grupo está no código.
6. **Contexto na mensagem:** aviso de ressaca da Marinha em vigor (se houver) e a última medição da boia RJ-4, se tiver menos de 3 h.

Exemplo de mensagem (valores inventados):

```
⚠️ ALERTA DE RESSACA — previsão para as próximas 24 h
CEMADEN-RJ, 30/12/2026 09:00

🔴 Ressaca / risco alto:
• Rio de Janeiro: ondas até 2,8 m, período 13 s, vento até 40 km/h, pico hoje às 15h

🟡 Atenção (mar agitado):
• Maricá: ondas até 1,7 m, período 9 s, pico amanhã às 11h

Marinha: aviso de ressaca nº 1234/2026 em vigor até 31/12 às 21h
Boia RJ-4 (entrada da Baía de Guanabara), medição das 08:30: ondas de 1,2 m, período 10 s.
Previsão de modelo (Open-Meteo) para os pontos de praia; não substitui a observação dos guarda-vidas no local.
```

## Ficam de fora
- **Araruama, Iguaba Grande, São Pedro da Aldeia e São Gonçalo:** praias de lagoa ou do fundo da Baía de Guanabara. O modelo de ondas devolve o
  mar aberto vizinho e o alerta seria falso (`ABRIGADOS` em `core/ressaca_regras.py`).
- **Costa Verde (Angra, Paraty, Mangaratiba, Itaguaí):** entram, mas o modelo tende a exagerar a onda dentro das baías (já anotado em
  docs/mares-praia.md).

## Ligar (só depois do sim do usuário)
1. Publicar o backend e aplicar a migração `0071_alertas_ressaca`.
2. Conferir pela simulação, que não grava nem envia: `POST /api/admin/run/` com `{"action": "alertas_ressaca"}` mostra o nível de cada município e
   a mensagem que sairia.
3. Em Produção → Telegram → Destinos, marcar o grupo de revisão e os de divulgação do "Alerta de ressaca".
4. No `.env` do servidor: `ALERTAS_RESSACA_LIGADO=1`. A partir daí, a carona no cron de 15 min do INEA roda uma passada por hora.

Desligar: apagar a linha ou pôr `ALERTAS_RESSACA_LIGADO=0`. Cada passada fica registrada em `VerificacaoRessaca` (o que a previsão mostrou e o que
foi feito), e cada município avisado em `AlertaRessaca`.

## Arquivos
- `backend/core/ressaca_regras.py`: limiares, avaliação, decisão de quando avisar e texto (Python puro). Testes: `core/test_ressaca_regras.py`.
- `backend/core/alertas_ressaca.py`: previsão (Open-Meteo em lote), contexto da Marinha e da boia, envio e registro. Testes: `core/test_alertas_ressaca.py`.
- `backend/core/difusao.py`: tipo `ressaca` e envio só de texto (revisão e divulgação).
- `backend/core/data/litoral_pontos.json` e `backend/scripts/gerar_litoral_pontos.py`: pontos de praia por município, de `frontend/public/praias-rj.json`.
- `backend/api/admin_views.py`: ação `alertas_ressaca` (simulação) e carona no cron do INEA.
- Migração `0071_alertas_ressaca` (`AlertaRessaca`, `VerificacaoRessaca`).

## Decisões em aberto (do usuário)
- Limiares: os mesmos do mapa (1,5 m e 2,5 m de onda, 37 km/h de vento) ou outros.
- Canal: só Telegram, ou também e-mail e notificação no celular pelo painel (exigem cadastro de destinatários e, no celular, permissão do navegador).
- Para quem: grupos gerais, ou um grupo por Defesa Civil municipal com só o seu município.
- Revisão: sempre por um técnico antes de divulgar, ou automático para o nível Alto.
- Costa Verde: manter, ou subir o limiar dentro das baías.
- Vento: manter o vento sozinho (37 km/h) como motivo de alerta, ou exigir também onda. Na simulação de 31/12, Itaguaí entrou só pelo vento, com onda de 1,1 m.
