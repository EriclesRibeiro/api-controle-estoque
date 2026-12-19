import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class CreateProductDto {
  @ApiProperty({
    type: String,
    example: 'ABC-123',
    description:
      'SKU do produto. Espaços externos são removidos; a comparação ignora maiúsculas/minúsculas. ' +
      'Deve ter de 1 a 100 caracteres após o trim e não pode conter caracteres de controle.',
  })
  @IsString({ message: 'deve ser uma string' })
  sku!: string;
}
