# Alertas à população pela Idap, pontos de apoio e protocolo das sirenes

Situação: em teste, não publicado. Telas em **Produção → Alertas à população** e **Geologia → Pontos de apoio** e **Protocolo das sirenes**. Migração `0069_alertas_idap`, depois da `0068_boletim_extraordinario`.

O painel **prepara, aprova e registra**. Quem envia é o especialista, no portal da Idap. O painel não guarda senha da Idap e não dispara alerta.

## 1. A plataforma

- **O que é.** A Idap (Interface de Divulgação de Alertas Públicos) é do Ministério da Integração e do Desenvolvimento Regional (MIDR). O Cenad (Centro Nacional de Gerenciamento de Riscos e Desastres) administra. Estados e municípios preenchem um alerta só, e a plataforma distribui [1].
- **Canais.** SMS (cadastro do CEP pelo 40199), TV por assinatura, WhatsApp, Telegram, Google e Defesa Civil Alerta, que é o Cell Broadcast [1].
- **Formato.** Cada alerta segue o padrão internacional CAP. Por isso o portal pede severidade, urgência, confiança e ação, e mudança em alerta já enviado é uma **atualização** do mesmo alerta.
- **Acesso.** Em 19 e 20/06/2026 houve um incidente cibernético, com alertas falsos, e o acesso externo foi bloqueado [3]. Voltou por VPN e conta gov.br: Sul em 03/07, Sudeste e Amazonas em 24/07/2026, só para as defesas civis estaduais [4, 5]. Daí a decisão de o painel não tentar enviar.
- **Severo e Extremo no celular.** O Severo não toca no modo silencioso e pode ser desligado pela pessoa. O Extremo toca mesmo no silencioso e não pode ser desligado [2].
- **Municípios.** Para enviar Cell Broadcast por conta própria, o município precisa cumprir requisitos de capacidade, com plano de contingência em dia e revalidação a cada seis meses [6].

### O que o portal pede

| Campo | Opções |
|---|---|
| Categoria | As oito principais: Alagamentos, Chuvas Intensas, Deslizamentos, Enxurradas, Granizo, Inundações, Tornado, Vendaval. As demais em "Mostrar todas" |
| Severidade | Baixa, Moderada, Alta, Muito alta |
| Urgência | Passado, Imediato, Esperado, Futuro |
| Confiança | Improvável, Possível, Provável, Observado |
| Ação necessária | Abrigar-se, Evacuar, Preparar, Executar, Evitar, Observar, Retornar à normalidade, Nenhuma Ação |
| Vigência | Início (ou "Agora") e fim |
| Localização | UF, município ou desenho no mapa; área segura, se houver |
| Textos | Descrição, recomendações, mensagem do SMS e do Cell Broadcast (mesma caixa, 146 caracteres) e mensagem da TV (62) |

A mensagem que a equipe manda ao grupo de aprovação não traz severidade, urgência, confiança, ação nem canais. Quem envia deduzia. O painel passa a escrever esses campos no pedido.


**Escolha de datas (31/12):** a Lista do dia e as Mensagens prontas usam a mesma barra das outras telas (dia anterior, data, próximo, Hoje e Histórico). Nas Mensagens prontas, o dia escolhido mostra o que o CEMADEN-RJ enviou, com texto para copiar; as mensagens prontas aparecem no dia de hoje. O Histórico lista os dias com envio (`/api/producao/historico/?tipo=alertas` ou `alertas_dca`, sem simulados).

## 2. Regras que o painel aplica

Fontes: Portaria MIDR nº 2.458/2026 e PLANCON 2026/2027 (`docs/plancon-2026-2027-adequacao-portaria-2458.md`).

| Nível | Severidade | Urgência | Confiança | Ação | Canais sugeridos |
|---|---|---|---|---|---|
| NM 2 Moderado | Moderada | Esperado | Provável | Preparar | SMS |
| NM 3 Alto | Alta | Esperado | Provável | Preparar | SMS |
| NM 4 Severo | Muito alta | Esperado | Observado | Abrigar-se | SMS e Cell Broadcast |
| NM 5 Extremo | Muito alta | Imediato | Observado | Evacuar | SMS e Cell Broadcast |

**Impede pedir a aprovação:** campo do portal vazio; texto acima do limite; trecho entre colchetes por completar; vigência acima de 24 horas; NM 2 ou NM 3 por TV ou Cell Broadcast, ou com a combinação que faz a Idap marcar o Cell Broadcast sozinha (Muito alta com Abrigar-se, Evacuar ou Executar); Severo ou Extremo com impacto em mais de 2 horas, ou para umidade, calor, frio, ressaca e estiagem.

**Só avisa:** Severo ou Extremo sem área delimitada, sem gatilho, sem população exposta, sem ação de autoproteção na mensagem ou sem o horário do aviso à COMDEC e à REDEC; município que envia pela própria conta; data no texto fora da vigência. Não impede porque, na urgência, quem aprova decide.

**Autônomos:** o que estiver marcado em Contatos. Sem nenhum marcado, vale a lista do PLANCON: Angra dos Reis, Petrópolis e Rio de Janeiro.

## 3. O alerta no painel

