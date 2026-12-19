# HIGH-LEVEL DESIGN (HLD): API de Controle de Estoque IA-First

> **Status:** final  
> **Versão:** 1.0  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **Referências:** [Brief](../project/brief.md), [PRD](../project/prd.md), [ADRs](../adr/README.md)

## 1. Contexto e escopo

Este HLD descreve a arquitetura da v1 do case de portfólio IA-First e da API de estoque que a demonstra. O produto combina artefatos versionados do harness, uma API HTTP local e PostgreSQL. O foco arquitetural é demonstrar idempotência e consistência de saldo sob concorrência, com execução reproduzível.

**Dentro:** aplicação NestJS/TypeScript, PostgreSQL como fonte de verdade, contrato OpenAPI, harness/documentação no repositório, execução local com Docker Compose e verificação pela CI do GitHub Actions.

**Fora:** autenticação na v1, exposição pública, front-end, serviços distribuídos, filas, workers, cache, ledger completo de movimentações, alta disponibilidade, backup/DR e metas numéricas de desempenho. A API deve ficar limitada a uso local e não ser exposta à internet.

### Baseline confirmado

- API NestJS e banco PostgreSQL.
- Produto começa com saldo zero; quantidades são inteiras; SKU é normalizado com espaços externos removidos e comparação sem distinção entre maiúsculas/minúsculas.
- Saldo atual e registros de idempotência são persistidos no PostgreSQL; não há histórico completo de movimentações. Chaves de idempotência não expiram.
- Sem autenticação: a API é para demonstração local. Docker Compose inicia API e banco; o banco local usa volume persistente, enquanto testes usam banco isolado descartável.
- GitHub Actions executa o comando de verificação. Não há SLO numérico nem serviços de cache, fila ou worker.

## 2. Drivers de arquitetura

### Requisitos funcionais

| ID | Requisito | Prioridade |
|---|---|---|
| FR-01 | README navegável com problema, proposta, diagrama, evidências, execução e contato; português com resumo em inglês | Must |
| FR-02 | `AGENTS.md` canônico, portátil e com contexto, comandos, limites e critérios de conclusão | Must |
| FR-03 | Fluxo IA-First documentado e templates para brief, PRD, HLD/LLD e ADR | Must |
| FR-04 | Um comando de verificação compartilhado entre execução local e CI | Must |
| FR-05 | Aprovação humana para publicar/mesclar ou acessar segredos; verificações não podem ser enfraquecidas sem decisão registrada | Must |
| FR-06 | Diário curto por milestone, sem transcrições brutas | Must |
| FR-07 | OpenCode como ambiente principal; adaptadores específicos opcionais | Should |
| FR-08 | Criar produto, registrar entrada, comprar com baixa e consultar saldo | Must |
| FR-09 | SKU único | Must |
| FR-10 | Idempotência obrigatória nas escritas, replay do resultado e conflito para mesma chave com conteúdo diferente; sem expiração | Must |
| FR-11 | Entrada e compra aceitam quantidades inteiras positivas | Must |
| FR-12 | Compra só baixa quando há saldo suficiente | Must |
| FR-13 | Idempotência e alteração de saldo não deixam efeitos duplicados ou estado parcial | Must |
| FR-14 | Compra não inclui pagamento, cliente, expedição ou ciclo completo de pedido | Must |

### Requisitos não funcionais

| ID | Requisito | Meta | Prioridade |
|---|---|---|---|
| NFR-01 | Correção sob concorrência; saldo nunca negativo | Exatamente uma compra conclui quando duas disputam a última unidade | Must |
| NFR-02 | Verificação com PostgreSQL real | Integração cobre concorrência, retries, SKU único e falhas sem alteração de saldo | Must |
| NFR-03 | Reprodutibilidade local | Inicialização documentada em um comando | Must |
| NFR-04 | CI | Mesmo comando de verificação local executado no GitHub Actions | Must |
| NFR-05 | Rastreabilidade | Decisões ligadas à implementação e às verificações | Must |
| NFR-06 | Portabilidade do harness | Núcleo não dependente de um fornecedor de agente | Must |
| NFR-07 | Idioma | Documentação principal em português; resumo em inglês no README | Must |
| NFR-08 | Licença e colaboração | MIT; issues abertas e PRs sem SLA | Must |

