# ADR-0001: NestJS para a API

> **Status:** Accepted  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [PRD](../project/prd.md), [HLD](../architecture/hld.md)

## Contexto

A v1 precisa de uma API TypeScript/Node enxuta para demonstrar consistência de estoque e um processo IA-First. O runtime deve ser fácil de executar localmente, ter limites compreensíveis e deixar espaço para separar responsabilidades sem introduzir serviços distribuídos. O PRD deixa o framework HTTP para decisão arquitetural.

## Decisão

Usar **NestJS** como framework da API v1 em TypeScript. A API será entregue como um serviço local; a organização interna em módulos e a escolha de bibliotecas de persistência ficam para o LLD.

## Consequências

### Positivas

- Oferece estrutura e convenções comuns para organização da API.
- Integra-se ao ecossistema Node/TypeScript escolhido e pode expor contrato OpenAPI.
- Mantém a topologia em um serviço, adequada ao escopo local da v1.

### Negativas / trade-offs

- Introduz mais estrutura e convenções que um framework minimalista.
- A configuração inicial é maior que em Express ou Fastify para uma API pequena.

### Riscos e mitigação

- **Risco:** a estrutura do framework pode virar complexidade sem benefício. **Mitigação:** manter um único serviço e adiar abstrações/módulos sem requisito.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Fastify | Rejeitada pelo decisor em favor da estrutura opinativa do NestJS. |
| Express | Rejeitada por exigir mais convenções e integrações escolhidas pelo projeto. |
| Serviços distribuídos | Rejeitados por não haver necessidade de escala, deployment ou integração independente na v1. |

## Rastreabilidade

- **Requisitos afetados:** FR-08–14, NFR-01–04.
- **Documentos que aplicam esta decisão:** [HLD — containers](../architecture/hld.md#4-containers-e-componentes-c4-nível-2).
- **Questões em aberto:** módulos internos, ORM e estratégia detalhada de transação no LLD.
