'use client';
import Image from 'next/image';
import { useEffect, useState, FormEvent } from 'react';
import { AnimatedDialog } from '../components/motion';
import WorkareaIcon from '../components/workarea-icon';
import { api } from '../lib/api';

export function PasswordVisibilityButton({
  visible,
  onToggle,
  label = 'password',
}: {
  visible: boolean;
  onToggle: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="password-toggle"
      aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
      aria-pressed={visible}
      onClick={onToggle}
    >
      <svg
        aria-hidden="true"
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}

function PasswordField({
  name,
  label,
  autoComplete,
  minLength,
  icon,
}: {
  name: string;
  label: string;
  autoComplete: string;
  minLength?: number;
  icon?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className={icon ? 'password-setup-field' : undefined}>
      {icon && (
        <span className="password-setup-field-icon">
          <WorkareaIcon area={icon} />
        </span>
      )}
      {label}
      <span className="password-field">
        <input
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={128}
          required
        />
        <PasswordVisibilityButton
          visible={visible}
          onToggle={() => setVisible((value) => !value)}
          label={label.toLowerCase()}
        />
      </span>
    </label>
  );
}

async function prepareProfilePhoto(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  ) {
    throw new Error('Choose a JPEG, PNG, or WebP image up to 10 MB.');
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be opened.');
  });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable.');
    for (const size of [320, 240, 160]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.8);
      if (photo.length <= 65_536) return photo;
    }
    throw new Error('Choose a smaller profile picture.');
  } finally {
    image.close();
  }
}

function ProfilePhotoInput({
  photo,
  setup = false,
}: {
  photo?: string | null;
  setup?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const picture = preview ?? photo;
  return (
    <>
      {!setup && picture && (
        <Image
          unoptimized
          width={100}
          height={100}
          className="account-photo-preview"
          src={picture}
          alt="Profile picture preview"
        />
      )}
      <label className={setup ? 'password-setup-field' : undefined}>
        {setup && (
          <span className="password-setup-field-icon">
            {picture ? (
              <Image
                unoptimized
                width={40}
                height={40}
                className="password-setup-avatar"
                src={picture}
                alt=""
              />
            ) : (
              <WorkareaIcon area="photo" />
            )}
          </span>
        )}
        Profile picture
        <input
          name="profilePhoto"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
        />
      </label>
    </>
  );
}

export function PasswordChangeForm({
  onChanged,
  temporary = false,
  photo,
}: {
  onChanged: () => Promise<void>;
  temporary?: boolean;
  photo?: string | null;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    if (data.get('password') !== data.get('confirmation')) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const file = data.get('profilePhoto');
      const profilePhoto =
        file instanceof File && file.size
          ? await prepareProfilePhoto(file)
          : undefined;
      await api('/auth/password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: data.get('currentPassword'),
          password: data.get('password'),
          profilePhoto,
        }),
      });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className={temporary ? 'form-stack password-setup-form' : 'form-stack'}
      onSubmit={save}
    >
      <PasswordField
        name="currentPassword"
        label={temporary ? 'Temporary password' : 'Current password'}
        autoComplete="current-password"
        icon={temporary ? 'waiting' : undefined}
      />
      <PasswordField
        name="password"
        label="New password"
        autoComplete="new-password"
        minLength={15}
        icon={temporary ? 'lock' : undefined}
      />
      <PasswordField
        name="confirmation"
        label="Confirm new password"
        autoComplete="new-password"
        minLength={15}
        icon={temporary ? 'lock' : undefined}
      />
      <ProfilePhotoInput photo={photo} setup={temporary} />
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className={temporary ? 'password-setup-save' : undefined}
        disabled={busy}
      >
        {temporary && <WorkareaIcon area="save" />}
        {busy ? 'Saving…' : 'Save password'}
      </button>
    </form>
  );
}

