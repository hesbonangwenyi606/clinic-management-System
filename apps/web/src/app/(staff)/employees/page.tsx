'use client';
import Employees from '../../../features/employees/employees';
import { useStaff } from '../../../features/workspace/staff-shell';
export default function EmployeePage() {
  const { role, user } = useStaff();
  return <Employees role={role} userId={user.id} showTitle={false} />;
}
