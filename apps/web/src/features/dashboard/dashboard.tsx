'use client';
import { useCallback, useState } from 'react';
import { canPerform } from '@cms/access';
import StaffActivity from '../../app/staff-activity';
import { departmentLabels } from '../../app/staff-menu-labels';
import {
  patientActionLabels,
  type PatientAction,
} from '../../app/patient-inputs';
import { useStaff } from '../workspace/staff-shell';
import { useDeskData } from '../patients/use-desk-data';
import { VisitEdit } from '../visits/visit-actions';
import { useVisitDeletion } from '../visits/use-visit-deletion';

export default function Dashboard() {
  const {
    user,
    role,
    visibleMenus,
    availableModules,
    showPatientDesk,
    openDepartment,
    setTab,
    setDeskTarget,
  } = useStaff();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const {
    visits,
    patientSummary,
    summary,
    refresh,
    error: loadError,
  } = useDeskData(user.id, role, '', 1, 1, false);
  const onChanged = useCallback(() => refresh(), [refresh]);
  const deleteVisit = useVisitDeletion({
    setBusy,
    setError,
    setNotice,
    onChanged,
  });
  const canRegister = showPatientDesk && canPerform(role, 'patients.create');
  const hasDepartments = availableModules.length > 0;
  return (
    <section className="reference-content">
      <div className="reference-title">
        <h1>Dashboard</h1>
      </div>
      {(error || loadError) && (
        <p className="alert error" role="alert">
          {error || loadError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="reference-metrics">
        {canPerform(role, 'patients.read') && (
          <article>
            <span className="reference-metric-icon">♙</span>
            <div>
              <b>Registered patients</b>
              <strong>{patientSummary?.total ?? '—'}</strong>
            </div>
          </article>
        )}
        {canPerform(role, 'visits.read') && (
          <>
            <article>
              <span className="reference-metric-icon">◷</span>
              <div>
                <b>Waiting</b>
                <strong>{summary.waiting}</strong>
              </div>
            </article>
            <article>
              <span className="reference-metric-icon">✚</span>
              <div>
                <b>Active visits</b>
                <strong>{summary.active}</strong>
              </div>
            </article>
          </>
        )}
      </div>
      {canPerform(role, 'patients.read') && (
        <section
          className="reference-metrics patient-action-metrics"
          aria-label="Patient Action counts"
        >
          {(Object.keys(patientActionLabels) as PatientAction[]).map(
            (action) => (
              <article key={action}>
                <div>
                  <b>{patientActionLabels[action]}</b>
                  <strong>{patientSummary?.actions[action] ?? '—'}</strong>
                </div>
              </article>
            ),
          )}
        </section>
      )}
      <StaffActivity
        key={user.id}
        visibleMenus={visibleMenus}
        onOpen={(key) => {
          if (key === 'desk') setTab('desk');
          else if (key === 'staff') setTab('employees');
          else if (key === 'reports') {
            setTab('reports');
          } else openDepartment(key);
        }}
      />
      <div className="reference-columns">
        <div className="reference-main">
          <div className="reference-toolbar">
            {canRegister && (
              <>
                <button
                  className="reference-primary"
                  onClick={() => {
                    setDeskTarget('register-patient');
                    setTab('desk');
                  }}
                >
                  ＋ Register patient
                </button>
                <button
                  className="reference-secondary"
                  onClick={() => {
                    setDeskTarget('open-visit');
                    setTab('desk');
                  }}
                >
                  ＋ Open visit
                </button>
              </>
            )}
            {showPatientDesk && canPerform(role, 'patients.read') && (
              <button
                type="button"
                className="reference-secondary"
                onClick={() => {
                  setDeskTarget('patient-register-search');
                  setTab('desk');
                }}
              >
                Find a patient
              </button>
            )}
          </div>
          {canPerform(role, 'visits.read') && (
            <section className="reference-card reference-queue">
              <div className="reference-card-heading">
                <h2>Recent patient visits</h2>
                {showPatientDesk && (
                  <button onClick={() => setTab('desk')}>View all →</button>
                )}
              </div>
              <div className="dashboard-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Visit type</th>
                      <th>Arrival</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visits.slice(0, 5).map((visit) => (
                      <tr key={visit.id}>
                        <td>
                          <strong>
                            {visit.patient.firstName} {visit.patient.lastName}
                          </strong>
                          <small>{visit.patient.patientNumber}</small>
                        </td>
                        <td>{visit.type.replaceAll('_', ' ')}</td>
                        <td>
                          {new Intl.DateTimeFormat('en-KE', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'Africa/Nairobi',
                          }).format(new Date(visit.arrivedAt))}
                        </td>
                        <td>
                          <span className="dashboard-status">
                            {visit.status.replaceAll('_', ' ')}
                          </span>
                        </td>
                        <td>
                          {canPerform(role, 'visits.update') ? (
                            <VisitEdit
                              visit={visit}
                              role={role}
                              onSaved={() => refresh()}
                            />
                          ) : (
                            showPatientDesk && (
                              <button
                                className="reference-open"
                                onClick={() => setTab('desk')}
                              >
                                Open
                              </button>
                            )
                          )}
                          {canPerform(role, 'visits.delete') && (
                            <button
                              type="button"
                              className="visit-delete"
                              disabled={busy}
                              onClick={() => deleteVisit(visit)}
                            >
                              Delete
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {visits.length === 0 && (
                      <tr>
                        <td colSpan={5} className="dashboard-empty">
                          No visits to display.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
        <aside className="reference-card reference-overview">
          <h2>Quick overview</h2>
          <div className="reference-overview-links">
            <h3>Clinic work areas</h3>
            {availableModules.slice(0, 5).map((key) => (
              <button
                key={key}
                onClick={() => {
                  openDepartment(key);
                }}
              >
                <span>✚</span>
                <b>{departmentLabels[key] ?? key}</b>
                <i>→</i>
              </button>
            ))}
            {!hasDepartments && showPatientDesk && (
              <button onClick={() => setTab('desk')}>
                <span>♙</span>
                <b>Patient desk</b>
                <i>→</i>
              </button>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
