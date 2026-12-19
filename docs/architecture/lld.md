# LOW-LEVEL DESIGN (LLD): API de Controle de Estoque e Verificação Local

> **Status:** final  
> **Versão:** 1.0  
> **Data:** 2026-12-19  
> **Autor:** Ericles Ribeiro  
> **HLD de referência:** [docs/architecture/hld.md](hld.md)  
> **Referências:** [Brief](../project/brief.md), [PRD](../project/prd.md), [ADRs](../adr/README.md)

## 1. Escopo e baseline

Este LLD detalha a implementação da v1 do case: a API HTTP de estoque em NestJS, o schema PostgreSQL, a idempotência das escritas, a baixa condicional de saldo, o ambiente local com Docker Compose, a geração do contrato OpenAPI, a suíte de testes e o workflow de CI. Também fixa os artefatos do harness que fazem parte do entregável de engenharia, sem detalhar o texto editorial de cada documento.

**Dentro deste LLD**

- API NestJS com criação de produto, consulta de saldo, entrada de estoque e compra com baixa.
- PostgreSQL como fonte de verdade, incluindo schema, constraints, índices, migrations e retenção.
- Mecanismo de idempotência obrigatório em escritas, com replay do resultado e conflito por conteúdo diferente.
- Mecanismo concorrente de baixa condicional e as garantias de saldo não negativo.
- Contrato OpenAPI gerado pela aplicação, documentação local e testes de contrato.
- Docker Compose, Dockerfile, configuração, logs estruturados e comando único de verificação.
- Estrutura mínima do harness: `AGENTS.md`, README, templates, diário por milestone, licença e CI.
- Testes unitários, de contrato e de integração com PostgreSQL real e descartável.

**Fora deste LLD**

- Autenticação, autorização, multi-tenancy, front-end, pagamentos, pedidos, reservas, ledger de movimentações, cache, filas, workers e deploy público.
- Retenção ou expurgo de chaves idempotentes na v1; chaves não expiram.
- Metas de throughput, latência, disponibilidade, backup e recuperação de desastre.
- Conteúdo editorial final do README e dos documentos de produto; o LLD define os arquivos e seus critérios de aceite.

**Baseline técnico**

- Node.js 22 LTS, TypeScript em modo `strict`, NestJS 11.x (major corrente fixado no lockfile).
- Prisma ORM e Prisma Migrate ([ADR-0005](../adr/0005-prisma-para-acesso-a-dados-e-migrations.md)).
- PostgreSQL 17 (`postgres:17-alpine`) no Compose e nos testes.
- Jest, Supertest e Testcontainers para integração; `@nestjs/swagger` para OpenAPI; `nestjs-pino` para logs.
- Nenhum código de runtime existe ainda; os documentos de produto, arquitetura e ADRs são a especificação reutilizada.

**Critérios de aceite cobertos**

O design satisfaz AC1–AC7 do PRD por meio dos módulos, contratos e testes mapeados na seção 15. AC8 (publicação, uso em candidaturas e feedbacks) é um processo de portfólio fora do runtime; é apoiado pelo README e pelo diário, mas não é verificável por software.

## 2. Convenções

| Área | Convenção adotada |
|---|---|
| Linguagem/framework | TypeScript estrito; NestJS com módulos de feature e injeção de dependência nativa. |
| Layout | `src/common` para infraestrutura transversal; `src/database` para Prisma; `src/modules/<feature>` para catálogo, estoque e idempotência. |
| Domínio vs. I/O | Regras puras em arquivos de domínio (`sku.ts`, `stock-rules.ts`, `fingerprint.ts`); SQL e acesso ao banco em repositórios Prisma. |
| Controllers | Finos: validam o contrato HTTP, extraem cabeçalhos, delegam ao serviço e traduzem o resultado para status/corpo. |
| Serviços | Orquestram o caso de uso e a fronteira transacional; não montam SQL diretamente. |
| Repositórios | Encapsulam SQL parametrizado e recebem o cliente transacional `tx`; nunca abrem transação própria. |
| Banco | `snake_case` em tabelas/colunas; UUID como `uuid`; inteiros para quantidade; `timestamptz` para tempo. |
| JSON | `camelCase`; IDs em UUID minúsculo; timestamps ISO 8601 UTC; erros no envelope `{ code, message, details? }`. |
| Validação | DTOs com `class-validator` e `@nestjs/swagger`; `ValidationPipe` com `whitelist`, `forbidNonWhitelisted`, `transform` e sem conversão implícita de tipos. |
| Erros | Códigos de erro estáveis em maiúsculas; domínio não lança exceção dentro da transação — retorna um resultado persistível. |
| SQL | Sempre parametrizado com `$queryRaw`/`$executeRaw`; nenhuma concatenação de valores de entrada. |
| Logs | JSON estruturado em stdout; `requestId` em todas as linhas; sem corpo bruto de requisição e sem chave idempotente em claro. |
| Testes | Unitários para funções puras; contrato sem banco; integração com PostgreSQL real via Testcontainers; suíte de integração serial. |
| Migrations | SQL versionado e forward-only; `prisma migrate dev` em desenvolvimento e `prisma migrate deploy` em execução local e testes. |
| Formatação | ESLint + Prettier; `npm run lint` e `npm run typecheck` fazem parte do comando único de verificação. |

## 3. Estrutura de módulos

```
.
├── src/
│   ├── main.ts                         # bootstrap HTTP, request id, Swagger e filtros globais
│   ├── app.module.ts                   # composição dos módulos
│   ├── openapi.ts                      # configuração única do documento OpenAPI
│   ├── common/
│   │   ├── config/env.ts               # schema Zod das variáveis de ambiente
│   │   ├── errors/api-error.ts         # erro com status/código/mensagem
│   │   ├── errors/api-exception.filter.ts
│   │   ├── http/request-id.middleware.ts
│   │   ├── http/idempotency-key.pipe.ts
│   │   └── http/json-content-type.guard.ts
│   ├── database/
│   │   ├── prisma.module.ts
│   │   └── prisma.service.ts           # PrismaClient singleton, sem conexão no boot
│   └── modules/
│       ├── idempotency/
│       │   ├── idempotency.module.ts
│       │   ├── idempotency.service.ts  # transação, reserva, replay e conflito
│       │   ├── idempotency.repository.ts
│       │   ├── fingerprint.ts          # canonicalização e SHA-256
│       │   ├── idempotency-key.ts      # validação do cabeçalho
│       │   └── write-outcome.ts        # tipos de resultado persistível
│       ├── catalog/
│       │   ├── catalog.module.ts
│       │   ├── catalog.controller.ts
│       │   ├── catalog.service.ts
│       │   ├── catalog.repository.ts
│       │   ├── sku.ts
│       │   └── dto/
│       │       ├── create-product.dto.ts
│       │       ├── product-response.dto.ts
│       │       └── stock-response.dto.ts
│       └── inventory/
│           ├── inventory.module.ts
│           ├── inventory.controller.ts
│           ├── inventory.service.ts
│           ├── inventory.repository.ts
│           ├── stock-rules.ts
│           └── dto/
│               └── quantity.dto.ts
├── prisma/
│   ├── schema.prisma
│   └── migrations/                     # migrations SQL versionadas
├── test/
│   ├── setup/
│   │   ├── global-setup.ts             # Testcontainers + prisma migrate deploy
│   │   ├── global-teardown.ts
│   │   └── env.ts
│   ├── helpers/
│   │   ├── db.ts                       # reset e seeds diretos para testes
│   │   └── http.ts                     # app de teste e requisições concorrentes
│   ├── unit/
│   ├── contract/
│   └── integration/
├── scripts/
│   ├── generate-openapi.ts
│   └── check-openapi.ts
├── openapi/
│   └── openapi.yaml                    # contrato versionado
├── docker-compose.yml
├── Dockerfile
├── docker-entrypoint.sh                # migrate deploy + start
├── .env.example
├── .github/workflows/verify.yml
├── AGENTS.md
├── README.md
├── LICENSE
└── docs/
    ├── harness/workflow.md             # fluxo IA-First
    ├── templates/                      # brief, PRD, HLD, LLD e ADR
    └── journal/                        # diário curto por milestone
```

**Novo vs. reutilizado**

- **Novo:** todo o runtime, schema, migrations, Compose, CI, scripts de OpenAPI e artefatos do harness.
- **Reutilizado:** o PRD, o HLD, os ADRs existentes e este LLD como contrato de implementação; o repositório já contém a documentação de produto e arquitetura, mas nenhum código de aplicação.
- **Deliberadamente não criado:** interfaces/abstrações para um segundo banco ou um segundo provedor de estoque. Há um único adapter (Prisma/PostgreSQL) e os testes usam o banco real; criar ports adicionais seria abstração decorativa.

**Artefatos do harness**

