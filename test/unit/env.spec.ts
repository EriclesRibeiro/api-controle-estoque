import { EnvValidationError, parseEnv } from '../../src/common/config/env';

describe('parseEnv', () => {
  it('aplica os defaults documentados quando só DATABASE_URL é fornecida', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgresql://estoque:estoque_local@localhost:5432/estoque',
    });
    expect(env).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      DATABASE_URL: 'postgresql://estoque:estoque_local@localhost:5432/estoque',
      DATABASE_TX_TIMEOUT_MS: 5000,
      DATABASE_TX_MAX_WAIT_MS: 2000,
      LOG_LEVEL: 'info',
      DOCS_ENABLED: true,
    });
  });

  it('converte números e booleanos e aceita overrides válidos', () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      HOST: '0.0.0.0',
      PORT: '4000',
      DATABASE_URL: 'postgresql://user:pass@db:5432/estoque?schema=public',
      DATABASE_TX_TIMEOUT_MS: '7000',
      DATABASE_TX_MAX_WAIT_MS: '3000',
      LOG_LEVEL: 'debug',
      DOCS_ENABLED: 'false',
      VARIAVEL_DESCONHECIDA: 'ignorada',
    });
    expect(env.NODE_ENV).toBe('test');
    expect(env.HOST).toBe('0.0.0.0');
    expect(env.PORT).toBe(4000);
    expect(env.DATABASE_TX_TIMEOUT_MS).toBe(7000);
    expect(env.DATABASE_TX_MAX_WAIT_MS).toBe(3000);
    expect(env.LOG_LEVEL).toBe('debug');
    expect(env.DOCS_ENABLED).toBe(false);
    expect(env).not.toHaveProperty('VARIAVEL_DESCONHECIDA');
  });

  it('falha sem DATABASE_URL e expõe apenas caminho e mensagem do problema', () => {
    try {
      parseEnv({});
      throw new Error('Esperava EnvValidationError');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const envError = error as EnvValidationError;
      expect(envError.issues).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'DATABASE_URL' })]),
      );
    }
  });

  it.each([
    [{ DATABASE_URL: '' }],
    [{ DATABASE_URL: 'x', PORT: 'abc' }],
    [{ DATABASE_URL: 'x', PORT: '0' }],
    [{ DATABASE_URL: 'x', PORT: '70000' }],
    [{ DATABASE_URL: 'x', NODE_ENV: 'staging' }],
    [{ DATABASE_URL: 'x', LOG_LEVEL: 'verbose' }],
    [{ DATABASE_URL: 'x', DOCS_ENABLED: 'yes' }],
    [{ DATABASE_URL: 'x', DATABASE_TX_TIMEOUT_MS: '0' }],
    [{ DATABASE_URL: 'x', DATABASE_TX_MAX_WAIT_MS: '-1' }],
  ])('rejeita configuração inválida: %j', (source) => {
    expect(() => parseEnv(source)).toThrow(EnvValidationError);
  });

  it('não inclui o valor da variável inválida nas issues', () => {
    const secretValue = 'postgresql://usuario:senha-super-secreta@host:5432/db?port=invalido';
    try {
      parseEnv({ DATABASE_URL: secretValue, PORT: 'valor-invalido' });
      throw new Error('Esperava EnvValidationError');
    } catch (error) {
      const envError = error as EnvValidationError;
      const serialized = JSON.stringify(envError.issues);
      expect(serialized).not.toContain('senha-super-secreta');
      expect(serialized).not.toContain('valor-invalido');
    }
  });
});
