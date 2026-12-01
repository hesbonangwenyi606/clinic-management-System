import { WORKSPACE_DESTINATIONS } from '@cms/access';

export const departmentLabels: Record<string,string> = { inpatient:'Inpatient care', triage:'Triage', clinical:'Plan Of action', labs:'Laboratory', stock:'Pharmacy stock', movements:'Stock usage history', prescriptions:'Prescriptions', invoices:'Billing & payments', recovery:'Nursing Kardex', catering:'Catering', appointments:'Appointments', expenses:'Expenses', staff:'Employees & accounts', reports:'Reports', audit:'Audit log' };

export const staffMenuLabels: Record<string,string> = {
  ...departmentLabels,
  desk: 'Patient Desk',
  inpatient: 'Inpatient Care',
  stock: 'Pharmacy / Stock Inventory',
  movements: 'Stock Usage History',
  invoices: 'Billing & Payments',
  staff: 'Employees',
  audit: 'Audit Log',
};

export const sidebarGroups = [
  {title: 'Patient Care', items: [['desk', 'Patient Desk', 'patient'], ['triage', 'Triage', 'triage'], ['appointments', 'Appointments', 'appointments'], ['clinical', departmentLabels.clinical, 'clinical'], ['inpatient', 'Inpatient Care', 'inpatient'], ['recovery', departmentLabels.recovery, 'clinical']]},
  {title: 'Clinical Services', items: [['labs', 'Laboratory', 'labs'], ['stock', 'Pharmacy', 'medicine'], ['prescriptions', 'Prescriptions', 'prescriptions']]},
  {title: 'Finance & Inventory', items: [['invoices', 'Billing & Payments', 'card'], ['inventory', 'Stock Management', 'stock']]},
  {title: 'Administration', items: [['staff', 'Employees', 'patient'], ['catering', 'Catering', 'catering'], ['expenses', 'Expenses', 'wallet'], ['reports', 'Reports', 'reports'], ['audit', 'Audit Log', 'audit']]},
] as const;

export const menuDestinations = Object.keys(WORKSPACE_DESTINATIONS);

export function menuDestination(key: string) {
  return menuDestinations.includes(key) ? key : menuDestinations.find(title => WORKSPACE_DESTINATIONS[title].includes(key));
}
