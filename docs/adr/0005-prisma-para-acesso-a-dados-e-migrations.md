# ADR-0005: Prisma para acesso a dados e migrations

> **Status:** Accepted  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [PRD](../project/prd.md), [HLD](../architecture/hld.md), [LLD](../architecture/lld.md)

## Contexto

O HLD delegou ao LLD a escolha de ORM/acesso a dados e da ferramenta de migrations. A API precisa de transações que reservem a chave idempotente e alterem o saldo na mesma fronteira atômica, além de baixa condicional (`stock >= quantidade`), inserção com conflito de SKU e constraints `CHECK` no PostgreSQL. Os testes de integração usam PostgreSQL real e descartável, e o schema precisa ser reproduzível localmente e na CI.

## Decisão

Usar **Prisma ORM** com **Prisma Migrate**:

- O schema fica em `prisma/schema.prisma` e as migrations SQL ficam versionadas em `prisma/migrations/`.
- Escritas usam transações interativas do Prisma Client (`$transaction`) com nível `ReadCommitted` e timeouts configuráveis, encapsuladas pelo `IdempotencyService`.
- As operações críticas — reserva idempotente com `INSERT ... ON CONFLICT DO NOTHING`, `UPDATE` condicional de saldo e `RETURNING` — são executadas com SQL parametrizado via `$queryRaw`/`$executeRaw` dentro da mesma transação.
- Constraints que o schema Prisma não expressa (`CHECK` de saldo não negativo, formato/pareamento do resultado idempotente) são adicionadas por SQL manual na migration e revisadas no repositório.
- A aplicação não executa migrations no boot. O entrypoint do Compose executa `prisma migrate deploy` antes de iniciar a API; o setup dos testes aplica `prisma migrate deploy` em um container PostgreSQL efêmero.

## Consequências

### Positivas

- Fornece cliente tipado, schema declarativo e histórico de migrations reproduzível para o PostgreSQL.
- Integra-se de forma direta ao NestJS por um `PrismaService` singleton e preserva acesso a SQL quando a atomicidade exige.
- Reduz boilerplate de mapeamento sem esconder as operações críticas de consistência.

### Negativas / trade-offs

- Atualizações condicionais e `ON CONFLICT DO NOTHING` precisam de SQL manual; esses trechos não ganham tipagem do query builder e exigem testes de integração reais.
- A migrations precisa ser revisada após geração para incluir constraints SQL manuais.
- Adiciona a Prisma CLI e o client às dependências de build/runtime; o entrypoint precisa da CLI para aplicar migrations no Compose.

### Riscos e mitigação

- **Risco:** SQL manual divergir do schema Prisma ou dos tipos de resposta. **Mitigação:** constantes de schema em um único módulo de repositórios, testes de integração com PostgreSQL real e padrões de resposta validados nos testes de contrato.
- **Risco:** transação interativa exceder tempo limite sob carga local. **Mitigação:** timeouts explícitos e configuráveis, transações curtas (uma linha de produto e um registro idempotente) e retorno seguro de `503` com repetição idempotente pelo cliente.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Drizzle ORM + drizzle-kit | Rejeitada: SQL-first e leve, porém menos convencional no ecossistema NestJS e com ferramental menos maduro para o caso. |
| TypeORM | Rejeitada: integração canônica com NestJS, mas mais verbosa para transações explícitas e com histórico de arestas em controle transacional. |
| `node-postgres` (`pg`) puro | Rejeitada: máxima transparência de SQL, porém exige mapeamento e tipagem manuais e mais boilerplate sem ganho para o escopo. |

## Rastreabilidade

- **Requisitos afetados:** FR-08–13, NFR-01–03.
- **Documentos que aplicam esta decisão:** [HLD — arquitetura de dados](../architecture/hld.md#6-arquitetura-de-dados), [LLD — modelo de dados](../architecture/lld.md#6-modelo-de-dados), [LLD — algoritmos](../architecture/lld.md#9-algoritmos).
- **Questões em aberto:** nenhuma para a v1; troca de ORM ou de ferramenta de migrations exige nova ADR.
