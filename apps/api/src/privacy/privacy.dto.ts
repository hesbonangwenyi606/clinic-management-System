import {
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PrivacyRequestCategory } from '@prisma/client';

export class PatientExportQuery {
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  before?: string;
}

export class OpenPrivacyRequest {
  @IsEnum(PrivacyRequestCategory)
  category: PrivacyRequestCategory;
}

export enum ReviewStatus {
  IN_REVIEW = 'IN_REVIEW',
  COMPLETED = 'COMPLETED',
  DECLINED = 'DECLINED',
}

export class ReviewPrivacyRequest {
  @IsEnum(ReviewStatus)
  status: ReviewStatus;

  @IsOptional()
  @IsBoolean()
  identityVerified?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  resolutionSummary?: string;
}
