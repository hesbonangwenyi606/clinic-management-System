import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../password-policy';

export class RequestRecoveryDto {
  @IsEmail() @MaxLength(254) email!: string;
}

export class EmailTokenDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) token!: string;
}

export class ResetRecoveryDto extends EmailTokenDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;
  @IsString() @MaxLength(PASSWORD_MAX_LENGTH) confirmation!: string;
}

export class MfaChallengeDto {
  @IsString() @MaxLength(2048) challenge!: string;
  @IsString() @MinLength(6) @MaxLength(64) code!: string;
}

export class MfaResetDto {
  @IsString() @MaxLength(PASSWORD_MAX_LENGTH) password!: string;
  @IsOptional() @IsString() @MaxLength(64) recoveryCode?: string;
}
