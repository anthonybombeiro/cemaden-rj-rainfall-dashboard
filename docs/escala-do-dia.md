# Escala do dia

Produção → **Escala do dia**. Diz quem está de serviço, substitui a mensagem digitada à mão e guarda o histórico. Telas em `modelo-escala-02-01/` (nomes inventados).

## Regras do usuário (31/12/2026 e 02/01/2027)

* Quem preenche é o **Operador CEMADEN-RJ** (e o administrador). Os demais tipos de acesso só consultam.
* Sai em **texto**, no modelo que a equipe já usa, sempre para o grupo **00 CEMADEN-RJ Operações**.
* **1ª etapa (esta):** preenchimento diário. **2ª etapa (não feita):** escala do mês lançada de uma vez, com o Operador validando as substituições do dia. A escala mensal existe hoje, mas costuma não ser lançada ou vir com erro.

## Modelo do texto

    Sábado, 02 de janeiro de 2027.

    Operador: Sgt Alfa  07h às 19h
    Operador: Subten Bravo  19h às 07h

    Meteorologista: Carla
    Hidrólogo: Davi
    Geólogo: Elisa

    Téc. Meteorologia:

    Fábio  07h às 19h
    Fábio  19h às 07h

O dia da semana e a data são escritos pelo painel (um dos exemplos recebidos dizia "01 de dezembro de 2027" no lugar de janeiro).

## Tela (pedido do usuário, 02/01/2027, 7h43 e 7h44)

* **Já abre com a equipe do último plantão da mesma turma.** O Operador confere, troca quem mudou e salva; antes de salvar, não vale. É exceção, pedida por ele, à regra de abrir em branco.
* **Os nomes são os dos usuários cadastrados no painel** (contas ativas, campo Nome): primeiro os da função, depois os demais. O servidor recusa nome de fora. Quem for desativado continua nas escalas antigas, mas não volta ao copiar. A lista só é enviada a quem edita.
* **Aba Resumo:** quadro "Quem está de serviço" (Acompanhamento e Resumo), com setas para os outros dias. O histórico com busca por nome fica na própria tela da escala.
* **Aviso a partir das 7h30**, em todas as abas, para quem pode preencher, até a escala ser salva. Em Mapa, entra na linha recolhida de avisos.
* **Telas aprovadas pelo usuário em 02/01/2027, 8h02.** O nome sai como está no cadastro, **sem posto ou graduação**: o painel ainda não tem esse campo, e o uso fica suspenso nesta 1ª etapa (nas imagens, "Sgt" e "Subten" fazem parte do nome inventado).

## Escolhas nossas

* **Mesma turma = 4 dias antes** (ou 8, 12… até 28, se faltar registro). Foi tirado dos exemplos, em que os técnicos mudam a cada dia, e **não foi confirmado**: operador e hidrólogo às vezes voltam em 3 dias. Muda em `CICLO`, `core/escala.py`. O quadro azul "Copiar a equipe de outro dia" serve para quando não for essa.
* Sem plantão anterior da turma no painel, abre em branco. É o que acontece nos primeiros 4 dias de uso.
* A escala vale das 07h às 07h. Antes das 07h, a atual ainda é a da véspera.
* Dá para preencher com até 31 dias de antecedência. Nome que falta sai como "a definir"; a tela avisa, sem impedir.
* Envio só da escala atual ou das próximas. Se o Telegram falhar, a escala fica salva. A tela avisa se mudou depois do envio.
* O livro de ocorrências não mudou: continua abrindo com o nome de quem está logado (decisão do usuário).

## Privacidade

Os nomes ficam só no banco e exigem login. Nunca colocar nomes reais no repositório, que é público, nem em testes ou imagens.

## Código

* `core/escala.py` (regras e texto), `api/escala_views.py` (`GET/POST /api/escala/`, `POST /api/escala/envio/`), área `escala` em `api/permissoes.py`, tipo `escala` em `core/difusao.py`, testes em `api/test_escala.py`.
* Migração `0073_escala_dia`: cria a tabela e marca o grupo cujo nome começa por "00 " em Destinos. Os números 0069 e 0071 estão reservados por PRs abertos: ao publicar, apontar a dependência para a última migração da `main`.
* Site: `Escala.tsx`, `QuemDeServico.tsx` (Resumo), `FaixaEscala.tsx` (aviso), `lib/escala.ts`.