**Prioridade de qualidade:** correção e reprodutibilidade precedem desempenho. Não há meta numérica de throughput ou latência na v1; a escala alvo é a demonstração local com operações concorrentes.

### Restrições

- Stack da API: TypeScript + NestJS; persistência: PostgreSQL.
- Uso estritamente local, sem autenticação e sem deployment público. O serviço deve escutar apenas na interface local do host.
- Docker Compose orquestra API e PostgreSQL; GitHub Actions é a CI.
- Timebox de 3–4 semanas em tempo parcial; sem requisitos de disponibilidade ou recuperação de desastre de produção.
- O harness é composto por arquivos versionados e scripts; OpenCode é o cliente principal, não o único formato suportado.

## 3. Visão geral (C4 nível 1 — contexto)

O desenvolvedor e os agentes usam os artefatos do repositório para orientar mudanças; avaliadores consultam o case público e podem executar a API localmente. GitHub hospeda o repositório e executa verificações em commits e pull requests. Não existem integrações de negócio externas.

```mermaid
C4Context
  title Contexto do case IA-First
  Person(dev, "Desenvolvedor", "Constrói e executa o case localmente")
  Person(agent, "Agente de IA", "Lê o harness e auxilia no trabalho")
  Person(reviewer, "Avaliador", "Analisa documentação e evidências")
  Person(client, "Cliente local", "Executa chamadas HTTP para a API")
  System(sys, "Case Estoque IA-First", "Harness versionado e API local de controle de estoque")
  System_Ext(gh, "GitHub", "Hospedagem do repositório e GitHub Actions")
  Rel(dev, sys, "Desenvolve e verifica")
  Rel(agent, sys, "Consulta instruções e propõe mudanças")
  Rel(reviewer, gh, "Navega no repositório público")
  Rel(reviewer, sys, "Avalia documentação e evidências locais")
  Rel(client, sys, "Consome API local via HTTP/JSON")
  Rel(sys, gh, "Versiona código e configuração da CI")
  Rel(gh, sys, "Executa verificações para commits e PRs")
```

## 4. Containers e componentes (C4 nível 2)

O runtime é uma API e um banco PostgreSQL local. O harness e a configuração da CI são ativos de engenharia versionados, não serviços adicionais em execução. Não há fila, worker, cache ou dependência de runtime externa.

```mermaid
C4Container
  title Containers do case IA-First
  Person(dev, "Desenvolvedor")
  Person(client, "Cliente local")
  System_Boundary(app, "Runtime local") {
    Container(api, "API de estoque", "TypeScript / NestJS", "Expõe operações de produto, estoque e idempotência")
    ContainerDb(db, "Banco de dados", "PostgreSQL", "Fonte de verdade para produtos, saldo e resultados idempotentes")
  }
  Rel(dev, api, "Executa localmente")
  Rel(client, api, "HTTP/JSON local")
  Rel(api, db, "SQL transacional")
```

O harness e a configuração da CI são ativos de engenharia versionados descritos na tabela de componentes; não são containers de runtime.

| Componente | Responsabilidade | Tecnologia | Dados que possui | Requisitos atendidos |
|---|---|---|---|---|
| Harness e documentação | Orientar agentes e avaliadores; registrar fluxo, decisões, limites e evidências | `AGENTS.md`, Markdown e scripts versionados | Instruções, templates e histórico de engenharia; sem dados operacionais | FR-01–03, FR-05–07, NFR-05–08 |
| API de estoque | Aplicar regras do catálogo, idempotência e alteração de saldo | TypeScript, NestJS; contrato OpenAPI | Não é fonte persistente; delega estado ao PostgreSQL | FR-08–14, NFR-01, NFR-02 |
| PostgreSQL | Persistir catálogo, saldo atual e resultados idempotentes com consistência transacional | PostgreSQL | Produto e registro de idempotência; sem ledger e sem PII prevista | FR-09–13, NFR-01, NFR-02 |
| Ambiente local | Orquestrar a API e o banco para execução reproduzível | Docker Compose | Volume de desenvolvimento persistente; sem backup/DR | NFR-03 |
| Pipeline de verificação | Rodar verificações automatizadas e testes de integração | GitHub Actions + comando versionado | Resultados de build/teste; banco descartável por execução | FR-04–06, NFR-02, NFR-04, NFR-05 |

