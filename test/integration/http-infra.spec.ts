import type { INestApplication } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Response as SupertestResponse } from 'supertest';
import {
  closeTestPrisma,
  countRows,
  getProductStock,
  getIdempotencyRecord,
  resetDatabase,
} from '../helpers/db';
import {
  createProductOrThrow,
  createTestApp,
  expectStock,
  getStock,
  http,
  postJson,
  registerEntry,
  registerPurchase,
  uniqueKey,
  UUID_V4_PATTERN,
  type CreatedProduct,
} from '../helpers/http';
import { assertOpenApiResponse } from '../helpers/openapi';

function expectRequestId(response: SupertestResponse): string {
  const requestId = response.headers['x-request-id'] as string | undefined;
  expect(requestId).toMatch(UUID_V4_PATTERN);
  return requestId as string;
}

function expectSafeErrorBody(response: SupertestResponse): void {
  const serialized = JSON.stringify(response.body);
  expect(serialized).not.toMatch(/stack|prisma|postgresql:\/\/|select |insert |update |delete /i);
  expect(Object.keys(response.body).sort()).toEqual(
    response.body.details === undefined ? ['code', 'message'] : ['code', 'details', 'message'],
  );
}

describe('Consulta, HTTP e infraestrutura (integração)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await closeTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('25. consulta de saldo retorna productId, sku e stock; UUID inválido retorna 400; inexistente retorna 404', async () => {
    const { product } = await createProductOrThrow(app, 'STOCK-VIEW');
    expect((await registerEntry(app, product.id, 3)).status).toBe(200);
    const recordsBefore = await countRows('idempotency_records');

    const view = await getStock(app, product.id);
    expect(view.status).toBe(200);
    expect(view.body).toEqual({ productId: product.id, sku: 'STOCK-VIEW', stock: 3 });
    expect(view.headers['cache-control']).toBe('no-store');
    expect(view.headers['idempotency-replayed']).toBeUndefined();
    expectRequestId(view);
    assertOpenApiResponse('get', '/v1/products/{productId}/stock', 200, view.body);

    const uppercase = await getStock(app, product.id.toUpperCase());
    expect(uppercase.status).toBe(200);
    expect(uppercase.body).toEqual({ productId: product.id, sku: 'STOCK-VIEW', stock: 3 });

    // Idempotency-Key não é exigida nem interpretada em GET.
    const withIgnoredHeader = await getStock(app, product.id, {
      'Idempotency-Key': 'chave com espaço inválida',
    });
    expect(withIgnoredHeader.status).toBe(200);
    expect(withIgnoredHeader.body).toEqual(view.body);
    expect(await countRows('idempotency_records')).toBe(recordsBefore);

    const invalidIds = [
      'abc',
      '0c6b2f1e6a0e4e1e9a553e9d2a1b7c10',
      `${randomUUID()}0`,
      '00000000-0000-0000-0000-00000000000g',
      '%20',
    ];
    for (const invalidId of invalidIds) {
      const response = await getStock(app, invalidId);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(response.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'productId', issue: expect.any(String) }),
        ]),
      );
      expectRequestId(response);
      expectSafeErrorBody(response);
      assertOpenApiResponse('get', '/v1/products/{productId}/stock', 400, response.body);
    }

    const missing = await getStock(app, randomUUID());
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });
    expectRequestId(missing);
    expectSafeErrorBody(missing);
    assertOpenApiResponse('get', '/v1/products/{productId}/stock', 404, missing.body);

    expect(await countRows('idempotency_records')).toBe(recordsBefore);
    await expectStock(app, product.id, 3);
  });

  it('26. toda resposta inclui X-Request-Id gerado pela API; erros não vazam stack/SQL; Content-Type errado retorna 415', async () => {
    const clientRequestId = 'identificador-enviado-pelo-cliente';
    const created = await postJson(
      app,
      '/v1/products',
      { sku: 'HTTP-HEADERS' },
      { key: uniqueKey('http-create'), headers: { 'X-Request-Id': clientRequestId } },
    );
    expect(created.status).toBe(201);
    const firstRequestId = expectRequestId(created);
    expect(firstRequestId).not.toBe(clientRequestId);

    const product = created.body as CreatedProduct;
    const second = await getStock(app, product.id, { 'X-Request-Id': clientRequestId });
    expect(second.status).toBe(200);
    const secondRequestId = expectRequestId(second);
    expect(secondRequestId).not.toBe(clientRequestId);
    expect(secondRequestId).not.toBe(firstRequestId);

    const unknownRoute = await http(app).get('/v1/rota-inexistente');
    expect(unknownRoute.status).toBe(404);
    expect(unknownRoute.body).toEqual({
      code: 'NOT_FOUND',
      message: 'Rota não encontrada.',
    });
    expect(unknownRoute.headers['content-type']).toMatch(/^application\/json/);
    expectRequestId(unknownRoute);
    expectSafeErrorBody(unknownRoute);

    const wrongMethod = await http(app).delete(`/v1/products/${product.id}/stock`);
    expect(wrongMethod.status).toBe(404);
    expect(wrongMethod.body.code).toBe('NOT_FOUND');
    expectRequestId(wrongMethod);

    const malformed = await http(app)
      .post('/v1/products')
      .set('Content-Type', 'application/json')
      .set('Idempotency-Key', uniqueKey('malformed'))
      .send('{"sku": ');
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe('VALIDATION_ERROR');
    expectRequestId(malformed);
    expectSafeErrorBody(malformed);
    assertOpenApiResponse('post', '/v1/products', 400, malformed.body);

    // JSON malformado não reserva a chave: a mesma chave executa normalmente depois.
    const jsonKey = uniqueKey('after-malformed');
    const malformedEntry = await http(app)
      .post(`/v1/products/${product.id}/entries`)
      .set('Content-Type', 'application/json')
      .set('Idempotency-Key', jsonKey)
      .send('{"quantity":');
    expect(malformedEntry.status).toBe(400);
    expect(malformedEntry.body.code).toBe('VALIDATION_ERROR');
    expect(await getIdempotencyRecord(jsonKey)).toBeNull();

    const recoveredEntry = await registerEntry(app, product.id, 4, jsonKey);
    expect(recoveredEntry.status).toBe(200);
    expect(recoveredEntry.body.stock).toBe(4);

    // Content-Type errado ou ausente em qualquer escrita retorna 415 sem efeito.
    const wrongContentTypeKey = uniqueKey('wrong-ct-product');
    const wrongContentType = await postJson(
      app,
      '/v1/products',
      JSON.stringify({ sku: 'WRONG-CT' }),
      {
        key: wrongContentTypeKey,
        contentType: 'text/plain',
      },
    );
    expect(wrongContentType.status).toBe(415);
    expect(wrongContentType.body).toEqual({
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'O Content-Type deve ser application/json.',
    });
    expect(wrongContentType.headers['idempotency-replayed']).toBeUndefined();
    expectRequestId(wrongContentType);
    expectSafeErrorBody(wrongContentType);
    assertOpenApiResponse('post', '/v1/products', 415, wrongContentType.body);

    const missingContentType = await http(app)
      .post('/v1/products')
      .set('Idempotency-Key', uniqueKey('missing-ct'))
      .send('sku=FORM');
    expect(missingContentType.status).toBe(415);
    expect(missingContentType.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expectRequestId(missingContentType);

    const wrongEntryContentType = await postJson(
      app,
      `/v1/products/${product.id}/entries`,
      JSON.stringify({ quantity: 99 }),
      { key: uniqueKey('wrong-ct-entry'), contentType: 'application/x-www-form-urlencoded' },
    );
    expect(wrongEntryContentType.status).toBe(415);
    expect(wrongEntryContentType.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    assertOpenApiResponse(
      'post',
      '/v1/products/{productId}/entries',
      415,
      wrongEntryContentType.body,
    );

    const wrongPurchaseContentType = await postJson(
      app,
      `/v1/products/${product.id}/purchases`,
      JSON.stringify({ quantity: 1 }),
      { key: uniqueKey('wrong-ct-purchase'), contentType: 'text/plain' },
    );
    expect(wrongPurchaseContentType.status).toBe(415);
    expect(wrongPurchaseContentType.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    assertOpenApiResponse(
      'post',
      '/v1/products/{productId}/purchases',
      415,
      wrongPurchaseContentType.body,
    );

    expect(await countRows('products')).toBe(1);
    expect(await getProductStock(product.id)).toBe(4);
    expect(await getIdempotencyRecord(wrongContentTypeKey)).toBeNull();

    // Parâmetros de Content-Type (charset) são aceitos.
    const withCharset = await postJson(
      app,
      '/v1/products',
      { sku: 'CHARSET-OK' },
      {
        key: uniqueKey('charset'),
        contentType: 'application/json; charset=utf-8',
      },
    );
    expect(withCharset.status).toBe(201);
    const entryWithCharset = await postJson(
      app,
      `/v1/products/${product.id}/entries`,
      { quantity: 1 },
      { key: uniqueKey('charset-entry'), contentType: 'application/json; charset=UTF-8' },
    );
    expect(entryWithCharset.status).toBe(200);
    expect(entryWithCharset.body.stock).toBe(5);
  });

  it('28. banco inacessível retorna 503 e não deixa efeito nem chave reservada quando o banco volta', async () => {
    const { product } = await createProductOrThrow(app, 'UNAVAILABLE');
    expect((await registerEntry(app, product.id, 7)).status).toBe(200);
    const recordsBefore = await countRows('idempotency_records');

    const unavailableUrl =
      'postgresql://estoque:estoque_local@127.0.0.1:59999/estoque?schema=public&connect_timeout=1';
    const unavailableApp = await createTestApp({ DATABASE_URL: unavailableUrl });
    const keyCreate = uniqueKey('down-create');
    const keyEntry = uniqueKey('down-entry');
    const keyPurchase = uniqueKey('down-purchase');

    try {
      const create = await postJson(
        unavailableApp,
        '/v1/products',
        { sku: 'DOWN-PRODUCT' },
        { key: keyCreate },
      );
      expect(create.status).toBe(503);
      expect(create.body).toEqual({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Serviço temporariamente indisponível. Repita a requisição com a mesma chave.',
      });
      expect(create.headers['idempotency-replayed']).toBeUndefined();
      expectRequestId(create);
      expectSafeErrorBody(create);
      expect(JSON.stringify(create.body)).not.toContain('estoque_local');
      expect(JSON.stringify(create.body)).not.toContain('59999');
      assertOpenApiResponse('post', '/v1/products', 503, create.body);

      const stockView = await getStock(unavailableApp, product.id);
      expect(stockView.status).toBe(503);
      expect(stockView.body.code).toBe('SERVICE_UNAVAILABLE');
      expectRequestId(stockView);
      assertOpenApiResponse('get', '/v1/products/{productId}/stock', 503, stockView.body);

      const entry = await registerEntry(unavailableApp, product.id, 3, keyEntry);
      expect(entry.status).toBe(503);
      expect(entry.body.code).toBe('SERVICE_UNAVAILABLE');
      assertOpenApiResponse('post', '/v1/products/{productId}/entries', 503, entry.body);

      const purchase = await registerPurchase(unavailableApp, product.id, 1, keyPurchase);
      expect(purchase.status).toBe(503);
      expect(purchase.body.code).toBe('SERVICE_UNAVAILABLE');
      assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 503, purchase.body);
    } finally {
      await unavailableApp.close();
    }

    // Nenhuma alteração foi persistida e nenhuma chave foi reservada.
    expect(await countRows('products')).toBe(1);
    expect(await getProductStock(product.id)).toBe(7);
    expect(await countRows('idempotency_records')).toBe(recordsBefore);
    expect(await getIdempotencyRecord(keyCreate)).toBeNull();
    expect(await getIdempotencyRecord(keyEntry)).toBeNull();
    expect(await getIdempotencyRecord(keyPurchase)).toBeNull();

    // Com o banco acessível novamente, as mesmas chaves executam normalmente.
    const retriedCreate = await postJson(
      app,
      '/v1/products',
      { sku: 'DOWN-PRODUCT' },
      { key: keyCreate },
    );
    expect(retriedCreate.status).toBe(201);
    expect(retriedCreate.headers['idempotency-replayed']).toBeUndefined();

    const retriedEntry = await registerEntry(app, product.id, 3, keyEntry);
    expect(retriedEntry.status).toBe(200);
    expect(retriedEntry.body.stock).toBe(10);

    const retriedPurchase = await registerPurchase(app, product.id, 1, keyPurchase);
    expect(retriedPurchase.status).toBe(200);
    expect(retriedPurchase.body.stock).toBe(9);
    expect(await getProductStock(product.id)).toBe(9);
    await expectStock(app, product.id, 9);
  });
});

