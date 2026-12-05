import {
  STAFF_MENU_KEYS,
  STAFF_ROLES,
  WORKSPACE_DESTINATIONS,
} from '@cms/access';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../auth/password-policy';

class EmployeeProfileFields {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  employeeIdNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  employeeContact?: string | null;
}

export class EmployeeMenuDto {
  @ValidateIf((data) => data.menuItems !== null)
  @IsArray()
  @ArrayUnique()
  @IsIn(STAFF_MENU_KEYS, { each: true })
  menuItems!: string[] | null;
}

class WorkspaceShortcutDto {
  @IsIn([...STAFF_MENU_KEYS, ...Object.keys(WORKSPACE_DESTINATIONS)])
  target!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  label!: string;
}

export class WorkspaceAccessDto extends EmployeeMenuDto {
  @ValidateIf((data) => data.labels !== undefined) @IsObject() labels?: Record<
    string,
    string
  >;
  @ValidateIf((data) => data.shortcuts !== undefined)
  @IsArray()
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => WorkspaceShortcutDto)
  shortcuts?: WorkspaceShortcutDto[];
}

export class StaffDto extends EmployeeProfileFields {
  @IsOptional() @IsBoolean() assisted?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(STAFF_MENU_KEYS, { each: true })
  menuItems?: string[] | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(STAFF_ROLES, { each: true })
  additionalRoles?: string[];
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional()
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password?: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName!: string;
  @ValidateIf((o) => o.role === 'PATIENT' || o.patientId !== undefined)
  @IsUUID()
  patientId?: string;
  @IsIn([
    'PATIENT',
    'CLINIC_ADMIN',
    'RECEPTIONIST',
    'CASHIER',
    'ATTENDANT',
    'PHARMACIST',
    'LAB_TECHNICIAN',
    'CLINICIAN_1',
    'CLINICIAN_2',
    'CLINICIAN_3',
    'RECOVERY_NURSE',
    'CATERING_STAFF',
    'ACCOUNTANT',
    'PROCUREMENT_OFFICER',
  ])
  role!: string;
}

export class StaffRoleDto {
  @ValidateIf((data) => data.roles === undefined || data.role !== undefined)
  @IsIn(STAFF_ROLES)
  role?: string;

  @ValidateIf((data) => data.role === undefined || data.roles !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(STAFF_ROLES, { each: true })
  roles?: string[];
}

export class UpdateEmployeeDto extends EmployeeProfileFields {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName!: string;
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetEmployeePasswordDto {
  @IsOptional() @IsBoolean() assisted?: boolean;
  @IsOptional()
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password?: string;
}
