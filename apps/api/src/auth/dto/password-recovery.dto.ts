import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MIN_LENGTH, PASSWORD_CASE_PATTERN, PASSWORD_CASE_MESSAGE } from '../password-policy';

export class RequestRecoveryDto {
  @IsEmail() @MaxLength(254) email!: string;
}

export class ResetRecoveryDto extends RequestRecoveryDto {
  @IsString() @Matches(/^\d{6}$/) code!: string;
  @IsString() @MinLength(PASSWORD_MIN_LENGTH) @MaxLength(72) @Matches(PASSWORD_CASE_PATTERN, { message: PASSWORD_CASE_MESSAGE }) password!: string;
}
