# 0001 — Fundação do harness e API de estoque v1

> **Data:** 2026-12-19  
> **Autor do trabalho assistido:** agente de IA sob contrato de [`AGENTS.md`](../../AGENTS.md)  
> **Responsável humano:** Ericles Ribeiro  
> **Milestone:** implementação da v1 a partir do brief, PRD, HLD, LLD e ADRs existentes

## Objetivo

Sair de um repositório apenas com documentação de produto e arquitetura para uma v1 executável e verificável: API NestJS + PostgreSQL com idempotência e saldo consistente sob concorrência, contrato OpenAPI versionado, Compose, CI, testes com banco real e os artefatos do harness (contrato, fluxo, templates, diário, licença e README).

## Decisões tomadas ou aplicadas

- **Documentos como contrato:** o [PRD](../project/prd.md), o [HLD](../architecture/hld.md), o [LLD](../architecture/lld.md) e as [ADRs 0001–0005](../adr/README.md) orientaram a implementação sem alteração de escopo. Os 29 cenários obrigatórios do LLD §14.3 viraram testes de integração.
- **Transação única:** o `IdempotencyService` é o único ponto que abre transação interativa (`ReadCommitted`); reserva da chave (`INSERT ... ON CONFLICT DO NOTHING`), alteração de saldo e finalização do resultado ocorrem na mesma transação. Uma constraint trigger diferida impede confirmar reserva sem resultado persistido.
- **SQL parametrizado nos repositórios:** `UPDATE ... WHERE stock >= quantidade` e `UPDATE ... WHERE stock <= MAX - quantidade` garantem baixa condicional e limite máximo sem locks em memória; `CHECK (stock >= 0)` é a barreira de integridade.
- **Contrato OpenAPI gerado pela aplicação:** `@nestjs/swagger` gera `openapi/openapi.yaml` (3.0.3, versão 1.0.0); `openapi:check` falha em divergência. Scripts de geração/check usam `ts-node` porque `tsx` não emite `design:paramtypes`, quebrando a injeção de dependência do Nest.
- **Logs e correlação:** `X-Request-Id` é sempre um UUID v4 gerado pela API (valor do cliente é ignorado). O middleware é registrado antes do parser JSON e emite `http.request.completed` no evento `finish`, cobrindo também 404, 415 e JSON malformado. Logs JSON via `nestjs-pino` usam `keyHash` truncado e nunca registram `Idempotency-Key` em claro nem `DATABASE_URL`.
- **Verificação com banco real:** Testcontainers sobe `postgres:17-alpine` descartável por execução, aplica `prisma migrate deploy` e a suíte de integração roda serial (`maxWorkers: 1`, `--runInBand`). O script `verify` executa a mesma sequência usada pela CI.
- **Execução local:** Dockerfile multi-stage com `dist`, dependências de produção, client Prisma gerado, schema/migrations e CLI Prisma; entrypoint executa `prisma migrate deploy` e inicia o Node. No Compose, o PostgreSQL não publica porta no host e a API publica apenas em `127.0.0.1:${API_PORT:-3000}`.
- **Harness:** criados `AGENTS.md`, `docs/harness/workflow.md`, `docs/templates/` (brief, PRD, HLD, LLD, ADR), diário por milestone, `README.md` em português com resumo em inglês, `LICENSE` MIT e `.github/workflows/verify.yml`. O núcleo é Markdown + scripts versionados, sem sintaxe exclusiva de fornecedor; OpenCode é o cliente principal, não uma dependência.

## Correções relevantes durante o milestone

- Geração/check do OpenAPI migrados de `tsx` para `ts-node` para preservar metadados de decorators exigidos pela DI do Nest.
- `configureApp` passou a resolver `PinoLogger` com `app.resolve` (provider transient), eliminando `InvalidClassScopeException` no boot.
- Classificação de indisponibilidade do banco passou a reconhecer `PrismaClientInitializationError` sem `errorCode` em consultas diretas, além dos códigos Prisma/PostgreSQL previstos; porta fechada retorna `503` sem persistir efeito nem chave.
- Log de conclusão da requisição saiu de um interceptor e passou para o evento `finish` do middleware, garantindo exatamente um registro por requisição, inclusive nas rejeitadas antes dos controllers.
- Validação de caracteres de controle do SKU trocou regex (que acionava `no-control-regex` no ESLint) por verificação explícita de code points `U+0000–U+001F` e `U+007F`, mantendo o contrato e sem desabilitar regra de lint.
- Ajustes de testes: requisições 415 enviam corpo em string para preservar o `Content-Type` inválido; contagens de registros idempotentes consideram a criação do produto; timer de encerramento do processo filho recebeu `unref()` para não segurar o Jest.

## Evidências de verificação

Executado em 2026-12-19, Windows, Node.js 24.22.1, com Docker Desktop em execução:

- `npm run verify` — **exit 0**:
  - `lint` e `typecheck` sem erros;
  - `test:unit`: 6 suítes, 81 testes;
  - `test:contract`: 1 suíte, 6 testes;
  - `openapi:check`: `openapi/openapi.yaml está atualizado.`;
  - `build`: concluído;
  - `test:integration`: 6 suítes, 35 testes com PostgreSQL 17 real via Testcontainers.
- `docker compose up -d --build` — imagem multi-stage construída, `db` saudável, `api` iniciada após `prisma migrate deploy`; fumaça manual via HTTP: `POST /v1/products` → `201` com SKU normalizado; retry → `201` com `Idempotency-Replayed: true`; mesma chave com outro SKU → `409 IDEMPOTENCY_KEY_REUSED`; entrada `10` → `200`; compra `3` → `200` com saldo `7`; compra de `99` → `422 INSUFFICIENT_STOCK`; consulta → `200` com `Cache-Control: no-store`; `/docs-json` → `200` com OpenAPI 3.0.3.
- `docker compose restart api` — saldo `7` preservado no volume; `docker compose down -v` seguido de `up` — produto anterior ausente (`404`); `docker compose down -v` final removeu containers, rede e volume.

## Revisões humanas

- **Registradas nos artefatos de entrada:** escopo e critérios de sucesso no brief; PRD com status **Aprovado**; HLD e LLD com status **final**; ADRs 0001–0005 com status **Accepted**, de autoria de Ericles Ribeiro.
- **Neste milestone:** a revisão final do diff, do diário e da execução, bem como qualquer commit, push ou publicação, permanece humana e não foi executada pelo agente. O trabalho foi entregue não commitado, conforme instrução explícita.

## Pendências e próximos passos

- Revisão humana do diff completo e decisão sobre commit/publicação (fora do escopo do agente).
- Coleta de feedback qualificado de tech leads/recrutadores e acompanhamento do portfólio (AC8 do PRD), processo humano fora do runtime.

## Adendo — collection Postman (2026-12-19)

- Criada a collection v2.1 em `postman/api-controle-estoque.postman_collection.json` (3 pastas, 29 requisições) com environment local opcional (`postman/local.postman_environment.json`), alinhada a `openapi/openapi.yaml` e ao contrato HTTP.
- Cobre fluxo principal, replays e conflitos de idempotência (incluindo replay de rejeições `409`/`422` e após mudança de saldo) e validações/erros; scripts validam status, formato, `X-Request-Id`, `Idempotency-Replayed` e ausência de vazamento de stack/SQL/credenciais.
- Validada com Newman contra a API local em Compose: 29 requisições, 58 scripts de teste, 153 asserções, 0 falhas em duas execuções consecutivas (fluxo repetível sem resetar o banco). A API permaneceu no ar via Compose (`docker compose up -d`).
