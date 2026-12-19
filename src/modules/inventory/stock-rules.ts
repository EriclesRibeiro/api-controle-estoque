export const MAX_STOCK = 2147483647;
export const MIN_QUANTITY = 1;

export function isValidQuantity(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_QUANTITY &&
    value <= MAX_STOCK
  );
}

export function maxStockBeforeEntry(quantity: number): number {
  return MAX_STOCK - quantity;
}
