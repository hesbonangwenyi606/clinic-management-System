'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LoadingState } from '../../components/motion';
import { api } from '../../lib/api';
import Account from '../../app/account';
type PortalData = {
  nextAppointment: string | null;
  patientNumber: string;
  firstName: string;
  lastName: string;
  allergies?: string;
  medicalAlerts?: string;
  appointments: {
    id: string;
    scheduledAt: string;
    reason: string;
    status: string;
  }[];
  visits: {
    id: string;
    visitNumber: string;
    status: string;
    reason: string;
    arrivedAt: string;
    labOrders: {
      id: string;
      testName: string;
      result: string;
      amendments?: { id: string; text: string; reason: string }[];
    }[];
    prescriptions: {
      id: string;
      instructions: string;
      quantity: number;
      dispensedAt?: string;
      stockItem: { name: string };
    }[];
    invoices: {
      id: string;
      description: string;
      amountCents: number;
      payments: {
        amountCents: number;
        method: string;
        reference: string;
        createdAt: string;
        reversal: { createdAt: string } | null;
      }[];
    }[];
  }[];
};
const money = (cents: number) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(
    cents / 100,
  );
export default function Portal({
  userId,
  onSignOut,
  onPasswordChanged,
  photo,
  onPhotoChanged,
}: {
  userId: string;
  onSignOut: () => Promise<void>;
  onPasswordChanged: () => Promise<void>;
  photo?: string | null;
  onPhotoChanged: (photo: string | null) => void;
}) {
  const [signOutError, setError] = useState('');
  const query = useQuery({
    queryKey: ['account', userId, 'portal'],
    queryFn: ({ signal }) => api<PortalData>('/operations/portal', { signal }),
    staleTime: 0,
  });
  const data = query.data;
  const error = signOutError || query.error?.message;
  const pendingPrescriptions = data?.visits
    .filter(
      (visit) =>
        !['COMPLETED', 'DISCHARGED', 'CANCELLED'].includes(visit.status),
    )
    .reduce(
      (count, visit) =>
        count +
        visit.prescriptions.filter((prescription) => !prescription.dispensedAt)
          .length,
      0,
    );
  return (
    <main className="workspace clinic-portal">
      <header className="topbar">
        <Account
          onChanged={onPasswordChanged}
          photo={photo}
          onPhotoChanged={onPhotoChanged}
        />
        <strong>Clinic CMS · Patient portal</strong>
        <button
          className="quiet-button"
          onClick={() => void onSignOut().catch((e) => setError(e.message))}
        >
          Sign out
        </button>
      </header>
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      {!data ? (
        error ? (
          <p className="empty">Please contact your clinic administrator.</p>
        ) : (
          <LoadingState label="Loading your clinic record…" />
        )
      ) : (
        <>
          <section className="welcome-row">
            <div>
              <p className="eyebrow">YOUR CLINIC RECORD</p>
              <h1>
                {data.firstName} {data.lastName}
              </h1>
              <p>{data.patientNumber}</p>
            </div>
          </section>
          <section
            className="panel patient-dashboard"
            aria-label="Your activity"
          >
            <h2>Your activity</h2>
            <dl className="patient-dashboard-grid">
              <div>
                <dt>Next appointment</dt>
                <dd>
                  {data.nextAppointment
                    ? new Intl.DateTimeFormat('en-KE', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Africa/Nairobi',
                      }).format(new Date(data.nextAppointment))
                    : 'None scheduled'}
                </dd>
              </div>
              <div>
                <dt>Recent visits</dt>
                <dd>{data.visits.length}</dd>
              </div>
              <div>
                <dt>Prescriptions awaiting dispensing</dt>
                <dd>{pendingPrescriptions}</dd>
              </div>
            </dl>
          </section>
          <section className="panel">
            <h2>Medical information</h2>
            <p>Allergies: {data.allergies || 'Not recorded'}</p>
            <p>Medical alerts: {data.medicalAlerts || 'Not recorded'}</p>
          </section>
          <section className="panel">
            <h2>Appointments</h2>
            {data.appointments.length === 0 ? (
              <p>No appointments recorded.</p>
            ) : (
              data.appointments.map((a) => (
                <p key={a.id}>
                  {new Date(a.scheduledAt).toLocaleString('en-KE')} · {a.reason}{' '}
                  · {a.status}
                </p>
              ))
            )}
          </section>
          <h2>Visit history</h2>
          <div className="record-list">
            {data.visits.map((v) => (
              <article className="panel" key={v.id}>
                <h3>
                  {v.visitNumber} · {v.status.replaceAll('_', ' ')}
                </h3>
                <p>
                  {new Date(v.arrivedAt).toLocaleDateString('en-KE')} ·{' '}
                  {v.reason}
                </p>
                {v.labOrders.length > 0 && (
                  <>
                    <h3>Final laboratory results</h3>
                    {v.labOrders.map((l) => (
                      <p className="portal-note" key={l.id}>
                        <b>{l.testName}</b>
                        <br />
                        {l.result}
                        {l.amendments?.map((a) => (
                          <span key={a.id}>
                            <br />
                            <b>Amendment:</b> {a.text}
                            <br />
                            {a.reason}
                          </span>
                        ))}
                      </p>
                    ))}
                  </>
                )}
                {v.prescriptions.length > 0 && (
                  <>
                    <h3>Prescriptions</h3>
                    {v.prescriptions.map((r) => (
                      <p className="portal-note" key={r.id}>
                        {r.stockItem.name} · {r.quantity} units ·{' '}
                        {r.dispensedAt ? 'Dispensed' : 'Awaiting dispensing'}
                        <br />
                        {r.instructions}
                      </p>
                    ))}
                  </>
                )}
                {v.invoices.length > 0 && (
                  <>
                    <h3>Charges & receipts</h3>
                    {v.invoices.map((i) => (
                      <div key={i.id}>
                        <p>
                          {i.description} · {money(i.amountCents)} · balance{' '}
                          {money(
                            i.amountCents -
                              i.payments
                                .filter((payment) => !payment.reversal)
                                .reduce((n, p) => n + p.amountCents, 0),
                          )}
                        </p>
                        {i.payments.map((p, index) => (
                          <p key={index}>
                            Receipt {p.reference} · {money(p.amountCents)} ·{' '}
                            {p.reversal ? 'Payment record corrected · ' : ''}
                            {p.method.replaceAll('_', ' ')}
                          </p>
                        ))}
                      </div>
                    ))}
                  </>
                )}
              </article>
            ))}
            {data.visits.length === 0 && (
              <p className="empty">No visits recorded.</p>
            )}
          </div>
          <footer>
            For corrections or appointment changes, contact your clinic. Showing
            up to 100 recent visits and appointments.
          </footer>
        </>
      )}
    </main>
  );
}
