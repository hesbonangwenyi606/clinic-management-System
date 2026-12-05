'use client';

import { usePathname } from 'next/navigation';
import Operations from '../departments/operations';
import { useStaff } from '../workspace/staff-shell';
import { workspaceRoute } from '../workspace/routes';

export default function DepartmentPage() {
  const { role, user } = useStaff();
  const { department } = workspaceRoute(usePathname());
  return (
    <Operations
      key={department}
      role={role}
      userId={user.id}
      initialModule={department}
      externalMenu
    />
  );
}
