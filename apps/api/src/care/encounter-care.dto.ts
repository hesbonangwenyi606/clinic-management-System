import { Transform } from 'class-transformer';
import {
  IsIn,
  IsObject,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CareDto {
  @IsUUID() visitId!: string;
  @IsIn(['TRIAGE', 'CLINICAL', 'RECOVERY', 'CATERING']) department!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  summary!: string;
  @IsObject() details!: Record<string, string | number>;
}

export class LabDto {
  @IsUUID() visitId!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  testName!: string;
}

export class ResultDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  result!: string;
}
