import { ApiProperty } from '@nestjs/swagger';

export class ProductResponseDto {
  @ApiProperty({ type: String, format: 'uuid', example: '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10' })
  id!: string;

  @ApiProperty({ type: String, example: 'ABC-123' })
  sku!: string;

  @ApiProperty({ type: 'integer', example: 0, minimum: 0 })
  stock!: number;

  @ApiProperty({ type: String, format: 'date-time', example: '2026-12-19T15:04:05.123Z' })
  createdAt!: string;
}
