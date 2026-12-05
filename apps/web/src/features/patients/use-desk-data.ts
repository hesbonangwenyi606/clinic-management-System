'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { canPerform } from '@cms/access';
import type { PatientAction } from '../../app/patient-inputs';
import { api } from '../../lib/api';
import type { Patient, Visit } from '../visits/visit-types';

type PatientPage = { items: Patient[]; total: number };
type PatientSummary = { total: number; actions: Record<PatientAction, number> };
type VisitSummary = { active: number; waiting: number };

export function useDeskData(
  account: string,
  role: string[],
  query: string,
  page: number,
  patientPage: number,
  loadDirectory = true,
) {
  const client = useQueryClient();
  const [search, setSearch] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), query ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [query]);

  const canReadPatients = canPerform(role, 'patients.read');
  const canReadVisits = canPerform(role, 'visits.read');
  const params = new URLSearchParams({ search, pageSize: '50' });
  const patients = useQuery({
    queryKey: ['account', account, 'desk', 'patients', search, patientPage],
    queryFn: ({ signal }) =>
      api<PatientPage>(`/patients?${params}&page=${patientPage}`, { signal }),
    enabled: loadDirectory && canReadPatients,
  });
  const visits = useQuery({
    queryKey: [
      'account',
      account,
      'desk',
      'visits',
      search,
      page,
      loadDirectory,
    ],
    queryFn: ({ signal }) =>
      api<Visit[]>(`/visits?${params}&page=${page}`, { signal }),
    enabled: canReadVisits,
  });
  const patientSummary = useQuery({
    queryKey: ['account', account, 'desk', 'patient-summary'],
    queryFn: ({ signal }) =>
      api<PatientSummary>('/patients/summary', { signal }),
    enabled: canReadPatients && !loadDirectory,
  });
  const summary = useQuery({
    queryKey: ['account', account, 'desk', 'visit-summary'],
    queryFn: ({ signal }) => api<VisitSummary>('/visits/summary', { signal }),
    enabled: canReadVisits,
  });

  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: ['account', account, 'desk'] }),
    [client, account],
  );

  return {
    patients: patients.data?.items ?? [],
    patientTotal: patients.data?.total ?? 0,
    patientSummary: patientSummary.data,
    visits: visits.data ?? [],
    summary: summary.data ?? { active: 0, waiting: 0 },
    error: (
      patients.error ??
      visits.error ??
      patientSummary.error ??
      summary.error
    )?.message,
    pending: patients.isFetching || visits.isFetching || search !== query,
    refresh,
  };
}
