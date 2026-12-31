# Tipos de acesso do painel (24/12/2026)

Regras definidas pelo usuário. Valem para o sistema inteiro. **Publicado em 25/12/2026.**

| Tipo | Edita |
|---|---|
| Administrador | Tudo, inclusive Usuários e Telegram. Pode "agir como" qualquer outro tipo |
| Operador CEMADEN-RJ | Nível de Monitoramento, suspender/reativar estações e contatos das Defesas Civis (28/12/2026). Vê tudo, com os formulários das outras áreas travados. Contas antigas sem tipo entram aqui |
| Especialista - Geólogo | Geologia, aviso geológico, Nível de Monitoramento |
| Especialista - Hidrólogo | Hidrologia, aviso hidrológico, Nível de Monitoramento |
| Especialista - Meteorologista | Aba Meteorologia, Produção → Meteorologia (informativos, checklist, Livro de Ocorrências, aviso), severidade, incêndio, Nível de Monitoramento |
| Técnico em Meteorologia | Tudo que é dos especialistas, inclusive lançar os quatro tipos de aviso e alerta, mais informativos, checklist, Livro de Ocorrências e Nível de Monitoramento. Também atualiza os contatos das Defesas Civis (28/12/2026). Não mexe em Usuários nem Telegram |
| Usuário avançado | Nada: vê todas as abas; no lugar dos formulários aparece "Somente consulta" |
| Oficial de ligação | Igual ao usuário avançado. No futuro lança relatórios próprios |

Alertas à população (Idap), em teste desde 31/12/2026 e a confirmar com o usuário: preparam e registram o geólogo, o hidrólogo, o meteorologista, o técnico em Meteorologia e o administrador; aprovam o administrador e o oficial de ligação. Pontos de apoio e protocolo das sirenes seguem a edição da Geologia.

Operador, técnico e especialistas também suspendem e reativam estações.

## Onde fica
- **Produção → Usuários** (só administrador): contas, tipos, "Agir como" e registro de alterações.
- **Topo da tela, no nome da pessoa** (todos): Meu Perfil, com nome e senha.
- **Usuário novo recebe um convite por e-mail** (`core/convite_usuario.py`): confirma o cadastro pelo link pessoal e cria a senha em `/#confirmar=…`. O link vale 7 dias e uma vez só. Até confirmar, a conta fica sem senha utilizável: a senha padrão (`SENHA_PADRAO_USUARIOS`, só no `.env`, nunca no repositório, que é público) não abre o painel nem o `/admin/`; ela é pedida apenas na tela de confirmação. "Reenviar convite" fica na lista. Com a variável vazia, o convite fica desligado e vale a regra abaixo.
- A entrada aceita o usuário ou o e-mail.
- Ao redefinir a senha: senha provisória gerada pelo painel e mostrada uma vez; quem entra com ela cai na troca. Não há exclusão, só desativação. Ninguém tira o próprio acesso de administrador.

## Como funciona
- `backend/api/permissoes.py` é a fonte única: tipos, áreas e a área de cada rota de gravação. É a permissão padrão da API.
- **Rota de gravação não classificada é recusada.** Ao criar uma, incluir em `ROTAS` ou `LIVRES`; `api/test_permissoes.py` acusa se faltar.
- As telas recebem as áreas em `/api/auth/me/` (`pode`) e usam `frontend/src/lib/permissoes.tsx` (`usePode`, `SePode`, `AreaEdicao`) só para mostrar ou esconder. Quem recusa é o servidor.
- **Briefing (PR 17, no ar desde 29/12/2026):** uma rota por parte. Meteorologia, Hidrologia e Geologia gravam cada uma a sua; número, envio, panorama e tendência são da Meteorologia.
- "Agir como" vale só na sessão do administrador, e o que ele grava continua no nome dele.
- Todos os tipos leem todas as abas; só Usuários, Telegram dos avisos de risco e Destinos do Telegram exigem administrador também para leitura.
- **Telegram (29/12/2026):** envia cada imagem quem edita a área dela; "Aprovado pela direção" é marcado por administrador, usuário avançado ou quem edita Meteorologia (`envio-telegram.md`).

## Ao publicar
`core/models.py` e as migrações 0046 e 0047 primeiro, depois o migrate, depois o resto: a API inteira passa a consultar `PerfilUsuario`.

**Contas novas ou antigas sem classificação:** Conta sem tipo vira Operador CEMADEN-RJ e perde a edição de tudo, menos do Nível de Monitoramento e da suspensão de estações.
