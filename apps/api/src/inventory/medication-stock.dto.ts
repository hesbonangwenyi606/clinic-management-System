import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class StockDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  batch!: string;
  @IsDateString() expiresAt!: string;
  @IsInt() @Min(0) @Max(1000000) quantity!: number;
  @IsInt() @Min(0) @Max(1000000) reorderLevel!: number;
}

export class MovementDto {
  @IsInt() @Min(-1000000) @Max(1000000) quantity!: number;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class PrescriptionDto {
  @IsUUID() visitId!: string;
  @IsUUID() stockItemId!: string;
  @IsInt() @Min(1) @Max(1000000) quantity!: number;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  instructions!: string;
}
