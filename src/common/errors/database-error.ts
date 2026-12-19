import { ApiError } from './api-error';

/**
 * Códigos Prisma/PostgreSQL que representam indisponibilidade, perda de conexão,
 * deadlock/serialização ou timeout — situações em que o cliente pode repetir a
 * requisição com a mesma Idempotency-Key (LLD seções 10 e 11).
 */
const UNAVAILABLE_CODES = new Set([
  // Prisma
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'P2028',
  'P2034',
  // PostgreSQL — classe 08 (connection exception), deadlock/serialização,
  // lock timeout e desligamento do servidor
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08007',
  '40001',
  '40P01',
  '55P03',
  '57P01',
  '57P02',
  '57P03',
]);

interface ErrorLike {
  code?: unknown;
  errorCode?: unknown;
  meta?: { code?: unknown; [key: string]: unknown };
  cause?: unknown;
}

function collectCodes(error: unknown, depth = 0): string[] {
  if (depth > 3 || typeof error !== 'object' || error === null) {
    return [];
  }
  const candidate = error as ErrorLike;
  const codes: string[] = [];
  if (typeof candidate.code === 'string') {
    codes.push(candidate.code);
  }
  if (typeof candidate.meta?.code === 'string') {
    codes.push(candidate.meta.code);
  }
  if (typeof candidate.errorCode === 'string') {
    codes.push(candidate.errorCode);
  }
  if (candidate.cause !== undefined && candidate.cause !== error) {
    codes.push(...collectCodes(candidate.cause, depth + 1));
  }
  return codes;
}

function isPrismaInitializationError(error: unknown, depth = 0): boolean {
  if (depth > 3 || typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { name?: unknown; cause?: unknown };
  // Em consultas diretas (fora de $transaction), o Prisma 6 lança
  // PrismaClientInitializationError sem preencher errorCode; o nome é o
  // sinal disponível de que o engine não conseguiu conectar ao banco.
  if (candidate.name === 'PrismaClientInitializationError') {
    return true;
  }
  return candidate.cause !== undefined && candidate.cause !== error
    ? isPrismaInitializationError(candidate.cause, depth + 1)
    : false;
}

export function databaseErrorCode(error: unknown): string | undefined {
  return collectCodes(error)[0];
}

export function isDatabaseUnavailable(error: unknown): boolean {
  return (
    isPrismaInitializationError(error) ||
    collectCodes(error).some((code) => UNAVAILABLE_CODES.has(code))
  );
}

export function mapDatabaseError(error: unknown): ApiError | null {
  if (!isDatabaseUnavailable(error)) {
    return null;
  }
  return new ApiError(
    503,
    'SERVICE_UNAVAILABLE',
    'Serviço temporariamente indisponível. Repita a requisição com a mesma chave.',
  );
}
