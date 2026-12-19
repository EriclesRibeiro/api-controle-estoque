import {
  isValidQuantity,
  maxStockBeforeEntry,
  MAX_STOCK,
} from '../../src/modules/inventory/stock-rules';

describe('regras de quantidade e limite de saldo', () => {
  it('aceita inteiros positivos dentro do range de int32', () => {
    expect(isValidQuantity(1)).toBe(true);
    expect(isValidQuantity(10)).toBe(true);
    expect(isValidQuantity(MAX_STOCK)).toBe(true);
    expect(MAX_STOCK).toBe(2147483647);
  });

  it.each([
    [0],
    [-1],
    [1.5],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [2147483648],
    ['1'],
    [null],
    [undefined],
    [true],
    [{}],
  ])('rejeita quantidade inválida: %p', (quantity) => {
    expect(isValidQuantity(quantity)).toBe(false);
  });

  it('calcula o maior saldo que ainda aceita a entrada sem overflow', () => {
    expect(maxStockBeforeEntry(1)).toBe(2147483646);
    expect(maxStockBeforeEntry(MAX_STOCK)).toBe(0);
  });
});
