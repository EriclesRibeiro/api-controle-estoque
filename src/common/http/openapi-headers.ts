export const requestIdHeader = {
  'X-Request-Id': {
    description: 'Identificador UUID v4 gerado pela API para a requisição.',
    schema: { type: 'string', format: 'uuid' },
  },
};

export const idempotencyReplayedHeader = {
  'Idempotency-Replayed': {
    description: 'Presente e igual a true quando a resposta é replay de uma execução anterior.',
    schema: { type: 'string', enum: ['true'] },
  },
};

export const commonResponseHeaders = requestIdHeader;

export const writeResponseHeaders = {
  ...requestIdHeader,
  ...idempotencyReplayedHeader,
};
