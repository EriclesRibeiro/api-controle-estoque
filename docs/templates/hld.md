# HIGH-LEVEL DESIGN (HLD): [Nome do sistema]

> **Status:** [rascunho | em revisão | final]  
> **Versão:** [0.1]  
> **Data:** [AAAA-MM-DD]  
> **Autor:** [Nome]  
> **Referências:** [Brief](../project/brief.md), [PRD](../project/prd.md), [ADRs](../adr/README.md)

## 1. Contexto e escopo

[Resumo do sistema e do problema arquitetural. Liste o que está dentro e fora do escopo.]

**Dentro:** [itens]

**Fora:** [itens]

### Baseline confirmado

- [Restrições e fatos já decididos que o HLD não precisa rediscutir.]

## 2. Drivers de arquitetura

### Requisitos funcionais

| ID | Requisito | Prioridade |
|---|---|---|
| FR-01 | [Requisito] | Must |

### Requisitos não funcionais

| ID | Requisito | Meta | Prioridade |
|---|---|---|---|
| NFR-01 | [Requisito] | [Meta verificável] | Must |

**Prioridade de qualidade:** [o que precede o quê em caso de trade-off.]

**Restrições:** [stack, ambiente, prazo, segurança, custo, conformidade.]

## 3. Visão geral (C4 nível 1 — contexto)

[Quem usa o sistema, quais sistemas externos existem e quais fronteiras são relevantes.]

```mermaid
C4Context
  title Contexto do [sistema]
  Person(user, "[Ator]", "[Descrição]")
  System(sys, "[Sistema]", "[Descrição]")
  Rel(user, sys, "[Interação]")
```

## 4. Containers e componentes (C4 nível 2)

[Containers de runtime, bancos, filas e ativos de engenharia. Explique o que não é container.]

```mermaid
C4Container
  title Containers do [sistema]
  Person(user, "[Ator]")
  Container(app, "[Container]", "[Tecnologia]", "[Responsabilidade]")
  ContainerDb(db, "[Store]", "[Tecnologia]", "[Responsabilidade]")
  Rel(user, app, "[Interação]")
  Rel(app, db, "[Interação]")
```

| Componente | Responsabilidade | Tecnologia | Dados que possui | Requisitos atendidos |
|---|---|---|---|---|
| [Componente] | [Responsabilidade] | [Tecnologia] | [Dados] | [FR/NFR] |

## 5. Fluxos-chave

### 5.1 [Fluxo principal]

[Descrição do fluxo e garantias esperadas.]

```mermaid
sequenceDiagram
  actor U as [Ator]
  participant A as [Componente A]
  participant B as [Componente B]
  U->>A: [Ação]
  A->>B: [Chamada]
  B-->>A: [Resposta]
  A-->>U: [Resultado]
```

### 5.2 [Outro fluxo relevante]

[Descrição.]

## 6. Arquitetura de dados

| Entidade conceitual | Dono | Store | Consistência | Retenção | PII? |
|---|---|---|---|---|---|
| [Entidade] | [Componente] | [Store] | [Garantias] | [Política] | [Sim/Não/Não prevista] |

[O que fica para o LLD: schema físico, índices, migrations e formato exato dos dados.]

## 7. Interfaces

| Origem | Destino | Sync/Async | Protocolo | Contrato (referência) | SLA | Falha |
|---|---|---|---|---|---|---|
| [Origem] | [Destino] | [Síncrona/Assíncrona] | [Protocolo] | [Documento] | [SLA ou “sem SLA”] | [Comportamento em falha] |

## 8. Realização de NFRs

| NFR | Tática | Componente | Como verificar |
|---|---|---|---|
| NFR-01 | [Tática] | [Componente] | [Teste ou inspeção] |

## 9. Deployment

- **Ambientes:** [desenvolvimento, CI, produção.]
- **Topologia:** [processos, containers, rede e portas.]
- **Escala:** [réplicas e metas.]
- **Stateful:** [volumes, retenção e reset.]
- **Backup/DR:** [política ou “não aplicável”.]
- **Segredos:** [origem, acesso e limites.]

## 10. Decisões de arquitetura (ADRs)

| ADR | Título | Status | Aplicação neste HLD |
|---|---|---|---|
| ADR-0001 (`docs/adr/0001-titulo-curto.md`) | [Título] | [Accepted] | [Como se aplica] |

## 11. Riscos e questões abertas

- [Risco ou questão e encaminhamento para LLD/ADR.]

## 12. Rastreabilidade

| Requisito / AC | Componente | Verificação |
|---|---|---|
| FR-01 | [Componente] | [Teste ou revisão] |
