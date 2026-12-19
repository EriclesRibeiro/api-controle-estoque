import type { Prisma } from '@prisma/client';

export interface WriteResult {
  status: number;
  body: unknown;
}

export type IdempotentOutcome =
  | { type: 'executed'; status: number; body: unknown }
  | { type: 'replayed'; status: number; body: unknown }
  | { type: 'conflict' };

export interface IdempotentCommand {
  key: string;
  operation: string;
  fingerprint: string;
  requestId: string;
  execute: (tx: Prisma.TransactionClient) => Promise<WriteResult>;
}
