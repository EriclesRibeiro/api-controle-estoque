import { createHash } from 'node:crypto';
import { normalizeSku } from '../../src/modules/catalog/sku';
import { buildFingerprint } from '../../src/modules/idempotency/fingerprint';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('buildFingerprint', () => {
  it('retorna SHA-256 hexadecimal minúsculo de 64 caracteres', () => {
    const fingerprint = buildFingerprint('POST /v1/products', { sku: 'abc' });
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint).toBe(sha256('POST /v1/products\n{"sku":"abc"}'));
  });

  it('é determinístico para a mesma operação e payload', () => {
    const a = buildFingerprint('POST /v1/products/{productId}/entries', {
      productId: '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10',
      quantity: 10,
    });
    const b = buildFingerprint('POST /v1/products/{productId}/entries', {
      productId: '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10',
      quantity: 10,
    });
    expect(a).toBe(b);
  });

  it('difere por operação, valor e campo', () => {
    const base = buildFingerprint('POST /v1/products', { sku: 'abc' });
    expect(base).not.toBe(buildFingerprint('POST /v1/products', { sku: 'xyz' }));
    expect(base).not.toBe(
      buildFingerprint('POST /v1/products/{productId}/entries', { sku: 'abc' }),
    );
    expect(
      buildFingerprint('POST /v1/products/{productId}/entries', { productId: 'a', quantity: 1 }),
    ).not.toBe(
      buildFingerprint('POST /v1/products/{productId}/entries', { productId: 'a', quantity: 2 }),
    );
    expect(
      buildFingerprint('POST /v1/products/{productId}/entries', { productId: 'a', quantity: 1 }),
    ).not.toBe(
      buildFingerprint('POST /v1/products/{productId}/purchases', { productId: 'a', quantity: 1 }),
    );
  });

  it('produz o mesmo fingerprint para SKUs com mesmo canônico', () => {
    const operation = 'POST /v1/products';
    const first = buildFingerprint(operation, { sku: normalizeSku(' ABC ').canonical });
    const second = buildFingerprint(operation, { sku: normalizeSku('abc').canonical });
    expect(first).toBe(second);
  });

  it('usa o template literal da rota e o UUID em minúsculas no payload', () => {
    const id = '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10';
    const fingerprint = buildFingerprint('POST /v1/products/{productId}/purchases', {
      productId: id,
      quantity: 1,
    });
    expect(fingerprint).toBe(
      sha256(`POST /v1/products/{productId}/purchases\n{"productId":"${id}","quantity":1}`),
    );
  });
});
