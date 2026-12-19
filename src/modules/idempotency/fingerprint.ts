import { createHash } from 'node:crypto';

export function buildFingerprint(
  operation: string,
  payload: Record<string, string | number>,
): string {
  const preimage = `${operation}\n${JSON.stringify(payload)}`;
  return createHash('sha256').update(preimage, 'utf8').digest('hex');
}
