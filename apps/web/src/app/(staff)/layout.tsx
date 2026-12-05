'use client';
import type { ReactNode } from 'react';
import { canPerform } from '@cms/access';
import { ConsultationRegion } from '../../features/consultation/registration-region';
import { accessRoles } from '../../features/auth/session-provider';
import {
  PendingAccess,
  useProtectedIdentity,
} from '../../features/auth/protected-layout';
import StaffShell from '../../features/workspace/staff-shell';
export default function StaffLayout({ children }: { children: ReactNode }) {
  const { user, error } = useProtectedIdentity('staff');
  if (!user) return <PendingAccess error={error} />;
  return (
    <StaffShell key={user.id} user={user}>
      {canPerform(accessRoles(user), 'patients.create') ? (
        <ConsultationRegion key={user.id} account={user.id}>
          {children}
        </ConsultationRegion>
      ) : (
        children
      )}
    </StaffShell>
  );
}
