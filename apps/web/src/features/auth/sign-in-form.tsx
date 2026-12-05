'use client';

import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

const credentials = z.object({
  email: z.email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
  rememberEmail: z.boolean(),
});

export type SignInValues = z.infer<typeof credentials>;

export function SignInForm({
  savedEmail,
  error,
  notice,
  busy,
  onSubmit,
  onRecovery,
}: {
  savedEmail: string;
  error: string;
  notice: string;
  busy: boolean;
  onSubmit: (values: SignInValues) => Promise<void>;
  onRecovery: () => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, formState } = useForm<SignInValues>(
    {
      defaultValues: {
        email: savedEmail,
        password: '',
        rememberEmail: Boolean(savedEmail),
      },
    },
  );
  const submit = handleSubmit(async (input) => {
    const result = credentials.safeParse(input);
    if (!result.success) {
      for (const issue of result.error.issues) {
        if (issue.path[0] === 'email' || issue.path[0] === 'password') {
          setError(
            issue.path[0],
            { message: issue.message },
            { shouldFocus: true },
          );
          break;
        }
      }
      return;
    }
    await onSubmit(result.data);
  });

  return (
    <form onSubmit={submit} className="form-stack" noValidate>
      <label>
        <span className="login-field-label">Email address</span>
        <input
          type="email"
          autoComplete="username"
          required
          {...register('email')}
          aria-invalid={Boolean(formState.errors.email)}
          aria-describedby={
            formState.errors.email ? 'sign-in-email-error' : undefined
          }
        />
      </label>
      {formState.errors.email && (
        <p id="sign-in-email-error" role="alert">
          {formState.errors.email.message}
        </p>
      )}
      <label>
        <span className="login-field-label">Password</span>
        <span className="login-input password-field">
          <input
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            required
            {...register('password')}
            aria-invalid={Boolean(formState.errors.password)}
            aria-describedby={
              formState.errors.password ? 'sign-in-password-error' : undefined
            }
          />
          <button
            type="button"
            className="password-toggle"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" size={19} />
            ) : (
              <Eye aria-hidden="true" size={19} />
            )}
          </button>
        </span>
      </label>
      {formState.errors.password && (
        <p id="sign-in-password-error" role="alert">
          {formState.errors.password.message}
        </p>
      )}
      <div className="login-options">
        <label>
          <input type="checkbox" {...register('rememberEmail')} /> Remember
          email
        </label>
        <button type="button" className="forgot-password" onClick={onRecovery}>
          Forgot password?
        </button>
      </div>
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="alert success" role="status">
          {notice}
        </p>
      )}
      <button
        className="login-submit"
        disabled={busy || formState.isSubmitting}
        aria-busy={busy}
      >
        <LogIn aria-hidden="true" size={18} />
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
