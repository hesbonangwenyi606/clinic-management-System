import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ReviewReason {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(12)
  @MaxLength(500)
  reason!: string;
}

export class AssociatePatientDto extends ReviewReason {
  @IsUUID('4')
  patientId!: string;
}

export class ApplyEvidenceDto extends ReviewReason {
  @IsUUID('4')
  evidenceId!: string;
}

export class ProviderEvidenceDto extends ReviewReason {
  @IsOptional()
  @IsUUID('4')
  attemptId?: string;

  @IsIn(['PROVIDER_STATEMENT', 'MERCHANT_PORTAL'])
  source!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(4)
  @MaxLength(160)
  sourceReference!: string;

  @Matches(/^[A-Za-z0-9]{5,30}$/)
  receipt!: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  checkoutId?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  merchantId?: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  receivedCents!: number;

  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  occurredAt!: string;
}
