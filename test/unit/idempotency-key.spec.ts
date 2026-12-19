import { ApiError } from '../../src/common/errors/api-error';
import { IdempotencyKeyPipe } from '../../src/common/http/idempotency-key.pipe';
import {
  hashIdempotencyKey,
  IDEMPOTENCY_KEY_PATTERN,
} from '../../src/modules/idempotency/idempotency-key';

describe('validação e hash da Idempotency-Key', () => {
  const pipe = new IdempotencyKeyPipe();

  it.each([
    ['a'],
    ['chave-123_ABC'],
    ['!'],
    ['~'],
    ['a'.repeat(255)],
    ['!#$%&()*+,-./:;<=>?@[]^_`{|}~'],
  ])('aceita chave válida: %j', (key) => {
    expect(IDEMPOTENCY_KEY_PATTERN.test(key)).toBe(true);
    expect(pipe.transform(key)).toBe(key);
  });

  it.each([
    ['ausente', undefined],
    ['vazia', ''],
    ['espaço', ' '],
    ['espaço interno', 'chave com espaço'],
    ['256 caracteres', 'a'.repeat(256)],
    ['quebra de linha', 'chave\n'],
    ['tab', 'chave\tcom-tab'],
    ['caractere não ASCII', 'chave-ç'],
    ['controle 0x7F', 'chave\u007f'],
  ])('rejeita chave %s com 400 VALIDATION_ERROR', (_label, key) => {
    if (typeof key === 'string') {
      expect(IDEMPOTENCY_KEY_PATTERN.test(key)).toBe(false);
    }
    try {
      pipe.transform(key as string | undefined);
      throw new Error('Esperava erro de validação');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.status).toBe(400);
      expect(apiError.code).toBe('VALIDATION_ERROR');
      expect(apiError.details?.[0]?.field).toBe('Idempotency-Key');
    }
  });

  it('é case-sensitive', () => {
    expect(hashIdempotencyKey('Chave')).not.toBe(hashIdempotencyKey('chave'));
  });

  it('gera hash SHA-256 truncado em 16 caracteres hexadecimais', () => {
    const hash = hashIdempotencyKey('chave-123');
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hashIdempotencyKey('chave-123')).toBe(hash);
    expect(hash).not.toContain('chave-123');
  });
});
