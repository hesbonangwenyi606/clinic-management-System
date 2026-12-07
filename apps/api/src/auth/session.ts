import { randomBytes } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { Response } from 'express';

export const SESSION_COOKIE = 'cms_session';
export const ABSOLUTE_SESSION_SECONDS = 8 * 60 * 60;
const TEMPORARY_SESSION_SECONDS = 15 * 60;

export function sessionIdleSeconds() {
  const minutes = Number(process.env.CMS_SESSION_IDLE_MINUTES ?? 30);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120)
    throw new Error(
      'CMS_SESSION_IDLE_MINUTES must be an integer from 5 to 120.',
    );
  return minutes * 60;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === 'production' ||
      process.env.APP_PUBLIC_URL?.startsWith('https://') === true,
    sameSite: 'strict' as const,
    path: '/api/v1',
  };
}

export function setSessionCookie(
  response: Response,
  session: { token: string; expiresIn: number },
) {
  response.cookie(SESSION_COOKIE, session.token, {
    ...sessionCookieOptions(),
    maxAge: session.expiresIn * 1000,
  });
}

export async function issueSession(
  jwt: JwtService,
  claims: { sub: string; sessionVersion: number; mfa: boolean },
  options: { startedAt?: number; temporary?: boolean } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const startedAt = options.startedAt ?? now;
  const expiresIn = options.temporary
    ? TEMPORARY_SESSION_SECONDS
    : Math.min(
        sessionIdleSeconds(),
        startedAt + ABSOLUTE_SESSION_SECONDS - now,
      );
  const token = await jwt.signAsync(
    {
      ...claims,
      purpose: 'session',
      iat: now,
      jti: randomBytes(16).toString('hex'),
      ...(options.temporary ? {} : { startedAt }),
    },
    { expiresIn },
  );
  return { token, expiresIn };
}
