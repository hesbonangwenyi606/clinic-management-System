'use client';

import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useStaff } from '../workspace/staff-shell';
import PrivacyPanel from '../privacy/privacy-panel';

type AuditEvent = {
  id: string;
  action: string;
  createdAt: string;
  userId: string | null;
  user: { firstName: string; lastName: string } | null;
  actorType: string | null;
  entityId: string;
  entityType: string;
  outcome: string | null;
  correlationId: string | null;
  patientId: string | null;
  changedFields: string[];
  previousRoles: string[];
  resultingRoles: string[];
};

type AuditPage = { items: AuditEvent[]; nextCursor: string | null };

export default function AuditAdministration() {
  const { user } = useStaff();
  const [filters, setFilters] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const events = useQuery({
    queryKey: ['audit', user.id, filters, cursor],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams(filters);
      if (cursor) query.set('cursor', cursor);
      return api<AuditPage>(`/operations/audit-events?${query}`, { signal });
    },
  });
  const detail = useQuery({
    queryKey: ['audit-detail', user.id, selected],
    queryFn: ({ signal }) =>
      api<AuditEvent>(`/operations/audit-events/${selected}`, { signal }),
    enabled: !!selected,
  });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim())
        query.set(key, value.trim());
    }
    setSelected(null);
    setCursor(null);
    setFilters(query.toString());
  }

  return (
    <>
      <section aria-label="Audit events" className="reports-view">
        <h2>Audit events</h2>
        <form className="filter-grid" onSubmit={search}>
          <label>
            Action <input name="action" maxLength={80} />
          </label>
          <label>
            Actor ID <input name="actorId" maxLength={36} />
          </label>
          <label>
            Resource type <input name="entityType" maxLength={80} />
          </label>
          <label>
            Resource ID <input name="resourceId" maxLength={80} />
          </label>
          <label>
            From (UTC) <input name="from" type="date" />
          </label>
          <label>
            Through (UTC) <input name="to" type="date" />
          </label>
          <label>
            Outcome{' '}
            <select name="outcome">
              <option value="">All</option>
              <option>SUCCESS</option>
              <option>FAILURE</option>
              <option>DENIED</option>
            </select>
          </label>
          <button className="wide-button">Search audit events</button>
        </form>
        {events.isPending && <p role="status">Loading audit events…</p>}
        {events.error && <p role="alert">{events.error.message}</p>}
        {events.data?.items.length === 0 && (
          <p>No audit events match the filters.</p>
        )}
        <ul>
          {events.data?.items.map((row) => (
            <li key={row.id}>
              <button
                className="quiet-button"
                onClick={() => setSelected(row.id)}
              >
                {row.action} · {row.entityType} ·{' '}
                {new Date(row.createdAt).toLocaleString('en-KE', {
                  timeZone: 'Africa/Nairobi',
                })}
              </button>
            </li>
          ))}
        </ul>
        {cursor && (
          <button
            className="quiet-button"
            onClick={() => {
              setCursor(null);
              setSelected(null);
            }}
          >
            First page
          </button>
        )}
        <button
          className="quiet-button"
          disabled={!events.data?.nextCursor}
          onClick={() => {
            setSelected(null);
            setCursor(events.data?.nextCursor ?? null);
          }}
        >
          Next page
        </button>
        {selected && detail.isPending && <p role="status">Loading event…</p>}
        {detail.error && <p role="alert">{detail.error.message}</p>}
        {detail.data && (
          <section aria-label="Audit event detail">
            <h3>{detail.data.action}</h3>
            <dl>
              <dt>Actor</dt>
              <dd>
                {detail.data.user
                  ? `${detail.data.user.firstName} ${detail.data.user.lastName} · ${detail.data.userId}`
                  : (detail.data.actorType ?? 'Historical event')}
              </dd>
              <dt>Actor type</dt>
              <dd>{detail.data.actorType ?? 'Historical attribution'}</dd>
              <dt>Recorded at</dt>
              <dd>{new Date(detail.data.createdAt).toISOString()}</dd>
              <dt>Resource</dt>
              <dd>
                {detail.data.entityType} · {detail.data.entityId}
              </dd>
              <dt>Outcome</dt>
              <dd>{detail.data.outcome ?? 'Unspecified'}</dd>
              {detail.data.patientId && (
                <>
                  <dt>Patient ID</dt>
                  <dd>{detail.data.patientId}</dd>
                </>
              )}
              {detail.data.correlationId && (
                <>
                  <dt>Request ID</dt>
                  <dd>{detail.data.correlationId}</dd>
                </>
              )}
              {!!detail.data.changedFields.length && (
                <>
                  <dt>Changed fields</dt>
                  <dd>{detail.data.changedFields.join(', ')}</dd>
                </>
              )}
              {!!detail.data.previousRoles.length && (
                <>
                  <dt>Previous roles</dt>
                  <dd>{detail.data.previousRoles.join(', ')}</dd>
                </>
              )}
              {!!detail.data.resultingRoles.length && (
                <>
                  <dt>Resulting roles</dt>
                  <dd>{detail.data.resultingRoles.join(', ')}</dd>
                </>
              )}
            </dl>
          </section>
        )}
      </section>
      <PrivacyPanel />
    </>
  );
}