| Arquivo | Conteúdo mínimo | Requisitos |
|---|---|---|
| `README.md` | Problema, proposta, diagrama, como o harness foi aplicado, provas/evidências, instruções locais, mapa do repositório e contato; texto principal em português e resumo em inglês. | FR-01, NFR-07 |
| `AGENTS.md` | Contexto do projeto, mapa relevante, comandos (`npm run verify`, Compose), fluxo de trabalho, limites de autonomia (aprovação humana para publicar/mesclar ou acessar segredos; não enfraquecer verificações sem decisão registrada) e critérios de conclusão. | FR-02, FR-05, FR-07, NFR-06 |
| `docs/harness/workflow.md` | Fluxo IA-First do problema à verificação, com pontos de decisão, revisão humana e registro no diário. | FR-03 |
| `docs/templates/` | Templates de brief, PRD, HLD, LLD e ADR, compatíveis com os artefatos já usados no repositório. | FR-03 |
| `docs/journal/NNNN-milestone.md` | Registro curto por milestone: decisões, correções relevantes e revisões humanas; sem transcrições brutas. | FR-06 |
| `LICENSE` | Licença MIT; issues abertas para feedback e PRs externos sem SLA, documentados no README. | NFR-08 |

## 4. Classes e módulos

```mermaid
classDiagram
  class CatalogController {
    +createProduct(dto, idempotencyKey)
    +getStock(productId)
  }
  class InventoryController {
    +registerEntry(productId, dto, idempotencyKey)
    +registerPurchase(productId, dto, idempotencyKey)
  }
  class CatalogService {
    +createProduct(key, sku) IdempotentResult
    +getStock(productId) StockView
  }
  class InventoryService {
    +registerEntry(key, productId, quantity) IdempotentResult
    +registerPurchase(key, productId, quantity) IdempotentResult
  }
  class IdempotencyService {
    +executeWrite(command) IdempotentResult
  }
  class IdempotencyRepository {
    +reserve(tx, key, operation, fingerprint) boolean
    +find(tx, key) Record
    +finalize(tx, key, status, body) void
  }
  class CatalogRepository {
    +insertIfSkuAbsent(tx, product) ProductRow
    +findStock(productId) StockView
  }
  class InventoryRepository {
    +incrementWithinLimit(tx, productId, quantity, max) StockRow
    +decrementIfEnough(tx, productId, quantity) StockRow
    +findStockRow(tx, productId) StockRow
  }
  class PrismaService {
    +transaction()
    +queryRaw()
    +executeRaw()
  }
  class ApiExceptionFilter {
    +catch(exception, host)
  }
  class SkuRules {
    <<module>>
    +normalize(raw) NormalizedSku
  }
  class Fingerprint {
    <<module>>
    +build(operation, payload) string
  }

  CatalogController --> CatalogService
  InventoryController --> InventoryService
  CatalogService --> IdempotencyService
  CatalogService --> CatalogRepository
  InventoryService --> IdempotencyService
  InventoryService --> InventoryRepository
  IdempotencyService --> IdempotencyRepository
  IdempotencyService --> PrismaService
  IdempotencyRepository --> PrismaService
  CatalogRepository --> PrismaService
  InventoryRepository --> PrismaService
  CatalogService ..> SkuRules
  CatalogService ..> Fingerprint
  InventoryService ..> Fingerprint
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `CatalogController` | Expor `POST /v1/products` e `GET /v1/products/:productId/stock`; validar contrato e definir status HTTP. | Controller fino | FR-08, FR-09, FR-10 |
| `InventoryController` | Expor entrada e compra; validar UUID, quantidade e cabeçalhos. | Controller fino | FR-08, FR-10–12 |
| `CatalogService` | Normalizar SKU, calcular fingerprint, executar criação idempotente e consultar saldo. | Application service | FR-08, FR-09, FR-10 |
| `InventoryService` | Calcular fingerprint e executar entrada/compra idempotente com baixa condicional. | Application service | FR-08, FR-10–13, NFR-01 |
| `IdempotencyService` | Abrir transação, reservar a chave, executar o callback de negócio, persistir o resultado e decidir replay/conflito. | Orquestrador transacional | FR-10, FR-13, NFR-01 |
| `IdempotencyRepository` | Reservar (`INSERT ... ON CONFLICT DO NOTHING`), buscar e finalizar registros idempotentes com SQL parametrizado. | Repository | FR-10, FR-13 |
| `CatalogRepository` | Inserir produto com conflito de SKU tratado e consultar saldo por ID. | Repository | FR-08, FR-09 |
| `InventoryRepository` | Incrementar/decrementar com predicado atômico e `RETURNING`; distinguir produto inexistente. | Repository | FR-11, FR-12, NFR-01 |
| `PrismaService` | Fornecer Prisma Client singleton e transações interativas; conexão lazy. | Adapter de infraestrutura | FR-13, NFR-02 |
| `ApiExceptionFilter` | Converter validações, erros HTTP e falhas inesperadas no envelope estável, sem vazar stack/SQL. | Adapter de erro | NFR-05 |
| `SkuRules` | Remover espaços externos, validar tamanho/caracteres e produzir a forma canônica minúscula. | Função de domínio | FR-09 |
| `Fingerprint` | Serializar método, rota e payload canônico e calcular SHA-256. | Função de domínio | FR-10 |
| Harness/documentação | README, `AGENTS.md`, fluxo, templates, diário, licença e política de colaboração. | Artefatos versionados | FR-01–07, NFR-05–08 |

**Fronteira transacional:** o `IdempotencyService` é o único ponto que abre a transação de escrita. O callback recebido por ele executa um único caso de uso usando os repositórios com o `tx` recebido. Nenhum repositório de escrita abre transação própria, garantindo que reserva idempotente, alteração de saldo e resultado persistido sejam confirmados ou revertidos juntos.

## 5. Contratos de API

### 5.1 Convenções transversais

- **Base URL local:** `http://127.0.0.1:3000`; prefixo de versão `/v1`.
- **Autenticação:** nenhuma na v1 ([ADR-0003](../adr/0003-api-local-sem-autenticacao.md)). A porta do host é publicada apenas em loopback e o PostgreSQL não expõe porta no Compose.
- **Formato:** `application/json` (parâmetros como `charset` são aceitos); respostas de erro seguem o envelope abaixo.
- **Identificação de requisição:** `X-Request-Id` é gerado pela API (UUID v4) para cada requisição, retornado no cabeçalho de resposta e usado nos logs. Um `X-Request-Id` enviado pelo cliente é ignorado.
- **Idempotência:** `Idempotency-Key` é obrigatório em todas as escritas (`POST /v1/products`, `POST /v1/products/:productId/entries`, `POST /v1/products/:productId/purchases`). O valor é opaco, case-sensitive, com 1 a 255 caracteres ASCII visíveis (`0x21`–`0x7E`), sem espaços. Chaves são globais no banco da v1 (não há tenant/usuário).
- **Replay:** repetição da mesma operação e do mesmo conteúdo canônico retorna exatamente o status e o corpo originais (mesmo objeto JSON; a ordem das propriedades não é significativa), com o cabeçalho `Idempotency-Replayed: true`. A primeira execução não envia esse cabeçalho. O status original é preservado, inclusive `201` e rejeições de negócio.
- **Conflito de chave:** a mesma chave com operação ou conteúdo canônico diferente retorna `409 IDEMPOTENCY_KEY_REUSED`, sem efeito e sem alterar o registro original.
- **Erros de validação e infraestrutura não são persistidos:** requisições que falham em `400`, `404` de rota, `415`, `500` ou `503` não vinculam a chave. Uma rejeição de negócio (`404 PRODUCT_NOT_FOUND`, `409 SKU_ALREADY_EXISTS`, `422 INSUFFICIENT_STOCK`, `422 STOCK_LIMIT_EXCEEDED`) é persistida e reproduzível.
- **Precedência:** validações de contrato (`Content-Type`, `Idempotency-Key`, UUID e corpo) ocorrem antes de abrir a transação e antes de consultar fingerprints; uma requisição inválida nunca produz replay nem conflito.
- **Paginação:** não se aplica — não há endpoint de coleção.
- **Rate limit:** não se aplica na v1 — uso local e sem autenticação; o limite de exposição é a interface de loopback.
- **Versionamento:** versão na URI (`/v1`). Mudanças incompatíveis exigem `/v2`; adições compatíveis permanecem em `/v1`. O documento OpenAPI usa `info.version: 1.0.0`.

**Envelope de erro**

```json
{
  "code": "VALIDATION_ERROR",
  "message": "A requisição contém campos inválidos.",
  "details": [
    { "field": "quantity", "issue": "deve ser um inteiro entre 1 e 2147483647" }
  ]
}
```

`details` é opcional. Erros de domínio usam `{ code, message }` sem detalhes internos. A API nunca retorna stack trace, SQL ou credenciais.

**Códigos de erro**

