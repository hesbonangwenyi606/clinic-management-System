import { IsString, IsOptional, Matches, MinLength, MaxLength, ValidateIf } from 'class-validator';
import { PASSWORD_MIN_LENGTH, PASSWORD_CASE_PATTERN, PASSWORD_CASE_MESSAGE } from '../password-policy';

import { MAX_PROFILE_PHOTO_LENGTH } from '../profile-photo';

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @IsString() @MinLength(PASSWORD_MIN_LENGTH) @MaxLength(72) @Matches(PASSWORD_CASE_PATTERN, { message: PASSWORD_CASE_MESSAGE }) password!: string;
  @IsOptional() @IsString() @MaxLength(MAX_PROFILE_PHOTO_LENGTH) profilePhoto?: string | null;
}

export class ProfilePhotoDto {
  @ValidateIf(data => data.profilePhoto !== null)
  @IsString() @MaxLength(MAX_PROFILE_PHOTO_LENGTH)
  profilePhoto!: string | null;
}
