# ADR-0004: OpenAPI como contrato da API

> **Status:** Accepted  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [PRD](../project/prd.md), [HLD](../architecture/hld.md)

## Contexto

A API precisa de um contrato compreensível por clientes e avaliadores, sem duplicar manualmente a documentação das operações. O framework escolhido para a v1 é NestJS, e o repositório é um case público de portfólio.

## Decisão

Adotar **OpenAPI como contrato e documentação da API v1**, gerado a partir da aplicação NestJS. Rotas, payloads, estados HTTP e detalhes de validação serão especificados no LLD.

## Consequências

### Positivas

- Consumidores e avaliadores têm uma referência legível por máquinas e humanos.
- O contrato pode permanecer próximo da aplicação, reduzindo divergência entre documentação e comportamento.
- A referência facilita testes e evolução explícita das operações.

### Negativas / trade-offs

- A configuração de geração e manutenção do contrato adiciona uma etapa de build/documentação.
- A geração automática pode não capturar todas as regras de negócio sem documentação complementar.

### Riscos e mitigação

- **Risco:** contrato publicado diverge do comportamento real. **Mitigação:** validar documentação e rotas nos testes de contrato ou integração e executar a mesma suíte na CI.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Documentação manual sem contrato formal | Rejeitada porque facilita divergência e é menos útil a consumidores e ferramentas. |
| Contrato escrito primeiro e aplicação gerada separadamente | Não escolhido na v1; a aplicação NestJS será a fonte de geração para reduzir duplicação. |

## Rastreabilidade

- **Requisitos afetados:** FR-01, FR-08, NFR-05.
- **Documentos que aplicam esta decisão:** [HLD — interfaces](../architecture/hld.md#7-interfaces).
- **Questões em aberto:** rotas, schemas e publicação do documento no LLD.
