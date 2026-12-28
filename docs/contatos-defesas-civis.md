# Contatos das Defesas Civis (28/12/2026)

Contatos de prefeitos, gestores municipais e coordenadores das REDECs, com a autonomia de envio de cada município.

**Regra:** nenhum nome, telefone, e-mail ou endereço de contato entra no repositório, na documentação, em PR, em log ou no arquivo do site.

## O que mudou e por quê
Os contatos saíram do código e passaram para o banco, cifrados e abertos só com login, para poderem ser atualizados pela tela. O roteiro completo da publicação e da limpeza fica nos arquivos do projeto, fora deste repositório.

## Onde fica
| Parte | Onde |
|---|---|
| Tabelas | `ContatoMunicipio` (92 linhas), `ContatoRedec`, `ContatoLog`; migração 0061 |
| Cifra, limpeza, importação | `backend/core/contatos.py` |
| API | `backend/api/contatos_views.py` |
| Mapa → Contatos | `frontend/src/components/mapa/MapaContatos.tsx` e `FichaContato.tsx` |
| Produção → Contatos | `frontend/src/components/producao/Contatos.tsx` |

## Regras
- **Cifra:** os dados pessoais ficam numa só coluna, cifrada com Fernet (AES com autenticação). A chave, `CONTATOS_CHAVE`, fica só no `.env`. Sem ela, ou com a chave errada, o painel responde "indisponível": nunca grava em texto aberto.
- **Sem a chave não há recuperação.** Guardar uma cópia fora do servidor. Para trocar, pôr a nova na frente da antiga, separada por vírgula.
- **Leitura:** qualquer conta com login. A lista não traz dado pessoal; a ficha é decifrada uma por vez e não fica em cache.
- **Edição:** área `contatos` de `api/permissoes.py`: Administrador, Técnico em Meteorologia e Operador CEMADEN-RJ (definido pelo usuário em 28/12/2026).
- **Conferência:** salvar ou apertar "Conferi, está tudo certo" vale por 90 dias. Dado importado começa como "Nunca conferido".
- **Registro:** guarda quem mudou, quando e quais campos, nunca os valores.
- **Duas pessoas ao mesmo tempo:** quem salvar por último com a tela velha é avisado e nada é sobrescrito.
- **Autonomia:** SMS (Idap) e Cell Broadcast são marcados em separado. A do Cell Broadcast saiu de `municipio_redec.json` e vale também no Nível de Monitoramento e no Livro de ocorrências.

## Publicação
1. **Biblioteca de cifra (sem pip no servidor):** baixar os pacotes para Python 3.9 e enviar o conteúdo por SFTP a `~/.local/lib/python3.9/site-packages`:
   `pip download --no-deps --python-version 3.9 --platform manylinux2014_x86_64 --only-binary=:all: cryptography==43.0.3 cffi==1.17.1 pycparser==2.22`
   Conferir antes se o servidor já os tem.
2. **Chave:** gerar com o comando do `.env.example`, gravar em `CONTATOS_CHAVE` e entregar a cópia ao responsável. Não mostrar na conversa.
3. **Código:** `core/models.py`, `core/contatos.py` e a migração 0061; `migrate`; depois `config/settings.py`, `core/livro.py`, `core/niveis_monitoramento.py`, `core/data/municipio_redec.json`, `api/permissoes.py`, `api/contatos_views.py`, `api/monitoramento_views.py`, `api/admin_views.py` e, por último, `api/urls.py`.
4. **Dados:** `POST /api/admin/run/` com `{"action": "importar_contatos", "dados": {...}}` (formato em `core/contatos.py`). Simula por padrão; conferir 92 municípios e 11 REDECs e repetir com `"simular": false`. O arquivo de origem fica fora do repositório e é apagado depois.
5. **Site:** publicar e retirar do servidor os arquivos da versão anterior.
6. **Conferir sem login:** `/api/contatos/` recusado com 403.

**Para desfazer:** devolver os arquivos do servidor, inclusive `municipio_redec.json` junto com `monitoramento_views.py` e `livro.py`. Não devolver o site anterior: corrigir para a frente. As tabelas podem ficar.

## Depois
- Acesso próprio para as regionais, cada uma editando só os seus municípios.
