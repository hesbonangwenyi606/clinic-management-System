'use client';

import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { PasswordVisibilityButton } from './account';

export type AccountLink = {
  purpose: 'invitation' | 'verify' | 'reset';
  token: string;
};
export type AuthChallenge = { challenge: string; setupKey?: string };

const mailPaths = {
  reset: '/auth/password-recovery',
  invitation: '/auth/invitation/resend',
  verify: '/auth/email-verification/resend',
};

export function AccountLinkForm({
  link,
  onComplete,
  onBack,
}: {
  link: AccountLink | null;
  onComplete: (message: string) => void;
  onBack: () => void;
}) {
  const [purpose, setPurpose] = useState<keyof typeof mailPaths>('reset');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const fields = new FormData(event.currentTarget);
    try {
      if (!link) {
        await api(mailPaths[purpose], {
          method: 'POST',
          body: JSON.stringify({ email: fields.get('email') }),
        });
        setNotice('If the account is eligible, a link will arrive by email.');
        return;
      }
      const password = fields.get('password');
      const confirmation = fields.get('confirmation');
      if (link.purpose !== 'verify' && password !== confirmation)
        throw Error('Passwords must match.');
      await api(
        link.purpose === 'verify'
          ? '/auth/email-verification'
          : link.purpose === 'reset'
            ? '/auth/password-recovery/reset'
            : '/auth/invitation/activate',
        {
          method: 'POST',
          body: JSON.stringify({
            token: link.token,
            ...(link.purpose !== 'verify' ? { password, confirmation } : {}),
          }),
        },
      );
      onComplete(
        link.purpose === 'verify'
          ? 'Email verified. Sign in to continue.'
          : link.purpose === 'reset'
            ? 'Password reset. Sign in with your new password.'
            : 'Account activated. Sign in to continue.',
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The request could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>
        {link?.purpose === 'invitation'
          ? 'Activate account'
          : link?.purpose === 'verify'
            ? 'Verify email'
            : link
              ? 'Reset password'
              : 'Account email links'}
      </h2>
      <form className="form-stack" onSubmit={submit}>
        {!link ? (
          <>
            <label>
              Request
              <select
                value={purpose}
                onChange={(event) =>
                  setPurpose(event.target.value as keyof typeof mailPaths)
                }
              >
                <option value="reset">Reset password</option>
                <option value="invitation">Resend invitation</option>
                <option value="verify">Verify email</option>
              </select>
            </label>
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </label>
          </>
        ) : (
          link.purpose !== 'verify' && (
            <>
              <label>
                New password
                <span className="password-field">
                  <input
                    name="password"
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={15}
                    maxLength={128}
                    required
                  />
                  <PasswordVisibilityButton
                    visible={show}
                    onToggle={() => setShow(!show)}
                  />
                </span>
              </label>
              <label>
                Confirm new password
                <input
                  name="confirmation"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={128}
                  required
                />
              </label>
            </>
          )
        )}
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p className="alert error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy}>
          {busy
            ? 'Please wait…'
            : link?.purpose === 'verify'
              ? 'Verify email'
              : link
                ? 'Set password'
                : 'Send link'}
        </button>
      </form>
      <button
        type="button"
        className="quiet-button"
        onClick={onBack}
        disabled={busy}
      >
        Back to sign in
      </button>
    </div>
  );
}

export function AuthenticatorForm({
  challenge,
  onSubmit,
  onBack,
  busy,
  error,
}: {
  challenge: AuthChallenge;
  onSubmit: (code: string) => void;
  onBack: () => void;
  busy: boolean;
  error: string;
}) {
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy)
          onSubmit(String(new FormData(event.currentTarget).get('code')));
      }}
    >
      <h2>
        {challenge.setupKey
          ? 'Set up your authenticator'
          : 'Authenticator verification'}
      </h2>
      {challenge.setupKey && (
        <p>
          Add a time-based account in your authenticator using this key{' '}
          <code>{challenge.setupKey}</code>, then enter its current code.
        </p>
      )}
      <label>
        Authenticator or recovery code
        <input
          name="code"
          autoComplete="one-time-code"
          minLength={6}
          maxLength={64}
          required
        />
      </label>
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy}>Verify code</button>
      <button
        className="quiet-button"
        type="button"
        disabled={busy}
        onClick={onBack}
      >
        Back to sign in
      </button>
    </form>
  );
}
