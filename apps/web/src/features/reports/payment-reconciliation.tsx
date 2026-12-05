'use client';

import { useState } from 'react';
import {
  Detail,
  Evidence,
  EvidenceForm,
  ReconciliationDetail,
} from './reconciliation-detail';
import { api } from '../../lib/api';

type Attempt = {
  id: string;
  status: string;
  message: string | null;
  checkoutId: string | null;
  callbackReceipt: string | null;
  reconciliationIssue: string | null;
  amount: number;
  createdAt: string;
};

export default function PaymentReconciliation() {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [selected, setSelected] = useState<Detail>();
  const [unmatched, setUnmatched] = useState<Evidence[]>([]);
  const [before, setBefore] = useState('');
  const [pageCursor, setPageCursor] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadEvidence(after?: string) {
    const entries = await api<Evidence[]>(
      `/mpesa/reconciliation/evidence${after ? `?after=${encodeURIComponent(after)}` : ''}`,
    );
    setUnmatched((current) => (after ? [...current, ...entries] : entries));
  }

  async function open(id: string) {
    try {
      setError('');
      setSelected(await api<Detail>(`/mpesa/reconciliation/${id}`));
      await loadEvidence();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to open payment review.',
      );
    }
  }

  async function refresh(attemptId?: string, after?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (attemptId) {
        await api(`/mpesa/reconciliation/${attemptId}`, { method: 'POST' });
      }
      const filters = new URLSearchParams();
      if (before) filters.set('before', before + 'T00:00:00+03:00');
      const cursor = attemptId ? pageCursor : after;
      if (cursor) filters.set('after', cursor);
      setAttempts(await api<Attempt[]>(`/mpesa/reconciliation?${filters}`));
      setPageCursor(cursor);
      setLoaded(true);
      await loadEvidence();
      if (attemptId && selected?.id === attemptId) await open(attemptId);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to load payment attempts.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary>M-Pesa reconciliation</summary>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void refresh();
        }}
      >
        <label>
          Created before (Nairobi)
          <input
            type="date"
            value={before}
            onChange={(event) => setBefore(event.target.value)}
          />
        </label>
        <button disabled={busy}>
          {busy ? 'Checking…' : 'Load payment attempts'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loaded && !attempts.length && <p>No attempts matched.</p>}
      <EvidenceForm onSaved={() => refresh()} />
      {unmatched.length > 0 && (
        <section aria-label="Unmatched evidence">
          <h3>Unmatched provider evidence</h3>
          <ul>
            {unmatched.map((entry) => (
              <li key={entry.id}>
                {entry.receipt} · {entry.sourceReference} · KES{' '}
                {((entry.receivedCents ?? 0) / 100).toFixed(2)}
              </li>
            ))}
          </ul>
          {unmatched.length % 50 === 0 && (
            <button onClick={() => void loadEvidence(unmatched.at(-1)?.id)}>
              Older unmatched evidence
            </button>
          )}
        </section>
      )}
      {selected && (
        <ReconciliationDetail
          key={selected.id}
          selected={selected}
          unmatched={unmatched}
          onChanged={async () => {
            await refresh();
            await open(selected.id);
          }}
        />
      )}
      <ul>
        {attempts.map((attempt) => (
          <li key={attempt.id}>
            <strong>{attempt.status.replaceAll('_', ' ')}</strong>
            {' · '}
            {attempt.amount.toLocaleString('en-KE', {
              style: 'currency',
              currency: 'KES',
            })}
            {' · '}
            {new Date(attempt.createdAt).toLocaleString('en-KE', {
              timeZone: 'Africa/Nairobi',
            })}
            <p>Attempt {attempt.id}</p>
            <button type="button" onClick={() => void open(attempt.id)}>
              Review payment
            </button>
            {attempt.checkoutId && <p>Checkout {attempt.checkoutId}</p>}
            {attempt.callbackReceipt && (
              <p>Callback receipt {attempt.callbackReceipt}</p>
            )}
            {attempt.message && <p>{attempt.message}</p>}
            {attempt.reconciliationIssue && (
              <p>{attempt.reconciliationIssue}</p>
            )}
            {attempt.checkoutId &&
              [
                'PENDING',
                'AWAITING_RECEIPT',
                'UNKNOWN',
                'VERIFIED_PENDING_POSTING',
              ].includes(attempt.status) && (
                <button
                  disabled={busy}
                  onClick={() => void refresh(attempt.id)}
                >
                  Verify or complete posting
                </button>
              )}
          </li>
        ))}
      </ul>
      {attempts.length === 50 && (
        <button
          disabled={busy}
          onClick={() => void refresh(undefined, attempts.at(-1)?.id)}
        >
          Older payment attempts
        </button>
      )}
    </details>
  );
}
