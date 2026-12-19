import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';

let client: PrismaClient | null = null;

export function getTestPrisma(): PrismaClient {
  if (!client) {
    client = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  }
  return client;
}

export async function resetDatabase(): Promise<void> {
  await getTestPrisma().$executeRawUnsafe(
    'TRUNCATE TABLE "products", "idempotency_records" RESTART IDENTITY CASCADE',
  );
}

export async function closeTestPrisma(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = null;
  }
}

export async function countRows(table: 'products' | 'idempotency_records'): Promise<number> {
  const rows = await getTestPrisma().$queryRawUnsafe<Array<{ count: bigint }>>(
    `SELECT COUNT(*)::bigint AS count FROM "${table}"`,
  );
  return Number(rows[0]?.count ?? 0);
}

export interface SeededProduct {
  id: string;
  sku: string;
  skuNormalized: string;
  stock: number;
}

/**
 * Insere um produto diretamente no banco para preparar estados que a API
 * não permite construir em uma única chamada (ex.: saldo próximo ao limite).
 */
export async function seedProduct(input: {
  id?: string;
  sku: string;
  stock: number;
}): Promise<SeededProduct> {
  const id = input.id ?? randomUUID();
  const skuNormalized = input.sku.trim().toLowerCase();
  await getTestPrisma().$executeRaw`
    INSERT INTO "products" ("id", "sku", "sku_normalized", "stock")
    VALUES (${id}::uuid, ${input.sku}, ${skuNormalized}, ${input.stock})
  `;
  return { id, sku: input.sku, skuNormalized, stock: input.stock };
}

export async function getProductStock(productId: string): Promise<number | null> {
  const rows = await getTestPrisma().$queryRaw<Array<{ stock: number }>>`
    SELECT "stock" FROM "products" WHERE "id" = ${productId}::uuid
  `;
  return rows[0]?.stock ?? null;
}

export async function setProductStock(productId: string, stock: number): Promise<void> {
  await getTestPrisma().$executeRaw`
    UPDATE "products" SET "stock" = ${stock} WHERE "id" = ${productId}::uuid
  `;
}

export interface IdempotencyRecordRow {
  idempotency_key: string;
  operation: string;
  fingerprint: string;
  response_status: number | null;
  response_body: unknown;
  created_at: Date;
}

export async function getIdempotencyRecord(key: string): Promise<IdempotencyRecordRow | null> {
  const rows = await getTestPrisma().$queryRaw<IdempotencyRecordRow[]>`
    SELECT "idempotency_key", "operation", "fingerprint", "response_status", "response_body", "created_at"
    FROM "idempotency_records"
    WHERE "idempotency_key" = ${key}
  `;
  return rows[0] ?? null;
}

export async function listIdempotencyKeys(): Promise<string[]> {
  const rows = await getTestPrisma().$queryRaw<Array<{ idempotency_key: string }>>`
    SELECT "idempotency_key" FROM "idempotency_records" ORDER BY "idempotency_key"
  `;
  return rows.map((row) => row.idempotency_key);
}

export async function listProducts(): Promise<
  Array<{ id: string; sku: string; sku_normalized: string; stock: number }>
> {
  return getTestPrisma().$queryRaw`
    SELECT "id"::text AS id, "sku", "sku_normalized", "stock"
    FROM "products"
    ORDER BY "sku_normalized"
  `;
}

export async function executeSql(sql: string): Promise<void> {
  await getTestPrisma().$executeRawUnsafe(sql);
}

const ABORT_UPDATE_FUNCTION = 'test_abort_products_update';

/**
 * Instala um trigger temporário que aborta qualquer UPDATE em products,
 * simulando uma falha inesperada no meio da transação (LLD cenário 13).
 */
export async function installAbortProductsUpdateTrigger(): Promise<void> {
  await executeSql(`
    CREATE OR REPLACE FUNCTION ${ABORT_UPDATE_FUNCTION}() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'falha injetada no teste';
    END;
    $$
  `);
  await executeSql(`
    CREATE TRIGGER test_abort_products_update
    BEFORE UPDATE ON "products"
    FOR EACH ROW EXECUTE FUNCTION ${ABORT_UPDATE_FUNCTION}()
  `);
}

export async function removeAbortProductsUpdateTrigger(): Promise<void> {
  await executeSql('DROP TRIGGER IF EXISTS test_abort_products_update ON "products"');
  await executeSql(`DROP FUNCTION IF EXISTS ${ABORT_UPDATE_FUNCTION}()`);
}
