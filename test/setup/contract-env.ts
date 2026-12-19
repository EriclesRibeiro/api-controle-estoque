process.env.DATABASE_URL ||=
  'postgresql://estoque:estoque_local@127.0.0.1:5432/estoque?schema=public';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'fatal';
process.env.DOCS_ENABLED = 'false';
