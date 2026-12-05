export const departmentPaths = {
  triage: '/triage',
  clinical: '/clinical',
  labs: '/laboratory',
  stock: '/pharmacy',
  movements: '/inventory',
  prescriptions: '/prescriptions',
  inpatient: '/admissions',
  recovery: '/recovery',
  catering: '/catering',
  appointments: '/appointments',
  invoices: '/billing',
  expenses: '/accounting',
  audit: '/audit',
} as const;

export const workspacePaths = {
  ...departmentPaths,
  dashboard: '/dashboard',
  desk: '/patients',
  employees: '/employees',
  reports: '/reports',
  portal: '/portal',
} as const;

export function departmentPath(key: string) {
  return Object.entries(departmentPaths).find(
    ([department]) => key === department,
  )?.[1];
}

export function workspaceRoute(pathname: string) {
  const department = Object.entries(departmentPaths).find(
    ([, path]) => path === pathname,
  )?.[0];
  if (department) return { tab: 'departments', department };
  if (pathname === '/patients' || pathname === '/visits')
    return { tab: 'desk' };
  if (pathname === '/employees') return { tab: 'employees' };
  if (pathname === '/reports') return { tab: 'reports' };
  if (pathname === '/portal') return { tab: 'portal' };
  if (pathname === '/' || pathname === '/dashboard')
    return { tab: 'dashboard' };
  return { tab: 'unknown' };
}