| HTTP | Código | Quando ocorre |
|---|---|---|
| 400 | `VALIDATION_ERROR` | JSON malformado, campo desconhecido, tipo/faixa inválida, UUID inválido, `Idempotency-Key` ausente ou com formato inválido. |
| 404 | `PRODUCT_NOT_FOUND` | UUID válido sem produto correspondente. |
| 404 | `NOT_FOUND` | Rota ou método inexistente; envelope normalizado pelo filtro. |
| 409 | `SKU_ALREADY_EXISTS` | SKU normalizado já cadastrado. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Chave já vinculada a operação/conteúdo diferente. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `POST` com `Content-Type` diferente de `application/json`. |
| 422 | `INSUFFICIENT_STOCK` | Compra excede o saldo disponível. |
| 422 | `STOCK_LIMIT_EXCEEDED` | Entrada faria o saldo exceder `2147483647`. |
| 500 | `INTERNAL_ERROR` | Falha inesperada; transação revertida; sem detalhes internos. |
| 503 | `SERVICE_UNAVAILABLE` | Banco indisponível, timeout de transação ou espera por conexão esgotada; nenhum efeito persistido. |

### 5.2 `POST /v1/products` — criar produto

- **Requisito:** FR-08, FR-09, FR-10, FR-13.
- **Auth:** nenhuma (ADR-0003).
- **Request:** cabeçalho `Idempotency-Key` obrigatório; `Content-Type: application/json`.
```json
{
  "sku": "  ABC-123  "
}
```
  - `sku`: string; espaços externos removidos; 1 a 100 code points após o trim; caracteres de controle (`U+0000`–`U+001F`, `U+007F`) rejeitados; espaços internos preservados; nenhuma normalização Unicode ou de acentos.
- **Response 201:**
```json
{
  "id": "0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10",
  "sku": "ABC-123",
  "stock": 0,
  "createdAt": "2026-12-19T15:04:05.123Z"
}
```
  - `sku` é a forma exibida (trim aplicado, caixa original preservada); a forma canônica minúscula é interna.
  - `stock` é sempre `0` na criação.
- **Erros:** `400 VALIDATION_ERROR`; `409 SKU_ALREADY_EXISTS`; `409 IDEMPOTENCY_KEY_REUSED`; `415 UNSUPPORTED_MEDIA_TYPE`; `500 INTERNAL_ERROR`; `503 SERVICE_UNAVAILABLE`.
- **Idempotência:** operação `POST /v1/products`; fingerprint usa o SKU canônico. O status `201` e o corpo são persistidos. Retry com a mesma chave e o mesmo SKU canônico reproduz `201`; mesma chave com outro SKU canônico retorna `409 IDEMPOTENCY_KEY_REUSED`. `409 SKU_ALREADY_EXISTS` é um resultado persistido.
- **Paginação:** não se aplica.
- **Rate limit:** não se aplica.
- **Versionamento:** `/v1`.

### 5.3 `GET /v1/products/:productId/stock` — consultar saldo

- **Requisito:** FR-08.
- **Auth:** nenhuma (ADR-0003).
- **Request:** `productId` em UUID válido (com hífens; normalizado para minúsculas). `Idempotency-Key` não é exigido nem interpretado; se enviado, é ignorado. Sem corpo.
- **Response 200:**
```json
{
  "productId": "0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10",
  "sku": "ABC-123",
  "stock": 12
}
```
- **Erros:** `400 VALIDATION_ERROR` (UUID inválido); `404 PRODUCT_NOT_FOUND`; `500 INTERNAL_ERROR`; `503 SERVICE_UNAVAILABLE`.
- **Idempotência:** não se aplica; operação de leitura sem efeitos.
- **Paginação:** não se aplica.
- **Rate limit:** não se aplica.
- **Versionamento:** `/v1`.
- **Cache:** resposta com `Cache-Control: no-store`; a leitura vê o estado confirmado no momento da consulta.

### 5.4 `POST /v1/products/:productId/entries` — registrar entrada

- **Requisito:** FR-08, FR-10, FR-11, FR-13.
- **Auth:** nenhuma (ADR-0003).
- **Request:** `Idempotency-Key` obrigatório; `Content-Type: application/json`; `productId` em UUID válido.
```json
{
  "quantity": 10
}
```
  - `quantity`: número JSON inteiro entre `1` e `2147483647`; strings, floats, booleanos, campos desconhecidos e ausentes são rejeitados.
- **Response 200:**
```json
{
  "productId": "0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10",
  "sku": "ABC-123",
  "stock": 22
}
```
- **Erros:** `400 VALIDATION_ERROR`; `404 PRODUCT_NOT_FOUND`; `409 IDEMPOTENCY_KEY_REUSED`; `415 UNSUPPORTED_MEDIA_TYPE`; `422 STOCK_LIMIT_EXCEEDED`; `500 INTERNAL_ERROR`; `503 SERVICE_UNAVAILABLE`.
- **Idempotência:** operação `POST /v1/products/{productId}/entries`; fingerprint inclui UUID normalizado e quantidade. São persistidos `200`, `404 PRODUCT_NOT_FOUND` e `422 STOCK_LIMIT_EXCEEDED`. Replay devolve o status e o corpo originais; uma nova tentativa após um `422` exige uma nova chave, pois a mesma chave reproduz a rejeição.
- **Paginação:** não se aplica.
- **Rate limit:** não se aplica.
- **Versionamento:** `/v1`.

### 5.5 `POST /v1/products/:productId/purchases` — registrar compra

- **Requisito:** FR-08, FR-10–14, NFR-01.
- **Auth:** nenhuma (ADR-0003).
- **Request:** `Idempotency-Key` obrigatório; `Content-Type: application/json`; `productId` em UUID válido.
```json
{
  "quantity": 1
}
```
  - `quantity`: número JSON inteiro entre `1` e `2147483647`.
  - Não há pagamento, cliente, endereço, pedido ou expedição; a compra é um comando de baixa de saldo, não uma entidade persistida.
- **Response 200:**
```json
{
  "productId": "0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10",
  "sku": "ABC-123",
  "stock": 21
}
```
- **Erros:** `400 VALIDATION_ERROR`; `404 PRODUCT_NOT_FOUND`; `409 IDEMPOTENCY_KEY_REUSED`; `415 UNSUPPORTED_MEDIA_TYPE`; `422 INSUFFICIENT_STOCK`; `500 INTERNAL_ERROR`; `503 SERVICE_UNAVAILABLE`.
- **Idempotência:** operação `POST /v1/products/{productId}/purchases`; fingerprint inclui UUID normalizado e quantidade. São persistidos `200`, `404 PRODUCT_NOT_FOUND` e `422 INSUFFICIENT_STOCK`. Retry idêntico reproduz a resposta sem nova baixa; nova chave é necessária para uma nova intenção de compra.
- **Paginação:** não se aplica.
- **Rate limit:** não se aplica.
- **Versionamento:** `/v1`.

**Exemplo de rejeição de negócio**

```json
{
  "code": "INSUFFICIENT_STOCK",
  "message": "Estoque insuficiente para a quantidade solicitada."
}
```

## 6. Modelo de dados

```mermaid
erDiagram
  PRODUCTS {
    uuid id PK
    text sku
    text sku_normalized UK
    integer stock
    timestamptz created_at
  }
  IDEMPOTENCY_RECORDS {
    text idempotency_key PK
    text operation
    text fingerprint
    smallint response_status
    jsonb response_body
    timestamptz created_at
  }
```

Não há chave estrangeira entre as tabelas. O registro idempotente é autocontido: guarda operação, fingerprint e resposta; eventual referência a um produto existe apenas dentro do corpo JSON armazenado. Isso é compatível com a ausência de ledger e com a retenção indefinida dos registros.

| Tabela | Campos principais | Índices (consulta atendida) | Partição | Retenção |
|---|---|---|---|---|
| `products` | `id uuid PK`; `sku text NOT NULL`; `sku_normalized text NOT NULL UNIQUE`; `stock integer NOT NULL DEFAULT 0`; `created_at timestamptz(3) NOT NULL DEFAULT now()`. | `products_pkey` em `id`: atende `UPDATE`/`SELECT` por produto. `products_sku_normalized_key` único em `sku_normalized`: atende unicidade de SKU e o alvo de `ON CONFLICT (sku_normalized)`. | Nenhuma na v1; um único PostgreSQL local/CI. | Persistente no volume local até reset explícito; sem delete na v1. |
| `idempotency_records` | `idempotency_key text PK`; `operation text NOT NULL`; `fingerprint text NOT NULL`; `response_status smallint NULL`; `response_body jsonb NULL`; `created_at timestamptz(3) NOT NULL DEFAULT now()`. | `idempotency_records_pkey` em `idempotency_key`: atende reserva/conflito e leitura de replay. Sem índice em `created_at` porque não há consulta de retenção. | Nenhuma na v1; particionar por data só faria sentido com expurgo, que não existe. | Indefinida na v1 ([ADR-0002](../adr/0002-postgresql-como-fonte-de-verdade.md)); crescimento é risco conhecido. |

**Constraints e integridade**

