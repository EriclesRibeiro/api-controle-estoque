import { ValidationError } from 'class-validator';
import {
  ApiError,
  validationError,
  validationExceptionFactory,
} from '../../src/common/errors/api-error';
import {
  databaseErrorCode,
  isDatabaseUnavailable,
  mapDatabaseError,
} from '../../src/common/errors/database-error';

describe('ApiError e fábrica de validação', () => {
  it('omite details quando não há detalhes', () => {
    const error = new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado.');
    expect(error.toBody()).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });
  });

  it('inclui details quando presentes', () => {
    const error = validationError([{ field: 'quantity', issue: 'inválida' }]);
    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.toBody()).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'A requisição contém campos inválidos.',
      details: [{ field: 'quantity', issue: 'inválida' }],
    });
  });

  it('mapeia erros do class-validator, incluindo campo desconhecido e filhos', () => {
    const unknown = new ValidationError();
    unknown.property = 'extra';
    unknown.constraints = { whitelistValidation: 'property extra should not exist' };

    const quantity = new ValidationError();
    quantity.property = 'quantity';
    quantity.constraints = { isInt: 'deve ser um inteiro entre 1 e 2147483647' };

    const nested = new ValidationError();
    nested.property = 'nested';
    nested.children = [quantity];

    const error = validationExceptionFactory([unknown, quantity, nested]);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.details).toEqual([
      { field: 'extra', issue: 'campo desconhecido' },
      { field: 'quantity', issue: 'deve ser um inteiro entre 1 e 2147483647' },
      { field: 'nested.quantity', issue: 'deve ser um inteiro entre 1 e 2147483647' },
    ]);
  });
});

describe('mapeamento de erros de banco', () => {
  it.each([['P1001'], ['P1002'], ['P1008'], ['P1017'], ['P2024'], ['P2028'], ['P2034']])(
    'mapeia código Prisma %s para 503',
    (code) => {
      const error = Object.assign(new Error('db'), { code });
      expect(isDatabaseUnavailable(error)).toBe(true);
      const apiError = mapDatabaseError(error);
      expect(apiError?.status).toBe(503);
      expect(apiError?.code).toBe('SERVICE_UNAVAILABLE');
      expect(databaseErrorCode(error)).toBe(code);
    },
  );

  it.each([['40P01'], ['40001'], ['08006'], ['57P01']])(
    'mapeia código PostgreSQL %s em meta.code para 503',
    (pgCode) => {
      const error = Object.assign(new Error('raw'), { code: 'P2010', meta: { code: pgCode } });
      expect(isDatabaseUnavailable(error)).toBe(true);
      expect(mapDatabaseError(error)?.status).toBe(503);
      expect(databaseErrorCode(error)).toBe('P2010');
    },
  );

  it('não trata erros desconhecidos ou de negócio como indisponibilidade', () => {
    const triggerError = Object.assign(new Error('blocked'), {
      code: 'P2010',
      meta: { code: 'P0001' },
    });
    const uniqueError = Object.assign(new Error('unique'), {
      code: 'P2002',
    });
    expect(isDatabaseUnavailable(triggerError)).toBe(false);
    expect(mapDatabaseError(triggerError)).toBeNull();
    expect(mapDatabaseError(uniqueError)).toBeNull();
    expect(mapDatabaseError(new Error('bug'))).toBeNull();
    expect(databaseErrorCode(triggerError)).toBe('P2010');
  });
});
