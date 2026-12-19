import { ValidationError } from 'class-validator';

export interface ApiErrorDetail {
  field: string;
  issue: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  toBody(): { code: string; message: string; details?: ApiErrorDetail[] } {
    if (this.details && this.details.length > 0) {
      return { code: this.code, message: this.message, details: this.details };
    }
    return { code: this.code, message: this.message };
  }
}

export function validationError(details: ApiErrorDetail[]): ApiError {
  return new ApiError(400, 'VALIDATION_ERROR', 'A requisição contém campos inválidos.', details);
}

export function validationExceptionFactory(errors: ValidationError[]): ApiError {
  const details: ApiErrorDetail[] = [];

  const collect = (validationErrors: ValidationError[], parent = ''): void => {
    for (const error of validationErrors) {
      const field = parent.length > 0 ? `${parent}.${error.property}` : error.property;
      if (error.constraints) {
        for (const [constraint, message] of Object.entries(error.constraints)) {
          details.push({
            field,
            issue: constraint === 'whitelistValidation' ? 'campo desconhecido' : message,
          });
        }
      }
      if (error.children && error.children.length > 0) {
        collect(error.children, field);
      }
    }
  };

  collect(errors);
  return validationError(details);
}
