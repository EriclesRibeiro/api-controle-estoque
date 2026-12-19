# AGENTS.md — Contrato do projeto

Este arquivo é o contrato canônico para pessoas e agentes que trabalham no repositório `api-controle-estoque`. Ele usa apenas Markdown e comandos versionados: qualquer cliente de IA ou editor pode segui-lo. O [OpenCode](https://opencode.ai) é o cliente principal usado pelo autor, mas é um adaptador opcional — o método não depende de sintaxe exclusiva de fornecedor.

## 1. Contexto

- **O que é:** case público de portfólio que combina um harness de desenvolvimento IA-First com uma API local de controle de estoque. O objetivo é demonstrar decisões rastreáveis, verificação executável e correção sob concorrência.
- **Domínio:** produtos com SKU único normalizado, entrada de estoque, compra com baixa condicional e consulta de saldo. Toda escrita exige `Idempotency-Key`; a mesma chave com o mesmo conteúdo reproduz a resposta original sem reaplicar efeito, e com conteúdo diferente retorna `409 IDEMPOTENCY_KEY_REUSED`. Chaves não expiram na v1.
- **Fonte de verdade:** PostgreSQL. A compra só baixa quando há saldo suficiente e o saldo nunca fica negativo.
- **Escopo da v1:** API local sem autenticação, uso restrito a loopback, Docker Compose para execução local, OpenAPI versionado, CI no GitHub Actions e artefatos do harness.
- **Fora de escopo sem novo requisito e ADR:** autenticação, front-end, pagamentos, pedidos, reservas, ledger de movimentações, cache/fila/worker, deploy público, expiração de chaves, metas de desempenho e garantias de produção.

### Documentos que governam o trabalho

| Documento | Papel |
|---|---|
| [`docs/project/brief.md`](docs/project/brief.md) | Problema, proposta, público e critérios de sucesso. |
| [`docs/project/prd.md`](docs/project/prd.md) | Requisitos funcionais (FR), não funcionais (NFR) e critérios de aceitação (AC). |
| [`docs/architecture/hld.md`](docs/architecture/hld.md) | Arquitetura de alto nível, containers, fluxos e deployment. |
| [`docs/architecture/lld.md`](docs/architecture/lld.md) | Contrato de implementação: módulos, schema, contratos HTTP, algoritmos, erros, configuração, observabilidade e cenários obrigatórios (seção 14.3). |
| [`docs/adr/`](docs/adr/README.md) | Decisões arquiteturais duráveis. ADRs aceitas só mudam por supersessão. |
| [`docs/harness/workflow.md`](docs/harness/workflow.md) | Fluxo IA-First, pontos de decisão e revisão humana. |
| [`docs/journal/`](docs/journal/) | Diário curto por milestone, sem transcrições brutas. |
| [`openapi/openapi.yaml`](openapi/openapi.yaml) | Contrato OpenAPI 3.0.3 gerado pela aplicação e versionado. |

Em caso de conflito entre documentos, trate o PRD como fonte dos requisitos e o LLD/ADRs como fonte do design. Não resolva divergência silenciosamente: registre a decisão no documento apropriado antes ou junto da mudança de código.

## 2. Estrutura relevante

```text
.
├── AGENTS.md                 # este contrato
├── README.md                 # vitrine do case (PT + resumo EN)
├── src/
│   ├── main.ts               # bootstrap, validação de env, Swagger e logs
│   ├── app.module.ts         # composição dos módulos e ValidationPipe
│   ├── app.setup.ts          # prefixo /v1, X-Request-Id e log de conclusão
│   ├── openapi.ts            # configuração única do documento OpenAPI
│   ├── common/               # env (Zod), erros, filtro e pipes/guards HTTP
│   ├── database/             # PrismaService lazy (sem conexão no boot)
│   └── modules/
│       ├── catalog/          # criação de produto e consulta de saldo
│       ├── inventory/        # entrada e compra com baixa condicional
│       └── idempotency/      # reserva, fingerprint, replay e conflito
├── prisma/
│   ├── schema.prisma
│   └── migrations/           # SQL versionado, forward-only
├── test/
│   ├── unit/                 # funções puras, sem banco
│   ├── contract/             # OpenAPI vs. rotas e schemas (sem banco)
│   ├── integration/          # app Nest + PostgreSQL real via Testcontainers
│   ├── helpers/              # app de teste, DB, HTTP e validação Ajv
│   └── setup/                # Testcontainers global e env de teste
├── scripts/                  # geração e verificação do OpenAPI
├── openapi/openapi.yaml      # contrato gerado (não editar à mão)
├── Dockerfile / docker-compose.yml / docker-entrypoint.sh
├── .github/workflows/verify.yml
└── docs/                     # produto, arquitetura, ADRs, harness, templates e diário
```

## 3. Comandos

Requisitos locais: Node.js `>= 22` e npm. Docker Desktop em execução é necessário para `test:integration` (Testcontainers) e para o Compose.

| Comando | O que faz |
|---|---|
| `npm ci` | Instala dependências exatamente conforme o lockfile. |
| `npm run verify` | **Comando único de verificação**, o mesmo executado pela CI: `lint` → `typecheck` → `test:unit` → `test:contract` → `openapi:check` → `build` → `test:integration`. |
| `npm run lint` | ESLint em `src`, `test` e `scripts`. |
| `npm run typecheck` | `tsc --noEmit` com `strict`. |
| `npm run test:unit` | Testes unitários das regras puras. |
| `npm run test:contract` | Testes de contrato OpenAPI sem banco. |
| `npm run test:integration` | Integração com PostgreSQL 17 real via Testcontainers (`maxWorkers: 1`, `--runInBand`). |
| `npm run openapi:generate` | Regenera `openapi/openapi.yaml` a partir da aplicação. |
| `npm run openapi:check` | Falha se `openapi/openapi.yaml` estiver desatualizado. |
| `npm run build` | Compila a aplicação para `dist/`. |
| `docker compose up --build` | Sobe PostgreSQL + API em `http://127.0.0.1:${API_PORT:-3000}` com migrations aplicadas no entrypoint. |
| `docker compose down -v` | Encerra os containers e remove o volume local (reset de estado). |

Notas operacionais:

- Sempre que alterar controllers, DTOs, anotações do Swagger ou o próprio gerador OpenAPI, rode `npm run openapi:generate` e versione o YAML resultante. **Nunca edite `openapi/openapi.yaml` à mão.**
- Swagger UI local: `http://127.0.0.1:3000/docs` e JSON em `/docs-json` (com `DOCS_ENABLED=true`).
- Os testes de integração usam um container descartável próprio; **nunca** aponte os testes para o banco do Compose.
- Toque apenas nos arquivos necessários e preserve o estilo do código ao redor.

## 4. Fluxo de trabalho

O detalhamento está em [`docs/harness/workflow.md`](docs/harness/workflow.md). O ciclo mínimo é:

1. **Entender:** localize o requisito (FR/NFR/AC) e os cenários do LLD aplicáveis. Se faltar contexto, leia os documentos antes de alterar código.
2. **Decidir:** mudanças de comportamento, contrato ou arquitetura começam pela documentação. Decisões duráveis novas viram ADR (`docs/adr/NNNN-titulo.md`); decisões já tomadas são atualizadas no LLD/HLD/PRD, não sobrescritas em ADRs históricas.
3. **Implementar:** mantenha controllers finos, regras puras em `sku.ts`, `stock-rules.ts` e `fingerprint.ts`, SQL parametrizado nos repositórios e a transação apenas no `IdempotencyService`.
4. **Testar:** regras puras em testes unitários; respostas reais e cenários de concorrência/idempotência/falha na suíte de integração com PostgreSQL real; contrato OpenAPI nos testes de contrato e com Ajv na integração.
5. **Verificar:** execute `npm run verify` e só considere a tarefa concluída com o comando inteiro verde. Se Docker não estiver disponível, não declare a verificação completa: informe explicitamente o que não foi executado.
6. **Registrar:** adicione uma entrada curta no diário do milestone em `docs/journal/` com decisões, correções relevantes e revisões humanas — sem transcrições brutas de sessão.
7. **Relatar:** informe arquivos alterados, comandos executados, resultados, riscos e pendências. Commit, push e publicação dependem de aprovação humana.

## 5. Limites de autonomia e guardrails

- **Publicação e merge são humanos.** Agentes não fazem commit, push, abertura/merge de pull request, tags, releases ou publicação sem aprovação humana explícita para aquela ação. O autor mantém o controle do histórico Git e da publicação.
- **Segredos são humanos.** Não acesse, crie, leia ou exponha credenciais reais, tokens ou segredos. Use somente os valores locais descartáveis de `.env.example`. Nunca logue `DATABASE_URL`, `Idempotency-Key` em claro, cabeçalhos sensíveis ou corpos brutos de requisição. Logs usam `keyHash` truncado. Qualquer necessidade futura de segredo exige aprovação humana antes do acesso.
- **Não enfraqueça verificações.** É proibido remover, pular (`skip`, `only`), afrouxar asserções, mockar o banco no caminho crítico, reduzir cenários obrigatórios do LLD ou desabilitar regras de lint/typecheck para obter verde. Qualquer mudança em testes, cobertura ou no comando `verify` exige decisão documentada (ADR/LLD) e aprovação humana.
- **Não amplie o escopo sem decisão.** Novas dependências, endpoints, campos de contrato ou capacidades fora da v1 exigem requisito no PRD e decisão registrada. Evite abstrações sem necessidade comprovada.
- **Contrato primeiro.** Mudou o contrato HTTP? Atualize DTOs/anotações, regenere o OpenAPI e ajuste os testes de contrato e integração. O envelope de erro é `{ code, message, details? }`.
- **Consistência é responsabilidade do banco.** Não adicione locks em memória, cache, fila ou compensações fora da transação. O PostgreSQL é a única autoridade sobre SKU, saldo e idempotência.
- **Privacidade e escopo de dados.** Não inclua dados pessoais, credenciais ou transcrições de sessões no repositório. O diário é um resumo curado, não um log de conversa.
- **Idioma e rastreabilidade.** Documentação principal em português; o README mantém resumo em inglês. Referencie FR/NFR/AC e cenários do LLD ao alterar comportamento.

## 6. Critérios de conclusão

Uma tarefa só está concluída quando:

- [ ] O requisito ou correção está implementado e rastreado até o PRD/LLD/ADR aplicável.
- [ ] Documentação afetada foi atualizada (PRD, HLD, LLD, ADR, README ou workflow conforme o caso).
- [ ] `openapi/openapi.yaml` foi regenerado quando o contrato mudou e `npm run openapi:check` passa.
- [ ] Há testes adequados: unitários para regras puras, integração com PostgreSQL real para comportamento e cenários de concorrência/idempotência, e validação Ajv das respostas reais.
- [ ] `npm run verify` passou por inteiro localmente (ou a lacuna foi explicitamente reportada, sem alegar sucesso).
- [ ] O diário do milestone registra decisões, correções relevantes e revisões humanas do período.
- [ ] Nenhuma verificação foi enfraquecida sem decisão documentada e aprovação humana.
- [ ] O relatório final lista arquivos, comandos, resultados, riscos/pendências e deixa claro o que aguarda revisão humana (incluindo commit/publicação).
