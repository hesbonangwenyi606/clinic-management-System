import type { ReactNode } from 'react';
import { PatientAccess } from '../../features/auth/protected-layout';
export default function PatientLayout({ children }: { children: ReactNode }) {
  return <PatientAccess>{children}</PatientAccess>;
}