| Constraint | Regra | Comportamento em violação |
|---|---|---|
| `products_sku_normalized_key` | `sku_normalized` único. | A inserção usa `ON CONFLICT (sku_normalized) DO NOTHING`; zero linhas retornadas vira `409 SKU_ALREADY_EXISTS` persistido. |
| `products_stock_non_negative` | `CHECK (stock >= 0)`. | Deve ser inalcançável pelo caminho normal; se violar, o PostgreSQL aborta a transação, o `UPDATE` é revertido e a API responde `500 INTERNAL_ERROR` (bug ou corrupção). |
| `products_sku_not_blank` | `CHECK (char_length(sku) > 0 AND char_length(sku_normalized) > 0)`. | Validação de entrada deveria impedir; violação aborta a transação e retorna `500 INTERNAL_ERROR`. |
| `idempotency_records_result_pair` | `CHECK ((response_status IS NULL) = (response_body IS NULL))`. | O par só fica nulo durante a reserva dentro da transação; violação de um dos lados aborta e retorna `500 INTERNAL_ERROR`. |
| `idempotency_records_completed` | Constraint trigger `DEFERRABLE INITIALLY DEFERRED` que, no `COMMIT`, verifica se a linha corrente ainda tem `response_status` ou `response_body` nulos. | Impede que uma reserva sem resultado se torne visível por bug; violação aborta o commit e retorna `500 INTERNAL_ERROR`. |
| `idempotency_records_status_range` | `CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599)`. | Aborta a transação; indica bug de mapeamento de status. |
| `idempotency_records_fingerprint_len` | `CHECK (char_length(fingerprint) = 64)`. | Aborta a transação; indica bug na geração do SHA-256. |
| `idempotency_records_pkey` | `idempotency_key` único. | A reserva usa `ON CONFLICT (idempotency_key) DO NOTHING`; zero linhas aciona leitura e decisão de replay/conflito. |

**Migrations, backfill e reset**

- Schema declarado em `prisma/schema.prisma`; a migration inicial contém as tabelas, a unique de SKU, os `CHECK` manuais acima e um constraint trigger diferido que impede o commit de uma reserva idempotente sem resultado.
- Desenvolvimento: `prisma migrate dev` gera e aplica a migration; o SQL é revisado e versionado. Runtime local: `docker-entrypoint.sh` executa `prisma migrate deploy` antes de iniciar o processo. Testes: o setup global aplica `prisma migrate deploy` no container efêmero.
- Não há backfill: o projeto começa com banco vazio. Migrations são forward-only; não há `down` obrigatório.
- Reset local: `docker compose down -v` remove o volume. O banco de testes nunca compartilha volume com o Compose.

## 7. Máquinas de estado

### 7.1 Registro idempotente

```mermaid
stateDiagram-v2
  [*] --> Inexistente
  Inexistente --> Reservado: INSERT ON CONFLICT DO NOTHING (transação aberta)
  Reservado --> Concluido: UPDATE do resultado + COMMIT
  Reservado --> Abortado: ROLLBACK, timeout ou erro
  Concluido --> [*]
  Abortado --> [*]
```

`Reservado` e `Abortado` são estados conceituais internos à transação; somente `Concluido` é visível fora dela. O PostgreSQL não torna uma reserva parcial visível, e o constraint trigger diferido `idempotency_records_completed` rejeita no commit qualquer linha corrente ainda sem resultado.

| Estado | Evento | Próximo estado | Inválido? | Resposta/comportamento |
|---|---|---|---|---|
| Inexistente | Escrita com chave nova | Reservado | Não | Insere o registro dentro da transação e executa o caso de uso. |
| Reservado | Caso de uso retorna resultado (sucesso ou rejeição de domínio) | Concluido | Não | `UPDATE ... WHERE response_status IS NULL AND response_body IS NULL` e `COMMIT`; o registro passa a ser imutável. |
| Reservado | Erro inesperado, timeout ou falha de conexão | Abortado | Não | Rollback remove reserva e alteração de saldo; API responde `500`/`503`. |
| Concluido | Retry com mesma operação e fingerprint | Concluido (inalterado) | Não | Devolve status/corpo armazenados e `Idempotency-Replayed: true`; não reexecuta. |
| Concluido | Mesma chave com operação/fingerprint diferente | Concluido (inalterado) | Sim (nova execução) | `409 IDEMPOTENCY_KEY_REUSED`; nenhuma alteração. |
| Concluido | Tentativa de finalizar novamente | — | Sim | O `UPDATE` com `WHERE response_status IS NULL` afeta zero linhas; erro interno, rollback e `500`. |
| Reservado | Concorrência com a mesma chave | — | Bloqueio | A segunda transação espera o desfecho da primeira; depois faz replay ou conflito, ou assume a reserva se a primeira abortou. |

### 7.2 Produto e saldo

`Product` não tem estados mutáveis de ciclo de vida na v1: é criado com saldo zero e não pode ser removido, arquivado ou ter o SKU alterado. O atributo `stock` é um inteiro com invariantes, não um estado discreto.

| Situação | Evento | Resultado | Inválido? | Resposta |
|---|---|---|---|---|
| Produto inexistente | Criação com SKU disponível | Produto persistido com `stock = 0`. | Não | `201 Created`. |
| Produto existente | Criação com mesmo SKU normalizado | Nenhuma linha criada. | Sim | `409 SKU_ALREADY_EXISTS`, persistido se a chave for nova. |
| Produto existente | Entrada `q` com `stock + q <= 2147483647` | `stock` incrementado em `q`. | Não | `200 OK`. |
| Produto existente | Entrada `q` com `stock + q > 2147483647` | Nenhuma alteração. | Sim | `422 STOCK_LIMIT_EXCEEDED`, persistido. |
| Produto existente | Compra `q` com `stock >= q` | `stock` decrementado em `q`. | Não | `200 OK`. |
| Produto existente | Compra `q` com `stock < q` | Nenhuma alteração. | Sim | `422 INSUFFICIENT_STOCK`, persistido. |
| Qualquer produto | Quantidade `<= 0`, fracionária, textual ou ausente | Requisição não entra na transação. | Sim | `400 VALIDATION_ERROR`, não persistido. |
| Produto inexistente | Entrada ou compra | Nenhuma alteração. | Sim | `404 PRODUCT_NOT_FOUND`, persistido. |
| Qualquer produto | Exclusão ou alteração de SKU | Operação não existe. | Sim | Rota inexistente (`404 NOT_FOUND`); não há transição. |

## 8. Fluxos detalhados

### 8.1 Escrita idempotente e replay concorrente

```mermaid
sequenceDiagram
  actor C1 as Cliente original
  actor C2 as Cliente em retry
  participant API as API NestJS
  participant DB as PostgreSQL

  par Requisição original (chave K, conteúdo A)
    C1->>API: POST com Idempotency-Key: K
    API->>DB: BEGIN (Read Committed)
    API->>DB: INSERT idempotency_records ... ON CONFLICT DO NOTHING
    DB-->>API: linha reservada
    API->>DB: Executa o caso de uso (UPDATE/INSERT ... RETURNING)
    DB-->>API: resultado de negócio
    API->>DB: UPDATE idempotency_records SET status/body WHERE resultado IS NULL
    API->>DB: COMMIT
    DB-->>API: commit confirmado
    API-->>C1: status original, sem Idempotency-Replayed
  and Retry concorrente (mesma chave K)
    C2->>API: POST com Idempotency-Key: K
    API->>DB: BEGIN (Read Committed)
    API->>DB: INSERT idempotency_records ... ON CONFLICT DO NOTHING
    Note over DB: aguarda o COMMIT/ROLLBACK da transação original
    DB-->>API: 0 linhas inseridas (original confirmou)
    API->>DB: SELECT operation, fingerprint, resultado WHERE chave = K
    DB-->>API: registro do conteúdo A
    alt fingerprint e operação iguais
      API-->>C2: mesmo status/corpo + Idempotency-Replayed: true
    else fingerprint ou operação diferentes
      API-->>C2: 409 IDEMPOTENCY_KEY_REUSED
    end
  end
```

Se a transação original abortar em vez de confirmar, a inserção do retry deixa de conflitar e passa a ser a dona da chave, executando o caso de uso. O cliente nunca recebe sucesso antes do `COMMIT`; uma queda da API depois do commit e antes da resposta é resolvida pelo retry com a mesma chave.

### 8.2 Compra concorrente da última unidade

