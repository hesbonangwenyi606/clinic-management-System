import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { IS_PUBLIC_KEY } from './public.decorator';
import { AuthenticatedRequest, AuthenticatedUser } from './auth.types';
import {
  ALLOW_TEMPORARY_PASSWORD,
  TEMPORARY_PASSWORD_MAX_FAILURES,
} from './temporary-password';
import { PrismaService } from '../prisma/prisma.service';

import { privileged } from './mfa';

import {
  ABSOLUTE_SESSION_SECONDS,
  issueSession,
  SESSION_COOKIE,
  setSessionCookie,
} from './session';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException('Sign in is required.');

    let payload: AuthenticatedUser & {
      purpose?: string;
      mfa?: boolean;
      startedAt?: number;
      iat?: number;
    };
    try {
      payload = await this.jwt.verifyAsync<typeof payload>(token);
    } catch {
      throw new UnauthorizedException('Session is invalid or has expired.');
    }
    if (!payload.sub || (payload.purpose && payload.purpose !== 'session'))
      throw new UnauthorizedException('Session is invalid.');

    const now = Math.floor(Date.now() / 1000);
    if (
      payload.startedAt !== undefined &&
      (!Number.isSafeInteger(payload.startedAt) ||
        payload.startedAt > now ||
        now >= payload.startedAt + ABSOLUTE_SESSION_SECONDS)
    ) {
      throw new UnauthorizedException('Session is invalid or has expired.');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, active: true },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        additionalRoles: true,
        sessionVersion: true,
        temporaryPasswordExpiresAt: true,
        temporaryPasswordFailures: true,
        mfaEnrolledAt: true,
        invitationPending: true,
      },
    });
    if (
      !user ||
      user.invitationPending ||
      !Object.values(UserRole).includes(user.role) ||
      (payload.sessionVersion ?? 0) !== user.sessionVersion
    ) {
      throw new UnauthorizedException('Account is unavailable.');
    }
    if (privileged(user) && (!user.mfaEnrolledAt || payload.mfa !== true)) {
      throw new UnauthorizedException('Sign in with your authenticator.');
    }
    if (user.temporaryPasswordExpiresAt) {
      if (
        user.temporaryPasswordExpiresAt.getTime() <= Date.now() ||
        user.temporaryPasswordFailures >= TEMPORARY_PASSWORD_MAX_FAILURES
      ) {
        throw new UnauthorizedException(
          'Temporary password is no longer available.',
        );
      }
      if (
        !this.reflector.getAllAndOverride<boolean>(ALLOW_TEMPORARY_PASSWORD, [
          context.getHandler(),
          context.getClass(),
        ])
      ) {
        throw new ForbiddenException(
          'Set a new password before opening the clinic workspace.',
        );
      }
    }
    if (user.role === 'PATIENT') {
      const account = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { patient: { select: { archivedAt: true } } },
      });
      if (!account?.patient || account.patient.archivedAt)
        throw new UnauthorizedException('Account is unavailable.');
    }
    if (
      payload.purpose === 'session' &&
      payload.startedAt !== undefined &&
      payload.iat !== undefined &&
      now - payload.iat >= 60 &&
      !user.temporaryPasswordExpiresAt
    ) {
      const response = context.switchToHttp().getResponse<Response>();
      if (response.locals.trustedSessionActivity) {
        const renewed = await issueSession(
          this.jwt,
          {
            sub: user.id,
            sessionVersion: user.sessionVersion,
            mfa: payload.mfa === true,
          },
          { startedAt: payload.startedAt },
        );
        setSessionCookie(response, renewed);
      }
    }
    request.user = { sub: user.id, ...user };
    return true;
  }
}
