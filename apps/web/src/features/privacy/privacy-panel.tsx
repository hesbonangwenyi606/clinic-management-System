'use client';

import { FormEvent, useState } from 'react';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';

type Patient = {
  id: string;
  firstName: string;
  lastName: string;
  patientNumber: string;
  archivedAt?: string | null;
};

type PrivacyRequest = {
  id: string;
  category: string;
  status: string;
  receivedAt: string;
  identityVerifiedAt: string | null;
  resolutionSummary: string | null;
};

type RequestPage = {
  patient: Patient;
  items: PrivacyRequest[];
  next: string | null;
};

const categories = ['Access', 'Copy', 'Correction', 'Restriction', 'Erasure'];
const field =
  'min-h-10 rounded-md border border-clinic-border bg-clinic-surface px-2';

export default function PrivacyPanel() {
  const [matches, setMatches] = useState<Patient[]>();
  const [page, setPage] = useState<RequestPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to complete privacy action.',
      );
    } finally {
      setBusy(false);
    }
  }

  function formValues(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return new FormData(event.currentTarget);
  }

  async function load(patientId: string, after?: string) {
    const nextPage = await api<RequestPage>(
      `/privacy/patients/${patientId}/requests${after ? `?after=${after}` : ''}`,
    );
    setPage(nextPage);
  }

  return (
    <section
      className="space-y-4 rounded-xl border border-clinic-border p-4"
      aria-labelledby="privacy-heading"
    >
      <h2 id="privacy-heading" className="text-lg font-semibold">
        Patient data requests
      </h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          const values = formValues(event);
          const search = String(values.get('search')).trim();
          void perform(async () => {
            setPage(undefined);
            setMatches(undefined);
            const result = await api<{ items: Patient[] }>(
              `/patients?search=${encodeURIComponent(search)}&pageSize=20`,
            );
            setMatches(result.items);
          });
        }}
      >
        <label className="grid gap-1">
          Patient number or name
          <input
            className={field}
            name="search"
            required
            minLength={2}
            maxLength={100}
          />
        </label>
        <Button type="submit" disabled={busy}>
          Search patients
        </Button>
      </form>
      {matches?.length === 0 && <p>No matching active patients.</p>}
      {!!matches?.length && (
        <ul
          className="flex flex-wrap gap-2"
          aria-label="Patient search results"
        >
          {matches.map((patient) => (
            <li key={patient.id}>
              <Button
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    setPage(undefined);
                    await load(patient.id);
                  })
                }
              >
                {patient.patientNumber} {patient.firstName} {patient.lastName}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <details className="space-y-2">
        <summary className="cursor-pointer">Open by record identifier</summary>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            const id = String(formValues(event).get('id')).trim();
            if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
              setError('Enter a valid patient record identifier.');
              return;
            }
            void perform(async () => {
              setMatches(undefined);
              setPage(undefined);
              await load(id);
            });
          }}
        >
          <label className="grid gap-1">
            Patient record identifier
            <input className={field} name="id" required maxLength={36} />
          </label>
          <Button type="submit" disabled={busy}>
            Open patient
          </Button>
        </form>
      </details>

      {page && (
        <div className="space-y-4" key={page.patient.id}>
          <h3 className="font-semibold">
            {page.patient.patientNumber} {page.patient.firstName}{' '}
            {page.patient.lastName}
            {page.patient.archivedAt && ' (Archived)'}
          </h3>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              const values = formValues(event);
              void perform(async () => {
                await api(`/privacy/patients/${page.patient.id}/requests`, {
                  method: 'POST',
                  body: JSON.stringify({ category: values.get('category') }),
                });
                await load(page.patient.id);
                setNotice('Privacy request registered.');
              });
            }}
          >
            <label className="grid gap-1">
              Request category
              <select className={field} name="category">
                {categories.map((category) => (
                  <option key={category} value={category.toUpperCase()}>
                    {category}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={busy}>
              Register request
            </Button>
          </form>
          <details className="space-y-2">
            <summary className="cursor-pointer">
              Prepare patient data copy
            </summary>
            <p>
              Review this copy and confirm the recipient’s identity before
              releasing it through the clinic’s approved channel.
            </p>
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                const values = formValues(event);
                const range = new URLSearchParams();
                for (const key of ['from', 'before']) {
                  const value = values.get(key);
                  if (value) range.set(key, `${value}T00:00:00+03:00`);
                }
                void perform(async () => {
                  const copy = await api<unknown>(
                    `/privacy/patients/${page.patient.id}/export?${range}`,
                  );
                  const url = URL.createObjectURL(
                    new Blob([JSON.stringify(copy, null, 2)], {
                      type: 'application/json',
                    }),
                  );
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'patient-record.json';
                  link.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  setNotice('Patient data copy generated.');
                });
              }}
            >
              <label className="grid gap-1">
                From date (Nairobi)
                <input className={field} name="from" type="date" />
              </label>
              <label className="grid gap-1">
                Before date (Nairobi)
                <input className={field} name="before" type="date" />
              </label>
              <Button type="submit" disabled={busy}>
                Download review copy
              </Button>
            </form>
          </details>
          {page.items.length === 0 && <p>No privacy requests on this page.</p>}
          <ul className="grid gap-2">
            {page.items.map((item) => (
              <li
                key={item.id}
                className="rounded-md border border-clinic-border p-3"
              >
                <details className="space-y-2">
                  <summary className="cursor-pointer">
                    {item.category} · {item.status.replaceAll('_', ' ')} ·{' '}
                    {new Date(item.receivedAt).toLocaleString('en-KE', {
                      timeZone: 'Africa/Nairobi',
                    })}
                  </summary>
                  {item.resolutionSummary && <p>{item.resolutionSummary}</p>}
                  {item.status !== 'COMPLETED' &&
                    item.status !== 'DECLINED' && (
                      <form
                        className="grid gap-2"
                        onSubmit={(event) => {
                          const values = formValues(event);
                          void perform(async () => {
                            await api(`/privacy/requests/${item.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                status: values.get('status'),
                                identityVerified: values.has('verified'),
                                resolutionSummary: values.get('resolution'),
                              }),
                            });
                            await load(page.patient.id);
                            setNotice('Privacy request review recorded.');
                          });
                        }}
                      >
                        <label className="grid gap-1">
                          Review status
                          <select className={field} name="status">
                            <option value="IN_REVIEW">In review</option>
                            <option value="COMPLETED">Completed</option>
                            <option value="DECLINED">Declined</option>
                          </select>
                        </label>
                        <label>
                          <input
                            name="verified"
                            type="checkbox"
                            defaultChecked={!!item.identityVerifiedAt}
                          />{' '}
                          Identity verified
                        </label>
                        <label className="grid gap-1">
                          Resolution summary
                          <textarea
                            className={field}
                            name="resolution"
                            maxLength={500}
                          />
                        </label>
                        <Button type="submit" disabled={busy}>
                          Save request review
                        </Button>
                      </form>
                    )}
                </details>
              </li>
            ))}
          </ul>
          {page.next && (
            <Button
              disabled={busy}
              onClick={() =>
                void perform(() =>
                  load(page.patient.id, page.next ?? undefined),
                )
              }
            >
              Older privacy requests
            </Button>
          )}
        </div>
      )}
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
