import { UserRole } from '@prisma/client';
import { Request } from 'express';

export interface AuthenticatedUser {
  sub: string;
  sessionVersion?: number;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  additionalRoles?: UserRole[];
}

export function assignedRoles(user: Pick<AuthenticatedUser, 'role' | 'additionalRoles'>): UserRole[] {
  return [user.role, ...(user.additionalRoles ?? [])];
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