```mermaid
sequenceDiagram
  actor A as Comprador A
  actor B as Comprador B
  participant API as API NestJS
  participant DB as PostgreSQL

  Note over DB: produto P com stock = 1, chaves K1 e K2 distintas

  par Compra A (K1, quantidade 1)
    A->>API: POST /v1/products/P/purchases
    API->>DB: BEGIN e reserva K1
    API->>DB: UPDATE products SET stock = stock - 1 WHERE id = P AND stock >= 1 RETURNING ...
    Note over DB: obtém o lock da linha de P
    DB-->>API: stock = 0
    API->>DB: finaliza K1 com 200 e stock 0
    API->>DB: COMMIT
    API-->>A: 200 OK, stock = 0
  and Compra B (K2, quantidade 1)
    B->>API: POST /v1/products/P/purchases
    API->>DB: BEGIN e reserva K2
    API->>DB: UPDATE products SET stock = stock - 1 WHERE id = P AND stock >= 1 RETURNING ...
    Note over DB: espera o lock de P e, após o COMMIT de A, reavalia o predicado e obtém 0 linhas
    DB-->>API: 0 linhas
    API->>DB: SELECT existência de P
    DB-->>API: existe, stock = 0
    API->>DB: finaliza K2 com 422 INSUFFICIENT_STOCK
    API->>DB: COMMIT
    API-->>B: 422 INSUFFICIENT_STOCK
  end

  Note over A,B: saldo final 0, exatamente uma compra conclui e nenhuma baixa parcial
```

O vencedor depende do escalonamento do PostgreSQL e não é garantido pelo teste. A garantia é o invariante: no máximo uma compra conclui e o saldo nunca fica negativo.

### 8.3 Rejeição de domínio, erro transitório e compensação

```mermaid
sequenceDiagram
  participant C as Cliente
  participant API as API NestJS
  participant DB as PostgreSQL

  C->>API: Escrita com Idempotency-Key K
  API->>DB: BEGIN, reserva K, executa operação
  alt Rejeição de negócio (ex.: saldo insuficiente)
    DB-->>API: 0 linhas no UPDATE condicional
    API->>DB: finaliza K com 422 e COMMIT
    API-->>C: 422 persistido e reproduzível
  else Erro inesperado, timeout ou queda de conexão
    DB-->>API: erro (ex.: timeout, 08006, 40P01)
    API->>DB: ROLLBACK automático
    Note over DB: saldo e registro idempotente não persistem
    API-->>C: 503 SERVICE_UNAVAILABLE ou 500 INTERNAL_ERROR
    Note over C: cliente pode repetir a mesma chave com backoff; a API não faz retry interno
  end
```

Timeouts: transação interativa com `DATABASE_TX_TIMEOUT_MS=5000` e `DATABASE_TX_MAX_WAIT_MS=2000`. A API não repete automaticamente nenhuma operação; a compensação é o rollback transacional. Recomenda-se que um cliente externo repita no máximo três vezes, com backoff exponencial, e sempre com a mesma chave para `503`/timeout.

## 9. Algoritmos

### 9.1 Normalização de SKU

```
função normalizarSku(bruto):
  se bruto não é string: rejeitar VALIDATION_ERROR("sku")
  exibicao = bruto.trim()
  se quantidadeDeCodePoints(exibicao) < 1 ou > 100: rejeitar VALIDATION_ERROR("sku")
  se exibicao contém caractere de controle (U+0000–U+001F ou U+007F):
    rejeitar VALIDATION_ERROR("sku")
  canonico = exibicao.toLowerCase()
  retornar { exibicao, canonico }
```

- **Complexidade:** tempo O(n), espaço O(n), com `n` o tamanho do SKU.
- **Casos de borda:** string vazia ou somente espaços é rejeitada; espaços internos são preservados; `" ABC "` e `"abc"` produzem o mesmo canônico `abc`; `"ACME 1"` e `"ACME  1"` produzem canônicos diferentes; não há normalização Unicode/acentos.
- **Critério de parada:** uma única passada; nenhuma tentativa de corrigir o valor.

### 9.2 Fingerprint da escrita

```
função calcularFingerprint(operacao, payload):
  // operacao = método + " " + template da rota
  // payload = objeto com campos em ordem fixa e valores canônicos
  preImagem = operacao + "\n" + JSON.stringify(payload)
  retornar sha256Hex(UTF8(preImagem))  // 64 caracteres hex minúsculos
```

| Operação | `operacao` | `payload` canônico |
|---|---|---|
| Criar produto | `POST /v1/products` | `{"sku":"<sku canônico>"}` |
| Registrar entrada | `POST /v1/products/{productId}/entries` | `{"productId":"<uuid minúsculo>","quantity":<inteiro>}` |
| Registrar compra | `POST /v1/products/{productId}/purchases` | `{"productId":"<uuid minúsculo>","quantity":<inteiro>}` |

- O template da rota usa `{productId}` literal, não o UUID concreto; o UUID entra no payload canônico em minúsculas.
- Como o payload é construído pelo servidor com campos fixos e valores já validados, a ordem das chaves do JSON original não altera o fingerprint.
- `" ABC "` e `"abc"` no corpo de criação têm o mesmo fingerprint; `"abc"` e `"xyz"` têm fingerprints diferentes. Usar a mesma chave em rotas diferentes gera operações diferentes e, portanto, conflito.
- **Complexidade:** O(n) no tamanho da entrada; **critério de parada:** hash único, sem retry.
- **Casos de borda:** requisição inválida é rejeitada antes do fingerprint e não reserva a chave; UUID inválido idem.

### 9.3 Execução idempotente transacional

```
função executarEscritaIdempotente(cmd):
  // cmd = { chave, operacao, fingerprint, executar(tx) -> { status, body } }
  retornar prisma.$transaction(async tx =>
    reservado = tx.$queryRaw`
      INSERT INTO idempotency_records (idempotency_key, operation, fingerprint)
      VALUES (${cmd.chave}, ${cmd.operacao}, ${cmd.fingerprint})
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING idempotency_key`

    se reservado.length == 1:
      resultado = await cmd.executar(tx)   // rejeições de domínio retornam; não lançam
      finalizadas = tx.$executeRaw`
        UPDATE idempotency_records
        SET response_status = ${resultado.status},
            response_body = ${JSON.stringify(resultado.body)}::jsonb
        WHERE idempotency_key = ${cmd.chave}
          AND response_status IS NULL
          AND response_body IS NULL`
      se finalizadas != 1: lançar ErroInterno("idempotency_finalize_mismatch")
      retornar { tipo: "executada", status: resultado.status, body: resultado.body }

    registro = tx.$queryRaw`
      SELECT operation, fingerprint, response_status, response_body
      FROM idempotency_records
      WHERE idempotency_key = ${cmd.chave}`
    se registro.length != 1 ou registro.response_status é nulo:
      lançar ErroInterno("idempotency_record_incomplete")

    se registro.operation != cmd.operacao ou registro.fingerprint != cmd.fingerprint:
      retornar { tipo: "conflito" }

    retornar { tipo: "replay", status: registro.response_status, body: registro.response_body }
  , {
    isolationLevel: "ReadCommitted",
    timeout: DATABASE_TX_TIMEOUT_MS,
    maxWait: DATABASE_TX_MAX_WAIT_MS
  })
```

- **Complexidade:** uma inserção e uma atualização indexadas por chave (O(log N)), mais a operação de negócio O(1); espaço O(1) por requisição.
- **Casos de borda:** retry concorrente espera a transação original; se ela abortar, a reserva do retry prossegue; se ela confirmar, ocorre replay/conflito. Registro sem resultado visível indica bug e vira `500` com rollback.
- **Critério de parada:** exatamente uma transação e um callback; não há loop nem retry interno.

### 9.4 Criação de produto

```
função criarProduto(tx, skuNormalizado):
  id = randomUUID()
  linhas = tx.$queryRaw`
    INSERT INTO products (id, sku, sku_normalized, stock)
    VALUES (${id}::uuid, ${skuNormalizado.exibicao}, ${skuNormalizado.canonico}, 0)
    ON CONFLICT (sku_normalized) DO NOTHING
    RETURNING id, sku, stock, created_at`
  se linhas.length == 1:
    retornar 201 { id, sku, stock, createdAt }
  senão:
    retornar 409 { code: "SKU_ALREADY_EXISTS", message: "Já existe um produto com este SKU." }
```

- **Complexidade:** O(log N) pela unique de SKU; espaço O(1).
- **Casos de borda:** UUIDs são gerados no servidor; colisão de UUID é desprezível e, se ocorrer, viola a PK e retorna `500`. SKUs com a mesma forma canônica conflitam; a forma exibida do primeiro cadastro é preservada.
- **Critério de parada:** uma inserção; zero linhas é um resultado de negócio, não um retry.

### 9.5 Entrada de estoque

```
função registrarEntrada(tx, productId, quantidade):
  linhas = tx.$queryRaw`
    UPDATE products
    SET stock = stock + ${quantidade}
    WHERE id = ${productId}::uuid
      AND stock <= ${2147483647 - quantidade}
    RETURNING id, sku, stock`
  se linhas.length == 1:
    retornar 200 { productId: id, sku, stock }
  produto = tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid`
  se produto vazio:
    retornar 404 { code: "PRODUCT_NOT_FOUND", message: "Produto não encontrado." }
  senão:
    retornar 422 { code: "STOCK_LIMIT_EXCEEDED", message: "A entrada excede o saldo máximo suportado." }