## 5. Fluxos-chave

### 5.1 Compra concorrente da última unidade (FR-12, FR-13, NFR-01, NFR-02)

O PostgreSQL é a autoridade de consistência. A compra e o resultado idempotente são confirmados na mesma fronteira transacional; a baixa só pode ser aceita quando o saldo é suficiente. Detalhes do mecanismo de concorrência ficam para o LLD.

```mermaid
sequenceDiagram
  actor A as Cliente A
  actor B as Cliente B
  participant API as API NestJS
  participant DB as PostgreSQL
  par Compra A
    A->>API: Solicita compra da última unidade
    API->>DB: Executa compra idempotente e baixa transacional
    DB-->>API: Compra confirmada
    API-->>A: Resultado de sucesso
  and Compra B concorrente
    B->>API: Solicita compra da última unidade
    API->>DB: Executa compra idempotente e baixa transacional
    DB-->>API: Saldo insuficiente após concorrência
    API-->>B: Rejeição de negócio, sem baixa
  end
```

Resultado obrigatório: exatamente uma compra conclui, a outra é rejeitada e o saldo final é zero.

### 5.2 Retry de escrita com `Idempotency-Key` (FR-10, FR-13, NFR-01)

O PostgreSQL guarda o resultado de uma escrita juntamente com a alteração correspondente. Uma repetição válida devolve o resultado original; a reutilização da chave com conteúdo diferente é conflito. A forma exata de armazenar e comparar resultados fica para o LLD.

```mermaid
sequenceDiagram
  actor C as Cliente local
  participant API as API NestJS
  participant DB as PostgreSQL
  C->>API: Escrita com chave idempotente
  API->>DB: Registra resultado e aplica alteração na mesma transação
  DB-->>API: Transação confirmada
  API-->>C: Resultado original
  C->>API: Retry com mesma chave e conteúdo
  API->>DB: Consulta resultado idempotente
  alt Mesma operação e mesmo conteúdo
    DB-->>API: Resultado armazenado
    API-->>C: Reproduz resposta sem reaplicar alteração
  else Mesma chave com conteúdo diferente
    DB-->>API: Conflito de idempotência
    API-->>C: Resposta de conflito, sem alteração
  end
```

### 5.3 Verificação local e CI (FR-04–06, NFR-02–05)

O comando de verificação é definido e versionado no repositório. Desenvolvedor e agente executam esse comando localmente; o GitHub Actions executa o mesmo comando para commits e pull requests, usando banco descartável para testes de integração. Uma falha torna a verificação da CI malsucedida; publicação e merge continuam sob aprovação humana.

## 6. Arquitetura de dados

| Entidade conceitual | Dono | Store | Consistência | Retenção | PII? |
|---|---|---|---|---|---|
| Produto e saldo atual | API de estoque | PostgreSQL local | SKU único; saldo inicial zero; inteiro não negativo; entradas e baixas atualizadas transacionalmente | Persistente no volume local até reset explícito | Não prevista |
| Registro idempotente | API de estoque | PostgreSQL local | Associado à operação; conteúdo repetido reproduz resultado original; chave com conteúdo diferente é conflito | Sem expiração na v1; crescimento da tabela é risco conhecido | Não prevista |

O saldo atual do produto é o estado consultado pela API. Não há ledger de movimentações na v1. O ID, a estratégia de canonicalização física do SKU, as entidades de armazenamento, o formato do resultado idempotente e as migrations pertencem ao LLD. Os testes usam armazenamento isolado e descartável; não compartilham volume com o ambiente local.

## 7. Interfaces

