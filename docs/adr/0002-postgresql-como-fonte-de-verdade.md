# ADR-0002: PostgreSQL como fonte de verdade

> **Status:** Accepted  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [PRD](../project/prd.md), [HLD](../architecture/hld.md)

## Contexto

A API precisa persistir produtos, saldo e resultados de idempotência. A compra deve impedir saldo negativo sob concorrência, e retries não podem reaplicar alterações. O PRD exige PostgreSQL real nos testes de integração e não requer histórico completo de movimentações.

## Decisão

Usar **PostgreSQL como fonte de verdade** para o produto com saldo atual e os registros de idempotência. Alteração de estoque e resultado idempotente devem compartilhar uma fronteira transacional. Na v1, não haverá ledger completo de movimentos e as chaves idempotentes não expiram.

## Consequências

### Positivas

- Estado de estoque e idempotência ficam em um store transacional, sem sincronização entre bancos.
- Testes com PostgreSQL exercitam as garantias relevantes em vez de depender de mocks.
- O modelo reduz o escopo do domínio para saldo atual, necessário para consulta e baixa.

### Negativas / trade-offs

- Sem ledger, não é possível reconstruir ou auditar o histórico completo de entradas e baixas.
- Registros idempotentes sem expiração acumulam indefinidamente.
- Desenvolvimento local exige PostgreSQL, fornecido pelo Compose.

### Riscos e mitigação

- **Risco:** a estratégia transacional escolhida no LLD não tratar retries concorrentes corretamente. **Mitigação:** especificar e testar os casos concorrentes com PostgreSQL real antes de concluir a implementação.
- **Risco:** crescimento dos registros idempotentes. **Mitigação:** documentar a política sem expiração na v1 e reavaliar retenção se houver requisito ou escala observada.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Ledger de movimentações como fonte de verdade | Rejeitado na v1: não há necessidade de auditoria ou reconstrução de saldo e isso amplia o escopo. |
| Banco sem transações relacionais como store principal | Rejeitado porque a demonstração depende de consistência transacional de saldo e idempotência. |
| Separar idempotência em cache | Rejeitado porque o store separado complicaria atomicidade e retenção, sem necessidade demonstrada. |

## Rastreabilidade

- **Requisitos afetados:** FR-09–13, NFR-01–03.
- **Documentos que aplicam esta decisão:** [HLD — dados](../architecture/hld.md#6-arquitetura-de-dados), [HLD — fluxos](../architecture/hld.md#5-fluxos-chave).
- **Questões em aberto:** mecanismo concreto de baixa, migrations e representação do resultado idempotente no LLD.
