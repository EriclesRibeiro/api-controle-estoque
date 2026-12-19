import { ApiProperty } from '@nestjs/swagger';

export class ErrorDetailDto {
  @ApiProperty({ type: String, example: 'quantity' })
  field!: string;

  @ApiProperty({ type: String, example: 'deve ser um inteiro entre 1 e 2147483647' })
  issue!: string;
}

export class ErrorResponseDto {
  @ApiProperty({ type: String, example: 'VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ type: String, example: 'A requisição contém campos inválidos.' })
  message!: string;

  @ApiProperty({ type: [ErrorDetailDto], required: false })
  details?: ErrorDetailDto[];
}