export default function Account({
  onChanged,
  onSignOut,
  photo,
  onPhotoChanged,
}: {
  onChanged: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  photo?: string | null;
  onPhotoChanged?: (photo: string | null) => void;
}) {
  const [open, setOpen] = useState<'password' | 'profile' | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  function show(
    event: React.MouseEvent<HTMLButtonElement>,
    section: 'password' | 'profile',
  ) {
    event.currentTarget.closest('details')?.removeAttribute('open');
    setError('');
    setOpen(section);
  }
  async function savePhoto(file: File | null) {
    setBusy(true);
    setError('');
    try {
      const profilePhoto = file ? await prepareProfilePhoto(file) : null;
      const result = await api<{ profilePhoto: string | null }>(
        '/auth/profile',
        { method: 'PATCH', body: JSON.stringify({ profilePhoto }) },
      );
      onPhotoChanged?.(result.profilePhoto);
      setOpen(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to save profile picture.',
      );
    } finally {
      setBusy(false);
    }
  }
  function submitPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get('profilePhoto');
    if (!(file instanceof File) || !file.size) {
      setError('Choose a profile picture.');
      return;
    }
    void savePhoto(file);
  }
  return (
    <>
      <details className="account-menu">
        <summary
          className="quiet-button settings-button"
          aria-label="Account settings"
          title="Account settings"
        >
          {photo ? (
            <Image
              unoptimized
              width={40}
              height={40}
              className="account-photo-avatar"
              src={photo}
              alt=""
            />
          ) : (
            <svg
              aria-hidden="true"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
              <path d="M9.7 3.3 10.2 2h3.6l.5 1.3a2 2 0 0 0 2.6 1.1l1.3-.6 2.5 2.5-.6 1.3a2 2 0 0 0 1.1 2.6l1.3.5v3.6l-1.3.5a2 2 0 0 0-1.1 2.6l.6 1.3-2.5 2.5-1.3-.6a2 2 0 0 0-2.6 1.1l-.5 1.3h-3.6l-.5-1.3a2 2 0 0 0-2.6-1.1l-1.3.6-2.5-2.5.6-1.3a2 2 0 0 0-1.1-2.6l-1.3-.5v-3.6l1.3-.5a2 2 0 0 0 1.1-2.6l-.6-1.3 2.5-2.5 1.3.6a2 2 0 0 0 2.6-1.1Z" />
            </svg>
          )}
        </summary>
        <div className="account-menu-items">
          <button type="button" onClick={(event) => show(event, 'profile')}>
            Profile picture
          </button>
          <button type="button" onClick={(event) => show(event, 'password')}>
            Change password
          </button>
          {onSignOut && (
            <button
              type="button"
              onClick={() => void onSignOut().catch(() => undefined)}
            >
              Sign out
            </button>
          )}
        </div>
      </details>
      {open === 'password' && (
        <AnimatedDialog title="Change password" onClose={() => setOpen(null)}>
          <div className="account-settings">
            <h2>Change password</h2>
            <p className="subtle">
              Use at least 15 characters. Spaces and Unicode are welcome. Sign
              in again after saving.
            </p>
            <PasswordChangeForm
              photo={photo}
              onChanged={async () => {
                setOpen(null);
                await onChanged();
              }}
            />
          </div>
        </AnimatedDialog>
      )}
      {open === 'profile' && (
        <AnimatedDialog
          title="Profile picture"
          dismissible={!busy}
          onClose={() => setOpen(null)}
        >
          <div className="account-settings">
            <h2>Profile picture</h2>
            <form className="form-stack" onSubmit={submitPhoto}>
              <ProfilePhotoInput photo={photo} />
              {error && (
                <p className="alert error" role="alert">
                  {error}
                </p>
              )}
              <button disabled={busy}>
                {busy ? 'Saving...' : 'Save picture'}
              </button>
              {photo && (
                <button
                  type="button"
                  className="quiet-button"
                  disabled={busy}
                  onClick={() => void savePhoto(null)}
                >
                  Remove picture
                </button>
              )}
            </form>
          </div>
        </AnimatedDialog>
      )}
    </>
  );
}
