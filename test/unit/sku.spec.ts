import { ApiError } from '../../src/common/errors/api-error';
import { normalizeSku } from '../../src/modules/catalog/sku';

function expectSkuValidationError(raw: unknown): ApiError {
  try {
    normalizeSku(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe('VALIDATION_ERROR');
    expect(apiError.details?.[0]?.field).toBe('sku');
    return apiError;
  }
  throw new Error(`Esperava erro de validação para ${JSON.stringify(raw)}`);
}

describe('normalizeSku', () => {
  it('remove espaços externos e preserva a caixa original na forma exibida', () => {
    expect(normalizeSku('  ABC-123  ')).toEqual({ display: 'ABC-123', canonical: 'abc-123' });
  });

  it('produz o mesmo canônico para variações de caixa e espaços externos', () => {
    expect(normalizeSku(' ABC ').canonical).toBe('abc');
    expect(normalizeSku('abc').canonical).toBe('abc');
    expect(normalizeSku('AbC').display).toBe('AbC');
  });

  it('preserva espaços internos e os diferencia', () => {
    expect(normalizeSku('ACME 1').canonical).toBe('acme 1');
    expect(normalizeSku('ACME  1').canonical).toBe('acme  1');
    expect(normalizeSku('ACME 1').canonical).not.toBe(normalizeSku('ACME  1').canonical);
  });

  it('não aplica normalização Unicode', () => {
    const composto = normalizeSku('Café');
    const decomposto = normalizeSku('Cafe\u0301');
    expect(composto.canonical).not.toBe(decomposto.canonical);
  });

  it.each([[''], ['   '], ['\t\n']])('rejeita SKU vazio ou só com espaços: %j', (raw) => {
    expectSkuValidationError(raw);
  });

  it('aceita exatamente 100 code points e rejeita 101', () => {
    expect(normalizeSku('a'.repeat(100)).display).toHaveLength(100);
    expectSkuValidationError('a'.repeat(101));
    expect(normalizeSku('  ' + 'a'.repeat(100) + '  ').display).toBe('a'.repeat(100));
  });

  it('conta code points e não unidades UTF-16', () => {
    const emoji = '😀'.repeat(100);
    expect(emoji.length).toBe(200);
    expect(normalizeSku(emoji).display).toBe(emoji);
    expectSkuValidationError('😀'.repeat(101));
  });

  it.each([['a\u0000b'], ['a\u001Fb'], ['a\u007Fb'], ['\u0000']])(
    'rejeita caracteres de controle: %j',
    (raw) => {
      expectSkuValidationError(raw);
    },
  );

  it.each([[null], [undefined], [123], [{}], [['abc']]])(
    'rejeita valor que não é string: %j',
    (raw) => {
      expectSkuValidationError(raw);
    },
  );
});
