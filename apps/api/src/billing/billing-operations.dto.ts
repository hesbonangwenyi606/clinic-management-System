import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class InvoiceDto {
  @IsUUID() visitId!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;
  @IsInt() @Min(1) @Max(1000000000) amountCents!: number;
}

export class PaymentDto {
  @IsInt() @Min(1) @Max(1000000000) amountCents!: number;
  @IsIn(['CASH', 'MPESA_RECORDED', 'BANK_RECORDED']) method!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  reference!: string;
}

export class ExpenseDto {
  @IsString() @MinLength(1) @MaxLength(500) description!: string;
  @IsIn(['SUPPLIES', 'SALARIES', 'UTILITIES', 'RENT', 'MAINTENANCE', 'OTHER'])
  category!: string;
  @IsInt() @Min(1) @Max(1000000000) amountCents!: number;
  @IsString() @MinLength(1) @MaxLength(100) reference!: string;
  @IsDateString() incurredAt!: string;
}