interface BootResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runMainWithEnv(envOverrides: Record<string, string | undefined>): Promise<BootResult> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const [name, value] of Object.entries(envOverrides)) {
      if (value === undefined) {
        delete env[name];
      } else {
        env[name] = value;
      }
    }

    const child = spawn(
      process.execPath,
      ['-r', require.resolve('ts-node/register/transpile-only'), 'src/main.ts'],
      { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('main.ts não encerrou dentro do tempo esperado'));
    }, 30000);

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function parseJsonLines(output: string): Array<Record<string, unknown>> {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'))
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is Record<string, unknown> => entry !== null);
}

describe('Inicialização e configuração (integração)', () => {
  it('29. ambiente inválido impede o boot com log fatal e exit code diferente de zero', async () => {
    const secret = 'senha-super-secreta-nao-logar';
    const result = await runMainWithEnv({
      DATABASE_URL: `postgresql://usuario:${secret}@127.0.0.1:5432/estoque`,
      PORT: 'porta-invalida',
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      DOCS_ENABLED: 'true',
    });

    expect(result.code).toBe(1);
    const lines = parseJsonLines(result.stdout);
    const fatal = lines.find((line) => line.event === 'config.invalid');
    expect(fatal).toBeDefined();
    expect(fatal?.level).toBe('fatal');
    expect(fatal?.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'PORT' })]),
    );
    expect(result.stdout).not.toContain(secret);
    expect(result.stderr).not.toContain(secret);
    expect(result.stdout + result.stderr).not.toContain(secret);
  });

  it('29b. DATABASE_URL ausente também impede o boot com config.invalid', async () => {
    const result = await runMainWithEnv({
      DATABASE_URL: undefined,
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
    });

    expect(result.code).toBe(1);
    const fatal = parseJsonLines(result.stdout).find((line) => line.event === 'config.invalid');
    expect(fatal?.level).toBe('fatal');
    expect(fatal?.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'DATABASE_URL' })]),
    );
  });
});