1. **Ponto de partida.** A tela mostra o que o painel vê: recomendação de mobilização das últimas 6 horas, risco alto ou muito alto e aviso meteorológico em vigor. Um clique abre o alerta com tipo, nível, municípios e vigência. Também dá para começar em branco.
2. **Mensagem pronta** (quadro azul). Como no panorama: nada entra sozinho. "Preencher o que está vazio" completa; "Usar" leva um campo; "Desfazer" volta. Em deslizamento com sirene, usa a mensagem de mobilização e oferece os pontos de apoio da área.
3. **Aprovação.** Gera o texto do grupo, agora com todos os campos. Quem aprova pode aprovar ou devolver no painel. Se a resposta veio no Telegram, registra-se o nome de quem aprovou. Mudar o alerta depois de aprovado pede nova aprovação.
4. **Envio.** O painel lista os campos na ordem do portal, com botão de copiar nos textos. Depois, registra-se o horário e o número do alerta.
5. **Depois.** Encerrar, atualizar (novo alerta ligado ao anterior), duplicar para outro município ou desfazer o registro.

O envio registrado entra no livro de ocorrências e no boletim extraordinário. Simulado não entra nas contas.

**Lista do dia:** total de Cell Broadcast por nível, categoria e município, pronta para copiar. **Consulta:** período, município, canal, categoria, órgão e texto, com totais e planilha.

**Quem pode** (a confirmar com o usuário): preparar e registrar, os especialistas, o técnico em Meteorologia e o administrador; aprovar, o administrador e o oficial de ligação.

### Mensagens prontas

São 22, em `core/alertas_modelos.py`, editáveis na tela. Doze vêm de textos que a equipe já enviou. Dez foram propostas pelo painel e aparecem como "Proposta: conferir" até alguém marcar "Está certa". Campos trocados sozinhos: `{periodo}`, `{data}`, `{hoje}`, `{amanha}`, `{municipio}`, `{bairro}`, `{rio}`, `{ponto}`.

### Histórico

`python manage.py importar_alertas arquivo.json` simula; com `--gravar`, grava. Repetir não duplica. O arquivo junta as duas planilhas de controle da equipe com os textos do grupo do Telegram e **não entra no repositório**. Ficam fora os registros que a Idap mostra como salvos ou excluídos. O que só existe no Telegram aparece na consulta, mas não nos totais.

## 4. Pontos de apoio e protocolo das sirenes

- **Fonte:** Protocolo Unificado das Sirenes 2026/2027 (v03). O texto geral está na tela; o que é de cada município vem do banco.
- **Pontos de apoio e sirenes:** ver no mapa e na lista, filtrar, editar, acrescentar, tirar da lista e baixar planilha. O que ficou em dúvida no anexo aparece em "Conferir com o município".
- **Protocolo:** etapas, gatilhos por grupo, desligamento, retorno à normalidade, o que a sirene fala e rotinas. Escolhido o município, aparecem os gatilhos dele e as respostas do anexo, editáveis.
- **Termo:** "retorno à normalidade". "Desligar" é outra etapa: só tira o som.
- **Carga:** `python manage.py importar_pontos_apoio arquivo.json [--gravar]`. Município que já tem dados é pulado, para não apagar o que a equipe editou.
- **Dados pessoais:** o nome do responsável fica cifrado, com a chave dos contatos, e não aparece na lista, no histórico nem na planilha. Telefone é recusado: fica em Contatos. **O arquivo não entra no repositório.**

## 5. Código

| Parte | Onde |
|---|---|
| Regras, textos, sugestão, situações, importação | `backend/core/alertas_idap.py` |
| Mensagens iniciais | `backend/core/alertas_modelos.py` |
| Pontos, sirenes e protocolo | `backend/core/pontos_apoio.py` |
| Rotas | `backend/api/alertas_views.py`, `backend/api/pontos_apoio_views.py` |
| Permissões | áreas `alertas` e `alertas_aprovar` em `backend/api/permissoes.py`; pontos e protocolo na área `geologia` |
| Telas | `frontend/src/components/producao/alertas/`, `frontend/src/components/geologia/` |
| Testes | `backend/api/test_alertas.py` |

## 6. Para publicar

Depende de autorização escrita do usuário (o PR 47 já está no ar). Aplicar a migração `0069`, conferir a chave dos contatos no servidor e rodar os dois comandos de importação, primeiro sem `--gravar`.

## Fontes

1. MIDR, 15/02/2023: <https://www.gov.br/mdr/pt-br/noticias/conheca-a-interface-de-divulgacao-de-alertas-publicos-idap>
2. Agência Gov, 03/2026: <https://agenciagov.ebc.com.br/noticias/202603/defesa-civil-alerta-mais-de-dois-mil-alertas-enviados-por-meio-de-tecnologia-de-ponta>
3. Jornal Portal Leste, 06/2026: <https://jornalportaleste.com.br/2026/06/midr-apura-incidente-cibernetico-que.html>
4. Central Sul de Notícias, 07/2026: <https://centralsuldenoticias.com/noticia/a-partir-da-regiao-sul-defesa-civil-alerta-passa-a-ser-enviado-por-tecnologia-vpn>
5. MIDR, 07/2026: <https://www.gov.br/mdr/pt-br/noticias-midr/regiao-sudeste-e-amazonas-liberados-para-operar-defesa-civil-alerta-de-forma-automatica>
6. Plano Consulting, 2026: <https://plano.consulting/alertas-desastres-capacidade-municipal>
7. Telas do portal enviadas pelo usuário em 30/12/2026, Portaria MIDR nº 2.458/2026, PLANCON 2026/2027 e protocolo das sirenes.