```

- **Complexidade:** O(log N) pelo índice de PK e O(1) de atualização; espaço O(1).
- **Casos de borda:** `quantidade` já validada em `1..2147483647`; o predicado `stock <= MAX - quantidade` impede overflow do `integer`; a reavaliação após espera de lock garante que duas entradas concorrentes não ultrapassem o máximo.
- **Critério de parada:** uma atualização condicional e, somente em zero linhas, uma consulta de existência.

### 9.6 Compra com baixa condicional

```
função registrarCompra(tx, productId, quantidade):
  linhas = tx.$queryRaw`
    UPDATE products
    SET stock = stock - ${quantidade}
    WHERE id = ${productId}::uuid
      AND stock >= ${quantidade}
    RETURNING id, sku, stock`
  se linhas.length == 1:
    retornar 200 { productId: id, sku, stock }
  produto = tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid`
  se produto vazio:
    retornar 404 { code: "PRODUCT_NOT_FOUND", message: "Produto não encontrado." }
  senão:
    retornar 422 { code: "INSUFFICIENT_STOCK", message: "Estoque insuficiente para a quantidade solicitada." }
```

- **Complexidade:** O(log N) pelo índice de PK e O(1) de atualização; espaço O(1).
- **Casos de borda:** a compra que disputa a última unidade espera o lock e reavalia o predicado; zero linhas com produto existente significa insuficiência no instante serializado da atualização, mesmo que outra transação reponha o saldo logo depois. O cliente deve usar uma nova chave para uma nova intenção.
- **Critério de parada:** uma atualização condicional e, em zero linhas, uma consulta de existência; sem retry automático.

## 10. Tratamento de erros

O `ApiExceptionFilter` normaliza erros do Nest, do `ValidationPipe`, do parser JSON e de exceções inesperadas. Resultados de domínio não passam pelo filtro: já são `{ status, body }` persistíveis e o controller define o status HTTP e o cabeçalho de replay. O filtro nunca expõe stack, SQL, nomes de tabela ou credenciais.

| Classe de erro | Onde é detectada | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| `Idempotency-Key` ausente, vazia, longa ou com caractere inválido | `IdempotencyKeyPipe` antes da transação | `400 VALIDATION_ERROR`; não reserva a chave | Não; corrigir o cliente | `info` | Não |
| JSON malformado, campo desconhecido, tipo/faixa inválida, UUID inválido | Parser/`ValidationPipe`/pipe de UUID | `400 VALIDATION_ERROR`; sem efeito | Não; corrigir a requisição | `info` | Não |
| `Content-Type` não JSON em escrita | Guard de conteúdo | `415 UNSUPPORTED_MEDIA_TYPE`; sem efeito | Não | `info` | Não |
| Mesma chave com operação/fingerprint diferente | Conflito na reserva + comparação | `409 IDEMPOTENCY_KEY_REUSED`; registro original intacto | Não; nova chave só para nova intenção | `warn` | Não |
| SKU duplicado | `ON CONFLICT (sku_normalized) DO NOTHING` retorna zero linhas | `409 SKU_ALREADY_EXISTS` persistido | Não | `info` | Não |
| Produto inexistente | `UPDATE` afeta zero linhas e `SELECT` de existência falha | `404 PRODUCT_NOT_FOUND` persistido | Não | `info` | Não |
| Saldo insuficiente | `UPDATE ... WHERE stock >= q` afeta zero linhas e produto existe | `422 INSUFFICIENT_STOCK` persistido | Não; nova tentativa exige nova chave | `info` | Não |
| Entrada excede o saldo máximo | `UPDATE ... WHERE stock <= MAX - q` afeta zero linhas e produto existe | `422 STOCK_LIMIT_EXCEEDED` persistido | Não; nova tentativa exige nova chave | `info` | Não |
| Retry da mesma chave enquanto a original está em andamento | Bloqueio no `INSERT ... ON CONFLICT`; após commit há replay | Replay com `Idempotency-Replayed: true` | Não; o retry é a própria repetição idempotente | `info` | Não |
| Espera por lock/transação excede timeout | Prisma/PostgreSQL (`P2028`, timeout) | `503 SERVICE_UNAVAILABLE`; rollback; nada persistido | Sim, pelo cliente, com a mesma chave, máx. 3 tentativas e backoff | `error` | Não automatizado |
| Banco indisponível ou conexão perdida | Prisma (`P1001`, `P1002`, `P1008`, `P1017`, `08006`, etc.) | `503 SERVICE_UNAVAILABLE`; rollback; nada persistido | Sim, pelo cliente, com a mesma chave, máx. 3 tentativas | `error` | Não automatizado |
| Deadlock/serialização inesperada | PostgreSQL (`40P01`, `40001`) | `503 SERVICE_UNAVAILABLE`; rollback; nada persistido | Sim, pelo cliente, com a mesma chave | `error` | Não automatizado |
| Bug, violação de `CHECK`, `finalize` sem linha ou erro desconhecido | Repositório/filtro global | `500 INTERNAL_ERROR` genérico; rollback | Não automático; investigar log | `error` com stack | Não automatizado na v1 |
| Configuração inválida no boot | Schema Zod em `env.ts` | Processo não inicia; exit code 1 | Não; corrigir ambiente | `fatal` | Não |

**Política de retry:** a API não repete chamadas internas. `400`, `404`, `409` e `422` são resultados determinísticos e não devem ser repetidos sem alteração de intenção/chave. `500`/`503` podem ser repetidos pelo cliente com a mesma chave, pois a transação não confirmou nenhum efeito; a recomendação é no máximo três tentativas com backoff. Um `500` persistente deve ser investigado, não mascarado por retry.

## 11. Concorrência e consistência

- **Isolamento:** transações interativas do Prisma com `ReadCommitted` explícito. Não há necessidade de `Serializable`: os invariantes são protegidos por unique indexes, atualização condicional de uma única linha e `CHECK (stock >= 0)`. Isso evita laços de retry por conflito de serialização.
- **Baixa atômica:** `UPDATE products SET stock = stock - q WHERE id = P AND stock >= q RETURNING ...` adquire o lock da linha; concorrentes esperam. Em `ReadCommitted`, após o lock o PostgreSQL reavalia o predicado sobre a versão confirmada; a segunda compra da última unidade vê `stock = 0` e afeta zero linhas.
- **Saldo não negativo:** o predicado impede a baixa sem saldo; `CHECK (stock >= 0)` é a barreira de integridade caso algum caminho novo viole a regra. Nunca há compensação de saldo fora da transação.
- **Entradas concorrentes:** o predicado `stock <= 2147483647 - q` também é reavaliado após espera; duas entradas não podem ultrapassar o máximo. Aritmética `integer` não estoura porque a soma só é aplicada quando o limite é respeitado.
- **SKU único:** a unique index em `sku_normalized` serializa inserções concorrentes; uma inserção vence, a outra recebe zero linhas de `ON CONFLICT DO NOTHING` e persiste `409`. Não há pré-consulta que pudesse criar janela de corrida.
- **Chave idempotente:** a PK em `idempotency_key` serializa a mesma chave. A primeira transação a inserir a reserva é dona da execução; a segunda espera e depois faz replay (fingerprint igual) ou conflito (fingerprint diferente). Se a primeira abortar, a segunda assume a reserva.
- **Atomicidade:** reserva, alteração de saldo e resultado idempotente estão na mesma transação. Uma falha em qualquer ponto causa rollback integral; não existe estado parcial visível. Uma queda da API depois do commit e antes da resposta é recuperada por retry idempotente.
- **Leituras:** `GET` usa uma única instrução e vê apenas dados confirmados; não bloqueia escritas e não garante um snapshot entre duas leituras — não há operação de leitura composta na v1.
- **Ordenação:** não há garantia de qual comprador concorrente vence. A ordem efetiva é a serialização do PostgreSQL; o resultado deve ser explicado pelas respostas aceitas. Operações de entrada e compra não são comutativas quando há insuficiência de saldo, mas o invariante final é sempre consistente.
- **Sem locks em memória, cache ou fila:** o PostgreSQL é a única autoridade. A API pode ser reiniciada a qualquer momento sem perder ou duplicar efeitos confirmados. O desenho também funcionaria com mais de uma instância da API, embora a v1 execute uma instância local.
- **Retenção de chaves:** registros idempotentes são imutáveis após o commit e não expiram na v1. Não há job de limpeza nem índice por data; o crescimento é um risco aceito em [ADR-0002](../adr/0002-postgresql-como-fonte-de-verdade.md).

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `NODE_ENV` | `development` | Não | Não | Seleciona defaults de desenvolvimento/teste e formato de log; não altera regras de negócio. |
| `HOST` | `127.0.0.1` | Não | Não | Interface de escuta da API. O Compose define `0.0.0.0` dentro da rede do container e publica a porta apenas em loopback no host. |
| `PORT` | `3000` | Não | Não | Porta HTTP interna do processo. |
| `DATABASE_URL` | — | Sim | Sim (contém credencial) | URL de conexão do Prisma; injetada pelo Compose ou pelos testes. Nunca é logada nem versionada com credencial real. |
| `DATABASE_TX_TIMEOUT_MS` | `5000` | Não | Não | Timeout da transação interativa; inteiro positivo. Ao exceder, rollback e `503`. |
| `DATABASE_TX_MAX_WAIT_MS` | `2000` | Não | Não | Espera máxima para obter uma transação/conexão; ao exceder, `503`. |
| `LOG_LEVEL` | `info` | Não | Não | Nível do logger Pino (`fatal`, `error`, `warn`, `info`, `debug`, `trace`). |
| `DOCS_ENABLED` | `true` | Não | Não | Habilita Swagger UI em `/docs` e JSON em `/docs-json`; uso local. |
| `API_PORT` | `3000` | Não | Não | Porta do host publicada pelo Compose em `127.0.0.1:${API_PORT}:3000`. |
| `POSTGRES_USER` | `estoque` | Não | Não | Usuário do container PostgreSQL local. |
| `POSTGRES_PASSWORD` | `estoque_local` | Não | Não (credencial local descartável) | Senha do PostgreSQL local; a rede do Compose não publica porta e esse valor não deve ser reutilizado fora do ambiente local. |
| `POSTGRES_DB` | `estoque` | Não | Não | Nome do banco local criado pelo container. |
| `TEST_POSTGRES_IMAGE` | `postgres:17-alpine` | Não | Não | Imagem usada pelos testes de integração; fixada para reproduzir o ambiente. |

