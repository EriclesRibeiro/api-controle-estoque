import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  closeTestPrisma,
  countRows,
  getProductStock,
  getIdempotencyRecord,
  listIdempotencyKeys,
  resetDatabase,
  seedProduct,
} from '../helpers/db';
import {
  createProductOrThrow,
  createTestApp,
  expectStock,
  getStock,
  postJson,
  registerEntry,
  uniqueKey,
} from '../helpers/http';
import { assertOpenApiResponse } from '../helpers/openapi';

const MAX_STOCK = 2147483647;

describe('Entradas de estoque (integração)', () => {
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

  it('14. entrada válida incrementa o saldo e retorna o saldo atualizado', async () => {
    const { product } = await createProductOrThrow(app, 'ENTRY-OK');

    const first = await registerEntry(app, product.id, 10);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ productId: product.id, sku: 'ENTRY-OK', stock: 10 });
    expect(first.headers['x-request-id']).toBeDefined();
    expect(first.headers['idempotency-replayed']).toBeUndefined();
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 200, first.body);

    const second = await registerEntry(app, product.id, 5);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ productId: product.id, sku: 'ENTRY-OK', stock: 15 });

    expect(await getProductStock(product.id)).toBe(15);
    await expectStock(app, product.id, 15);
  });

  it('15. quantidades 0, negativa, fracionária, string, ausente ou campo desconhecido retornam 400 sem alterar o saldo', async () => {
    const { product } = await createProductOrThrow(app, 'ENTRY-INVALID');
    const path = `/v1/products/${product.id}/entries`;

    const invalidBodies: Array<{ body: Record<string, unknown>; field: string }> = [
      { body: { quantity: 0 }, field: 'quantity' },
      { body: { quantity: -1 }, field: 'quantity' },
      { body: { quantity: -2147483648 }, field: 'quantity' },
      { body: { quantity: 1.5 }, field: 'quantity' },
      { body: { quantity: '10' }, field: 'quantity' },
      { body: { quantity: '1' }, field: 'quantity' },
      { body: { quantity: null }, field: 'quantity' },
      { body: { quantity: true }, field: 'quantity' },
      { body: { quantity: 2147483648 }, field: 'quantity' },
      { body: {}, field: 'quantity' },
      { body: { quantity: 1, note: 'campo extra' }, field: 'note' },
    ];

    for (const { body, field } of invalidBodies) {
      const response = await postJson(app, path, body, { key: uniqueKey('invalid-entry') });
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(response.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field, issue: expect.any(String) })]),
      );
      assertOpenApiResponse('post', '/v1/products/{productId}/entries', 400, response.body);
    }

    expect(await getProductStock(product.id)).toBe(0);
    // Apenas o registro da criação do produto; nenhuma tentativa inválida reservou chave.
    expect(await countRows('idempotency_records')).toBe(1);
    await expectStock(app, product.id, 0);
  });

  it('16. entrada acima de 2147483647 retorna 422 sem alterar o saldo; o limite exato é aceito', async () => {
    const nearMax = await seedProduct({ sku: 'NEAR-MAX', stock: MAX_STOCK - 1 });
    const overflowKey = uniqueKey('overflow');
    const overflow = await registerEntry(app, nearMax.id, 2, overflowKey);
    expect(overflow.status).toBe(422);
    expect(overflow.body).toEqual({
      code: 'STOCK_LIMIT_EXCEEDED',
      message: 'A entrada excede o saldo máximo suportado.',
    });
    expect(overflow.headers['idempotency-replayed']).toBeUndefined();
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 422, overflow.body);
    expect(await getProductStock(nearMax.id)).toBe(MAX_STOCK - 1);
    expect(await getIdempotencyRecord(overflowKey)).toMatchObject({ response_status: 422 });

    const exact = await registerEntry(app, nearMax.id, 1, uniqueKey('exact'));
    expect(exact.status).toBe(200);
    expect(exact.body.stock).toBe(MAX_STOCK);
    expect(await getProductStock(nearMax.id)).toBe(MAX_STOCK);

    const another = await registerEntry(app, nearMax.id, 1, uniqueKey('after-max'));
    expect(another.status).toBe(422);
    expect(another.body.code).toBe('STOCK_LIMIT_EXCEEDED');
    expect(await getProductStock(nearMax.id)).toBe(MAX_STOCK);

    const empty = await seedProduct({ sku: 'EMPTY-MAX', stock: 10 });
    const toMax = await registerEntry(app, empty.id, MAX_STOCK - 10, uniqueKey('to-max'));
    expect(toMax.status).toBe(200);
    expect(toMax.body.stock).toBe(MAX_STOCK);
    expect(await getProductStock(empty.id)).toBe(MAX_STOCK);
  });

  it('16b. entradas concorrentes respeitam o limite máximo de saldo', async () => {
    const product = await seedProduct({ sku: 'CONC-MAX', stock: MAX_STOCK - 5 });
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => registerEntry(app, product.id, 2, uniqueKey('conc-entry'))),
    );

    const successes = responses.filter((response) => response.status === 200);
    const rejections = responses.filter((response) => response.status === 422);

    expect(successes).toHaveLength(2);
    expect(rejections).toHaveLength(4);
    for (const rejection of rejections) {
      expect(rejection.body.code).toBe('STOCK_LIMIT_EXCEEDED');
    }
    expect(await getProductStock(product.id)).toBe(MAX_STOCK - 1);
    expect(await countRows('idempotency_records')).toBe(6);
    await expectStock(app, product.id, MAX_STOCK - 1);
  });

  it('17. entrada em produto inexistente retorna 404 PRODUCT_NOT_FOUND persistido', async () => {
    const missingId = randomUUID();
    const key = uniqueKey('entry-404');
    const response = await registerEntry(app, missingId, 5, key);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });
    expect(response.headers['x-request-id']).toBeDefined();
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 404, response.body);
    expect(await getIdempotencyRecord(key)).toMatchObject({
      operation: 'POST /v1/products/{productId}/entries',
      response_status: 404,
      response_body: response.body,
    });

    const replay = await registerEntry(app, missingId, 5, key);
    expect(replay.status).toBe(404);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(response.body);

    expect(await countRows('products')).toBe(0);
    expect(await countRows('idempotency_records')).toBe(1);

    const stock = await getStock(app, missingId);
    expect(stock.status).toBe(404);
    expect(stock.body.code).toBe('PRODUCT_NOT_FOUND');
    assertOpenApiResponse('get', '/v1/products/{productId}/stock', 404, stock.body);
  });

  it('18. retry idêntico não duplica a entrada; nova chave representa nova intenção', async () => {
    const createKey = uniqueKey('create-entry-retry');
    const { product } = await createProductOrThrow(app, 'ENTRY-RETRY', createKey);
    const key = uniqueKey('entry-retry');

    const first = await registerEntry(app, product.id, 7, key);
    expect(first.status).toBe(200);
    expect(first.body.stock).toBe(7);
    expect(first.headers['idempotency-replayed']).toBeUndefined();

    const second = await registerEntry(app, product.id, 7, key);
    expect(second.status).toBe(200);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);

    const third = await registerEntry(app, product.id, 7, key);
    expect(third.status).toBe(200);
    expect(third.headers['idempotency-replayed']).toBe('true');
    expect(third.body).toEqual(first.body);

    expect(await getProductStock(product.id)).toBe(7);
    expect(await listIdempotencyKeys()).toEqual([createKey, key].sort());
    expect(await countRows('idempotency_records')).toBe(2);

    const freshKey = uniqueKey('entry-retry-new');
    const fresh = await registerEntry(app, product.id, 7, freshKey);
    expect(fresh.status).toBe(200);
    expect(fresh.headers['idempotency-replayed']).toBeUndefined();
    expect(fresh.body.stock).toBe(14);
    expect(await getProductStock(product.id)).toBe(14);
  });
});
