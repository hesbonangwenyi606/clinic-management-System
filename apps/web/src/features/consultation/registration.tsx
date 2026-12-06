'use client';
import { pollWhileVisible } from '../../lib/visible-poll';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError } from '../../lib/api';
import WorkareaIcon from '../../components/workarea-icon';
import {
  PatientActionInput,
  PatientDigitsInput,
  PatientNameInput,
} from '../../app/patient-inputs';
type RegistrationCandidate = {
  id: string;
  patientNumber: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
};

const normalizeName = (name: string) =>
  name.trim().normalize('NFC').toLowerCase();

const paymentStatuses = new Map([
  [
    'PENDING',
    { label: 'Pending', description: 'Awaiting payment confirmation' },
  ],
  [
    'AWAITING_RECEIPT',
    {
      label: 'Pending posting',
      description: 'Provider confirmed. Waiting for receipt.',
    },
  ],
  [
    'VERIFIED_PENDING_POSTING',
    {
      label: 'Pending posting',
      description: 'Provider confirmed. Registration is pending.',
    },
  ],
  [
    'INITIATING',
    { label: 'Pending', description: 'The clinic is recording the prompt.' },
  ],
  [
    'RECONCILIATION_REQUIRED',
    {
      label: 'Review required',
      description: 'Accounting needs to review this payment.',
    },
  ],
  ['CONFIRMED', { label: 'Paid', description: 'Successfully paid' }],
  [
    'CANCELLED',
    {
      label: 'Cancelled',
      description: 'Payment cancelled. No payment was recorded.',
    },
  ],
  ['FAILED', { label: 'Failed', description: 'Payment not completed' }],
  [
    'UNKNOWN',
    {
      label: 'Unknown',
      description:
        'Payment status unavailable. Check the payment before resending.',
    },
  ],
]);

function isPollingStatus(status?: string) {
  return [
    'INITIATING',
    'PENDING',
    'AWAITING_RECEIPT',
    'VERIFIED_PENDING_POSTING',
  ].includes(status ?? '');
}

