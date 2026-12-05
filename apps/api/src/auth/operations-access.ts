import { ADMIN_ROLES, hasAnyRole, rolesFor } from '@cms/access';
import { ForbiddenException } from '@nestjs/common';
import { assignedRoles, AuthenticatedUser } from './auth.types';
export const ACCESS: Record<string, string[]> = Object.fromEntries(
  [
    'care',
    'labs',
    'stock',
    'movements',
    'prescriptions',
    'invoices',
    'appointments',
    'expenses',
    'staff',
    'reports',
    'audit',
  ].map((area) => [area, rolesFor(area + '.read')]),
);

export function allowOperation(
  user: AuthenticatedUser,
  area: string,
  roles = Object.hasOwn(ACCESS, area) ? ACCESS[area] : [],
) {
  if (
    !hasAnyRole(assignedRoles(user), ADMIN_ROLES) &&
    !hasAnyRole(assignedRoles(user), roles ?? [])
  )
    throw new ForbiddenException('Your role cannot perform this action.');
}
