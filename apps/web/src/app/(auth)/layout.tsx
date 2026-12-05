import { Suspense, type ReactNode } from 'react';
import { LoadingState } from '../../components/motion';
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingState label="Checking your session…" />}>
      {children}
    </Suspense>
  );
}
