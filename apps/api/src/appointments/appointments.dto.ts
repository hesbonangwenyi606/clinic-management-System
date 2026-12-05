import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class AppointmentDto {
  @IsUUID() patientId!: string;
  @IsDateString() scheduledAt!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}

export class AppointmentStatusDto {
  @IsIn(['ATTENDED', 'CANCELLED']) status!: string;
}
