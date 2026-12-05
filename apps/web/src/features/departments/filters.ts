const statuses = {
  labs: ['REQUESTED', 'RESULTED'],
  prescriptions: ['PENDING', 'DISPENSED'],
  appointments: ['BOOKED', 'ATTENDED', 'CANCELLED'],
} as const;

export function allowedStatuses(area: string): readonly string[] {
  return Object.hasOwn(statuses, area)
    ? statuses[area as keyof typeof statuses]
    : [];
}

export function departmentStatus(area: string, status: string | null) {
  return status && allowedStatuses(area).includes(status) ? status : '';
}

export function departmentQuery(
  area: string,
  filter: {
    page: number;
    search: string;
    status: string;
    department: string;
  },
) {
  const query = new URLSearchParams({
    page: String(filter.page),
    pageSize: '50',
  });
  if (filter.search.trim()) query.set('search', filter.search);
  const status = departmentStatus(area, filter.status);
  if (status) query.set('status', status);
  if (area === 'care') query.set('department', filter.department.toUpperCase());
  return query.toString();
}
