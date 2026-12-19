import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Response as SupertestResponse, Test as SupertestTest } from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { ENV, parseEnv, type Env } from '../../src/common/config/env';

export async function createTestApp(envOverrides?: Partial<Env>): Promise<INestApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (envOverrides) {
    builder.overrideProvider(ENV).useValue({ ...parseEnv(), ...envOverrides });
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await configureApp(app);
  await app.listen(0, '127.0.0.1');
  return app;
}

export function uniqueKey(prefix = 'key'): string {
  return `${prefix}-${randomUUID()}`;
}

export function http(app: INestApplication): request.Agent {
  return request(app.getHttpServer());
}

export interface PostOptions {
  key?: string | null;
  contentType?: string | null;
  headers?: Record<string, string>;
}

export function postJson(
  app: INestApplication,
  path: string,
  body: unknown,
  options: PostOptions = {},
): SupertestTest {
  let req = http(app).post(path);
  if (options.contentType !== null) {
    req = req.set('Content-Type', options.contentType ?? 'application/json');
  }
  if (options.key !== undefined && options.key !== null) {
    req = req.set('Idempotency-Key', options.key);
  }
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    req = req.set(name, value);
  }
  if (body === undefined) {
    return req;
  }
  return req.send(body as object | string);
}

export function createProduct(
  app: INestApplication,
  sku: unknown,
  key: string | null = uniqueKey('create'),
): SupertestTest {
  return postJson(app, '/v1/products', { sku }, { key });
}

export function getStock(
  app: INestApplication,
  productId: string,
  headers: Record<string, string> = {},
): SupertestTest {
  let req = http(app).get(`/v1/products/${productId}/stock`);
  for (const [name, value] of Object.entries(headers)) {
    req = req.set(name, value);
  }
  return req;
}

export function registerEntry(
  app: INestApplication,
  productId: string,
  quantity: unknown,
  key: string | null = uniqueKey('entry'),
): SupertestTest {
  return postJson(app, `/v1/products/${productId}/entries`, { quantity }, { key });
}

export function registerPurchase(
  app: INestApplication,
  productId: string,
  quantity: unknown,
  key: string | null = uniqueKey('purchase'),
): SupertestTest {
  return postJson(app, `/v1/products/${productId}/purchases`, { quantity }, { key });
}

export interface CreatedProduct {
  id: string;
  sku: string;
  stock: number;
  createdAt: string;
}

export async function createProductOrThrow(
  app: INestApplication,
  sku: string,
  key?: string,
): Promise<{ product: CreatedProduct; response: SupertestResponse }> {
  const response = await createProduct(app, sku, key ?? uniqueKey('create'));
  expect(response.status).toBe(201);
  return { product: response.body as CreatedProduct, response };
}

export async function expectStock(
  app: INestApplication,
  productId: string,
  expectedStock: number,
): Promise<SupertestResponse> {
  const response = await getStock(app, productId);
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ productId, stock: expectedStock });
  return response;
}

export const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