- `.env.example` documenta os defaults locais e não contém segredos reais. `.env` é ignorado pelo Git.
- O schema Zod valida as variáveis no boot; valores inválidos geram log `fatal` e encerram o processo antes de abrir a porta. Nenhuma variável secreta é impressa.
- Não há segredo de produção na v1. Qualquer acesso futuro a segredos por agentes exige aprovação humana (FR-05); publicação/merge permanecem humanos.
- O Compose sobe `db` (`postgres:17-alpine`, volume persistente, healthcheck `pg_isready`, sem `ports`) e `api` (build local, `depends_on` com healthcheck, `ports: "127.0.0.1:${API_PORT:-3000}:3000"`, comando de migration + start). O entrypoint usa `prisma migrate deploy` e então inicia o Node. O Dockerfile é multi-stage; o estágio final inclui `dist`, dependências de produção, o client Prisma gerado, `prisma/schema.prisma`, `prisma/migrations` e a CLI necessária ao `migrate deploy`.

## 13. Observabilidade

**Logs**

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `app.started` | `info` | `host`, `port`, `docsEnabled`, `version` | Após a API começar a escutar. |
| `config.invalid` | `fatal` | `issues` (sem valores sensíveis) | Falha na validação de ambiente; processo encerra. |
| `http.request.completed` | `info` | `requestId`, `method`, `route`, `statusCode`, `durationMs`, `outcome` | Uma vez por requisição, inclusive leituras e erros. |
| `request.validation_failed` | `info` | `requestId`, `operation`, `issues` (campo e motivo) | `400`/`415` antes da transação. |
| `idempotency.replay` | `info` | `requestId`, `keyHash`, `operation`, `originalStatus` | Replay de resultado armazenado. |
| `idempotency.conflict` | `warn` | `requestId`, `keyHash`, `operation` | Mesma chave com conteúdo/operação diferente. |
| `domain.rejection` | `info` | `requestId`, `code`, `operation`, `productId`, `requestedQuantity` | `404`, `409 SKU_ALREADY_EXISTS`, `422` persistidos. |
| `db.transaction.failed` | `error` | `requestId`, `operation`, `errorName`, `errorCode`, `keyHash`, stack apenas para erro inesperado | Falha de conexão, timeout, deadlock ou erro interno; transação revertida. |

- Logs em JSON para stdout via `nestjs-pino`/`pino-http`; `requestId` é um UUID v4 por requisição, retornado em `X-Request-Id` e presente em todas as linhas.
- `keyHash` é SHA-256 da chave idempotente truncado em 16 caracteres hex; a chave completa não é logada. Cabeçalhos sensíveis e corpos de requisição não são logados por padrão. `DATABASE_URL` nunca aparece em log.
- O log de conclusão usa o template da rota (ex.: `/v1/products/:productId/purchases`), não a URL com UUID bruto, para permitir agregação.
- Replays usam o `requestId` da requisição atual; o corpo armazenado é devolvido sem alteração e não contém `requestId`.

**Métricas e traces**

- A v1 não expõe endpoint de métricas nem integra Prometheus/APM, coerente com o escopo local do HLD. Contadores podem ser derivados dos logs: requisições por rota/status/outcome, replays, conflitos de chave, rejeições de domínio e falhas de transação.
- Não há tracing distribuído: a única chamada de runtime é API → PostgreSQL. A correlação é feita por `X-Request-Id` e pelos eventos `http.request.completed` e `db.transaction.failed`.
- Diagnóstico: validações aparecem em `request.validation_failed`; conflitos de SKU/chave e insuficiência de saldo em `domain.rejection`/`idempotency.conflict`; replays em `idempotency.replay`; indisponibilidade/timeout em `db.transaction.failed` com `errorCode` e `requestId`; falha de boot em `config.invalid`.

## 14. Testabilidade

### 14.1 Seams, fakes e banco

- **Funções puras:** `normalizarSku`, `calcularFingerprint`, schema de ambiente e regras de faixa são testados unitariamente, sem banco.
- **HTTP real:** testes de integração criam a aplicação Nest completa e fazem requisições HTTP com Supertest; não há mock de controller ou de serviço no caminho crítico.
- **PostgreSQL real:** Testcontainers inicia `postgres:17-alpine`; o setup global aplica `prisma migrate deploy`. Não há mock de transação para os cenários de concorrência, idempotência, SKU e saldo.
- **Isolamento:** um container por execução de teste, banco novo a cada run; `TRUNCATE products, idempotency_records` entre testes; suíte de integração serial (`maxWorkers: 1`) para evitar interferência entre cenários que usam a mesma base. O banco do Compose nunca é usado pelos testes. A URL de teste inclui `connection_limit=10` para permitir concorrência real entre requisições e `connect_timeout` curto quando o cenário exige falha rápida.
- **Falhas injetadas:** um teste cria um trigger temporário que aborta `UPDATE` em `products` para provar rollback da transação inteira; outro aponta o Prisma para uma porta fechada com `connect_timeout` curto para provar `503`. O trigger é removido ao final do teste.
- **OpenAPI sem banco:** `PrismaService` não chama `$connect` no boot; geração de documento e testes de contrato não exigem banco. A conexão é lazy e falhas viram `503` no atendimento. Os scripts de geração/check e os testes de contrato definem uma `DATABASE_URL` placeholder válida, sem conexão, apenas para satisfazer a validação de ambiente.

### 14.2 Testes de contrato

- `npm run openapi:check` regenera o documento a partir da aplicação e falha se `openapi/openapi.yaml` estiver desatualizado.
- O teste de contrato enumera as rotas registradas nos controllers do Nest (metadados de path/método) e compara com os paths/métodos do documento: toda rota `/v1` deve estar documentada e todo path documentado deve existir.
- As respostas reais de pelo menos um sucesso e um erro por operação são validadas com Ajv contra os schemas do OpenAPI na suíte de integração; o envelope de erro é um schema compartilhado.
- O documento usa OpenAPI 3.0.3, `info.version: 1.0.0`, servidor local `http://127.0.0.1:3000` e paths `/v1/...`.

### 14.3 Cenários obrigatórios

**Criação e SKU**

1. Criação com `" ABC-123 "` retorna `201`, `sku: "ABC-123"`, `stock: 0`.
2. Segunda criação com `"abc-123"` ou `" ABC-123 "` retorna `409 SKU_ALREADY_EXISTS` e mantém apenas um registro.
3. Duas criações concorrentes do mesmo SKU com chaves distintas resultam em um `201` e um `409`, com uma única linha.
4. Retry com a mesma chave e o mesmo SKU canônico devolve `201` e `Idempotency-Replayed: true`; o SKU exibido é o da resposta original.
5. Mesma chave com outro SKU retorna `409 IDEMPOTENCY_KEY_REUSED` e não cria produto.
6. SKU vazio, só espaços, acima de 100 code points ou com caractere de controle retorna `400` e não cria registro.
7. SKU com espaços internos diferentes (`"A B"` vs `"A  B"`) é tratado como SKU distinto; variações de caixa e espaços externos colidem.

**Idempotência**

