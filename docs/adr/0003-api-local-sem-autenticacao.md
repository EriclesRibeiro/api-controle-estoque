# ADR-0003: API local sem autenticação

> **Status:** Accepted  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [PRD](../project/prd.md), [HLD](../architecture/hld.md)

## Contexto

A v1 é uma demonstração de portfólio local-first, sem usuários, multi-tenancy, deployment público ou integrações que exijam identidade. Ainda assim, a API altera saldo de estoque; executá-la em uma interface de rede pública sem autenticação criaria risco de acesso indevido.

## Decisão

Não implementar autenticação na v1. A API é apenas para uso local: a porta deve ficar vinculada à interface de loopback, o PostgreSQL não deve expor porta pública e o README deve declarar que o sistema não está pronto para exposição à internet.

## Consequências

### Positivas

- Evita adicionar identidade, gestão de credenciais e autorização sem requisito de produto.
- Mantém a demonstração local simples e alinhada ao escopo sem usuários ou tenants.

### Negativas / trade-offs

- Qualquer processo local que alcance a API pode executar operações de estoque.
- A API não pode ser usada como serviço compartilhado ou exposta à internet.
- Adicionar autenticação depois exigirá revisar limites de confiança e requisitos de autorização.

### Riscos e mitigação

- **Risco:** configuração de portas permite acesso externo por engano. **Mitigação:** mapear a API somente para loopback, manter o banco na rede privada do Compose e documentar o limite no README.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Adicionar autenticação e autorização na v1 | Rejeitada: amplia o escopo sem usuários ou deployment público; pode ser reconsiderada se o produto sair do uso local. |
| API sem autenticação escutando em todas as interfaces | Rejeitada por permitir acesso remoto sem controle. |

## Rastreabilidade

- **Requisitos afetados:** FR-05, FR-14, NFR-03.
- **Documentos que aplicam esta decisão:** [HLD — escopo](../architecture/hld.md#1-contexto-e-escopo), [HLD — deployment](../architecture/hld.md#9-deployment).
- **Questões em aberto:** nenhuma para a v1; qualquer exposição externa exige nova decisão.