| Origem | Destino | Sync/Async | Protocolo | Contrato (referência) | SLA | Falha |
|---|---|---|---|---|---|---|
| Cliente local | API NestJS | Síncrona | HTTP/JSON em loopback | OpenAPI gerado pela aplicação; operações definidas no PRD | Sem SLA; uso local | Erro de validação/negócio ou falha interna; nenhuma falha pode deixar alteração parcial |
| API NestJS | PostgreSQL | Síncrona | SQL na rede privada do Compose | Modelo conceitual e garantias deste HLD; detalhes no LLD | Sem SLA; execução local | Transação não confirmada é revertida; API não afirma sucesso sem confirmação |
| Desenvolvedor/agente | Harness versionado | Síncrona | Acesso a arquivos locais no repositório | `AGENTS.md`, templates e scripts | Não aplicável | Instruções ou verificação ausentes bloqueiam conclusão da tarefa |
| GitHub Actions | Comando de verificação e testes | Assíncrona, por evento de commit/PR | Runner do GitHub Actions | Workflow versionado e comando único do projeto | Sem SLA de serviço; status do workflow reportado ao PR | Falha de verificação bloqueia aprovação automatizada; decisão final de merge é humana |

Não há API de serviço externa, fila, cache, autenticação ou tráfego público na v1.

## 8. Realização de NFRs

| NFR | Tática | Componente | Como verificar |
|---|---|---|---|
| NFR-01 | PostgreSQL é autoridade do saldo; compra e idempotência compartilham fronteira transacional; saldo nunca fica negativo | API + PostgreSQL | Teste de integração concorrente: uma compra conclui, outra é rejeitada e saldo final é zero |
| NFR-02 | Usar PostgreSQL real em testes de integração, com banco isolado | Pipeline + PostgreSQL de teste | Executar suíte no ambiente local e na CI |
| NFR-03 | Compose inicia API e banco com volume local persistente e instruções de um comando | Ambiente local | Seguir README em ambiente limpo e consultar saldo após reinício |
| NFR-04 | CI executa exatamente o comando versionado usado localmente | GitHub Actions | Inspecionar workflow e executar o comando localmente |
| NFR-05 | Documentos, ADRs, implementação e testes se referenciam | Harness e documentação | Revisão de rastreabilidade FR/NFR nesta HLD e no README |
| NFR-06 | Núcleo do harness é texto e scripts versionados, sem dependência obrigatória de sintaxe exclusiva | Harness e documentação | Inspecionar `AGENTS.md` e executar verificações sem agente específico |
| NFR-07 | Documentação principal em português e resumo inglês no README | Harness e documentação | Revisão do README |
| NFR-08 | Licença MIT e política de colaboração documentadas no repositório | Harness e metadados do repositório | Verificar arquivo de licença e instruções de contribuição/feedback |

## 9. Deployment

- **Ambientes:** desenvolvimento local via Docker Compose e CI via GitHub Actions com banco descartável. Sem staging ou produção na v1.
- **Topologia:** um processo/container da API e um PostgreSQL no host local. A porta da API é vinculada a `127.0.0.1`; o banco permanece na rede privada do Compose, sem porta pública.
- **Escala:** uma instância local da API e uma instância local do banco. Não há meta de escala horizontal nem SLO de latência/throughput.
- **Stateful:** PostgreSQL usa volume persistente no desenvolvimento local; cada execução de testes usa banco isolado descartável. Sem cache, fila ou storage externo.
- **Backup/DR:** não aplicável à demonstração local; sem backups ou objetivo de recuperação na v1. Dados locais podem ser removidos pelo procedimento documentado de reset.
- **Segredos:** a API local não requer credenciais externas. Qualquer acesso futuro de agentes a segredos exige aprovação humana; ações de publicação/merge permanecem humanas.

## 10. Decisões de arquitetura (ADRs)

| ADR | Título | Status | Aplicação neste HLD |
|---|---|---|---|
| [0001](../adr/0001-nestjs-para-a-api.md) | NestJS para a API | Accepted | Seções 2, 4 e 9 |
| [0002](../adr/0002-postgresql-como-fonte-de-verdade.md) | PostgreSQL como fonte de verdade | Accepted | Seções 4–8 |
| [0003](../adr/0003-api-local-sem-autenticacao.md) | API local sem autenticação | Accepted | Seções 1, 2, 7 e 9 |
| [0004](../adr/0004-openapi-como-contrato-da-api.md) | OpenAPI como contrato da API | Accepted | Seções 2, 4 e 7 |

