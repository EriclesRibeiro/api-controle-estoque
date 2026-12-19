# LOW-LEVEL DESIGN (LLD): [Nome do sistema]

> **Status:** [rascunho | em revisão | final]  
> **Versão:** [0.1]  
> **Data:** [AAAA-MM-DD]  
> **Autor:** [Nome]  
> **HLD de referência:** [caminho para o HLD]  
> **Referências:** [Brief](../project/brief.md), [PRD](../project/prd.md), [ADRs](../adr/README.md)

## 1. Escopo e baseline

[O que este LLD detalha, o que fica fora e o baseline técnico já decidido.]

**Critérios de aceite cobertos:** [liste ACs/FRs/NFRs e observações.]

## 2. Convenções

| Área | Convenção adotada |
|---|---|
| Linguagem/framework | [Convenção] |
| Layout | [Convenção] |
| Domínio vs. I/O | [Convenção] |
| Contratos/erros | [Convenção] |
| Logs | [Convenção] |
| Testes | [Convenção] |
| Migrations | [Convenção] |

## 3. Estrutura de módulos

```text
.
├── src/
├── test/
├── scripts/
├── [outros diretórios]
└── [arquivos de configuração]
```

| Arquivo/artefato | Conteúdo mínimo | Requisitos |
|---|---|---|
| [Arquivo] | [Conteúdo] | [FR/NFR] |

## 4. Classes e módulos

[Responsabilidades, dependências permitidas e o que foi deliberadamente não criado.]

```mermaid
classDiagram
  class [Classe] {
    +[metodo]()
  }
```

## 5. Modelo de dados

[Diagrama ER, tabelas, colunas, tipos, constraints, índices e regras de retenção.]

```mermaid
erDiagram
  [ENTIDADE] {
    [tipo] [campo]
  }
```

## 6. Contratos de API

[Rotas, métodos, cabeçalhos, payloads, respostas de sucesso e erros. Referencie o contrato versionado.]

| Método e rota | Escrita? | Cabeçalhos | Sucesso | Erros |
|---|---|---|---|---|
| `[POST /v1/...]` | [Sim/Não] | [Cabeçalhos] | `[status]` | `[códigos]` |

## 7. Validação e regras de domínio

[Regras de normalização, faixas, canonicalização de fingerprint, validação de cabeçalhos e conteúdo.]

## 8. Algoritmos e transações

[Pseudocódigo ou passos numerados dos fluxos críticos: reserva idempotente, atualização condicional, replay, conflito. Inclua complexidade, casos de borda e critério de parada quando relevante.]

## 9. Tratamento de erros

[Envelope de erro, tabela de classes de erro com detecção, resposta, retry, log level e alerta. Deixe claro o que nunca pode vazar (stack, SQL, credenciais).]

## 10. Concorrência e consistência

[Isolamento, locks, predicados condicionais, invariantes, atomicidade, ordenação e retenção.]

## 11. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `[VAR]` | `[valor]` | [Sim/Não] | [Sim/Não] | [Efeito] |

[Validação no boot, arquivo de exemplo e regras de segredos.]

## 12. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `[evento]` | [info/warn/error/fatal] | [campos] | [quando] |

[Formato dos logs, correlação por request id, redaction e limites de privacidade.]

## 13. Testabilidade

### 13.1 Seams, fakes e banco

[O que é testado unitariamente, com HTTP real, com banco real e o que é falha injetada.]

### 13.2 Testes de contrato

[Como o contrato é gerado, verificado e validado nas respostas reais.]

### 13.3 Cenários obrigatórios

1. [Cenário verificável.]
2. [Cenário verificável.]

### 13.4 Comando único e CI

- `[npm run verify]` executa, nesta ordem: [etapas].
- [Requisitos de ambiente local.]
- [Workflow de CI: runner, versão, passos e limites.]

## 14. Rastreabilidade

| Requisito / AC | Módulo | Contrato/API | Teste |
|---|---|---|---|
| [FR-01] | [Módulo] | [Contrato] | [Cenário/teste] |

## 15. Questões abertas

[Questões bloqueantes ou “nenhuma questão bloqueante para a versão”. Itens fora de escopo.]

## 16. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| ADR-0001 (`docs/adr/0001-titulo-curto.md`) | [Título] | [Accepted] | [Como se aplica] |