export default function ConsultationRegistration({
  onConfirmed,
  account,
  visible,
}: {
  onConfirmed: () => Promise<void>;
  account: string;
  visible: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [possibleMatches, setPossibleMatches] = useState<
    RegistrationCandidate[]
  >([]);
  const [reviewMessage, setReviewMessage] = useState('');
  const reviewRequest = useRef<AbortController | null>(null);
  useEffect(() => () => reviewRequest.current?.abort(), []);
  function clearReview() {
    reviewRequest.current?.abort();
    reviewRequest.current = null;
    setReviewing(false);
    setPossibleMatches([]);
    setReviewMessage('');
  }
  const [consultation, setConsultation] = useState<{
    patient: Record<string, unknown>;
    patientName: string;
    phone: string;
    amount: number;
    attemptId?: string;
    status?: string;
    message?: string;
    dismissed?: boolean;
  } | null>(null);
  const promptOperation = useRef<{ payload: string; id: string } | null>(null);
  const sendingConsultation = useRef(false);

  const storageKey = `cms:consultation-attempt:${account}`;
  useEffect(() => {
    try {
      const attemptId = sessionStorage.getItem(storageKey);
      if (attemptId && /^[a-f0-9-]{36}$/i.test(attemptId)) {
        setConsultation(
          (current) =>
            current ?? {
              attemptId,
              status: 'PENDING',
              patient: {},
              patientName: 'Pending registration',
              amount: 0,
              phone: '',
            },
        );
      }
    } catch {
      // Finance can recover the attempt when browser storage is unavailable.
    }
  }, [storageKey]);
  const rememberAttempt = useCallback(
    (attemptId?: string) => {
      try {
        if (attemptId) sessionStorage.setItem(storageKey, attemptId);
        else sessionStorage.removeItem(storageKey);
      } catch {
        // This is a convenience for the active tab.
      }
    },
    [storageKey],
  );

  const pendingAttemptId = isPollingStatus(consultation?.status)
    ? consultation?.attemptId
    : undefined;
  const registrationForm = useRef<HTMLFormElement>(null);
  const paymentConfirmed = consultation?.status === 'CONFIRMED';
  const paymentPaid = paymentConfirmed;
  const showPaymentSuccess = paymentPaid && !consultation?.dismissed;
  const closeConsultation = useCallback(() => {
    if (paymentPaid) setNotice('Successfully paid.');
    setConsultation((current) =>
      current?.status === 'AWAITING_RECEIPT'
        ? { ...current, dismissed: true }
        : null,
    );
  }, [paymentPaid]);

  useEffect(() => {
    if (!showPaymentSuccess) return;
    registrationForm.current?.reset();
    const timer = setTimeout(closeConsultation, 5000);
    return () => clearTimeout(timer);
  }, [showPaymentSuccess, closeConsultation]);

  useEffect(() => {
    if (!pendingAttemptId) return;
    let retryDelay = 5000;
    return pollWhileVisible(async (signal) => {
      try {
        const result = await api<{ status: string; message?: string }>(
          `/mpesa/consultation/${pendingAttemptId}`,
          { signal },
        );
        if (signal.aborted) return null;
        setConsultation((current) => {
          if (
            current?.attemptId !== pendingAttemptId ||
            !isPollingStatus(current.status)
          )
            return current;
          if (current.dismissed && result.status === 'CONFIRMED') return null;
          return { ...current, ...result };
        });
        if (['CONFIRMED', 'CANCELLED', 'FAILED'].includes(result.status))
          rememberAttempt();
        if (result.status === 'CONFIRMED') {
          await onConfirmed();
          return null;
        }
        if (!isPollingStatus(result.status)) return null;
        retryDelay = 5000;
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof ApiError && [401, 403].includes(error.status))
        )
          return null;
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
      return retryDelay;
    }, 5000);
  }, [pendingAttemptId, onConfirmed, rememberAttempt]);

  const paymentCanRetry =
    consultation?.status === 'CANCELLED' || consultation?.status === 'FAILED';
  const cashOperation = useRef<{ payload: string; id: string } | null>(null);
  const [cashPending, setCashPending] = useState(false);
  const canResumeRequest =
    consultation?.status === 'UNKNOWN' &&
    !consultation.attemptId &&
    !!promptOperation.current;
  const canSendConsultation =
    !!consultation &&
    !busy &&
    !cashPending &&
    (!consultation.status || paymentCanRetry || canResumeRequest) &&
    Number.isInteger(consultation.amount) &&
    consultation.amount >= 1 &&
    consultation.amount <= 150000 &&
    /^(0|\+?254)[17][0-9]{8}$/.test(consultation.phone);

  const sendConsultation = useCallback(async () => {
    if (!consultation || !canSendConsultation || sendingConsultation.current)
      return;
    const { patient, phone, amount } = consultation;
    sendingConsultation.current = true;
    const payload = JSON.stringify({ patient, phone, amount });
    if (paymentCanRetry || promptOperation.current?.payload !== payload) {
      promptOperation.current = { payload, id: crypto.randomUUID() };
    }
    const operationId = promptOperation.current.id;
    setBusy(true);
    setError('');
    try {
      const attempt = await api<{
        id: string;
        status: string;
        message?: string;
      }>('/mpesa/consultation', {
        method: 'POST',
        body: JSON.stringify({ patient, phone, amount, operationId }),
      });
      if (!['CONFIRMED', 'CANCELLED', 'FAILED'].includes(attempt.status))
        rememberAttempt(attempt.id);
      else rememberAttempt();
      if (attempt.status === 'CONFIRMED') await onConfirmed();
      setConsultation((current) =>
        current === consultation
          ? {
              ...current,
              attemptId: attempt.id,
              status: attempt.status,
              message: attempt.message,
            }
          : current,
      );
    } catch (error) {
      if (
        !(
          error instanceof ApiError &&
          [400, 401, 403, 409, 503].includes(error.status)
        )
      ) {
        setConsultation((current) =>
          current === consultation
            ? {
                ...current,
                attemptId: undefined,
                status: 'UNKNOWN',
                message:
                  'The request status is uncertain. Check billing before trying again.',
              }
            : current,
        );
      }
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to start the M-Pesa request.',
      );
    } finally {
      sendingConsultation.current = false;
      setBusy(false);
    }
  }, [
    consultation,
    canSendConsultation,
    paymentCanRetry,
    onConfirmed,
    rememberAttempt,
  ]);

  async function openConsultation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reviewRequest.current || sendingConsultation.current) return;
    const form = new FormData(event.currentTarget);
    const reviewed =
      event.nativeEvent instanceof SubmitEvent &&
      event.nativeEvent.submitter?.getAttribute('value') === 'reviewed';
    setError('');
    setNotice('');
    const patient = {
      firstName: String(form.get('firstName') ?? ''),
      lastName: String(form.get('lastName') ?? ''),
      dateOfBirth: String(form.get('dateOfBirth') ?? '') || undefined,
      gender: form.get('gender'),
      age: form.get('age') ? Number(form.get('age')) : undefined,
      patientAction: form.get('patientAction'),
      medicalAlerts: form.get('medicalAlerts') || undefined,
      emergencyContact: form.get('emergencyContact') || undefined,
      nextOfKin: form.get('nextOfKin') || undefined,
      idNumber: String(form.get('idNumber') ?? '').trim() || undefined,
    };
    if (!reviewed) {
      const check = new AbortController();
      reviewRequest.current = check;
      setReviewing(true);
      try {
        const query = new URLSearchParams({
          search: patient.lastName.trim(),
          pageSize: '100',
        });
        const { items, total } = await api<{
          items: RegistrationCandidate[];
          total: number;
        }>(`/patients?${query}`, { signal: check.signal });
        if (check.signal.aborted) return;
        const matches = items.filter(
          (candidate) =>
            normalizeName(candidate.firstName) ===
              normalizeName(patient.firstName) &&
            normalizeName(candidate.lastName) ===
              normalizeName(patient.lastName) &&
            (!patient.dateOfBirth ||
              !candidate.dateOfBirth ||
              candidate.dateOfBirth.slice(0, 10) === patient.dateOfBirth),
        );
        if (matches.length || total > items.length) {
          setPossibleMatches(matches.slice(0, 5));
          setReviewMessage(
            total > items.length
              ? 'The check covered only the first page of results. Search the patient directory before continuing.'
              : 'The directory has a possible match. Confirm the identity using another identifier before continuing.',
          );
          return;
        }
      } catch {
        if (!check.signal.aborted)
          setReviewMessage(
            'The identity check could not load. Search the directory or continue after checking the identity.',
          );
        return;
      } finally {
        if (reviewRequest.current === check) {
          reviewRequest.current = null;
          setReviewing(false);
        }
      }
    }
    clearReview();
    const fee = await api<{ amount: number | null }>(
      '/mpesa/consultation-fee',
    ).catch(() => ({ amount: null }));
    promptOperation.current = null;
    setConsultation({
      patient,
      patientName: `${patient.firstName} ${patient.lastName}`.trim(),
      phone: '',
      amount: fee.amount ?? 0,
    });
  }

  async function registerUnpaid() {
    if (
      !consultation ||
      consultation.status ||
      busy ||
      sendingConsultation.current
    )
      return;
    sendingConsultation.current = true;
    setBusy(true);
    setError('');
    const payload = JSON.stringify(consultation.patient);
    if (cashOperation.current?.payload !== payload) {
      cashOperation.current = { payload, id: crypto.randomUUID() };
    }
    setCashPending(true);
    try {
      const visit = await api<{ visitNumber: string }>(
        '/patients/unpaid-consultation',
        {
          method: 'POST',
          body: JSON.stringify({
            ...consultation.patient,
            operationId: cashOperation.current.id,
          }),
        },
      );
      setConsultation(null);
      registrationForm.current?.reset();
      cashOperation.current = null;
      setCashPending(false);
      setNotice(
        `Visit ${visit.visitNumber} registered. Send the patient to billing when appropriate.`,
      );
      await onConfirmed();
    } catch (error) {
      if (error instanceof ApiError && [400, 403].includes(error.status))
        setCashPending(false);
      setError(
        error instanceof Error
          ? error.message
          : 'Registration could not be confirmed. Retry the same registration.',
      );
    } finally {
      sendingConsultation.current = false;
      setBusy(false);
    }
  }

  const paymentFieldsLocked =
    busy || (!!consultation?.status && !paymentCanRetry);
  const paymentStatus = consultation?.status
    ? (paymentStatuses.get(consultation.status) ??
      paymentStatuses.get('UNKNOWN'))
    : undefined;
  return (
    <div>
      <div className="panel-heading">
        <div>
          <p className="eyebrow">RECEPTION</p>
          <h2>Register a patient</h2>
        </div>
        <span className="panel-symbol">＋</span>
      </div>
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="alert success">
          {notice}
        </p>
      )}
      <form
        ref={registrationForm}
        onSubmit={(event) => void openConsultation(event)}
        onChange={clearReview}
        className="form-grid"
      >
        <label>
          First name
          <PatientNameInput name="firstName" required />
        </label>
        <label>
          Last name
          <PatientNameInput name="lastName" required />
        </label>
        <label>
          Gender
          <select name="gender" defaultValue="NOT_SPECIFIED">
            <option value="NOT_SPECIFIED">Not specified</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label>
          Date of birth (if known)
          <input name="dateOfBirth" type="date" />
        </label>
        <label>
          Age
          <PatientDigitsInput name="age" />
        </label>
        <label>
          ID Number
          <input name="idNumber" maxLength={50} />
        </label>
        <label>
          Emergency contact
          <PatientDigitsInput name="emergencyContact" />
        </label>
        <label>
          Next of kin
          <input name="nextOfKin" maxLength={200} />
        </label>
        <PatientActionInput />
        <label className="full">
          Medical alerts
          <input name="medicalAlerts" maxLength={2000} />
        </label>
        {reviewMessage && (
          <div className="full alert" role="status">
            <p>{reviewMessage}</p>
            {possibleMatches.length > 0 && (
              <ul>
                {possibleMatches.map((candidate) => (
                  <li key={candidate.id}>
                    {candidate.patientNumber}
                    {candidate.dateOfBirth &&
                      ` · Date of birth ${candidate.dateOfBirth.slice(0, 10)}`}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button
          type="submit"
          value={reviewMessage ? 'reviewed' : undefined}
          className="wide-button continue-payment"
          disabled={busy || reviewing}
        >
          {reviewing
            ? 'Checking the patient directory…'
            : reviewMessage
              ? 'Continue after identity review'
              : 'Continue to Payment'}
        </button>
      </form>
      {visible && showPaymentSuccess
        ? createPortal(
            <section
              className="payment-success-screen"
              role="dialog"
              aria-modal="true"
              aria-labelledby="payment-success-title"
              aria-describedby="payment-success-description"
              onKeyDown={(event) => {
                if (event.key === 'Escape') closeConsultation();
                if (event.key === 'Tab') event.preventDefault();
              }}
            >
              <span className="payment-success-icon" aria-hidden="true">
                &#10003;
              </span>
              <h2 id="payment-success-title">Successfully paid</h2>
              <p id="payment-success-description">
                {paymentConfirmed
                  ? 'The consultation fee has been recorded.'
                  : 'M-Pesa confirmed the payment. The clinic is waiting for the receipt.'}
              </p>
              <button type="button" autoFocus onClick={closeConsultation}>
                Done
              </button>
            </section>,
            document.body,
          )
        : consultation &&
          !consultation.dismissed && (
            <div className="consultation-overlay">
              <div
                className="consultation-payment consultation-fee-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="consultation-payment-title"
              >
                <button
                  type="button"
                  className="consultation-close"
                  aria-label="Close payment panel"
                  onClick={closeConsultation}
                >
                  ×
                </button>
                <div className="collect-heading">
                  <span className="collect-icon" aria-hidden="true">
                    <WorkareaIcon area="mobile" />
                    <small>M-PESA</small>
                  </span>
                  <div>
                    <h3 id="consultation-payment-title">Consultation Fee</h3>
                    <p>M-PESA STK Push · Sandbox</p>
                  </div>
                </div>
                {error && (
                  <p className="alert error" role="alert">
                    {error}
                  </p>
                )}
                <div className="consultation-summary">
                  <div>
                    <WorkareaIcon area="patient" />
                    <span>Patient name</span>
                    <strong title={consultation.patientName}>
                      {consultation.patientName}
                    </strong>
                  </div>
                  <div>
                    <WorkareaIcon area="message" />
                    <span>Type</span>
                    <strong>General consultation</strong>
                  </div>
                  <div>
                    <WorkareaIcon area="card" />
                    <span>Status</span>
                    <strong
                      className="collect-status"
                      data-status={consultation.status}
                    >
                      {paymentStatus?.label ?? 'Unpaid'}
                    </strong>
                  </div>
                </div>
                <div className="collect-amount">
                  <WorkareaIcon area="wallet" />
                  <label className="collect-amount-edit">
                    <span>Consultation Fee</span>
                    <span className="collect-currency">
                      <b>KES</b>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Consultation amount in KES"
                        placeholder="Unavailable"
                        pattern="[0-9]+"
                        value={consultation.amount || ''}
                        readOnly
                        disabled={paymentFieldsLocked}
                      />
                    </span>
                  </label>
                  <small>
                    {consultation.amount
                      ? 'Full amount required'
                      : 'Consultation fee is unavailable.'}
                  </small>
                </div>
                <label className="collect-phone">
                  <span>
                    <WorkareaIcon area="call" />
                    M-PESA Phone Number
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    minLength={8}
                    maxLength={30}
                    placeholder="e.g. 0712345678"
                    value={consultation.phone}
                    disabled={paymentFieldsLocked}
                    onChange={(event) => {
                      const phone = event.currentTarget.value.replace(
                        /(?!^)\+|[^+0-9]/g,
                        '',
                      );
                      setConsultation(
                        (current) => current && { ...current, phone },
                      );
                    }}
                    pattern="[0-9]{8,30}"
                  />
                  {(!consultation.status ||
                    paymentCanRetry ||
                    canResumeRequest) &&
                    consultation.phone &&
                    !/^(0|\+?254)[17][0-9]{8}$/.test(consultation.phone) && (
                      <small>
                        Enter a Kenyan M-Pesa number such as 0712345678 or
                        254712345678 to send the prompt.
                      </small>
                    )}
                </label>
                {!consultation.status && (
                  <>
                    <p className="collect-info">
                      <span aria-hidden="true">&#10003;</span>
                      Payment will be recorded after M-Pesa confirms it.
                    </p>
                  </>
                )}
                {consultation.status && (
                  <>
                    <p
                      role="status"
                      className="payment-result"
                      data-status={consultation.status}
                    >
                      {paymentStatus?.description}
                    </p>
                    {consultation.status === 'AWAITING_RECEIPT' ? (
                      <p>
                        M-Pesa confirmed the payment. The clinic is still
                        waiting for the receipt. Do not resend.
                      </p>
                    ) : (
                      consultation.message && <p>{consultation.message}</p>
                    )}
                  </>
                )}
                {consultation.status === 'UNKNOWN' && (
                  <p>
                    Edits are for a future prompt. Check the previous payment
                    before resending.
                  </p>
                )}
                <div className="collect-actions">
                  <button
                    type="button"
                    className="collect-send"
                    disabled={!canSendConsultation || !!consultation.status}
                    onClick={sendConsultation}
                  >
                    <WorkareaIcon area="mobile" />
                    {busy && !consultation.status
                      ? 'Sending…'
                      : 'Send STK Push — KES ' +
                        consultation.amount.toLocaleString('en-KE', {
                          minimumFractionDigits: 2,
                        })}
                  </button>
                  <button
                    type="button"
                    className="collect-retry"
                    disabled={!paymentCanRetry || !canSendConsultation}
                    onClick={sendConsultation}
                  >
                    <span aria-hidden="true">⟳</span>
                    {busy && paymentCanRetry ? 'Sending…' : 'Retry'}
                  </button>
                  {!consultation.status && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void registerUnpaid()}
                    >
                      {cashPending
                        ? 'Retry unpaid registration'
                        : 'Register without payment'}
                    </button>
                  )}
                  {canResumeRequest && (
                    <button
                      type="button"
                      disabled={!canSendConsultation}
                      onClick={sendConsultation}
                    >
                      Resume payment request
                    </button>
                  )}
                  <button
                    type="button"
                    className="collect-cancel"
                    disabled={cashPending}
                    onClick={closeConsultation}
                  >
                    <span aria-hidden="true">×</span>Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
    </div>
  );
}
