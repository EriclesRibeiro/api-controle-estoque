import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_STOCK, MIN_QUANTITY } from '../stock-rules';

const QUANTITY_MESSAGE = 'deve ser um inteiro entre 1 e 2147483647';

export class QuantityDto {
  @ApiProperty({
    type: 'integer',
    minimum: MIN_QUANTITY,
    maximum: MAX_STOCK,
    example: 10,
    description: 'Quantidade inteira positiva entre 1 e 2147483647.',
  })
  @IsInt({ message: QUANTITY_MESSAGE })
  @Min(MIN_QUANTITY, { message: QUANTITY_MESSAGE })
  @Max(MAX_STOCK, { message: QUANTITY_MESSAGE })
  quantity!: number;
}
