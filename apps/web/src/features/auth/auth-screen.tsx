'use client';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import ApplewoodLogo from '../../components/applewood-logo';
import WorkareaIcon from '../../components/workarea-icon';
import { LoadingState } from '../../components/motion';
import { PasswordChangeForm } from '../../app/account';
import {
  AccountLinkForm,
  AuthenticatorForm,
  type AccountLink,
  type AuthChallenge,
} from '../../app/auth-forms';
import { api } from '../../lib/api';
import { SignInForm, type SignInValues } from './sign-in-form';
import { useSession, type User } from './session-provider';
import { workspaceRoute } from '../workspace/routes';

export default function AuthScreen() {
  const {
    user,
    loading,
    notice: sessionNotice,
    error: sessionError,
    completeSignIn,
    clearSession,
    announceChange,
    signOut,
    finishPasswordChange,
  } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [fragmentReady, setFragmentReady] = useState(false);
  const [missingLink, setMissingLink] = useState(false);
  const forgotPassword = pathname === '/forgot-password';
  const setForgotPassword = (open: boolean) => {
    if (!open && pathname === '/forgot-password') router.replace('/');
  };
  const [savedLoginEmail, setSavedLoginEmail] = useState('');
  useEffect(() => {
    try {
      setSavedLoginEmail(localStorage.getItem('cms:sign-in-email') ?? '');
    } catch {}
  }, []);
  const [accountLink, setAccountLink] = useState<AccountLink | null>(null);
  const [challenge, setChallenge] = useState<AuthChallenge | null>(null);
  const [enrollment, setEnrollment] = useState<{
    user: User;
    codes: string[];
  } | null>(null);
  useEffect(() => {
    function readAccountLink() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const purpose = params.get('auth');
      const token = params.get('token');
      if (
        token &&
        (purpose === 'reset' ||
          purpose === 'invitation' ||
          purpose === 'verify')
      ) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search,
        );
        setChallenge(null);
        setEnrollment(null);
        setMissingLink(false);
        setAccountLink({ token, purpose });
      }
    }
    readAccountLink();
    setFragmentReady(true);
    window.addEventListener('hashchange', readAccountLink);
    return () => window.removeEventListener('hashchange', readAccountLink);
  }, []);

  useEffect(() => {
    if (
      !fragmentReady ||
      loading ||
      accountLink ||
      enrollment ||
      challenge ||
      !user ||
      user.mustChangePassword ||
      notice
    )
      return;
    const destination = search.get('next');
    const validStaff =
      destination &&
      destination !== '/' &&
      !['unknown', 'portal'].includes(workspaceRoute(destination).tab);
    router.replace(
      user.role === 'PATIENT'
        ? '/portal'
        : validStaff
          ? destination
          : '/dashboard',
    );
  }, [
    fragmentReady,
    loading,
    accountLink,
    enrollment,
    challenge,
    user,
    notice,
    search,
    router,
  ]);
  async function signIn(values: SignInValues) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await api<{ user: User } | AuthChallenge>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: values.email,
          password: values.password,
        }),
      });
      if ('challenge' in result) {
        setChallenge(result);
        return;
      }
      const rememberedEmail = values.rememberEmail ? values.email.trim() : '';
      try {
        if (rememberedEmail)
          localStorage.setItem('cms:sign-in-email', rememberedEmail);
        else localStorage.removeItem('cms:sign-in-email');
      } catch {}
      setSavedLoginEmail(rememberedEmail);
      completeSignIn(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(code: string) {
    if (!challenge || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ user: User; recoveryCodes?: string[] }>(
        '/auth/mfa',
        {
          method: 'POST',
          body: JSON.stringify({ challenge: challenge.challenge, code }),
        },
      );
      setChallenge(null);
      if (result.recoveryCodes) {
        announceChange();
        setEnrollment({ user: result.user, codes: result.recoveryCodes });
      } else {
        completeSignIn(result.user);
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Unable to verify the code.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading || !fragmentReady)
    return <LoadingState label="Checking your session…" />;
  if (user?.mustChangePassword && !accountLink)
    return (
      <main className="password-setup">
        <section
          className="password-setup-card"
          aria-labelledby="password-setup-title"
        >
          <div className="password-setup-emblem" aria-hidden="true">
            <span>
              <WorkareaIcon area="lock" />
            </span>
            <WorkareaIcon area="audit" />
          </div>
          <h1 id="password-setup-title">Set your password</h1>
          <p>Use a passphrase of at least 15 characters.</p>
          <PasswordChangeForm
            temporary
            photo={user.profilePhoto}
            onChanged={finishPasswordChange}
          />
          <button
            type="button"
            className="password-setup-signout"
            onClick={() => void signOut().catch(() => undefined)}
          >
            <WorkareaIcon area="signout" />
            Sign out
          </button>
        </section>
      </main>
    );

  const linkRoute = ['/activate', '/verify-email', '/reset-password'].includes(
    pathname,
  );
  if (linkRoute && !accountLink && !missingLink && !notice) {
    return (
      <main className="clinic-workarea-error">
        <h1>Open your clinic email link</h1>
        <p>This page needs the complete link from your email.</p>
        <button
          onClick={() => {
            setMissingLink(true);
            router.replace('/forgot-password');
          }}
        >
          Get a new link
        </button>
      </main>
    );
  }
  return (
    <main className="login-shell">
      <div className="login-layout">
        <aside className="login-intro">
          <div className="login-intro-brand">
            <span aria-hidden="true">
              <Image
                src="/images/applewood-logo.png"
                alt=""
                width={637}
                height={239}
              />
            </span>
            <strong>CLINIC MANAGEMENT SYSTEM</strong>
          </div>
          <div className="login-intro-copy">
            <p className="login-intro-kicker">A better day of care</p>
            <h2 aria-label="Care starts with connection.">
              <span className="login-typing" aria-hidden="true">
                <span className="login-typing-first">Care starts</span>
                <span className="login-typing-second">
                  with <em>connection.</em>
                </span>
              </span>
            </h2>
            <p>Everything your clinic needs, together in one place.</p>
            <ul className="login-feature-list">
              {[
                ['patient', 'Patients'],
                ['appointments', 'Appointments'],
                ['triage', 'Consultations'],
                ['labs', 'Laboratory'],
              ].map(([icon, label]) => (
                <li key={label}>
                  <WorkareaIcon area={icon} />
                  {label}
                </li>
              ))}
            </ul>
          </div>
          <p className="login-intro-footer">
            <WorkareaIcon area="triage" />
            Your Health. Our Priority.
          </p>
        </aside>
        <section className="login-card">
          <ApplewoodLogo className="login-logo" />
          <p className="eyebrow">CLINIC MANAGEMENT SYSTEM</p>
          <h1>Welcome back</h1>
          <p className="subtle">
            Sign in with your clinic account to continue.
          </p>
          {enrollment ? (
            <div>
              <h2>Save your recovery codes</h2>
              <p>Store these codes securely. Each code can be used once.</p>
              <ul>
                {enrollment.codes.map((code) => (
                  <li key={code}>
                    <code>{code}</code>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  completeSignIn(enrollment.user);

                  setEnrollment(null);
                }}
              >
                Continue to dashboard
              </button>
            </div>
          ) : challenge ? (
            <AuthenticatorForm
              challenge={challenge}
              onSubmit={(code) => void submitMfa(code)}
              error={error || sessionError}
              busy={busy}
              onBack={() => {
                setChallenge(null);
                setError('');
              }}
            />
          ) : forgotPassword || accountLink ? (
            <AccountLinkForm
              key={accountLink?.purpose ?? 'request'}
              link={accountLink}
              onBack={() => {
                setAccountLink(null);
                setForgotPassword(false);
                router.replace('/');
                setError('');
              }}
              onComplete={(message) => {
                clearSession();
                setAccountLink(null);
                setForgotPassword(false);
                setNotice(message);
              }}
            />
          ) : (
            <>
              <SignInForm
                key={savedLoginEmail}
                savedEmail={savedLoginEmail}
                error={error || sessionError}
                notice={notice || sessionNotice}
                busy={busy}
                onSubmit={signIn}
                onRecovery={() => {
                  setError('');
                  setForgotPassword(true);
                  router.push('/forgot-password');
                }}
              />
              <p className="login-footnote">
                <WorkareaIcon area="audit" />
                Accounts are provisioned by your clinic administrator.
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
