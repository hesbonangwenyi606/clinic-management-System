'use client';

import { useEffect, useState } from 'react';
import WorkareaIcon from '../components/workarea-icon';
import { api } from '../lib/api';

type Activity = {
  generatedAt: string;
  metrics: { key: string; menu: string; value: number }[];
};

const metricLabels: Record<string, [label: string, icon: string]> = {
  visitsToday: ['Visits opened today', 'patient'],
  TRIAGE: ['Triage entries today', 'triage'],
  CLINICAL: ['Clinical entries today', 'clinical'],
  RECOVERY: ['Recovery entries today', 'inpatient'],
  CATERING: ['Catering entries today', 'catering'],
  pendingLabs: ['Lab tests awaiting results', 'labs'],
  pendingPrescriptions: ['Prescriptions awaiting dispensing', 'prescriptions'],
  stockAlerts: ['Low-stock or expiring batches', 'stock'],
  stockMovements: ['Stock movements today', 'movements'],
  currentAdmissions: ['Current admissions', 'inpatient'],
  appointmentsToday: ['Appointments today', 'appointments'],
  collectionsToday: ['Payments collected today', 'wallet'],
  expensesToday: ['Expenses incurred today', 'invoices'],
  activeStaff: ['Active staff accounts', 'team'],
};
const currency = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' });
const number = new Intl.NumberFormat('en-KE');
const time = new Intl.DateTimeFormat('en-KE', { timeStyle: 'short', timeZone: 'Africa/Nairobi' });

export default function StaffActivity({visibleMenus, onOpen}: {
  visibleMenus: string[]; onOpen: (menu: string) => void;
}) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;

    async function load() {
      setLoading(true);
      try {
        const result = await api<Activity>('/operations/dashboard', {signal: controller.signal});
        if (controller.signal.aborted) return;
        setActivity(result);
        setError('');
      } catch {
        if (!controller.signal.aborted) setError('Activity could not be refreshed.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(load, 60_000);
        }
      }
    }

    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const metrics = activity?.metrics.filter(({key, menu}) => visibleMenus.includes(menu) && metricLabels[key]);

  return <section className="reference-card staff-activity" aria-labelledby="staff-activity-title">
    <div className="reference-card-heading">
      <div>
        <h2 id="staff-activity-title">Work activity</h2>
        {activity && <small>Updated {time.format(new Date(activity.generatedAt))} EAT</small>}
      </div>
      <button type="button" onClick={() => setRefresh(value => value + 1)} disabled={loading}>
        <WorkareaIcon area="refresh" />{loading ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
    {error && <p className="alert error" role="status">{error}</p>}
    {loading && !activity && !error && <p role="status">Loading work activity…</p>}
    {metrics?.length === 0 && <p>No activity counters are available for your current workspace access.</p>}
    {!!metrics?.length && <div className="staff-activity-grid">
      {metrics.map(({key, menu, value}) => {
        const [label, icon] = metricLabels[key];
        const amount = key === 'collectionsToday' || key === 'expensesToday';
        return <button type="button" key={key} onClick={() => onOpen(menu)}>
          <WorkareaIcon area={icon} />
          <span><b>{label}</b><strong>{amount ? currency.format(value / 100) : number.format(value)}</strong></span>
          <WorkareaIcon area="next" />
        </button>;
      })}
    </div>}
  </section>;
}