## 11. Riscos

| Risco | Impacto | Probabilidade | Mitigação |
|---|---|---|---|
| Porta/API acaba exposta fora do host local apesar da ausência de autenticação | Alto | Baixa | Vincular a porta a loopback, não expor a porta do PostgreSQL, documentar o limite e revisar o Compose |
| Registros idempotentes sem expiração crescem indefinidamente | Médio | Média | Explicitar o trade-off da v1; observar volume e decidir retenção somente com requisito futuro |
| Saldo atual sem ledger não permite auditoria/reconstrução de movimentações | Médio | Média | Declarar limite no README; não prometer auditoria; criar ADR e ampliar modelo se isso se tornar requisito |
| Volume local contém estado antigo que confunde reprodução | Baixo | Média | Documentar reset explícito e manter banco de teste separado e descartável |
| Concorrência é validada só com mocks | Alto | Baixa | Exigir PostgreSQL real na suíte de integração local e na CI |
| Harness parece portátil, mas depende de comportamento específico de agente | Médio | Média | Manter contrato canônico neutro e testar o comando de verificação sem agente |
| Ausência de meta de desempenho é interpretada como alta capacidade comprovada | Médio | Média | Não alegar escala/latência; posicionar throughput como questão futura, fora da v1 |

## 12. Questões abertas

Itens para o LLD; não bloqueiam a arquitetura de alto nível:

- [ ] Escolher ORM/acesso a dados, ferramenta de migrations e mecanismo concreto para baixa condicional e transações.
- [ ] Definir módulos internos da API e limites entre catálogo, estoque e idempotência.
- [ ] Definir rotas, payloads, estados HTTP, validações e estratégia de geração/publicação do OpenAPI.
- [ ] Especificar a representação do resultado idempotente, fingerprint da requisição e tratamento de retries concorrentes; retenção é indefinida na v1.
- [ ] Definir canonicalização física do SKU e configuração de teste do PostgreSQL local/CI.

## 13. Rastreabilidade

| Requisito | Componente(s) | Fluxo | NFR relacionado |
|---|---|---|---|
| FR-01 | Harness e documentação | README/case | NFR-07, NFR-08 |
| FR-02 | Harness e documentação | Uso do harness | NFR-06 |
| FR-03 | Harness e documentação | Fluxo IA-First | NFR-05, NFR-06 |
| FR-04 | Pipeline de verificação | Verificação local e CI | NFR-03, NFR-04 |
| FR-05 | Harness e pipeline | Mudança assistida | NFR-05 |
| FR-06 | Harness e documentação | Registro por milestone | NFR-05 |
| FR-07 | Harness e documentação | Uso do harness | NFR-06 |
| FR-08 | API de estoque | Operações de estoque | NFR-01, NFR-02 |
| FR-09 | API + PostgreSQL | Criação de produto | NFR-01, NFR-02 |
| FR-10 | API + PostgreSQL | Retry idempotente | NFR-01, NFR-02 |
| FR-11 | API de estoque | Entrada/compra | NFR-01, NFR-02 |
| FR-12 | API + PostgreSQL | Compra concorrente | NFR-01, NFR-02 |
| FR-13 | API + PostgreSQL | Compra/retry | NFR-01, NFR-02 |
| FR-14 | API de estoque | Limite de domínio | NFR-05 |
| NFR-01 | API + PostgreSQL | Compra concorrente | NFR-02 |
| NFR-02 | PostgreSQL de teste + pipeline | Verificação local e CI | NFR-04 |
| NFR-03 | Ambiente local | Inicialização Compose | NFR-04 |
| NFR-04 | Pipeline de verificação | Verificação CI | NFR-03 |
| NFR-05 | Harness e documentação | Rastreabilidade | NFR-06 |
| NFR-06 | Harness e documentação | Uso do harness | NFR-05 |
| NFR-07 | Harness e documentação | README/documentos | NFR-05 |
| NFR-08 | Repositório | Publicação/colaboração | NFR-05 |
