import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response as SupertestResponse } from 'supertest';
import {
  closeTestPrisma,
  countRows,
  getProductStock,
  getIdempotencyRecord,
  resetDatabase,
  seedProduct,
} from '../helpers/db';
import {
  createProductOrThrow,
  createTestApp,
  expectStock,
  postJson,
  registerEntry,
  registerPurchase,
  uniqueKey,
  UUID_V4_PATTERN,
} from '../helpers/http';
import { assertOpenApiResponse } from '../helpers/openapi';

describe('Compras com baixa condicional (integração)', () => {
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

  it('19. compra válida decrementa o saldo; comprar exatamente o saldo deixa 0', async () => {
    const { product } = await createProductOrThrow(app, 'BUY-OK');
    expect((await registerEntry(app, product.id, 10)).status).toBe(200);

    const partial = await registerPurchase(app, product.id, 3);
    expect(partial.status).toBe(200);
    expect(partial.body).toEqual({ productId: product.id, sku: 'BUY-OK', stock: 7 });
    expect(partial.headers['idempotency-replayed']).toBeUndefined();
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 200, partial.body);
    expect(await getProductStock(product.id)).toBe(7);

    const exact = await registerPurchase(app, product.id, 7);
    expect(exact.status).toBe(200);
    expect(exact.body).toEqual({ productId: product.id, sku: 'BUY-OK', stock: 0 });
    expect(await getProductStock(product.id)).toBe(0);
    await expectStock(app, product.id, 0);
  });

  it('20. compra sem saldo suficiente retorna 422 INSUFFICIENT_STOCK e não altera o saldo', async () => {
    const product = await seedProduct({ sku: 'NO-FUNDS', stock: 5 });

    const key = uniqueKey('insufficient');
    const rejected = await registerPurchase(app, product.id, 6, key);
    expect(rejected.status).toBe(422);
    expect(rejected.body).toEqual({
      code: 'INSUFFICIENT_STOCK',
      message: 'Estoque insuficiente para a quantidade solicitada.',
    });
    expect(rejected.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    expect(rejected.headers['idempotency-replayed']).toBeUndefined();
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 422, rejected.body);
    expect(await getProductStock(product.id)).toBe(5);
    expect(await getIdempotencyRecord(key)).toMatchObject({
      operation: 'POST /v1/products/{productId}/purchases',
      response_status: 422,
      response_body: rejected.body,
    });

    const exact = await registerPurchase(app, product.id, 5, uniqueKey('exact'));
    expect(exact.status).toBe(200);
    expect(exact.body.stock).toBe(0);

    const noStock = await registerPurchase(app, product.id, 1, uniqueKey('empty'));
    expect(noStock.status).toBe(422);
    expect(noStock.body.code).toBe('INSUFFICIENT_STOCK');
    expect(await getProductStock(product.id)).toBe(0);

    const huge = await registerPurchase(app, product.id, 2147483647, uniqueKey('huge'));
    expect(huge.status).toBe(422);
    expect(huge.body.code).toBe('INSUFFICIENT_STOCK');
    expect(await getProductStock(product.id)).toBe(0);
  });

  it('21. duas compras concorrentes da última unidade: exatamente uma 200 e uma 422, saldo final 0', async () => {
    for (let round = 0; round < 3; round += 1) {
      await resetDatabase();
      const { product } = await createProductOrThrow(app, `LAST-UNIT-${round}`);
      expect((await registerEntry(app, product.id, 1)).status).toBe(200);

      const keyA = uniqueKey('last-a');
      const keyB = uniqueKey('last-b');
      const responses = await Promise.all([
        registerPurchase(app, product.id, 1, keyA),
        registerPurchase(app, product.id, 1, keyB),
      ]);

      const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
      expect(statuses).toEqual([200, 422]);

      const winner = responses.find((response) => response.status === 200) as SupertestResponse;
      const loser = responses.find((response) => response.status === 422) as SupertestResponse;
      expect(winner.body).toEqual({ productId: product.id, sku: `LAST-UNIT-${round}`, stock: 0 });
      expect(loser.body).toEqual({
        code: 'INSUFFICIENT_STOCK',
        message: 'Estoque insuficiente para a quantidade solicitada.',
      });
      expect(winner.headers['idempotency-replayed']).toBeUndefined();
      expect(loser.headers['idempotency-replayed']).toBeUndefined();
      assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 200, winner.body);
      assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 422, loser.body);

      expect(await getProductStock(product.id)).toBe(0);
      await expectStock(app, product.id, 0);
      expect(await getIdempotencyRecord(keyA)).toMatchObject({
        response_status: expect.any(Number),
      });
      expect(await getIdempotencyRecord(keyB)).toMatchObject({
        response_status: expect.any(Number),
      });
      // Criação + entrada + duas compras, todas persistidas.
      expect(await countRows('idempotency_records')).toBe(4);
    }
  });

  it('22. repetição concorrente da mesma chave de compra aplica uma única baixa e retorna a mesma resposta', async () => {
    const product = await seedProduct({ sku: 'SAME-KEY-BUY', stock: 5 });
    const key = uniqueKey('same-buy');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => registerPurchase(app, product.id, 2, key)),
    );

    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ productId: product.id, sku: 'SAME-KEY-BUY', stock: 3 });
      expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    }
    const replays = responses.filter(
      (response) => response.headers['idempotency-replayed'] === 'true',
    );
    expect(replays).toHaveLength(4);
    expect(new Set(responses.map((response) => response.headers['x-request-id'])).size).toBe(5);

    expect(await getProductStock(product.id)).toBe(3);
    expect(await countRows('idempotency_records')).toBe(1);
    expect(await getIdempotencyRecord(key)).toMatchObject({
      operation: 'POST /v1/products/{productId}/purchases',
      response_status: 200,
      response_body: { productId: product.id, sku: 'SAME-KEY-BUY', stock: 3 },
    });
    await expectStock(app, product.id, 3);
  });

  it('23. produto inexistente retorna 404 persistido; quantidade inválida retorna 400 sem efeito', async () => {
    const missingId = randomUUID();
    const key404 = uniqueKey('purchase-404');
    const missing = await registerPurchase(app, missingId, 1, key404);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 404, missing.body);
    expect(await getIdempotencyRecord(key404)).toMatchObject({
      operation: 'POST /v1/products/{productId}/purchases',
      response_status: 404,
      response_body: missing.body,
    });

    const replay = await registerPurchase(app, missingId, 1, key404);
    expect(replay.status).toBe(404);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(missing.body);

    const product = await seedProduct({ sku: 'BUY-INVALID', stock: 5 });
    const path = `/v1/products/${product.id}/purchases`;
    const invalidBodies: Array<{ body: Record<string, unknown>; field: string }> = [
      { body: { quantity: 0 }, field: 'quantity' },
      { body: { quantity: -1 }, field: 'quantity' },
      { body: { quantity: 1.5 }, field: 'quantity' },
      { body: { quantity: '1' }, field: 'quantity' },
      { body: {}, field: 'quantity' },
      { body: { quantity: 1, customer: 'não suportado' }, field: 'customer' },
    ];

    for (const { body, field } of invalidBodies) {
      const response = await postJson(app, path, body, { key: uniqueKey('invalid-buy') });
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(response.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field, issue: expect.any(String) })]),
      );
      assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 400, response.body);
    }

    expect(await getProductStock(product.id)).toBe(5);
    expect(await countRows('idempotency_records')).toBe(1);
  });

  it('24. cenário misto de entradas e compras concorrentes mantém saldo >= 0 e igual à soma dos deltas aceitos', async () => {
    const product = await seedProduct({ sku: 'MIXED', stock: 20 });
    const entryQuantities = Array.from({ length: 12 }, (_, index) => (index % 4) + 1);
    const purchaseQuantities = Array.from({ length: 12 }, (_, index) => (index % 5) + 4);

    const operations = [
      ...entryQuantities.map((quantity) => ({ kind: 'entry' as const, quantity })),
      ...purchaseQuantities.map((quantity) => ({ kind: 'purchase' as const, quantity })),
    ];

    const responses = await Promise.all(
      operations.map((operation) =>
        operation.kind === 'entry'
          ? registerEntry(app, product.id, operation.quantity, uniqueKey('mix-entry'))
          : registerPurchase(app, product.id, operation.quantity, uniqueKey('mix-purchase')),
      ),
    );

    let acceptedEntries = 0;
    let acceptedPurchases = 0;
    let rejected = 0;

    responses.forEach((response, index) => {
      const operation = operations[index];
      expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
      if (operation.kind === 'entry') {
        expect(response.status).toBe(200);
        expect(response.body.stock).toBeGreaterThanOrEqual(0);
        acceptedEntries += operation.quantity;
      } else if (response.status === 200) {
        expect(response.body.stock).toBeGreaterThanOrEqual(0);
        acceptedPurchases += operation.quantity;
      } else {
        expect(response.status).toBe(422);
        expect(response.body.code).toBe('INSUFFICIENT_STOCK');
        rejected += 1;
      }
    });

    expect(rejected).toBeGreaterThan(0);
    const expectedStock = 20 + acceptedEntries - acceptedPurchases;
    expect(expectedStock).toBeGreaterThanOrEqual(0);
    expect(await getProductStock(product.id)).toBe(expectedStock);
    await expectStock(app, product.id, expectedStock);
    expect(await countRows('idempotency_records')).toBe(operations.length);
  });

  it('24b. disputa mista com saldo baixo nunca deixa o saldo negativo', async () => {
    const product = await seedProduct({ sku: 'MIXED-LOW', stock: 2 });
    const operations = [
      ...Array.from({ length: 5 }, () => ({ kind: 'entry' as const, quantity: 1 })),
      ...Array.from({ length: 5 }, () => ({ kind: 'purchase' as const, quantity: 1 })),
    ];

    const responses = await Promise.all(
      operations.map((operation) =>
        operation.kind === 'entry'
          ? registerEntry(app, product.id, operation.quantity, uniqueKey('mix2-entry'))
          : registerPurchase(app, product.id, operation.quantity, uniqueKey('mix2-purchase')),
      ),
    );

    let acceptedEntries = 0;
    let acceptedPurchases = 0;
    responses.forEach((response, index) => {
      const operation = operations[index];
      if (operation.kind === 'entry') {
        expect(response.status).toBe(200);
        acceptedEntries += operation.quantity;
      } else if (response.status === 200) {
        acceptedPurchases += operation.quantity;
      } else {
        expect(response.status).toBe(422);
        expect(response.body.code).toBe('INSUFFICIENT_STOCK');
      }
    });

    const expectedStock = 2 + acceptedEntries - acceptedPurchases;
    expect(expectedStock).toBeGreaterThanOrEqual(0);
    expect(await getProductStock(product.id)).toBe(expectedStock);
    await expectStock(app, product.id, expectedStock);
    expect(await countRows('idempotency_records')).toBe(operations.length);
  });
});
