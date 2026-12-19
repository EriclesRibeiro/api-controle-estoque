import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response as SupertestResponse } from 'supertest';
import {
  closeTestPrisma,
  countRows,
  executeSql,
  getProductStock,
  getIdempotencyRecord,
  installAbortProductsUpdateTrigger,
  listProducts,
  removeAbortProductsUpdateTrigger,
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
  registerPurchase,
  uniqueKey,
  UUID_V4_PATTERN,
  type CreatedProduct,
} from '../helpers/http';
import { assertOpenApiResponse } from '../helpers/openapi';

const MAX_STOCK = 2147483647;

function replayCount(responses: SupertestResponse[]): number {
  return responses.filter((response) => response.headers['idempotency-replayed'] === 'true').length;
}

describe('Idempotência das escritas (integração)', () => {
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

  afterEach(async () => {
    await removeAbortProductsUpdateTrigger();
  });

  it('8. retry sequencial de criação, entrada e compra devolve status/corpo originais sem reaplicar efeito', async () => {
    const productKey = uniqueKey('seq-product');
    const createdRes = await postJson(app, '/v1/products', { sku: 'SEQ-1' }, { key: productKey });
    expect(createdRes.status).toBe(201);
    const createdAgain = await postJson(app, '/v1/products', { sku: 'seq-1' }, { key: productKey });
    expect(createdAgain.status).toBe(201);
    expect(createdAgain.headers['idempotency-replayed']).toBe('true');
    expect(createdAgain.body).toEqual(createdRes.body);
    const product = createdRes.body as CreatedProduct;
    expect(await countRows('products')).toBe(1);

    const entryKey = uniqueKey('seq-entry');
    const entryRes = await registerEntry(app, product.id, 10, entryKey);
    expect(entryRes.status).toBe(200);
    expect(entryRes.headers['idempotency-replayed']).toBeUndefined();
    expect(entryRes.body).toEqual({ productId: product.id, sku: 'SEQ-1', stock: 10 });
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 200, entryRes.body);

    const entryAgain = await registerEntry(app, product.id, 10, entryKey);
    expect(entryAgain.status).toBe(200);
    expect(entryAgain.headers['idempotency-replayed']).toBe('true');
    expect(entryAgain.body).toEqual(entryRes.body);
    expect(await getProductStock(product.id)).toBe(10);

    const purchaseKey = uniqueKey('seq-purchase');
    const purchaseRes = await registerPurchase(app, product.id, 3, purchaseKey);
    expect(purchaseRes.status).toBe(200);
    expect(purchaseRes.body).toEqual({ productId: product.id, sku: 'SEQ-1', stock: 7 });

    const purchaseAgain = await registerPurchase(app, product.id, 3, purchaseKey);
    expect(purchaseAgain.status).toBe(200);
    expect(purchaseAgain.headers['idempotency-replayed']).toBe('true');
    expect(purchaseAgain.body).toEqual(purchaseRes.body);
    expect(await getProductStock(product.id)).toBe(7);

    // O replay devolve o corpo histórico (stock 10), mesmo após a compra reduzir o saldo para 7.
    const entryHistoricalReplay = await registerEntry(app, product.id, 10, entryKey);
    expect(entryHistoricalReplay.status).toBe(200);
    expect(entryHistoricalReplay.headers['idempotency-replayed']).toBe('true');
    expect(entryHistoricalReplay.body).toEqual(entryRes.body);
    expect(await getProductStock(product.id)).toBe(7);

    expect(await countRows('idempotency_records')).toBe(3);
    expect(await getIdempotencyRecord(entryKey)).toMatchObject({
      operation: 'POST /v1/products/{productId}/entries',
      response_status: 200,
      response_body: entryRes.body,
    });
    expect(await getIdempotencyRecord(purchaseKey)).toMatchObject({
      operation: 'POST /v1/products/{productId}/purchases',
      response_status: 200,
      response_body: purchaseRes.body,
    });
  });

  it('9. retry concorrente da mesma chave/conteúdo executa uma única vez e retorna as mesmas respostas', async () => {
    const productKey = uniqueKey('conc-product');
    const createResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        postJson(app, '/v1/products', { sku: 'CONC-REPLAY' }, { key: productKey }),
      ),
    );
    for (const response of createResponses) {
      expect(response.status).toBe(201);
      expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    }
    expect(replayCount(createResponses)).toBe(4);
    const uniqueCreateBodies = new Set(createResponses.map((r) => JSON.stringify(r.body)));
    expect(uniqueCreateBodies.size).toBe(1);
    const uniqueRequestIds = new Set(createResponses.map((r) => r.headers['x-request-id']));
    expect(uniqueRequestIds.size).toBe(5);
    const product = createResponses[0].body as CreatedProduct;
    expect(await countRows('products')).toBe(1);
    expect(await countRows('idempotency_records')).toBe(1);

    const entryKey = uniqueKey('conc-entry');
    const entryResponses = await Promise.all(
      Array.from({ length: 5 }, () => registerEntry(app, product.id, 7, entryKey)),
    );
    for (const response of entryResponses) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ productId: product.id, sku: 'CONC-REPLAY', stock: 7 });
    }
    expect(replayCount(entryResponses)).toBe(4);
    expect(await getProductStock(product.id)).toBe(7);
    expect(await countRows('idempotency_records')).toBe(2);

    const purchaseKey = uniqueKey('conc-purchase');
    const purchaseResponses = await Promise.all(
      Array.from({ length: 5 }, () => registerPurchase(app, product.id, 3, purchaseKey)),
    );
    for (const response of purchaseResponses) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ productId: product.id, sku: 'CONC-REPLAY', stock: 4 });
    }
    expect(replayCount(purchaseResponses)).toBe(4);
    expect(await getProductStock(product.id)).toBe(4);
    expect(await countRows('idempotency_records')).toBe(3);
    await expectStock(app, product.id, 4);
  });

  it('10. mesma chave com quantidade, produto, rota ou operação diferente retorna 409 sem efeito', async () => {
    const { product: productA } = await createProductOrThrow(app, 'PROD-A');
    const { product: productB } = await createProductOrThrow(app, 'PROD-B');

    const key = uniqueKey('shared');
    const entry = await registerEntry(app, productA.id, 5, key);
    expect(entry.status).toBe(200);
    expect(entry.body.stock).toBe(5);
    const originalRecord = await getIdempotencyRecord(key);

    const differentQuantity = await registerEntry(app, productA.id, 6, key);
    expect(differentQuantity.status).toBe(409);
    expect(differentQuantity.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 409, differentQuantity.body);

    const differentProduct = await registerEntry(app, productB.id, 5, key);
    expect(differentProduct.status).toBe(409);
    expect(differentProduct.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const differentRoute = await registerPurchase(app, productA.id, 5, key);
    expect(differentRoute.status).toBe(409);
    expect(differentRoute.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const differentOperation = await postJson(app, '/v1/products', { sku: 'PROD-C' }, { key });
    expect(differentOperation.status).toBe(409);
    expect(differentOperation.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    expect(await getProductStock(productA.id)).toBe(5);
    expect(await getProductStock(productB.id)).toBe(0);
    expect((await listProducts()).map((p) => p.sku)).toEqual(['PROD-A', 'PROD-B']);
    expect(await countRows('idempotency_records')).toBe(3);
    expect(await getIdempotencyRecord(key)).toEqual(originalRecord);

    // UUID em maiúsculas/minúsculas representa o mesmo produto no fingerprint.
    const uuidKey = uniqueKey('uuid-case');
    const uppercaseEntry = await postJson(
      app,
      `/v1/products/${productA.id.toUpperCase()}/entries`,
      { quantity: 5 },
      { key: uuidKey },
    );
    expect(uppercaseEntry.status).toBe(200);
    expect(uppercaseEntry.headers['idempotency-replayed']).toBeUndefined();
    expect(uppercaseEntry.body).toEqual({ productId: productA.id, sku: 'PROD-A', stock: 10 });

    const lowercaseReplay = await registerEntry(app, productA.id, 5, uuidKey);
    expect(lowercaseReplay.status).toBe(200);
    expect(lowercaseReplay.headers['idempotency-replayed']).toBe('true');
    expect(lowercaseReplay.body).toEqual(uppercaseEntry.body);
    expect(await getProductStock(productA.id)).toBe(10);
  });

  it('11a. 404 persistido é reproduzido mesmo após o produto passar a existir', async () => {
    const missingId = randomUUID();
    const entryKey = uniqueKey('missing-entry');
    const entryMissing = await registerEntry(app, missingId, 1, entryKey);
    expect(entryMissing.status).toBe(404);
    expect(entryMissing.body).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 404, entryMissing.body);
    expect(await getIdempotencyRecord(entryKey)).toMatchObject({
      operation: 'POST /v1/products/{productId}/entries',
      response_status: 404,
      response_body: entryMissing.body,
    });

    await seedProduct({ id: missingId, sku: 'LATE-ENTRY', stock: 10 });
    const replayEntry = await registerEntry(app, missingId, 1, entryKey);
    expect(replayEntry.status).toBe(404);
    expect(replayEntry.headers['idempotency-replayed']).toBe('true');
    expect(replayEntry.body).toEqual(entryMissing.body);
    expect(await getProductStock(missingId)).toBe(10);

    const newEntryKey = uniqueKey('missing-entry-new');
    const newEntry = await registerEntry(app, missingId, 1, newEntryKey);
    expect(newEntry.status).toBe(200);
    expect(newEntry.body.stock).toBe(11);

    const missingPurchaseId = randomUUID();
    const purchaseKey = uniqueKey('missing-purchase');
    const purchaseMissing = await registerPurchase(app, missingPurchaseId, 1, purchaseKey);
    expect(purchaseMissing.status).toBe(404);
    expect(purchaseMissing.body.code).toBe('PRODUCT_NOT_FOUND');
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 404, purchaseMissing.body);

    await seedProduct({ id: missingPurchaseId, sku: 'LATE-PURCHASE', stock: 5 });
    const replayPurchase = await registerPurchase(app, missingPurchaseId, 1, purchaseKey);
    expect(replayPurchase.status).toBe(404);
    expect(replayPurchase.headers['idempotency-replayed']).toBe('true');
    expect(replayPurchase.body).toEqual(purchaseMissing.body);
    expect(await getProductStock(missingPurchaseId)).toBe(5);

    const newPurchase = await registerPurchase(app, missingPurchaseId, 1, uniqueKey('new-buy'));
    expect(newPurchase.status).toBe(200);
    expect(newPurchase.body.stock).toBe(4);
  });

  it('11b. 409 SKU_ALREADY_EXISTS persistido é reproduzido mesmo após o SKU deixar de existir', async () => {
    const { product } = await createProductOrThrow(app, 'DUP-1');
    const key = uniqueKey('dup-key');
    const duplicate = await postJson(app, '/v1/products', { sku: 'dup-1' }, { key });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('SKU_ALREADY_EXISTS');
    expect(await getIdempotencyRecord(key)).toMatchObject({
      operation: 'POST /v1/products',
      response_status: 409,
      response_body: duplicate.body,
    });

    const replay = await postJson(app, '/v1/products', { sku: 'DUP-1' }, { key });
    expect(replay.status).toBe(409);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(duplicate.body);

    await executeSql('DELETE FROM "products"');
    expect(await getProductStock(product.id)).toBeNull();

    const replayAfterDelete = await postJson(app, '/v1/products', { sku: 'dup-1' }, { key });
    expect(replayAfterDelete.status).toBe(409);
    expect(replayAfterDelete.headers['idempotency-replayed']).toBe('true');
    expect(replayAfterDelete.body).toEqual(duplicate.body);
    expect(await countRows('products')).toBe(0);

    const newKeyAttempt = await postJson(
      app,
      '/v1/products',
      { sku: 'dup-1' },
      { key: uniqueKey('new') },
    );
    expect(newKeyAttempt.status).toBe(201);
    expect(await countRows('products')).toBe(1);
  });

  it('11c. 422 INSUFFICIENT_STOCK persistido é reproduzido após reposição de saldo', async () => {
    const { product } = await createProductOrThrow(app, 'LOW-STOCK');
    expect((await registerEntry(app, product.id, 1)).status).toBe(200);

    const key = uniqueKey('insufficient');
    const rejected = await registerPurchase(app, product.id, 5, key);
    expect(rejected.status).toBe(422);
    expect(rejected.body).toEqual({
      code: 'INSUFFICIENT_STOCK',
      message: 'Estoque insuficiente para a quantidade solicitada.',
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 422, rejected.body);
    expect(await getProductStock(product.id)).toBe(1);

    expect((await registerEntry(app, product.id, 10)).status).toBe(200);
    expect(await getProductStock(product.id)).toBe(11);

    const replay = await registerPurchase(app, product.id, 5, key);
    expect(replay.status).toBe(422);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(rejected.body);
    expect(await getProductStock(product.id)).toBe(11);

    const newKeyPurchase = await registerPurchase(app, product.id, 5, uniqueKey('new-purchase'));
    expect(newKeyPurchase.status).toBe(200);
    expect(newKeyPurchase.body.stock).toBe(6);
  });

  it('11d. 422 STOCK_LIMIT_EXCEEDED persistido é reproduzido após o saldo mudar', async () => {
    const product = await seedProduct({ sku: 'NEAR-MAX', stock: MAX_STOCK - 1 });
    const key = uniqueKey('limit');
    const rejected = await registerEntry(app, product.id, 2, key);
    expect(rejected.status).toBe(422);
    expect(rejected.body).toEqual({
      code: 'STOCK_LIMIT_EXCEEDED',
      message: 'A entrada excede o saldo máximo suportado.',
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 422, rejected.body);
    expect(await getProductStock(product.id)).toBe(MAX_STOCK - 1);

    const accepted = await registerEntry(app, product.id, 1, uniqueKey('exact'));
    expect(accepted.status).toBe(200);
    expect(accepted.body.stock).toBe(MAX_STOCK);
    expect(await getProductStock(product.id)).toBe(MAX_STOCK);

    const replay = await registerEntry(app, product.id, 2, key);
    expect(replay.status).toBe(422);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(rejected.body);
    expect(await getProductStock(product.id)).toBe(MAX_STOCK);

    const stillRejected = await registerEntry(app, product.id, 1, uniqueKey('still-over'));
    expect(stillRejected.status).toBe(422);
    expect(stillRejected.body.code).toBe('STOCK_LIMIT_EXCEEDED');
    expect(stillRejected.headers['idempotency-replayed']).toBeUndefined();
  });

  it('12. Idempotency-Key inválida retorna 400 e não reserva a chave; erro de contrato também não reserva', async () => {
    const invalidKeys: Array<string | null> = [
      null,
      '',
      ' ',
      'chave com espaço',
      'k'.repeat(256),
      'chave-ç',
      'chave\u00a0',
    ];

    for (const key of invalidKeys) {
      const response = await postJson(app, '/v1/products', { sku: 'KEY-TEST' }, { key });
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(response.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'Idempotency-Key', issue: expect.any(String) }),
        ]),
      );
      expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
      expect(response.headers['idempotency-replayed']).toBeUndefined();
      assertOpenApiResponse('post', '/v1/products', 400, response.body);
    }

    expect(await countRows('products')).toBe(0);
    expect(await countRows('idempotency_records')).toBe(0);

    const boundaryKey = 'k'.repeat(255);
    const boundary = await postJson(app, '/v1/products', { sku: 'KEY-255' }, { key: boundaryKey });
    expect(boundary.status).toBe(201);
    expect(await countRows('products')).toBe(1);

    const product = boundary.body as CreatedProduct;
    const keyAfterInvalidBody = uniqueKey('after-invalid');
    const invalidQuantity = await registerEntry(app, product.id, 0, keyAfterInvalidBody);
    expect(invalidQuantity.status).toBe(400);
    expect(await getIdempotencyRecord(keyAfterInvalidBody)).toBeNull();

    const validAfterInvalid = await registerEntry(app, product.id, 3, keyAfterInvalidBody);
    expect(validAfterInvalid.status).toBe(200);
    expect(validAfterInvalid.body.stock).toBe(3);
    expect(validAfterInvalid.headers['idempotency-replayed']).toBeUndefined();

    const keyAfterUnknownField = uniqueKey('after-unknown');
    const unknownField = await postJson(
      app,
      '/v1/products',
      { sku: 'UNKNOWN-FIELD', extra: 1 },
      { key: keyAfterUnknownField },
    );
    expect(unknownField.status).toBe(400);
    expect(await getIdempotencyRecord(keyAfterUnknownField)).toBeNull();

    const validAfterUnknown = await postJson(
      app,
      '/v1/products',
      { sku: 'UNKNOWN-FIELD' },
      { key: keyAfterUnknownField },
    );
    expect(validAfterUnknown.status).toBe(201);
    expect(validAfterUnknown.headers['idempotency-replayed']).toBeUndefined();
  });

  it('13. falha injetada no meio da transação resulta em 500, saldo inalterado e nenhum registro idempotente', async () => {
    const { product } = await createProductOrThrow(app, 'TRIGGER-ROLLBACK');
    expect((await registerEntry(app, product.id, 5)).status).toBe(200);
    expect(await getProductStock(product.id)).toBe(5);
    const recordsBefore = await countRows('idempotency_records');

    await installAbortProductsUpdateTrigger();
    try {
      const entryKey = uniqueKey('fail-entry');
      const failedEntry = await registerEntry(app, product.id, 3, entryKey);
      expect(failedEntry.status).toBe(500);
      expect(failedEntry.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Erro interno inesperado.',
      });
      expect(JSON.stringify(failedEntry.body)).not.toContain('falha injetada');
      expect(JSON.stringify(failedEntry.body)).not.toContain('UPDATE');
      expect(failedEntry.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
      expect(failedEntry.headers['idempotency-replayed']).toBeUndefined();
      assertOpenApiResponse('post', '/v1/products/{productId}/entries', 500, failedEntry.body);

      expect(await getProductStock(product.id)).toBe(5);
      expect(await countRows('idempotency_records')).toBe(recordsBefore);
      expect(await getIdempotencyRecord(entryKey)).toBeNull();

      const purchaseKey = uniqueKey('fail-purchase');
      const failedPurchase = await registerPurchase(app, product.id, 2, purchaseKey);
      expect(failedPurchase.status).toBe(500);
      expect(failedPurchase.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Erro interno inesperado.',
      });
      expect(await getProductStock(product.id)).toBe(5);
      expect(await countRows('idempotency_records')).toBe(recordsBefore);
      expect(await getIdempotencyRecord(purchaseKey)).toBeNull();

      await removeAbortProductsUpdateTrigger();

      const retriedEntry = await registerEntry(app, product.id, 3, entryKey);
      expect(retriedEntry.status).toBe(200);
      expect(retriedEntry.body.stock).toBe(8);
      expect(retriedEntry.headers['idempotency-replayed']).toBeUndefined();
      expect(await getProductStock(product.id)).toBe(8);

      const replayedEntry = await registerEntry(app, product.id, 3, entryKey);
      expect(replayedEntry.status).toBe(200);
      expect(replayedEntry.headers['idempotency-replayed']).toBe('true');
      expect(replayedEntry.body).toEqual(retriedEntry.body);

      const retriedPurchase = await registerPurchase(app, product.id, 2, purchaseKey);
      expect(retriedPurchase.status).toBe(200);
      expect(retriedPurchase.body.stock).toBe(6);
      expect(await getProductStock(product.id)).toBe(6);
      expect(await countRows('idempotency_records')).toBe(recordsBefore + 2);
    } finally {
      await removeAbortProductsUpdateTrigger();
    }

    const stockView = await getStock(app, product.id);
    expect(stockView.status).toBe(200);
    expect(stockView.body.stock).toBe(6);
  });
});
