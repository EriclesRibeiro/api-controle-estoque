import type { INestApplication } from '@nestjs/common';
import {
  closeTestPrisma,
  countRows,
  getProductStock,
  getIdempotencyRecord,
  listProducts,
  resetDatabase,
} from '../helpers/db';
import {
  createProduct,
  createTestApp,
  expectStock,
  getStock,
  postJson,
  uniqueKey,
  UUID_V4_PATTERN,
  type CreatedProduct,
} from '../helpers/http';
import { assertOpenApiResponse } from '../helpers/openapi';

describe('Criação de produto e SKU (integração)', () => {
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

  it('1. cria produto com SKU trimado, saldo zero e registra idempotência', async () => {
    const key = uniqueKey('create');
    const response = await postJson(app, '/v1/products', { sku: '  ABC-123  ' }, { key });

    expect(response.status).toBe(201);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    expect(response.headers['idempotency-replayed']).toBeUndefined();

    const body = response.body as CreatedProduct;
    expect(body).toEqual({
      id: expect.stringMatching(UUID_V4_PATTERN),
      sku: 'ABC-123',
      stock: 0,
      createdAt: expect.any(String),
    });
    expect(new Date(body.createdAt).toISOString()).toBe(body.createdAt);
    assertOpenApiResponse('post', '/v1/products', 201, response.body);

    expect(await countRows('products')).toBe(1);
    expect(await getProductStock(body.id)).toBe(0);

    const record = await getIdempotencyRecord(key);
    expect(record).toMatchObject({
      idempotency_key: key,
      operation: 'POST /v1/products',
      response_status: 201,
    });
    expect(record?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(record?.response_body).toEqual(body);

    await expectStock(app, body.id, 0);
  });

  it('2. segunda criação com o mesmo SKU normalizado retorna 409 e mantém um único registro', async () => {
    const first = await createProduct(app, '  ABC-123  ');
    expect(first.status).toBe(201);
    const created = first.body as CreatedProduct;

    const keyCase = uniqueKey('dup-case');
    const second = await postJson(app, '/v1/products', { sku: 'abc-123' }, { key: keyCase });
    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      code: 'SKU_ALREADY_EXISTS',
      message: 'Já existe um produto com este SKU.',
    });
    expect(second.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    expect(second.headers['idempotency-replayed']).toBeUndefined();
    assertOpenApiResponse('post', '/v1/products', 409, second.body);

    const keySpaces = uniqueKey('dup-spaces');
    const third = await postJson(app, '/v1/products', { sku: ' ABC-123 ' }, { key: keySpaces });
    expect(third.status).toBe(409);
    expect(third.body.code).toBe('SKU_ALREADY_EXISTS');

    expect(await countRows('products')).toBe(1);
    const products = await listProducts();
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({
      id: created.id,
      sku: 'ABC-123',
      sku_normalized: 'abc-123',
      stock: 0,
    });

    expect(await getIdempotencyRecord(keyCase)).toMatchObject({
      operation: 'POST /v1/products',
      response_status: 409,
      response_body: second.body,
    });
    expect(await getIdempotencyRecord(keySpaces)).toMatchObject({ response_status: 409 });
  });

  it('3. duas criações concorrentes do mesmo SKU resultam em um 201 e um 409', async () => {
    const [a, b] = await Promise.all([
      createProduct(app, 'Concurrent-SKU'),
      createProduct(app, 'concurrent-sku'),
    ]);

    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([201, 409]);
    const winner = a.status === 201 ? a : b;
    const loser = a.status === 201 ? b : a;

    expect(winner.body.sku).toBe('Concurrent-SKU');
    expect(loser.body).toEqual({
      code: 'SKU_ALREADY_EXISTS',
      message: 'Já existe um produto com este SKU.',
    });
    assertOpenApiResponse('post', '/v1/products', 201, winner.body);
    assertOpenApiResponse('post', '/v1/products', 409, loser.body);

    expect(await countRows('products')).toBe(1);
    expect(await countRows('idempotency_records')).toBe(2);
    await expectStock(app, winner.body.id as string, 0);
  });

  it('4. retry com a mesma chave e o mesmo SKU canônico devolve 201 com Idempotency-Replayed', async () => {
    const key = uniqueKey('replay-create');
    const first = await postJson(app, '/v1/products', { sku: ' ABC-123 ' }, { key });
    expect(first.status).toBe(201);
    expect(first.headers['idempotency-replayed']).toBeUndefined();

    const second = await postJson(app, '/v1/products', { sku: 'abc-123' }, { key });
    expect(second.status).toBe(201);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    expect(second.headers['x-request-id']).not.toBe(first.headers['x-request-id']);
    expect(second.body).toEqual(first.body);
    expect(second.body.sku).toBe('ABC-123');

    const third = await postJson(app, '/v1/products', { sku: '  ABC-123  ' }, { key });
    expect(third.status).toBe(201);
    expect(third.headers['idempotency-replayed']).toBe('true');
    expect(third.body).toEqual(first.body);

    expect(await countRows('products')).toBe(1);
    expect(await countRows('idempotency_records')).toBe(1);
  });

  it('5. mesma chave com outro SKU retorna 409 IDEMPOTENCY_KEY_REUSED e não cria produto', async () => {
    const key = uniqueKey('conflict-create');
    const first = await postJson(app, '/v1/products', { sku: 'ABC-123' }, { key });
    expect(first.status).toBe(201);
    const originalRecord = await getIdempotencyRecord(key);

    const conflict = await postJson(app, '/v1/products', { sku: 'OUTRO-SKU' }, { key });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({
      code: 'IDEMPOTENCY_KEY_REUSED',
      message: 'A chave de idempotência já foi utilizada com outro conteúdo.',
    });
    expect(conflict.headers['idempotency-replayed']).toBeUndefined();
    expect(conflict.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
    assertOpenApiResponse('post', '/v1/products', 409, conflict.body);

    expect(await countRows('products')).toBe(1);
    expect((await listProducts()).map((product) => product.sku)).toEqual(['ABC-123']);
    expect(await countRows('idempotency_records')).toBe(1);
    expect(await getIdempotencyRecord(key)).toEqual(originalRecord);

    const replay = await postJson(app, '/v1/products', { sku: 'ABC-123' }, { key });
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
  });

  it('6. SKU vazio, só espaços, acima de 100 code points ou com controle retorna 400 sem persistir', async () => {
    const invalidBodies: Array<{ body: Record<string, unknown>; unknownField?: boolean }> = [
      { body: { sku: '' } },
      { body: { sku: '   ' } },
      { body: { sku: '\t\n' } },
      { body: { sku: 'a'.repeat(101) } },
      { body: { sku: '😀'.repeat(101) } },
      { body: { sku: 'A\u0000B' } },
      { body: { sku: 'A\u001FB' } },
      { body: { sku: 'A\u007FB' } },
      { body: { sku: 123 } },
      { body: { sku: null } },
      { body: {} },
      { body: { sku: 'VALID-EXTRA', extra: true }, unknownField: true },
    ];

    for (const { body, unknownField } of invalidBodies) {
      const response = await postJson(app, '/v1/products', body, { key: uniqueKey('invalid') });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'A requisição contém campos inválidos.',
      });
      expect(Array.isArray(response.body.details)).toBe(true);
      expect(response.body.details.length).toBeGreaterThan(0);
      expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
      expect(response.headers['idempotency-replayed']).toBeUndefined();
      assertOpenApiResponse('post', '/v1/products', 400, response.body);

      if (unknownField) {
        expect(response.body.details).toEqual(
          expect.arrayContaining([{ field: 'extra', issue: 'campo desconhecido' }]),
        );
      } else {
        expect(response.body.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ field: 'sku', issue: expect.any(String) }),
          ]),
        );
      }
    }

    expect(await countRows('products')).toBe(0);
    expect(await countRows('idempotency_records')).toBe(0);

    const hundredCodePoints = '😀'.repeat(100);
    expect(hundredCodePoints.length).toBe(200);
    const accepted = await createProduct(app, `  ${hundredCodePoints}  `);
    expect(accepted.status).toBe(201);
    expect(accepted.body.sku).toBe(hundredCodePoints);
  });

  it('7. espaços internos distintos criam SKUs distintos; caixa e espaços externos colidem', async () => {
    const singleSpace = await createProduct(app, 'A B');
    const doubleSpace = await createProduct(app, 'A  B');
    expect(singleSpace.status).toBe(201);
    expect(doubleSpace.status).toBe(201);
    expect(singleSpace.body.id).not.toBe(doubleSpace.body.id);
    expect(await countRows('products')).toBe(2);

    const products = await listProducts();
    expect(products.map((product) => product.sku_normalized).sort()).toEqual(['a  b', 'a b']);

    const caseAndOuterSpaces = await createProduct(app, '  a b  ');
    expect(caseAndOuterSpaces.status).toBe(409);
    expect(caseAndOuterSpaces.body.code).toBe('SKU_ALREADY_EXISTS');

    const otherSpacing = await createProduct(app, 'a  b');
    expect(otherSpacing.status).toBe(409);
    expect(otherSpacing.body.code).toBe('SKU_ALREADY_EXISTS');

    expect(await countRows('products')).toBe(2);
    const stock = await getStock(app, singleSpace.body.id as string);
    expect(stock.status).toBe(200);
    expect(stock.body.sku).toBe('A B');
  });
});
