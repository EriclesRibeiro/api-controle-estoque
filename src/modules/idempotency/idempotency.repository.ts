import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export interface IdempotencyRow {
  operation: string;
  fingerprint: string;
  response_status: number | null;
  response_body: unknown | null;
}

@Injectable()
export class IdempotencyRepository {
  async reserve(
    tx: Prisma.TransactionClient,
    key: string,
    operation: string,
    fingerprint: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ idempotency_key: string }>>`
      INSERT INTO "idempotency_records" ("idempotency_key", "operation", "fingerprint")
      VALUES (${key}, ${operation}, ${fingerprint})
      ON CONFLICT ("idempotency_key") DO NOTHING
      RETURNING "idempotency_key"
    `;
    return rows.length === 1;
  }

  async find(tx: Prisma.TransactionClient, key: string): Promise<IdempotencyRow | null> {
    const rows = await tx.$queryRaw<IdempotencyRow[]>`
      SELECT "operation", "fingerprint", "response_status", "response_body"
      FROM "idempotency_records"
      WHERE "idempotency_key" = ${key}
    `;
    return rows[0] ?? null;
  }

  async finalize(
    tx: Prisma.TransactionClient,
    key: string,
    status: number,
    body: unknown,
  ): Promise<void> {
    const finalized = await tx.$executeRaw`
      UPDATE "idempotency_records"
      SET "response_status" = ${status},
          "response_body" = ${JSON.stringify(body)}::jsonb
      WHERE "idempotency_key" = ${key}
        AND "response_status" IS NULL
        AND "response_body" IS NULL
    `;
    if (finalized !== 1) {
      throw new Error('idempotency_finalize_mismatch');
    }
  }
}
