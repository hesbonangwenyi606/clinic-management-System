'use client';

import { FormEvent, useState } from 'react';
import { api } from '../../lib/api';

export type Evidence = {
  id: string;
  kind: string;
  source: string | null;
  sourceReference: string | null;
  reason: string;
  actorId: string;
  createdAt: string;
  receipt: string | null;
  receivedCents: number | null;
};

export type Detail = {
  id: string;
  status: string;
  message: string | null;
  reconciliationIssue: string | null;
  checkoutId: string | null;
  callbackReceipt: string | null;
  providerVerifiedAt: string | null;
  exceptionReceivedCents: number | null;
  exceptionReceipt: string | null;
  amount: number;
  registration: {
    firstName: string;
    lastName: string;
    dateOfBirth?: string;
    idNumber?: string;
  } | null;
  invoice: { id: string; visit: { id: string; patientId: string } } | null;
  reviews: Evidence[];
};

type Patient = {
  id: string;
  patientNumber: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
};

const kes = (cents: number) =>
  (cents / 100).toLocaleString('en-KE', { style: 'currency', currency: 'KES' });

export function EvidenceForm({
  attemptId,
  onSaved,
}: {
  attemptId?: string;
  onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const amount = String(fields.get('receivedAmount') ?? '');
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(amount)) {
      setError('Enter a KES amount with up to two decimal places.');
      return;
    }
    const [whole, fraction = ''] = amount.split('.');
    const occurredAt = new Date(String(fields.get('occurredAt')) + ':00+03:00');
    if (!Number.isFinite(occurredAt.getTime())) {
      setError('Enter the transaction date and time.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/mpesa/reconciliation/evidence', {
        method: 'POST',
        body: JSON.stringify({
          attemptId,
          source: fields.get('source'),
          sourceReference: fields.get('sourceReference'),
          receipt: fields.get('receipt'),
          checkoutId: fields.get('checkoutId') || undefined,
          merchantId: fields.get('merchantId') || undefined,
          receivedCents: Number(whole) * 100 + Number(fraction.padEnd(2, '0')),
          occurredAt: occurredAt.toISOString(),
          reason: fields.get('reason'),
        }),
      });
      form.reset();
      await onSaved();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to record provider evidence.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>
        {attemptId
          ? 'Record reviewed provider evidence'
          : 'Record unmatched provider evidence'}
      </summary>
      <form onSubmit={submit} className="form-grid">
        <label>
          Official evidence source{' '}
          <select name="source">
            <option value="PROVIDER_STATEMENT">Provider statement</option>
            <option value="MERCHANT_PORTAL">Merchant portal</option>
          </select>
        </label>
        <label>
          Statement or portal reference{' '}
          <input
            name="sourceReference"
            required
            minLength={4}
            maxLength={160}
          />
        </label>
        <label>
          Provider receipt{' '}
          <input name="receipt" required minLength={5} maxLength={30} />
        </label>
        <label>
          Checkout identifier <input name="checkoutId" maxLength={128} />
        </label>
        <label>
          Merchant request identifier{' '}
          <input name="merchantId" maxLength={128} />
        </label>
        <label>
          Received amount (KES){' '}
          <input name="receivedAmount" inputMode="decimal" required />
        </label>
        <label>
          Transaction time (Nairobi){' '}
          <input name="occurredAt" type="datetime-local" required />
        </label>
        <label>
          Evidence review reason{' '}
          <textarea name="reason" required minLength={12} maxLength={500} />
        </label>
        <label>
          <input type="checkbox" required /> I reviewed this transaction against
          the official source above.
        </label>
        <button disabled={busy}>Save reviewed evidence</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

export function ReconciliationDetail({
  selected,
  unmatched,
  onChanged,
}: {
  selected: Detail;
  unmatched: Evidence[];
  onChanged: () => Promise<void>;
}) {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientId, setPatientId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const target = patients.find((patient) => patient.id === patientId);
  const evidence = [
    ...selected.reviews.filter((entry) => entry.kind === 'PROVIDER_EVIDENCE'),
    ...unmatched,
  ];

  async function act(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    try {
      await api(`/mpesa/reconciliation/${selected.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      form.reset();
      await onChanged();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to complete reconciliation.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(
      new FormData(event.currentTarget).get('search') ?? '',
    ).trim();
    setError('');
    try {
      const { items } = await api<{ items: Patient[] }>(
        `/patients/reconciliation-directory?search=${encodeURIComponent(query)}`,
      );
      setPatients(items);
      setPatientId('');
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Unable to search patients.',
      );
    }
  }

  return (
    <section aria-label="Selected payment reconciliation">
      <h3>Payment review</h3>
      <p>
        {selected.id} · {selected.status.replaceAll('_', ' ')}
      </p>
      <p>
        Expected {kes(selected.amount * 100)}
        {selected.exceptionReceivedCents !== null &&
          ` · Callback reported ${kes(selected.exceptionReceivedCents)}`}
      </p>
      {selected.providerVerifiedAt && (
        <p>
          Checkout last verified{' '}
          {new Date(selected.providerVerifiedAt).toLocaleString('en-KE', {
            timeZone: 'Africa/Nairobi',
          })}
        </p>
      )}
      {selected.reconciliationIssue && <p>{selected.reconciliationIssue}</p>}
      {selected.message && <p>{selected.message}</p>}
      {selected.invoice && (
        <p>
          Posted to visit {selected.invoice.visit.id} · Patient{' '}
          {selected.invoice.visit.patientId}
        </p>
      )}
      {selected.registration && (
        <p>
          Original registration {selected.registration.firstName}{' '}
          {selected.registration.lastName}
          {selected.registration.dateOfBirth &&
            ` · Born ${selected.registration.dateOfBirth.slice(0, 10)}`}
          {selected.registration.idNumber &&
            ` · ID ${selected.registration.idNumber}`}
        </p>
      )}
      <EvidenceForm attemptId={selected.id} onSaved={onChanged} />
      {!selected.invoice && evidence.length > 0 && (
        <form onSubmit={(event) => void act(event, 'apply-evidence')}>
          <label>
            Reviewed evidence to associate{' '}
            <select name="evidenceId" required defaultValue="">
              <option value="" disabled>
                Choose evidence
              </option>
              {evidence.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.receipt} ·{' '}
                  {entry.receivedCents && kes(entry.receivedCents)} ·{' '}
                  {entry.sourceReference}
                </option>
              ))}
            </select>
          </label>
          <label>
            Evidence association reason{' '}
            <textarea name="reason" required minLength={12} maxLength={500} />
          </label>
          <label>
            <input type="checkbox" required /> I confirmed this evidence belongs
            to the selected attempt.
          </label>
          <button disabled={busy}>Associate and verify evidence</button>
        </form>
      )}
      {!selected.invoice &&
        selected.status === 'VERIFIED_PENDING_POSTING' &&
        !selected.reconciliationIssue && (
          <div>
            <h4>Associate an existing patient</h4>
            <form onSubmit={(event) => void search(event)}>
              <label>
                Patient number or name <input name="search" required />
              </label>
              <button>Search patient directory</button>
            </form>
            {patients.length > 0 && (
              <form onSubmit={(event) => void act(event, 'associate-patient')}>
                <label>
                  Patient for this consultation{' '}
                  <select
                    name="patientId"
                    value={patientId}
                    onChange={(event) => setPatientId(event.target.value)}
                    required
                  >
                    <option value="">Select a patient</option>
                    {patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>
                        {patient.patientNumber} · {patient.firstName}{' '}
                        {patient.lastName}
                        {patient.dateOfBirth
                          ? ` · ${patient.dateOfBirth.slice(0, 10)}`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Patient association reason{' '}
                  <textarea
                    name="reason"
                    required
                    minLength={12}
                    maxLength={500}
                  />
                </label>
                {target && (
                  <label>
                    <input type="checkbox" required /> Open a consultation for{' '}
                    {target.firstName} {target.lastName} ({target.patientNumber}
                    ) and post {kes(selected.amount * 100)}.
                  </label>
                )}
                <button disabled={busy || !target}>
                  Confirm patient and post payment
                </button>
              </form>
            )}
          </div>
        )}
      <form onSubmit={(event) => void act(event, 'findings')}>
        <label>
          Review finding{' '}
          <textarea name="reason" required minLength={12} maxLength={500} />
        </label>
        <button disabled={busy}>Record review finding</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {selected.reviews.length > 0 && (
        <ul aria-label="Review history">
          {selected.reviews.map((entry) => (
            <li key={entry.id}>
              {entry.kind.replaceAll('_', ' ')} · {entry.source} ·{' '}
              {entry.receipt}{' '}
              {entry.receivedCents !== null
                ? `· ${kes(entry.receivedCents)} · Difference ${kes(entry.receivedCents - selected.amount * 100)}`
                : ''}{' '}
              · {entry.reason} · {entry.actorId} ·{' '}
              {new Date(entry.createdAt).toLocaleString('en-KE')}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
