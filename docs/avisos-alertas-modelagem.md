# Avisos e alertas de risco: área própria de inserção (em teste)

Levantamento do painel antigo (GridLab, `painelcemadenrj.defesacivil.rj.gov.br`) feito em 23/12/2026 **só por leitura**, e a modelagem da cópia dentro do nosso painel. Nada foi gravado no painel antigo. O banco dele não é visível: as tabelas abaixo foram deduzidas das telas, dos formulários e da API pública.

## 1. Como o painel antigo funciona

Quatro produtos, com a mesma escala: 1 Muito baixo, 2 Baixo, 3 Moderado, 4 Alto, 5 Muito alto.

### Risco hidrológico e risco geológico (mesma tela, `action=2` e `action=1`)
- A unidade é a **mensagem de uma REDEC**, com numeração contínua por tipo (não reinicia no ano). Em 23/12/2026: 3.541 hidrológicas e 2.047 geológicas.
- **Abrir:** nível de Baixo a Muito alto, REDEC e municípios (opcional; vazio = REDEC inteira). Nasce como atualização 00.
- **Atualizar:** mesmo formulário com a REDEC fixa; gera 01, 02… Municípios não marcados ficam como estavam.
- **Muito baixo:** botão próprio, vale para a REDEC inteira, encerra a mensagem e não tem volta. Evento novo abre outro número.
- **Situação do município:** a última atualização que o atingiu. O horário só muda quando o nível muda. Conferido refazendo as 8 mensagens hidrológicas abertas (263 atualizações, 82 municípios): risco e horário idênticos aos do painel antigo.
- Cada atualização tem texto pronto para copiar (Área, Atualização, Alerta, Município(s), Fonte).

### Severidade meteorológica e risco de incêndio florestal
- Um **boletim** com as 11 REDECs, todas obrigatórias. O novo passa a "Ativo" e o anterior vira histórico. Sem município, sem edição.
- Em 23/12/2026: 5.190 boletins de severidade e 562 de incêndio.
- No incêndio cada nível tem um segundo nome: Nenhum, Fraco, Médio, Grande, Perigosíssimo.

### Usuários (abertos em 23/12/2026 a pedido do usuário; nenhum dado pessoal copiado)
- Tipos: Administrador, Técnico, Especialista-Geólogo, Especialista-Hidrólogo, Especialista-Meteorólogo. 17 contas ativas e 16 inativas.
- Cadastro: nome, e-mail, senha provisória digitada pelo administrador, tipo e situação. Ações: editar, redefinir senha e excluir. Entra-se com o e-mail.
- Registro (log) de cadastrar, editar, alterar, redefinir e excluir, desde 24/03/2021.
- Não dá para ver nas telas o que cada tipo pode lançar.

### Telegram
- Um único bot para tudo e um canal por REDEC (11). O administrador edita o token e o ID do canal; o token aparece aberto na tela.
- Nove canais são públicos; Sul I e Sul II entram por convite.
- **Cada lançamento dispara a mensagem na hora** (horários do canal iguais aos das atualizações). Hidrológico e geológico vão ao canal da REDEC; severidade e incêndio vão aos 11 canais. Textos:
  - `Panorama do Risco Hidrológico N° 3538 - Risco: BAIXO - Acompanhe pelo link: …`
  - `Panorama do Risco de Deslizamento N° 2046 - Risco: BAIXO - …`
  - `Atualização do 🌧 Nível de Severidade Meteorológica - …`
  - `Atualização do Risco de Incêndio Florestal - …`
- A mensagem não diz o município: um Alto só em Guapimirim chega como "Risco: ALTO" para a REDEC toda.

### Formulários (abertos sem salvar)
- **Nova mensagem:** nível, REDEC e municípios; a lista de municípios carrega ao escolher a REDEC, e nenhum marcado significa todos.
- **Nova atualização:** igual, com a REDEC fixa. Não mostra o risco atual de cada município.

### Cuidado na migração
A numeração interna das REDECs no painel antigo é alfabética (1 = Baixada Fluminense, 3 = Capital…), **diferente da oficial**. Importar sempre pelo nome. A divisão dos 92 municípios é a mesma nos dois sistemas.

## 2. Modelagem no nosso painel (migração `0051_avisos_risco_teste`)

