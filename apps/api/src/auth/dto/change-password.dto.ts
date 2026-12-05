import {
  IsString,
  IsOptional,
  MinLength,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../password-policy';

import { MAX_PROFILE_PHOTO_LENGTH } from '../profile-photo';

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;
  @IsOptional() @IsString() @MaxLength(MAX_PROFILE_PHOTO_LENGTH) profilePhoto?:
    | string
    | null;
}

export class ProfilePhotoDto {
  @ValidateIf((data) => data.profilePhoto !== null)
  @IsString()
  @MaxLength(MAX_PROFILE_PHOTO_LENGTH)
  profilePhoto!: string | null;
}
