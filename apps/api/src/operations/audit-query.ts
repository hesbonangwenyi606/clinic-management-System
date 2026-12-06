import { IsIn, IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';

export class AuditQuery {
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/)
  action?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/)
  entityType?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]{1,80}$/)
  resourceId?: string;

  @IsOptional()
  @IsIn(['SUCCESS', 'FAILURE', 'DENIED'])
  outcome?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsUUID()
  cursor?: string;
}