| Tabela | O que guarda | Travas no banco |
|---|---|---|
| `AvisoRisco` | tipo, número, REDEC, abertura e encerramento | número único por tipo; um só aviso aberto por tipo e REDEC (`aberto_chave`) |
| `AvisoRiscoAtualizacao` | sequência, risco, municípios (vazio = REDEC inteira), quem e quando | sequência única por aviso |
| `BoletimRisco` | tipo, número, risco das 11 REDECs, quem e quando | número único por tipo; um só vigente por tipo (`ativo_chave`) |

Migração `0052_telegram_e_perfis`: `CanalTelegram` (canal por REDEC, sem token), `EnvioTelegram` (cada mensagem e a situação: simulado, enviado, falhou, sem canal), `PerfilUsuario` (tipo e senha provisória) e `UsuarioLog`.

As regras ficam em `core/avisos_risco.py`; a situação dos municípios é calculada do histórico, não gravada à parte. Rotas (com login): `GET /api/avisos-risco/`, `GET|POST /api/avisos-risco/avisos/`, `POST /api/avisos-risco/avisos/<id>/atualizar/`, `GET|POST /api/avisos-risco/boletins/`. Tela: Produção → **Avisos e alertas (teste)**, `components/producao/AvisosRisco.tsx`.

### O que mudou em relação ao antigo
- Se duas pessoas lançarem ao mesmo tempo, a segunda é avisada e nada é sobrescrito.
- A tela mostra o risco atual de cada município e quais vão mudar antes de gravar.
- O risco da REDEC na lista é o **maior** entre os municípios, para um Alto não sumir atrás de uma atualização mais baixa.
- No boletim há "Repetir o vigente"; o formulário começa vazio para obrigar a conferir.
- Ao lado de cada REDEC aparece o que o painel antigo informa, para comparar durante o teste.

### Telegram e usuários na nossa versão
- **Mapa do teste** (30/12/2026): zoom, nomes dos municípios e botão Compartilhar (imagem, texto e envio ao Telegram pelos grupos de "Mapas de risco"). A imagem e o texto saem marcados "EM TESTE, sem validade operacional"; ao tirar a tela do teste, remover o `teste` do `ExportMapButton` em `AvisosRisco.tsx`.
- **Telegram** (`core/avisos_telegram.py`): mesmos textos, com os municípios e, nos boletins, o risco da REDEC. No teste a mensagem só é registrada como "Simulado". Para sair de verdade são necessários o modo `producao`, o token `AVISOS_TELEGRAM_BOT_TOKEN` no `.env` do servidor e o canal ligado. O token nunca aparece na tela, no banco nem nos registros. Falha no Telegram não desfaz o aviso.
- **Usuários e tipos de acesso:** saíram desta área em 24/12/2026 e valem para o sistema inteiro. Ver `docs/tipos-de-acesso.md`.

### Ordem de publicação
Enviar primeiro `core/models.py` e as migrações 0046 e 0047, rodar o migrate, e só depois o resto. O login passa a consultar `PerfilUsuario`: publicado antes da tabela, derruba a entrada no painel.

## 3. Por que está inativo
Nada aqui escreve em `RiskAlert`, a tabela que alimenta a aba Alertas, os mapas, o Nível de Monitoramento automático e as páginas públicas. Ela continua vindo do painel antigo, e um teste automático confere isso. Os textos saem com `*** TESTE - SEM VALIDADE OPERACIONAL ***`.

## 4. Para migrar de vez (não feito)
1. Classificar as contas atuais por tipo de acesso (`docs/tipos-de-acesso.md`). **Feito em 25/12/2026.**
2. Definir as mudanças da severidade meteorológica (o usuário vai passar).
3. Colocar o token do bot no servidor, cadastrar os IDs de Sul I e Sul II e fazer um envio num canal de teste.
4. Importar o histórico pela API pública, mantendo a numeração, e apagar os lançamentos de teste.
5. Fazer os lançamentos alimentarem `RiskAlert` e desligar a leitura do painel antigo, na mesma entrega.
6. Período de lançamento em paralelo, comparando as duas situações, antes da troca.
7. Avisar quem consome a API do painel antigo (por exemplo, Power BI).
