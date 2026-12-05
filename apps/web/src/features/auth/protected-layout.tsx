'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LoadingState } from '../../components/motion';
import { useSession } from './session-provider';

export function useProtectedIdentity(audience: 'staff' | 'patient') {
  const { user, loading, returningToSignIn, error } = useSession();
  const pathname = usePathname();
  const router = useRouter();

  const destination =
    loading || returningToSignIn || error
      ? null
      : !user || user.mustChangePassword
        ? '/login?next=' + encodeURIComponent(pathname)
        : audience === 'staff' && user.role === 'PATIENT'
          ? '/portal'
          : audience === 'patient' && user.role !== 'PATIENT'
            ? '/dashboard'
            : null;

  useEffect(() => {
    if (destination) router.replace(destination);
  }, [destination, router]);

  return {
    user: loading || returningToSignIn || destination || error ? null : user,
    error,
  };
}

export function PendingAccess({ error }: { error: string }) {
  if (!error) return <LoadingState label="Checking your session…" />;
  return (
    <main className="clinic-workarea-error" role="alert">
      <p>{error}</p>
      <button onClick={() => window.location.reload()}>Retry</button>
    </main>
  );
}

export function PatientAccess({ children }: { children: ReactNode }) {
  const { user, error } = useProtectedIdentity('patient');
  if (!user) return <PendingAccess error={error} />;
  return <div key={user.id}>{children}</div>;
}
