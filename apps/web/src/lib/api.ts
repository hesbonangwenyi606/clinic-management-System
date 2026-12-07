const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function apiUrl(): string {
  if (API_URL === '/') return '';
  if (typeof window === 'undefined') return API_URL;
  const url = new URL(API_URL, window.location.origin);
  const loopback = ['localhost', '127.0.0.1'];
  if (
    loopback.includes(url.hostname) &&
    loopback.includes(window.location.hostname)
  ) {
    url.hostname = window.location.hostname;
  }
  return url.toString().replace(/\/$/, '');
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

function isCredentialCheck(path: string) {
  return ['/auth/login', '/auth/password', '/auth/mfa'].includes(path);
}

let sessionGeneration = 0;

export function advanceSessionGeneration() {
  sessionGeneration++;
}

export async function api<T = void>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const generation = sessionGeneration;
  const headers = new Headers(init?.headers);
  if (typeof init?.body === 'string' && !headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/api/v1${path}`, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError('Unable to connect to the clinic API. Try again.', 0);
  }
  assertCurrentSession();
  if (!response.ok) {
    if (
      response.status === 401 &&
      generation === sessionGeneration &&
      !init?.signal?.aborted &&
      !isCredentialCheck(path) &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new Event('cms:session-expired'));
    }
    const body: unknown = await response.json().catch(() => null);
    const field =
      typeof body === 'object' && body !== null && 'message' in body
        ? body.message
        : undefined;
    const message = Array.isArray(field)
      ? field
          .filter((value): value is string => typeof value === 'string')
          .join(', ')
      : typeof field === 'string'
        ? field
        : '';
    throw new ApiError(
      message || `Request failed (${response.status}).`,
      response.status,
    );
  }
  if (response.status === 204 || response.headers.get('Content-Length') === '0')
    return undefined as T;
  const body: T = await response.json();
  assertCurrentSession();
  return body;

  function assertCurrentSession() {
    if (generation !== sessionGeneration || init?.signal?.aborted) {
      throw new DOMException(
        'The request no longer belongs to the active session.',
        'AbortError',
      );
    }
  }
}