8. Retry sequencial de criação, entrada e compra com mesma chave/conteúdo devolve o status/corpo originais e não reaplica efeito.
9. Retry concorrente da mesma chave/conteúdo produz uma única execução; ambas as respostas têm o mesmo status/corpo e uma delas traz `Idempotency-Replayed: true`.
10. Mesma chave com quantidade diferente, produto diferente ou rota diferente retorna `409 IDEMPOTENCY_KEY_REUSED` sem efeito.
11. Rejeições persistidas (`404`, `409 SKU`, `422`) são reproduzidas após reposição de saldo/criação posterior de outro produto; uma nova tentativa de negócio usa nova chave.
12. `Idempotency-Key` ausente, vazia, com espaço, com 256 caracteres ou caractere fora de `0x21–0x7E` retorna `400` e não reserva a chave.
13. Falha injetada no meio da transação (trigger temporário) resulta em `500`, saldo inalterado e nenhum registro idempotente; após remover o trigger, a mesma chave executa normalmente.

**Entrada**

14. Entrada válida incrementa o saldo e retorna o saldo atualizado.
15. Quantidades `0`, negativa, fracionária, string, ausente ou campo desconhecido retornam `400` e não alteram o saldo.
16. Entrada que faria o saldo exceder `2147483647` retorna `422 STOCK_LIMIT_EXCEEDED` e não altera o saldo; o limite exato é aceito.
17. Entrada em produto inexistente retorna `404 PRODUCT_NOT_FOUND` persistido.
18. Retry idêntico não duplica a entrada.

**Compra**

19. Compra válida decrementa o saldo; comprar exatamente o saldo disponível deixa `0`.
20. Compra sem saldo suficiente retorna `422 INSUFFICIENT_STOCK` e não altera o saldo.
21. Duas compras concorrentes de uma unidade com chaves distintas: exatamente uma `200`, uma `422`, saldo final `0`; o teste não afirma qual cliente vence.
22. Repetição concorrente da mesma chave de compra aplica uma única baixa e retorna a mesma resposta nas duas chamadas.
23. Produto inexistente retorna `404` persistido; quantidade inválida retorna `400` sem efeito.
24. Cenário misto de entradas e compras concorrentes com chaves distintas termina com saldo `>= 0` e igual à soma dos deltas aceitos; nenhuma resposta de sucesso pode ser contradita pelo estado final.

**Consulta, HTTP e infraestrutura**

25. Consulta de saldo retorna `productId`, `sku` e `stock`; UUID inválido retorna `400`; UUID válido inexistente retorna `404`.
26. Toda resposta inclui `X-Request-Id`; erros usam o envelope, sem stack/SQL; escrita com `Content-Type` errado retorna `415`.
27. OpenAPI versionado está atualizado e cobre todas as rotas no teste de contrato; respostas de sucesso/erro são validadas com Ajv na suíte de integração.
28. Banco inacessível/porta fechada retorna `503 SERVICE_UNAVAILABLE`; nenhuma alteração é observada quando o banco volta.
29. Ambiente inválido impede o boot com log `fatal` e exit code diferente de zero.

### 14.4 Comando único e CI

- `npm run verify` executa, nesta ordem: `lint` → `typecheck` → `test:unit` → `test:contract` → `openapi:check` → `build` → `test:integration`.
- `test:integration` usa Docker/Testcontainers e PostgreSQL real. Localmente, é necessário Docker Desktop em execução; é a mesma dependência do Compose.
- `.github/workflows/verify.yml` roda em `ubuntu-latest`, com Node.js 22, `npm ci` e `npm run verify`. Docker está disponível no runner para Testcontainers. O workflow não faz deploy, publicação ou merge; apenas reporta o status da verificação.
- `docker compose up --build` inicia API + banco para uso manual; `docker compose down -v` remove o estado local. Esses comandos não substituem a suíte de testes, que usa banco descartável.

## 15. Rastreabilidade

| Requisito / AC | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-01 | `README.md` + docs do harness | — | Revisão de conteúdo; README com problema, proposta, diagrama, evidências, comandos, mapa e contato. |
| FR-02 | `AGENTS.md` | — | Revisão do contrato canônico e dos comandos/limites. |
| FR-03 | `docs/harness/workflow.md`, `docs/templates/` | — | Revisão da existência do fluxo e dos templates de brief/PRD/HLD/LLD/ADR. |
| FR-04 | `package.json` (`verify`), `.github/workflows/verify.yml` | — | Execução local e CI do mesmo comando. |
| FR-05 | `AGENTS.md`, política de contribuição/README | — | Revisão humana: publicação/merge e segredos exigem aprovação; verificações não podem ser enfraquecidas sem decisão. |
| FR-06 | `docs/journal/` | — | Revisão de um diário curto por milestone, sem transcrições brutas. |
| FR-07 | `AGENTS.md` neutro; OpenCode como cliente principal | — | Revisão: núcleo sem sintaxe exclusiva de fornecedor. |
| FR-08 | `CatalogService`, `InventoryService` | `POST /v1/products`, `GET /v1/products/:productId/stock`, `POST /v1/products/:productId/entries`, `POST /v1/products/:productId/purchases` | Cenários 1, 14, 19, 25. |
| FR-09 | `SkuRules`, `CatalogRepository`, unique `sku_normalized` | `POST /v1/products` | Cenários 2–7. |
| FR-10 | `IdempotencyService`, `IdempotencyRepository`, `Fingerprint` | Todas as escritas | Cenários 4–13, 18, 22. |
| FR-11 | DTOs de quantidade e `ValidationPipe` | Entradas e compras | Cenários 15 e 23. |
| FR-12 | `InventoryRepository.decrementIfEnough` | `POST /v1/products/:productId/purchases` | Cenários 20–21 e 24. |
| FR-13 | Transação única do `IdempotencyService` | Todas as escritas | Cenários 8–13, 21–22 e 28. |
| FR-14 | Contrato sem pagamento/cliente/pedido; rejeição de campos desconhecidos | `POST /v1/products/:productId/purchases` | Validação de campos desconhecidos e revisão do contrato. |
| NFR-01 | Predicado de baixa + `CHECK (stock >= 0)` | Compras | Cenários 19–24. |
| NFR-02 | Testcontainers, PostgreSQL 17, suíte de integração | — | `npm run test:integration` com banco real. |
| NFR-03 | Dockerfile, Compose, README | `docker compose up --build` / `down -v` | Smoke manual documentado; reinício mantém volume, reset o remove. |
| NFR-04 | `.github/workflows/verify.yml` | `npm run verify` | Inspeção do workflow e execução local. |
| NFR-05 | Este LLD, HLD, ADRs, README e diário | — | Revisão de links e da tabela de rastreabilidade. |
| NFR-06 | `AGENTS.md` neutro e comandos versionados | — | Revisão sem agente específico. |
| NFR-07 | README em português + resumo em inglês | — | Revisão de idioma. |
| NFR-08 | `LICENSE` MIT e instruções de feedback/PRs | — | Revisão de licença e política de colaboração. |
| AC1 | README + docs + harness | — | Revisão de navegabilidade e conteúdo. |
| AC2 | `InventoryRepository`, `IdempotencyService` | Compra | Cenário 21. |
| AC3 | `IdempotencyService` | Escritas | Cenários 8–13. |
| AC4 | `SkuRules`, unique de SKU | Criação | Cenários 2–3. |
| AC5 | DTOs + predicados condicionais | Entrada/compra | Cenários 15–16, 20, 23. |
| AC6 | `verify` + workflow | — | Execução local e CI. |
| AC7 | `AGENTS.md` e política de contribuição | — | Revisão de guardrails. |
| AC8 | README/diário e processo de portfólio | — | Fora do runtime; acompanhamento humano de publicação e feedbacks. |

## 16. Questões abertas

Nenhuma questão bloqueante para a implementação da v1. Itens deliberadamente fora do escopo — retenção de registros idempotentes, ledger de movimentações, autenticação, deploy público e metas de desempenho — exigem novo requisito, HLD e/ou ADR antes de serem adicionados. A definição operacional de “feedback qualificado” (PRD, seção 12) é uma questão de processo de portfólio, não de design da API.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0001](../adr/0001-nestjs-para-a-api.md) | NestJS para a API | Accepted | Framework, módulos de feature, controllers finos, injeção de dependência e filtro global de exceções. |
| [0002](../adr/0002-postgresql-como-fonte-de-verdade.md) | PostgreSQL como fonte de verdade | Accepted | Tabelas `products` e `idempotency_records`, transação única de saldo + idempotência, retenção indefinida e ausência de ledger. |
| [0003](../adr/0003-api-local-sem-autenticacao.md) | API local sem autenticação | Accepted | Sem auth; bind padrão em loopback; Compose publica apenas `127.0.0.1`; banco sem porta pública. |
| [0004](../adr/0004-openapi-como-contrato-da-api.md) | OpenAPI como contrato da API | Accepted | `@nestjs/swagger`, `openapi/openapi.yaml` versionado, Swagger UI local, `openapi:check` e testes de contrato. |
| [0005](../adr/0005-prisma-para-acesso-a-dados-e-migrations.md) | Prisma para acesso a dados e migrations | Accepted | `PrismaService`, transações interativas, SQL parametrizado para operações críticas e Prisma Migrate no Compose/testes. |
