'use client';
import { useRef, useState } from 'react';
import { visitTransitionsFor } from '@cms/access';
import { api } from '../../lib/api';
import type { Visit } from './visit-types';
export function VisitEdit({
  visit,
  onSaved,
  role,
}: {
  visit: Visit;
  onSaved: () => Promise<void>;
  role: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="quiet-button"
        onClick={() => setOpen(true)}
      >
        Update
      </button>
      {open && (
        <div className="consultation-overlay">
          <div
            className="consultation-payment"
            role="dialog"
            aria-modal="true"
            aria-label={`Update visit ${visit.visitNumber}`}
          >
            <button
              type="button"
              className="consultation-close"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
            <h3>Update visit</h3>
            <p>
              {visit.patient.firstName} {visit.patient.lastName} ·{' '}
              {visit.visitNumber}
            </p>
            <form
              className="visit-edit-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                setBusy(true);
                setError('');
                try {
                  await api(`/visits/${visit.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({
                      type: data.get('type'),
                      reason: data.get('reason'),
                    }),
                  });
                  await onSaved();
                  setOpen(false);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : 'Unable to update visit.',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Visit type
                <select name="type" defaultValue={visit.type}>
                  <option value="OUTPATIENT">Outpatient</option>
                  <option value="INPATIENT">Inpatient</option>
                </select>
              </label>
              <label>
                Reason
                <input
                  name="reason"
                  defaultValue={visit.reason}
                  minLength={2}
                  maxLength={1000}
                  required
                />
              </label>
              <button className="quiet-button" disabled={busy}>
                Save changes
              </button>
            </form>
            <VisitWorkflow visit={visit} role={role} onSaved={onSaved} />
            {error && (
              <p className="alert error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function VisitWorkflow({
  visit,
  onSaved,
  role,
}: {
  visit: Visit;
  onSaved: () => Promise<void>;
  role: readonly string[];
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  type VisitHistoryEntry = {
    id: string;
    toStatus: string;
    note?: string | null;
    changedAt: string;
    changedBy: { firstName: string; lastName: string };
  };
  const [history, setHistory] = useState<VisitHistoryEntry[] | null>(null);
  const allowedTransitions = visitTransitionsFor(role, visit.status);
  const transitions = allowedTransitions.filter(
    (status) => status !== 'ADMITTED',
  );
  const saving = useRef(false);
  return (
    <>
      {transitions.length > 0 && (
        <form
          className="workflow-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving.current) return;
            saving.current = true;
            const form = e.currentTarget;
            const data = new FormData(form);
            setBusy(true);
            setError('');
            try {
              await api(`/visits/${visit.id}/status`, {
                method: 'POST',
                body: JSON.stringify({
                  status: data.get('status'),
                  note: data.get('note') || undefined,
                }),
              });
              await onSaved();
              form.reset();
            } catch (err) {
              setError(
                err instanceof Error ? err.message : 'Unable to update visit.',
              );
            } finally {
              saving.current = false;
              setBusy(false);
            }
          }}
        >
          <select
            name="status"
            required
            defaultValue=""
            aria-label="Next visit status"
          >
            <option value="" disabled>
              Move visit to…
            </option>
            {transitions.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input
            name="note"
            placeholder="Workflow note"
            aria-label="Workflow note"
            maxLength={500}
          />
          <button className="quiet-button" disabled={busy}>
            Update
          </button>
        </form>
      )}
      {allowedTransitions.includes('ADMITTED') && (
        <span className="subtle">
          Assign a bed in Inpatient Care to admit this visit.
        </span>
      )}
      <button
        type="button"
        className="quiet-button"
        onClick={async () => {
          try {
            setHistory(
              await api<VisitHistoryEntry[]>(
                '/visits/' + visit.id + '/history',
              ),
            );
          } catch (e) {
            setError(
              e instanceof Error ? e.message : 'Unable to load history.',
            );
          }
        }}
      >
        Workflow history
      </button>
      {history && (
        <div className="workflow-history">
          <div className="workflow-history-heading">
            <strong>Workflow history</strong>
            <button
              type="button"
              className="workflow-history-close"
              aria-label="Close workflow history"
              onClick={() => setHistory(null)}
            >
              &#215;
            </button>
          </div>
          {history.map((h) => (
            <p key={h.id}>
              {h.toStatus.replaceAll('_', ' ')} ·{' '}
              {new Date(h.changedAt).toLocaleString('en-KE')}
              <br />
              {h.changedBy.firstName} {h.changedBy.lastName}
              {h.note && (
                <>
                  <br />
                  {h.note}
                </>
              )}
            </p>
          ))}
        </div>
      )}
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
