'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, advanceSessionGeneration } from '../../lib/api';

export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  additionalRoles?: string[];
  menuItems?: string[] | null;
  menuLabels?: Record<string, string>;
  menuShortcuts?: { target: string; label: string }[];
  mustChangePassword?: boolean;
  profilePhoto?: string | null;
};

export function accessRoles(user: User) {
  return [user.role, ...(user.additionalRoles ?? [])];
}

type Session = {
  user: User | null;
  loading: boolean;
  returningToSignIn: boolean;
  notice: string;
  error: string;
  completeSignIn: (user: User) => void;
  clearSession: () => void;
  announceChange: () => void;
  updateProfilePhoto: (profilePhoto: string | null) => void;
  signOut: () => Promise<void>;
  finishPasswordChange: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Session provider is required.');
  return session;
}

export default function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const client = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [returningToSignIn, setReturningToSignIn] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const current = useRef<User | null>(null);
  const pending = useRef<AbortController | null>(null);
  const events = useRef<BroadcastChannel | null>(null);
  const replaceIdentity = useCallback(
    (identity: User | null) => {
      pending.current?.abort();
      advanceSessionGeneration();
      client.clear();
      current.current = identity;
      setUser(identity);
    },
    [client],
  );
  const announceChange = useCallback(
    () => events.current?.postMessage('changed'),
    [],
  );
  const clearSession = useCallback(() => {
    replaceIdentity(null);
    setLoading(false);
    announceChange();
  }, [replaceIdentity, announceChange]);

  useEffect(() => {
    const request = new AbortController();
    pending.current = request;
    api<User>('/auth/me', { signal: request.signal })
      .then((identity) => {
        if (request.signal.aborted) return;
        current.current = identity;
        setUser(identity);
      })
      .catch((reason: unknown) => {
        if (
          request.signal.aborted ||
          (reason instanceof ApiError && reason.status === 401)
        )
          return;
        setError(
          reason instanceof Error ? reason.message : 'Unable to load session.',
        );
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    const expired = () => {
      if (!current.current) return;
      replaceIdentity(null);
      setNotice('Your session ended. Please sign in again.');
      setLoading(false);
    };
    window.addEventListener('cms:session-expired', expired);
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel('cms:session');
    events.current = channel;
    if (channel) {
      channel.onmessage = () => {
        replaceIdentity(null);
        setLoading(true);
        window.location.reload();
      };
    }
    return () => {
      request.abort();
      channel?.close();
      events.current = null;
      window.removeEventListener('cms:session-expired', expired);
    };
  }, [replaceIdentity]);

  function completeSignIn(identity: User) {
    replaceIdentity(identity);
    setReturningToSignIn(false);
    setLoading(false);
    setNotice('');
    setError('');
    announceChange();
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST' });
    clearSession();
    window.location.replace('/');
  }

  async function finishPasswordChange() {
    // The password endpoint already invalidates the account's sessions.
    setReturningToSignIn(true);
    clearSession();
    setNotice('Password changed. Sign in with your new password.');
    router.replace('/');
  }

  function updateProfilePhoto(profilePhoto: string | null) {
    if (!current.current) return;
    current.current = { ...current.current, profilePhoto };
    setUser(current.current);
  }

  return (
    <SessionContext.Provider
      value={{
        user,
        loading,
        returningToSignIn,
        notice,
        error,
        completeSignIn,
        clearSession,
        announceChange,
        signOut,
        finishPasswordChange,
        updateProfilePhoto,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
