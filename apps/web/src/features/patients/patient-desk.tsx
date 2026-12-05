'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { canPerform } from '@cms/access';
import { api } from '../../lib/api';
import RecordPicker from '../../components/record-picker';
import PatientChart from '../patients/patient-record';
import { ConsultationSlot } from '../consultation/registration-region';
import { VisitWorkflow } from '../visits/visit-actions';
import { useVisitDeletion } from '../visits/use-visit-deletion';
import { useStaff } from '../workspace/staff-shell';
import { useDeskData } from './use-desk-data';

export default function PatientDesk() {
  const { user, role, showPatientDesk, deskTarget, setDeskTarget } = useStaff();
  const canRegister = showPatientDesk && canPerform(role, 'patients.create');
  const canViewWorkflow = canPerform(role, 'visits.history');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [patientPage, setPatientPage] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const creatingVisit = useRef(false);
  const {
    patients,
    visits,
    summary,
    patientTotal,
    refresh,
    error: loadError,
  } = useDeskData(user.id, role, query, page, patientPage);
  const visibleVisits = visits;
  const onChanged = useCallback(() => refresh(), [refresh]);
  const deleteVisit = useVisitDeletion({
    setBusy,
    setError,
    setNotice,
    onChanged,
  });
  useEffect(() => {
    if (!deskTarget) return;
    const target = document.getElementById(deskTarget);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (target instanceof HTMLInputElement)
      target.focus({ preventScroll: true });
    setDeskTarget('');
  }, [deskTarget, setDeskTarget]);

  async function createVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingVisit.current) return;
    creatingVisit.current = true;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/visits', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.get('patientId'),
          type: form.get('type'),
          reason: form.get('reason'),
        }),
      });
      formElement.reset();
      await refresh();
      setNotice('Visit opened and added to the workflow.');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Unable to open visit.',
      );
    } finally {
      creatingVisit.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <section className="welcome-row">
        <h1>Patient Desk</h1>
        <div className="today-pill">
          {new Intl.DateTimeFormat('en-KE', {
            dateStyle: 'medium',
          }).format(new Date())}
        </div>
      </section>

      {(error || loadError) && (
        <p role="alert" className="alert error">
          {error || loadError}
        </p>
      )}
      {notice && <p className="alert success">{notice}</p>}

      {role.length === 1 && user.role === 'RECEPTIONIST' && (
        <p className="alert success">
          Reception access: register and edit patients, open visits, and view
          administrative visit history. Only administrators can delete patients.
          Department access is restricted.
        </p>
      )}
      <section className="stats">
        <article className="stat-card">
          <span>Patients shown</span>
          <strong>{patients.length}</strong>
          <small>Search results</small>
        </article>
        <article className="stat-card">
          <span>Active visits</span>
          <strong>{summary.active}</strong>
          <small>All clinic visits</small>
        </article>
        <article className="stat-card">
          <span>Waiting</span>
          <strong>{summary.waiting}</strong>
          <small>All clinic visits</small>
        </article>
      </section>

      {canRegister && (
        <section className="actions-grid">
          <ConsultationSlot />
          <article className="panel" id="open-visit">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">VISIT MANAGEMENT</p>
                <h2>Open a visit</h2>
              </div>
              <span className="panel-symbol">↗</span>
            </div>
            <form onSubmit={createVisit} className="form-grid">
              <RecordPicker kind="patients" name="patientId" label="Patient" />
              <label>
                Visit type
                <select name="type" defaultValue="OUTPATIENT">
                  <option value="OUTPATIENT">Outpatient</option>
                  <option value="INPATIENT">Inpatient</option>
                </select>
              </label>
              <label>
                Reason
                <input name="reason" maxLength={1000} required />
              </label>
              <button className="wide-button" disabled={busy}>
                Open visit
              </button>
            </form>
          </article>
        </section>
      )}
      <section className="panel patient-panel">
        <div className="panel-heading list-heading">
          <div>
            <p className="eyebrow">PATIENT REGISTER</p>
            <h2>Patients &amp; visits</h2>
          </div>
          <input
            id="patient-register-search"
            type="search"
            className="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
              setPatientPage(1);
            }}
            placeholder="Search by name, patient number or phone"
            aria-label="Search patients"
          />
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Patient</th>
                <th>Phone</th>
                <th>Type</th>
                <th>Status</th>
                {canViewWorkflow && <th>Workflow</th>}
                {canPerform(role, 'visits.delete') && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {visibleVisits.map((visit) => (
                <tr key={visit.id}>
                  <td>
                    <strong>
                      {visit.patient.firstName} {visit.patient.lastName}
                    </strong>
                    <small>{visit.visitNumber}</small>
                    {visit.reason && <small>{visit.reason}</small>}
                  </td>
                  <td>{visit.patient.phone ?? '—'}</td>
                  <td>{visit.type.replace('_', ' ')}</td>
                  <td>
                    <span className={`status ${visit.status.toLowerCase()}`}>
                      {visit.status.replaceAll('_', ' ')}
                    </span>
                  </td>
                  {canViewWorkflow && (
                    <td>
                      <VisitWorkflow
                        role={role}
                        visit={visit}
                        onSaved={() => refresh()}
                      />
                    </td>
                  )}
                  {canPerform(role, 'visits.delete') && (
                    <td>
                      <button
                        type="button"
                        className="visit-delete"
                        disabled={busy}
                        onClick={() => deleteVisit(visit)}
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {visibleVisits.length === 0 && (
                <tr>
                  <td
                    colSpan={
                      4 +
                      (canViewWorkflow ? 1 : 0) +
                      (canPerform(role, 'visits.delete') ? 1 : 0)
                    }
                    className="empty"
                  >
                    No visits yet. Register a patient, then open a visit.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <nav className="inline-form" aria-label="Visit pages">
          <button
            className="quiet-button"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous visits
          </button>
          <span>Page {page}</span>
          <button
            className="quiet-button"
            disabled={visits.length < 50}
            onClick={() => setPage((p) => p + 1)}
          >
            Next visits
          </button>
        </nav>
        <div className="patient-list">
          {patients.map((patient) => (
            <div className="patient-row" key={patient.id}>
              <span className="avatar">
                {patient.firstName[0]}
                {patient.lastName[0]}
              </span>
              <span>
                <strong>
                  {patient.firstName} {patient.lastName}
                </strong>
                <small>{patient.phone ?? 'No phone'}</small>
              </span>
              <PatientChart
                id={patient.id}
                role={role}
                onChanged={() => refresh()}
              />
            </div>
          ))}
          {patients.length === 0 && <p className="empty">No patients found.</p>}
          {canPerform(role, 'patients.read') && (
            <nav className="inline-form" aria-label="Patient pages">
              <button
                className="quiet-button"
                disabled={patientPage === 1}
                onClick={() => setPatientPage((p) => p - 1)}
              >
                Previous patients
              </button>
              <span>
                Page {patientPage} · {patientTotal} patients
              </span>
              <button
                className="quiet-button"
                disabled={patientPage * 50 >= patientTotal}
                onClick={() => setPatientPage((p) => p + 1)}
              >
                Next patients
              </button>
            </nav>
          )}
        </div>
      </section>
    </>
  );
}
