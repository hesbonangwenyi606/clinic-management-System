import type { Metadata } from 'next';
import './globals.css';
import './design.css';
import './employees.css';
import './staff-activity.css';
import './password-setup.css';
import QueryProvider from '../components/query-provider';
import SessionProvider from '../features/auth/session-provider';
import ThemeToggle from '../components/theme-toggle';

export const metadata: Metadata = {
  title: 'Clinic Management System',
  description: 'Clinic patient and visit management',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <QueryProvider>
          <SessionProvider>{children}</SessionProvider>
        </QueryProvider>
        <ThemeToggle />
      </body>
    </html>
  );
}
