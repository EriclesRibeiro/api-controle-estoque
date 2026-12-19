import { validationError } from '../../common/errors/api-error';

export interface NormalizedSku {
  display: string;
  canonical: string;
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x1f || codePoint === 0x7f) {
      return true;
    }
  }
  return false;
}

export function normalizeSku(raw: unknown): NormalizedSku {
  if (typeof raw !== 'string') {
    throw validationError([{ field: 'sku', issue: 'deve ser uma string' }]);
  }

  const display = raw.trim();
  const length = [...display].length;
  if (length < 1 || length > 100) {
    throw validationError([
      {
        field: 'sku',
        issue: 'deve ter entre 1 e 100 caracteres após remover espaços externos',
      },
    ]);
  }

  if (hasControlCharacter(display)) {
    throw validationError([{ field: 'sku', issue: 'não pode conter caracteres de controle' }]);
  }

  return { display, canonical: display.toLowerCase() };
}
