import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { staffMenusFor, WORKSPACE_DESTINATIONS } from '@cms/access';
import { type RoleMenuDefault, type User, type UserRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { backgroundEmailEnabled } from './account-email-outbox';
import { AccountEmailService, tokenDigest } from './account-email.service';
import { limitAccount } from './auth-rate-limit';
import { DistributedThrottler } from '../redis/distributed-throttler';
import {
  acceptedTotpStep,
  newTotpSecret,
  openSecret,
  privileged,
  sealSecret,
} from './mfa';
import { TEMPORARY_PASSWORD_MAX_FAILURES } from './temporary-password';
import {
  hashPassword,
  validateNewPassword,
  verifyPassword,
} from './password-policy';
import { issueSession } from './session';
import { validateProfilePhoto } from './profile-photo';
import { PrismaService } from '../prisma/prisma.service';
import { auditContext } from '../prisma/audit-event';
type Challenge = {
  purpose: string;
  sub: string;
  sessionVersion: number;
  nonce: string;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly email: AccountEmailService = new AccountEmailService(
      prisma,
    ),
    private readonly limiter?: DistributedThrottler,
  ) {}

  async signIn(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    const matches = await verifyPassword(password, user?.passwordHash);
    if (user?.active && user.temporaryPasswordExpiresAt) {
      if (!matches) {
        await this.prisma.user.updateMany({
          where: {
            id: user.id,
            active: true,
            sessionVersion: user.sessionVersion,
            temporaryPasswordExpiresAt: { gt: new Date() },
            temporaryPasswordFailures: { lt: TEMPORARY_PASSWORD_MAX_FAILURES },
          },
          data: { temporaryPasswordFailures: { increment: 1 } },
        });
      } else if (
        user.temporaryPasswordExpiresAt.getTime() <= Date.now() ||
        user.temporaryPasswordFailures >= TEMPORARY_PASSWORD_MAX_FAILURES
      ) {
        throw new UnauthorizedException(
          'Temporary password expired or locked. Ask an administrator for a new one.',
        );
      }
    }
    if (!user || !user.active || user.invitationPending || !matches) {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    if (user.patientId) {
      const patient = await this.prisma.patient.findUnique({
        where: { id: user.patientId },
        select: { archivedAt: true },
      });
      if (!patient || patient.archivedAt)
        throw new UnauthorizedException('Account is unavailable.');
    }
    if (user.temporaryPasswordExpiresAt) {
      const claimed = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          active: true,
          sessionVersion: user.sessionVersion,
          temporaryPasswordClaimedAt: null,
          temporaryPasswordExpiresAt: { gt: new Date() },
          temporaryPasswordFailures: { lt: TEMPORARY_PASSWORD_MAX_FAILURES },
        },
        data: { temporaryPasswordClaimedAt: new Date() },
      });
      if (!claimed.count)
        throw new UnauthorizedException(
          'Temporary password already used. Ask an administrator for a new one.',
        );
    }
    if (user.passwordHash.startsWith('$2')) {
      const passwordHash = await hashPassword(password);
      const upgraded = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          passwordHash: user.passwordHash,
          sessionVersion: user.sessionVersion,
          active: true,
        },
        data: { passwordHash },
      });
      if (!upgraded.count) throw new UnauthorizedException('Sign in again.');
    }
    if (privileged(user)) {
      const setupKey = user.mfaEnrolledAt ? undefined : newTotpSecret();
      const nonce = randomBytes(32).toString('base64url');
      const started = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          active: true,
          invitationPending: false,
          sessionVersion: user.sessionVersion,
        },
        data: {
          mfaChallengeHash: tokenDigest(nonce),
          ...(setupKey ? { mfaSecret: sealSecret(user.id, setupKey) } : {}),
        },
      });
      if (!started.count) throw new UnauthorizedException('Sign in again.');
      const challenge = await this.jwt.signAsync(
        {
          purpose: 'mfa',
          sub: user.id,
          sessionVersion: user.sessionVersion,
          nonce,
        },
        { expiresIn: '5m' },
      );
      return { challenge, setupKey };
    }
    return this.session(user, false);
  }

  async completeMfa(challenge: string, code: string) {
    let payload: Challenge;
    try {
      payload = await this.jwt.verifyAsync<Challenge>(challenge);
    } catch {
      throw new UnauthorizedException(
        'The sign-in challenge is invalid or expired.',
      );
    }
    const invalid = () =>
      new UnauthorizedException('The sign-in challenge or code is invalid.');
    if (payload.purpose !== 'mfa' || !payload.nonce) throw invalid();
    if (this.limiter)
      await this.limiter.limitAccount('mfa', payload.sub, 8, 300_000);
    else limitAccount('mfa', payload.sub, 8, 300_000);
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    const challengeHash = tokenDigest(payload.nonce);
    if (
      !user?.active ||
      user.invitationPending ||
      !privileged(user) ||
      user.sessionVersion !== payload.sessionVersion ||
      user.mfaChallengeHash !== challengeHash ||
      !user.mfaSecret ||
      (user.temporaryPasswordExpiresAt &&
        user.temporaryPasswordExpiresAt <= new Date())
    )
      throw invalid();
    const step = acceptedTotpStep(openSecret(user.id, user.mfaSecret), code);
    const recoveryHash = tokenDigest(code.toLowerCase().replaceAll('-', ''));
    const recovery =
      !!user.mfaEnrolledAt && user.mfaRecoveryHashes.includes(recoveryHash);
    if (!recovery && (step === null || step <= (user.mfaLastStep ?? -1)))
      throw invalid();
    const recoveryCodes = user.mfaEnrolledAt
      ? undefined
      : Array.from({ length: 10 }, () => randomBytes(12).toString('hex'));
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          active: true,
          sessionVersion: user.sessionVersion,
          mfaChallengeHash: challengeHash,
        },
        data: {
          mfaChallengeHash: null,
          ...(recovery
            ? {
                mfaRecoveryHashes: user.mfaRecoveryHashes.filter(
                  (value) => value !== recoveryHash,
                ),
              }
            : { mfaLastStep: step }),
          ...(recoveryCodes
            ? {
                mfaEnrolledAt: new Date(),
                mfaRecoveryHashes: recoveryCodes.map(tokenDigest),
              }
            : {}),
        },
      });
      if (!changed.count) throw invalid();
      await tx.auditLog.create({
        data: {
          ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
          userId: user.id,
          entityId: user.id,
          entityType: 'User',
          action: recoveryCodes
            ? 'AUTH_MFA_ENROLLED'
            : recovery
              ? 'AUTH_MFA_RECOVERY'
              : 'AUTH_MFA_VERIFIED',
        },
      });
    });
    return { ...(await this.session(user, true)), recoveryCodes };
  }

  async resetMfa(id: string, password: string, recoveryCode: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    const digest = tokenDigest(recoveryCode.toLowerCase().replaceAll('-', ''));
    if (
      !user?.active ||
      !user.mfaEnrolledAt ||
      !user.mfaRecoveryHashes.includes(digest) ||
      !(await verifyPassword(password, user.passwordHash))
    )
      throw new UnauthorizedException(
        'Password or recovery code is incorrect.',
      );
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: {
          id,
          active: true,
          sessionVersion: user.sessionVersion,
          mfaRecoveryHashes: { has: digest },
        },
        data: {
          mfaSecret: null,
          mfaEnrolledAt: null,
          mfaChallengeHash: null,
          mfaLastStep: null,
          mfaRecoveryHashes: [],
          sessionVersion: { increment: 1 },
        },
      });
      if (!changed.count)
        throw new ConflictException('Account changed. Sign in again.');
      await tx.auditLog.create({
        data: {
          ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
          userId: id,
          entityId: id,
          entityType: 'User',
          action: 'AUTH_MFA_RESET',
        },
      });
    });
  }

  private async session(user: User, mfa: boolean) {
    await this.prisma.auditLog.create({
      data: {
        ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
        userId: user.id,
        action: 'AUTH_LOGIN',
        entityType: 'User',
        entityId: user.id,
      },
    });

    const session = await issueSession(
      this.jwt,
      { sub: user.id, mfa, sessionVersion: user.sessionVersion },
      { temporary: Boolean(user.temporaryPasswordExpiresAt) },
    );
    return {
      ...session,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        additionalRoles: user.additionalRoles,
        ...(await this.resolveWorkspaceMenus(user)),
        profilePhoto: user.profilePhoto,
        mustChangePassword: Boolean(user.temporaryPasswordExpiresAt),
      },
    };
  }

  async signOut(token?: string) {
    if (!token) return;
    let payload: { sub: string; sessionVersion?: number; purpose?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      return;
    }
    if (!payload.sub || (payload.purpose && payload.purpose !== 'session'))
      return;
    await this.prisma.$transaction(async (tx) => {
      const [account] = await tx.user.updateManyAndReturn({
        where: { id: payload.sub, sessionVersion: payload.sessionVersion ?? 0 },
        data: { sessionVersion: { increment: 1 } },
        select: { id: true, role: true },
      });
      if (account)
        await tx.auditLog.create({
          data: {
            ...auditContext(
              account.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE',
            ),
            userId: account.id,
            action: 'AUTH_LOGOUT',
            entityType: 'User',
            entityId: account.id,
          },
        });
    });
  }

  async changePassword(
    id: string,
    currentPassword: string,
    password: string,
    profilePhoto?: string | null,
  ) {
    validateNewPassword(password);
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (
      !user?.active ||
      !(await verifyPassword(currentPassword, user.passwordHash))
    )
      throw new UnauthorizedException('Current password is incorrect.');
    if (
      user.temporaryPasswordExpiresAt &&
      (user.temporaryPasswordExpiresAt.getTime() <= Date.now() ||
        user.temporaryPasswordFailures >= TEMPORARY_PASSWORD_MAX_FAILURES)
    ) {
      throw new UnauthorizedException('Temporary password expired or locked.');
    }
    const photo =
      profilePhoto === undefined
        ? {}
        : { profilePhoto: validateProfilePhoto(profilePhoto) };
    if (await verifyPassword(password, user.passwordHash))
      throw new BadRequestException('Choose a different password.');
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: {
          id,
          active: true,
          passwordHash: user.passwordHash,
          sessionVersion: user.sessionVersion,
          ...(user.temporaryPasswordExpiresAt
            ? {
                temporaryPasswordExpiresAt: { gt: new Date() },
                temporaryPasswordFailures: {
                  lt: TEMPORARY_PASSWORD_MAX_FAILURES,
                },
              }
            : {}),
        },
        data: {
          passwordHash,
          temporaryPasswordExpiresAt: null,
          temporaryPasswordClaimedAt: null,
          temporaryPasswordFailures: 0,
          sessionVersion: { increment: 1 },
          ...photo,
        },
      });
      if (!changed.count)
        throw new ConflictException('Account changed. Sign in and try again.');
      await tx.auditLog.create({
        data: {
          ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
          userId: id,
          action: 'AUTH_PASSWORD_CHANGED',
          entityType: 'User',
          entityId: id,
        },
      });
      if (backgroundEmailEnabled() && user.emailVerifiedAt)
        await this.email.queuePasswordChanged(tx, user);
    });
    if (!backgroundEmailEnabled() && user.emailVerifiedAt)
      await this.email.passwordChanged(user.email);
  }

  async updateProfile(userId: string, photo: string | null) {
    const profilePhoto = validateProfilePhoto(photo);
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.user.update({
        where: { id: userId },
        data: { profilePhoto },
        select: { role: true, profilePhoto: true },
      });
      await tx.auditLog.create({
        data: {
          ...auditContext(account.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
          userId,
          action: 'AUTH_PROFILE_UPDATED',
          entityType: 'User',
          entityId: userId,
          changedFields: ['profilePhoto'],
        },
      });
      return { profilePhoto: account.profilePhoto };
    });
  }

  async getActiveUser(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, active: true },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        additionalRoles: true,
        menuItems: true,
        profilePhoto: true,
        temporaryPasswordExpiresAt: true,
      },
    });
    if (!user) throw new UnauthorizedException('Account is unavailable.');
    const { temporaryPasswordExpiresAt, ...profile } = user;
    return {
      ...profile,
      ...(await this.resolveWorkspaceMenus(user)),
      mustChangePassword: Boolean(temporaryPasswordExpiresAt),
    };
  }

  private async resolveWorkspaceMenus(user: {
    role: UserRole;
    additionalRoles: UserRole[];
    menuItems: unknown;
  }) {
    if (user.role === 'PATIENT') return { menuItems: user.menuItems };
    const roles = [user.role, ...user.additionalRoles];
    const [workspace, defaults] = await Promise.all([
      this.prisma.workspaceMenuDefault.findUnique({ where: { id: 1 } }),
      user.menuItems == null && user.role !== 'SUPER_ADMIN'
        ? this.prisma.roleMenuDefault.findMany({
            where: { role: { in: roles } },
          })
        : ([] as RoleMenuDefault[]),
    ]);
    const individual = Array.isArray(user.menuItems)
      ? staffMenusFor(roles, user.menuItems)
      : defaults.length
        ? [
            ...new Set(
              roles.flatMap((role) =>
                staffMenusFor(
                  role,
                  defaults.find((item) => item.role === role)?.menuItems,
                ),
              ),
            ),
          ]
        : null;
    const menuItems = workspace
      ? (individual ?? staffMenusFor(roles)).filter((key) =>
          workspace.menuItems.includes(key),
        )
      : individual;
    const visibleMenus = menuItems ?? staffMenusFor(roles);
    return {
      menuItems,
      menuLabels: workspace?.labels ?? {},
      menuShortcuts: Array.isArray(workspace?.shortcuts)
        ? workspace.shortcuts.filter(
            (shortcut) =>
              shortcut &&
              typeof shortcut === 'object' &&
              !Array.isArray(shortcut) &&
              typeof shortcut.target === 'string' &&
              (visibleMenus.includes(shortcut.target) ||
                (Object.hasOwn(WORKSPACE_DESTINATIONS, shortcut.target) &&
                  WORKSPACE_DESTINATIONS[shortcut.target].some((menu) =>
                    visibleMenus.includes(menu),
                  ))),
          )
        : [],
    };
  }
}
