# API de Controle de Estoque — case IA-First

> API local em TypeScript/NestJS + PostgreSQL para demonstrar **idempotência** e **consistência de estoque sob concorrência**, desenvolvida com um **harness portátil de agentes** que liga problema, decisões, implementação e verificação.

[Licença MIT](LICENSE) · [Contrato OpenAPI](openapi/openapi.yaml) · [Documentação](docs/README.md) · [Resumo em inglês](#english-summary)

## Problema

Portfólios que usam IA frequentemente mostram apenas o artefato final: o contexto e as instruções do agente não estão versionados, as decisões não ficam registradas e não há critérios repetíveis de verificação. Fica difícil avaliar o critério de engenharia de quem construiu o quê, ou reproduzir o método.

O domínio escolhido — controle de estoque — expõe falhas que um CRUD comum esconde:

- um **retry** de compra pode dar baixa duas vezes;
- duas compras simultâneas podem vender a **última unidade** para dois clientes;
- dois cadastros com o mesmo SKU (variação de caixa/espaços) podem criar **produtos duplicados**.

## Proposta

O repositório integra três entregas:

1. **Harness portátil de desenvolvimento IA-First** — [`AGENTS.md`](AGENTS.md) como contrato canônico, [fluxo de trabalho documentado](docs/harness/workflow.md), [templates](docs/templates/README.md) para brief, PRD, HLD, LLD e ADR, [diário curto por milestone](docs/journal/) e um comando único de verificação (`npm run verify`) compartilhado entre execução local e CI. O núcleo é Markdown + scripts versionados, sem sintaxe exclusiva de fornecedor; o OpenCode é o cliente principal, não uma dependência do método.
2. **Documentação orientada a decisões** — [brief](docs/project/brief.md), [PRD](docs/project/prd.md), [HLD](docs/architecture/hld.md), [LLD](docs/architecture/lld.md) e [ADRs](docs/adr/README.md) registram requisitos, trade-offs, contratos, algoritmos e critérios de aceite antes e durante a implementação.
3. **API de estoque verificável** — NestJS 11 + TypeScript `strict`, Prisma + PostgreSQL 17, contrato OpenAPI 3.0.3 gerado pela aplicação e versionado, Docker Compose para execução local e testes de integração com PostgreSQL real via Testcontainers.

### Garantias da API

- **SKU único normalizado:** `trim` + comparação em minúsculas, preservando o texto original na resposta; 1–100 code points, sem caracteres de controle. Espaços internos distintos (`"A B"` × `"A  B"`) são SKUs distintos.
- **Idempotência obrigatória nas escritas:** toda escrita exige `Idempotency-Key` (1–255 caracteres ASCII imprimíveis `0x21–0x7E`). Mesma operação + mesmo conteúdo canônico devolve status e corpo originais com `Idempotency-Replayed: true`, sem reaplicar efeito. Mesma chave com operação ou conteúdo diferente retorna `409 IDEMPOTENCY_KEY_REUSED`. Rejeições de negócio persistidas (`404`, `409`, `422`) também são reproduzidas em retries. Chaves não expiram na v1.
- **Saldo nunca negativo:** compras usam `UPDATE ... WHERE stock >= quantidade RETURNING ...` dentro da mesma transação da reserva idempotente; concorrentes esperam o lock e reavaliam o predicado. `CHECK (stock >= 0)` é a barreira final no banco.
- **Limites de quantidade:** entradas e compras aceitam inteiros `1..2147483647`; entradas que ultrapassariam o saldo máximo retornam `422 STOCK_LIMIT_EXCEEDED`.
- **Falhas sem estado parcial:** reserva idempotente, alteração de saldo e resultado ficam na mesma transação `ReadCommitted`; qualquer falha faz rollback integral. Banco indisponível, timeout ou deadlock retornam `503 SERVICE_UNAVAILABLE` sem persistir efeito nem chave.
- **Erros seguros e observáveis:** envelope `{ code, message, details? }`, sem stack/SQL/credenciais; `X-Request-Id` (UUID v4 gerado pela API) em toda resposta; logs JSON em stdout com `requestId`, `keyHash` truncado e eventos de replay, conflito, validação, rejeição e falha de transação.

## Diagrama

```mermaid
flowchart LR
  subgraph Harness["Harness portátil (versionado)"]
    A["AGENTS.md + docs/ + templates/ + journal/"]
    V["npm run verify"]
  end

  Dev["Desenvolvedor / Agente<br/>(OpenCode como cliente principal)"] -->|"lê, decide, altera"| A
  Dev -->|"executa"| V
  CI["GitHub Actions<br/>(ubuntu-latest, Node 22)"] -->|"npm ci + npm run verify"| V

  V -->|"unit + contract"| V
  V -->|"build"| API["API de estoque<br/>NestJS 11 / TypeScript"]
  V -->|"integration (Testcontainers)"| PGTest[("PostgreSQL 17<br/>descartável")]

  Client["Cliente local<br/>(HTTP em 127.0.0.1)"] -->|"/v1/..."| API
  API -->|"SQL transacional"| PG[("PostgreSQL 17<br/>volume local")]
  API -.->|"gera e valida"| OA["openapi/openapi.yaml"]
```

Fluxo de uma compra concorrente da última unidade (detalhado no [HLD §5](docs/architecture/hld.md#5-fluxos-chave)):

```mermaid
sequenceDiagram
  actor A as Cliente A
  actor B as Cliente B
  participant API as API NestJS
  participant DB as PostgreSQL
  par Compra A
    A->>API: POST /purchases (Idempotency-Key A)
    API->>DB: BEGIN; reserva chave A; UPDATE ... WHERE stock >= 1
    DB-->>API: baixa confirmada (stock 0)
    API-->>A: 200 { stock: 0 }
  and Compra B concorrente
    B->>API: POST /purchases (Idempotency-Key B)
    API->>DB: BEGIN; reserva chave B; UPDATE ... WHERE stock >= 1
    DB-->>API: espera lock e reavalia: 0 linhas
    API-->>B: 422 INSUFFICIENT_STOCK (persistido)
  end
```

## Como o harness foi aplicado

| Artefato | Papel no método | Evidência no repositório |
|---|---|---|
| [`AGENTS.md`](AGENTS.md) | Contrato canônico: contexto, mapa, comandos, fluxo, limites de autonomia e critérios de conclusão. | Vale para qualquer cliente; não usa sintaxe exclusiva de ferramenta. |
| [`docs/harness/workflow.md`](docs/harness/workflow.md) | Fluxo problema → brief → PRD → HLD → ADRs → LLD → implementação → verificação → diário → publicação humana. | Define gates, pontos de decisão e o que exige revisão humana. |
| [`docs/templates/`](docs/templates/README.md) | Templates reutilizáveis de brief, PRD, HLD, LLD e ADR, compatíveis com os documentos do projeto. | Permitem adaptar o harness a outro projeto trocando caminhos e contexto. |
| [`docs/journal/`](docs/journal/) | Diário curto por milestone: decisões, correções relevantes, evidências e revisões humanas. | [`0001-fundacao-e-api-v1.md`](docs/journal/0001-fundacao-e-api-v1.md), sem transcrições brutas. |
| [`package.json`](package.json) + [`verify.yml`](.github/workflows/verify.yml) | Comando único `npm run verify` usado localmente e na CI, sem passos privilegiados. | `lint` → `typecheck` → `test:unit` → `test:contract` → `openapi:check` → `build` → `test:integration`. |
| [PRD](docs/project/prd.md), [HLD](docs/architecture/hld.md), [LLD](docs/architecture/lld.md), [ADRs](docs/adr/README.md) | Decisões e critérios registrados antes do código, com rastreabilidade FR/NFR/AC. | LLD §14.3 lista os 29 cenários obrigatórios; §15 liga requisitos a módulos e testes. |
| Guardrails | Publicação/merge, acesso a segredos e enfraquecimento de verificações exigem aprovação humana; mudanças de verificação exigem decisão documentada. | Aplicado neste ciclo: nenhum commit/push foi feito pelo agente; o diff aguarda revisão humana. |

O ciclo seguido foi o do próprio [workflow](docs/harness/workflow.md): a documentação existente definiu os requisitos e o design; a implementação seguiu o LLD como contrato; os cenários obrigatórios viraram testes de integração com banco real; decisões e correções do período foram registradas no diário. O OpenCode foi o cliente principal de edição e execução, mas nada no contrato depende dele.

## Provas e evidências

Com `npm run verify` (mesmo comando da CI) em ambiente local com Docker Desktop:

| Etapa | Resultado |
|---|---|
| `lint` + `typecheck` | ESLint e `tsc --noEmit` (`strict`) sem erros. |
| `test:unit` | **6 suítes, 81 testes** — SKU, fingerprint, chave idempotente, regras de faixa de saldo, env e classificação de erros de banco. |
| `test:contract` | **1 suíte, 6 testes** — OpenAPI 3.0.3, versão `1.0.0`, rotas Nest × documento, `openapi/openapi.yaml` em sincronia, cabeçalhos e validação Ajv. |
| `openapi:check` | Regenera o documento a partir da aplicação e falha se `openapi/openapi.yaml` divergir. |
| `build` | Compilação NestJS para `dist/`. |
| `test:integration` | **6 suítes, 35 testes** com app Nest completo + PostgreSQL 17 real (Testcontainers, `maxWorkers: 1`). |

Provas centrais cobertas pela suíte de integração (cenários 1–29 do [LLD §14.3](docs/architecture/lld.md#143-cenários-obrigatórios)):

- **Última unidade:** duas compras concorrentes com chaves distintas resultam exatamente em uma `200` e uma `422`, saldo final `0`; cenário misto de entradas e compras concorrentes termina com saldo `>= 0` igual à soma dos deltas aceitos.
- **Idempotência:** retry sequencial e concorrente (até cinco chamadas simultâneas) executa o efeito uma única vez e devolve o corpo histórico com `Idempotency-Replayed: true`; mesma chave com quantidade, produto, rota ou operação diferente retorna `409 IDEMPOTENCY_KEY_REUSED` sem efeito; rejeições persistidas são reproduzidas mesmo após o estado mudar.
- **SKU:** criação concorrente do mesmo SKU gera um `201` e um `409` com uma única linha; normalização, code points e caracteres de controle são validados.
- **Falhas:** trigger temporário que aborta `UPDATE` em `products` prova rollback integral (`500`, saldo inalterado, nenhuma chave persistida) e a mesma chave funciona após remover o trigger; banco em porta fechada retorna `503` sem persistir efeito nem chave; ambiente inválido encerra o boot com log `fatal` e exit code `1` sem vazar segredo.
- **Contrato e HTTP:** respostas reais de sucesso e erro são validadas com Ajv contra `openapi/openapi.yaml`; toda resposta carrega `X-Request-Id`; `415`, JSON malformado e `404` de rota são normalizados sem vazar stack/SQL.
- **Observabilidade:** processo real iniciado com `DOCS_ENABLED=true` emite logs JSON com `requestId` e os eventos `app.started`, `http.request.completed`, `request.validation_failed`, `idempotency.replay`, `idempotency.conflict` e `domain.rejection`, sem registrar `Idempotency-Key` em claro nem `DATABASE_URL`.

A CI em [`.github/workflows/verify.yml`](.github/workflows/verify.yml) roda em `ubuntu-latest` com Node.js 22, executa `npm ci` e `npm run verify`, e não faz deploy, publicação ou merge. Detalhes de rastreabilidade requisito → módulo → teste estão na [LLD §15](docs/architecture/lld.md#15-rastreabilidade).

Também foi executado um smoke local do Compose em 2026-12-19: build multi-stage, `db` saudável, migration aplicada no entrypoint, criação/replay/conflito, entrada, compra, rejeição `422`, consulta a `/docs-json`, saldo preservado após `docker compose restart api` e reset com `docker compose down -v` (o produto anterior retorna `404` ao subir de novo). O passo a passo está no [diário 0001](docs/journal/0001-fundacao-e-api-v1.md).

A collection Postman foi validada com Newman contra a API local em Compose em 2026-12-19: **29 requisições, 58 scripts de teste, 153 asserções, 0 falhas** em duas execuções consecutivas (repetível sem resetar o banco). Veja [Testar com Postman](#testar-com-postman).

## Execução local

**Pré-requisitos:** Node.js `>= 22`, npm e Docker Desktop em execução (necessário para o Compose e para os testes de integração com Testcontainers).

### Subir a API com Docker Compose

```bash
docker compose up --build
```

- API: `http://127.0.0.1:3000` (porta do host configurável em `API_PORT`).
- Swagger UI: `http://127.0.0.1:3000/docs` · OpenAPI JSON: `http://127.0.0.1:3000/docs-json`.
- O entrypoint aplica `prisma migrate deploy` antes de iniciar a API.
- O PostgreSQL fica em volume persistente (`postgres_data`) e **não publica porta no host**.
- Para resetar o estado local: `docker compose down -v`.

Exemplo de fluxo (com a API no ar):

```bash
# 1. Criar produto (SKU é normalizado: " ABC-123 " vira "ABC-123")
curl -s -X POST http://127.0.0.1:3000/v1/products \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-criar-produto' \
  -d '{"sku":" ABC-123 "}'

# 2. Registrar entrada (troque <productId> pelo id retornado)
curl -s -X POST http://127.0.0.1:3000/v1/products/<productId>/entries \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-entrada-1' \
  -d '{"quantity":10}'

# 3. Comprar 3 unidades
curl -s -X POST http://127.0.0.1:3000/v1/products/<productId>/purchases \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-compra-1' \
  -d '{"quantity":3}'

# 4. Consultar saldo
curl -s http://127.0.0.1:3000/v1/products/<productId>/stock
```

Repetir a compra com a mesma `Idempotency-Key` e o mesmo corpo devolve o resultado original com `Idempotency-Replayed: true` e não baixa o saldo novamente. Reutilizar a chave com outro conteúdo retorna `409 IDEMPOTENCY_KEY_REUSED`.

Para rodar a API fora do Compose, aponte `DATABASE_URL` para um PostgreSQL 17 acessível e exporte as variáveis de `.env.example` (a aplicação valida o ambiente no boot; `.env` não é carregado automaticamente pelo processo — o Compose injeta as variáveis). Depois execute `npm run prisma:migrate` (ou `prisma migrate deploy`) e `npm run start:dev`/`npm run start`.

### Testar com Postman

Com a API no ar, importe no Postman (**Import → Files**) a collection pronta [`postman/api-controle-estoque.postman_collection.json`](postman/api-controle-estoque.postman_collection.json) e, opcionalmente, o environment [`postman/local.postman_environment.json`](postman/local.postman_environment.json) (`baseUrl = http://127.0.0.1:3000`; a collection já usa esse valor como padrão).

- **3 pastas, 29 requisições:** **1. Fluxo principal** (criar produto → consultar saldo → entrada → compra → saldo final), **2. Idempotência e rejeições persistidas** (replays com `Idempotency-Replayed: true`, conflitos `409 IDEMPOTENCY_KEY_REUSED` por conteúdo ou operação diferente, replay de `409`/`422` inclusive após o saldo mudar) e **3. Validações e erros** (SKU duplicado/inválido, `Idempotency-Key` ausente ou com espaço, quantidade inválida, campo desconhecido, `415`, JSON malformado, UUID inválido, produto/rota inexistentes e `422 STOCK_LIMIT_EXCEEDED`).
- **Como rodar:** execute na ordem (Collection Runner ou envio sequencial). A pasta 1 gera SKU e chaves novos a cada execução, então a collection pode ser repetida sem resetar o banco; as pastas 2 e 3 reutilizam as variáveis `productId`, `sku`, `createKey`, `entryKey`, `purchaseKey`, `insufficientKey` e `duplicateKey`.
- **Asserções:** os scripts de teste validam status, formato dos corpos, `X-Request-Id` (UUID v4), `Idempotency-Replayed`, `Cache-Control: no-store` e ausência de stack/SQL/credenciais nas respostas (153 asserções no total).
- **Sem o Postman:** rode com Newman: `npx newman run postman/api-controle-estoque.postman_collection.json -e postman/local.postman_environment.json`.
- **Direto do OpenAPI:** o contrato [`openapi/openapi.yaml`](openapi/openapi.yaml) (ou `http://127.0.0.1:3000/docs-json`) também pode ser importado no Postman em **Import → File/URL**; o Swagger UI fica em `http://127.0.0.1:3000/docs`.

### Executar as verificações

```bash
npm ci
npm run verify
```

`npm run verify` exige Docker em execução para `test:integration`: o setup global sobe um container `postgres:17-alpine` descartável, aplica `prisma migrate deploy` e o encerra ao final. Os testes nunca usam o banco do Compose.

Comandos individuais: `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:contract`, `npm run test:integration`, `npm run openapi:generate`, `npm run openapi:check`, `npm run build`.

## API em resumo

Contrato completo em [`openapi/openapi.yaml`](openapi/openapi.yaml).

| Operação | Rota | `Idempotency-Key` | Sucesso | Erros principais |
|---|---|---|---|---|
| Criar produto | `POST /v1/products` | Obrigatória | `201 { id, sku, stock, createdAt }` | `400`, `409 SKU_ALREADY_EXISTS`, `409 IDEMPOTENCY_KEY_REUSED`, `503` |
| Consultar saldo | `GET /v1/products/:productId/stock` | Ignorada | `200 { productId, sku, stock }` (`Cache-Control: no-store`) | `400`, `404 PRODUCT_NOT_FOUND`, `503` |
| Registrar entrada | `POST /v1/products/:productId/entries` | Obrigatória | `200 { productId, sku, stock }` | `400`, `404`, `409 IDEMPOTENCY_KEY_REUSED`, `422 STOCK_LIMIT_EXCEEDED`, `503` |
| Registrar compra | `POST /v1/products/:productId/purchases` | Obrigatória | `200 { productId, sku, stock }` | `400`, `404`, `409 IDEMPOTENCY_KEY_REUSED`, `422 INSUFFICIENT_STOCK`, `503` |

- Escritas exigem `Content-Type: application/json` (parâmetros como `charset=utf-8` são aceitos); caso contrário `415 UNSUPPORTED_MEDIA_TYPE`.
- Corpo de entrada/compra aceita somente `{ "quantity": inteiro }`; campos desconhecidos retornam `400 VALIDATION_ERROR` com `details: [{ field, issue }]`.
- Erros usam `{ code, message, details? }`; `500`/`503` não expõem detalhes internos.

## Mapa do repositório

```text
.
├── AGENTS.md                  # contrato canônico para pessoas e agentes
├── README.md                  # este documento (PT + resumo EN)
├── LICENSE                    # MIT
├── docs/
│   ├── project/               # brief e PRD
│   ├── architecture/          # HLD e LLD
│   ├── adr/                   # decisões arquiteturais (0001–0005)
│   ├── harness/workflow.md    # fluxo IA-First
│   ├── templates/             # templates de brief, PRD, HLD, LLD e ADR
│   └── journal/               # diário curto por milestone
├── src/                       # API NestJS (common, database, modules)
├── prisma/                    # schema e migrations SQL
├── test/                      # unit, contract, integration, helpers e setup
├── scripts/                   # geração e check do OpenAPI
├── openapi/openapi.yaml       # contrato OpenAPI 3.0.3 gerado e versionado
├── postman/                   # collection v2.1 + environment local (Postman/Newman)
├── Dockerfile                 # multi-stage (build + runtime enxuto)
├── docker-compose.yml         # API + PostgreSQL 17 local
├── docker-entrypoint.sh       # prisma migrate deploy + node dist/main.js
├── .github/workflows/verify.yml
└── .env.example               # referência de variáveis locais (sem segredos reais)
```

## Governança, contribuição e contato

- **Licença:** [MIT](LICENSE).
- **Feedback e contribuições:** issues abertas em [github.com/EriclesRibeiro/api-controle-estoque/issues](https://github.com/EriclesRibeiro/api-controle-estoque/issues). Pull requests externos são bem-vindos, **sem compromisso de prazo ou SLA**.
- **Limites de autonomia:** agentes e contribuições automatizadas não publicam, mesclam, fazem push ou acessam segredos sem aprovação humana explícita; verificações e testes não podem ser enfraquecidos sem decisão documentada e revisão humana. Veja [`AGENTS.md`](AGENTS.md).
- **Escopo:** projeto local de demonstração, sem autenticação e sem deploy público. Não deve ser exposto à internet nem usado como serviço de produção.
- **Contato:** Ericles Ribeiro — [@EriclesRibeiro](https://github.com/EriclesRibeiro) no GitHub.

## English Summary

**Inventory Control API — an AI-First portfolio case.**

This repository demonstrates a portable AI-first engineering harness through a small, verifiable inventory API. The harness is a set of versioned Markdown contracts and scripts — not vendor-specific prompts: [`AGENTS.md`](AGENTS.md) defines context, commands, workflow, autonomy limits and completion criteria; [`docs/harness/workflow.md`](docs/harness/workflow.md) describes the path from problem to verification; [`docs/templates/`](docs/templates/README.md) provides reusable brief, PRD, HLD, LLD and ADR templates; [`docs/journal/`](docs/journal/) keeps short milestone notes without raw transcripts. OpenCode is the author's primary client, but the core works with any human or agent.

The API (TypeScript strict, NestJS 11, Prisma, PostgreSQL 17) showcases real correctness concerns behind a simple CRUD: normalized unique SKUs, mandatory `Idempotency-Key` on all writes with original-response replay and conflict detection, idempotency records that never expire in v1, conditional stock decrements that prevent negative balances under concurrent purchases, and transactional integrity so failures never leave partial state. The OpenAPI 3.0.3 contract is generated from the app and versioned at [`openapi/openapi.yaml`](openapi/openapi.yaml). A ready-to-import Postman collection in [`postman/`](postman/api-controle-estoque.postman_collection.json) mirrors the contract with chained variables and assertions covering the happy path, idempotency replays/conflicts, persisted rejections and validation errors; it can also be run with Newman.

A single command, `npm run verify` — the same one run by GitHub Actions — executes lint, typecheck, unit tests, OpenAPI contract tests, drift check, build and integration tests against a real disposable PostgreSQL 17 via Testcontainers. The integration suite covers all 29 mandatory scenarios from the LLD, including two concurrent purchases of the last unit (exactly one succeeds, one is rejected, stock ends at zero), concurrent retries of the same key, injected mid-transaction failures, database unavailability returning `503`, and invalid boot configuration failing fast with a fatal log.

Run locally with `docker compose up --build` (API at `http://127.0.0.1:3000`, Swagger UI at `/docs`; reset state with `docker compose down -v`) and verify with `npm ci && npm run verify`. Docker Desktop must be running for Compose and integration tests. See [Execução local](#execução-local) for details.

Scope is strictly local: no authentication, no public deployment, no ledger, payments, front-end or production guarantees. Licensed under MIT; feedback via GitHub issues and external PRs are welcome without any SLA. Contact: Ericles Ribeiro ([@EriclesRibeiro](https://github.com/EriclesRibeiro)).
