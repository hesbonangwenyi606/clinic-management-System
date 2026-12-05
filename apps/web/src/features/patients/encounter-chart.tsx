'use client';
import { formatTriageVital } from '../../app/triage-vitals';
import { useState } from 'react';
import { api } from '../../lib/api';
import { AnimatedDialog, LoadingState } from '../../components/motion';

type Amendment = {
  id: string;
  text: string;
  reason: string;
  createdAt: string;
};
type Chart = {
  visitNumber: string;
  reason: string;
  status: string;
  patient: {
    firstName: string;
    lastName: string;
    allergies?: string;
    medicalAlerts?: string;
  };
  careEntries: {
    id: string;
    department: string;
    summary: string;
    details: Record<string, string | number>;
    createdAt: string;
    amendments: Amendment[];
  }[];
  labOrders?: {
    id: string;
    testName: string;
    status: string;
    result?: string;
    resultedAt?: string | null;
    amendments: Amendment[];
  }[];
  prescriptions?: {
    id: string;
    instructions: string;
    quantity: number;
    stockItem: { name: string };
    dispensedAt?: string;
    createdAt: string;
  }[];
  admission?: {
    bed: { ward: string; name: string };
    dischargeSummary?: string;
  } | null;
};
export default function EncounterChart({ id }: { id: string }) {
  const [open, setOpen] = useState(false),
    [data, setData] = useState<Chart | null>(null),
    [error, setError] = useState('');
  async function load() {
    setOpen(true);
    setData(null);
    setError('');
    try {
      setData(await api<Chart>('/workflows/chart/' + id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load chart.');
    }
  }
  const amendments = (rows: Amendment[]) =>
    rows.map((a) => (
      <p key={a.id}>
        <b>Amendment · {new Date(a.createdAt).toLocaleString('en-KE')}</b>
        <br />
        {a.text}
        <br />
        <small>Reason: {a.reason}</small>
      </p>
    ));
  return (
    <>
      <button
        type="button"
        className="quiet-button"
        onClick={() => void load()}
      >
        Encounter chart
      </button>
      {open && (
        <AnimatedDialog title="Encounter chart" onClose={() => setOpen(false)}>
          {error && (
            <p className="alert error" role="alert">
              {error}
            </p>
          )}
          {!data ? (
            !error && <LoadingState label="Loading encounter…" />
          ) : (
            <>
              <h2>
                {data.patient.firstName} {data.patient.lastName}
              </h2>
              <p>
                {data.visitNumber} · {data.status}
                <br />
                {data.reason}
              </p>
              <p className="alert">
                <b>Allergies:</b> {data.patient.allergies || 'Not recorded'}
                <br />
                <b>Medical alerts:</b>{' '}
                {data.patient.medicalAlerts || 'Not recorded'}
              </p>
              <h3>Care timeline</h3>
              {data.careEntries.map((c) => (
                <article key={c.id}>
                  <p>
                    <b>
                      {c.department} ·{' '}
                      {new Date(c.createdAt).toLocaleString('en-KE')}
                    </b>
                    <br />
                    {c.summary}
                  </p>
                  {Object.entries(c.details).map(([k, v]) => (
                    <p key={k}>
                      {c.department === 'TRIAGE'
                        ? formatTriageVital(k, v)
                        : `${k}: ${v}`}
                    </p>
                  ))}
                  {amendments(c.amendments)}
                </article>
              ))}
              {!data.careEntries.length && (
                <p>No care notes available for your role.</p>
              )}{' '}
              {!!data.labOrders?.length && (
                <>
                  <h3>Laboratory</h3>
                  {data.labOrders.map((l) => (
                    <article key={l.id}>
                      <p>
                        <b>{l.testName}</b> · {l.status}
                        <br />
                        {l.result ?? 'Awaiting final result'}
                        {l.resultedAt && (
                          <span>
                            {' '}
                            · Finalized{' '}
                            {new Date(l.resultedAt).toLocaleString('en-KE')}
                          </span>
                        )}
                      </p>
                      {amendments(l.amendments)}
                    </article>
                  ))}
                </>
              )}
              {!!data.prescriptions?.length && (
                <>
                  <h3>Medication orders</h3>
                  {data.prescriptions.map((r) => (
                    <p key={r.id}>
                      <b>{r.stockItem.name}</b> · Quantity to dispense:{' '}
                      {r.quantity} units
                      <br />
                      Instructions: {r.instructions}
                      <br />
                      Prescribed {new Date(r.createdAt).toLocaleString(
                        'en-KE',
                      )}{' '}
                      ·{' '}
                      {r.dispensedAt
                        ? `Dispensed ${new Date(r.dispensedAt).toLocaleString('en-KE')}`
                        : 'Awaiting dispensing'}
                    </p>
                  ))}
                </>
              )}
              {data.admission && (
                <>
                  <h3>Admission</h3>
                  <p>
                    {data.admission.bed.ward}/{data.admission.bed.name}
                    <br />
                    {data.admission.dischargeSummary}
                  </p>
                </>
              )}
            </>
          )}
        </AnimatedDialog>
      )}
    </>
  );
}
