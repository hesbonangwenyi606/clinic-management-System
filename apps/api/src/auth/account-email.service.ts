import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { AuthEmailPurpose, Prisma, User } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { auditContext } from '../prisma/audit-event';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword, validateNewPassword } from './password-policy';

const nodemailer = require('nodemailer') as typeof import('nodemailer');
const invalid = () =>
  new BadRequestException('This account link is invalid or expired.');
export const tokenDigest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const accountAvailable = {
  active: true,
  OR: [{ patientId: null }, { patient: { is: { archivedAt: null } } }],
} satisfies Prisma.UserWhereInput;
const subjects: Record<AuthEmailPurpose, string> = {
  INVITATION: 'Activate your Clinic CMS account',
  VERIFY: 'Verify your Clinic CMS email address',
  RESET: 'Reset your Clinic CMS password',
};

export function smtpConfiguration() {
  const {
    SMTP_HOST: host,
    SMTP_FROM: from,
    SMTP_USER: user,
    SMTP_PASSWORD: pass,
    APP_PUBLIC_URL,
  } = process.env;
  if (!host || !from || !APP_PUBLIC_URL || Boolean(user) !== Boolean(pass))
    return null;
  const url = new URL(APP_PUBLIC_URL);
  const local = process.env.SMTP_LOCAL_CAPTURE === 'true';
  const production = process.env.NODE_ENV === 'production';
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw Error('APP_PUBLIC_URL must be a trusted HTTP(S) application URL.');
  if (
    production &&
    (local ||
      url.protocol !== 'https:' ||
      ['mailpit', 'mailhog', 'localhost', '127.0.0.1'].includes(
        host.toLowerCase(),
      ))
  )
    throw Error(
      'Production email requires HTTPS links and a non-capture SMTP host.',
    );
  if (
    local &&
    (user ||
      !['mailpit', 'mailhog', 'localhost', '127.0.0.1'].includes(
        host.toLowerCase(),
      ))
  )
    throw Error(
      'Local mail capture requires a local SMTP host without credentials.',
    );
  const secure = process.env.SMTP_SECURE !== 'false' && !local;
  const port = Number(
    process.env.SMTP_PORT ?? (local ? 1025 : secure ? 465 : 587),
  );
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('SMTP_PORT must be a valid port.');
  return {
    from,
    url,
    options: {
      host,
      port,
      secure,
      requireTLS: !secure && !local,
      ...(user && pass ? { auth: { user, pass } } : {}),
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    },
  };
}

@Injectable()
export class AccountEmailService {
  private readonly logger = new Logger(AccountEmailService.name);
  constructor(private readonly db: PrismaService) {}

  async sendLink(
    user: Pick<User, 'id' | 'email' | 'pendingEmail' | 'sessionVersion'>,
    purpose: AuthEmailPurpose,
  ) {
    const config = smtpConfiguration();
    if (!config) {
      this.logger.warn(
        'Account email is unavailable. Check SMTP and APP_PUBLIC_URL.',
      );
      return false;
    }
    const token = randomBytes(32).toString('base64url');
    const email =
      purpose === 'VERIFY' ? (user.pendingEmail ?? user.email) : user.email;
    const minutes = purpose === 'INVITATION' ? 1440 : 30;
    const data = {
      digest: tokenDigest(token),
      email,
      sessionVersion: user.sessionVersion,
      expiresAt: new Date(Date.now() + minutes * 60_000),
    };
    await this.db.$transaction(async (tx) => {
      await tx.authEmailToken.upsert({
        where: { userId_purpose: { userId: user.id, purpose } },
        create: { userId: user.id, purpose, ...data },
        update: data,
      });
      await tx.auditLog.create({
        data: {
          ...auditContext('SYSTEM'),
          action: `AUTH_${purpose}_LINK_ISSUED`,
          entityType: 'User',
          entityId: user.id,
        },
      });
    });
    const link = new URL(config.url);
    link.hash = new URLSearchParams({
      auth: purpose.toLowerCase(),
      token,
    }).toString();
    const escapedLink = link.href
      .replaceAll('&', '&amp;')
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
    return this.deliver(
      email,
      subjects[purpose],
      `Clinic CMS: ${subjects[purpose]}\n\n${link.href}\n\nThis link expires in ${minutes} minutes. If you did not expect it, ignore this email or contact the clinic.`,
      `<h1>Clinic CMS</h1><p><a href="${escapedLink}">${subjects[purpose]}</a></p><p>This link expires in ${minutes} minutes. If unexpected, ignore this email or contact the clinic.</p>`,
    );
  }

  async request(email: string, purpose: AuthEmailPurpose) {
    const address = email.trim().toLowerCase();
    const user = await this.db.user.findFirst({
      where: {
        AND: [
          accountAvailable,
          purpose === 'VERIFY'
            ? {
                OR: [
                  { email: address, pendingEmail: null },
                  { pendingEmail: address },
                ],
              }
            : { email: address },
        ],
      },
    });
    if (!user) return;
    if (
      purpose === 'RESET' &&
      (!user.emailVerifiedAt || user.invitationPending)
    )
      return;
    if (purpose === 'INVITATION' && !user.invitationPending) return;
    if (
      purpose === 'VERIFY' &&
      (user.invitationPending || (user.emailVerifiedAt && !user.pendingEmail))
    )
      return;
    await this.sendLink(user, purpose);
  }

  queue(email: string, purpose: AuthEmailPurpose) {
    setImmediate(
      () =>
        void this.request(email, purpose).catch(() => {
          this.logger.warn('An account email request could not be processed.');
        }),
    );
  }

  async consume(purpose: AuthEmailPurpose, token: string, password?: string) {
    if (purpose !== 'VERIFY') validateNewPassword(password ?? '');
    const digest = tokenDigest(token);
    const link = await this.db.authEmailToken.findUnique({
      where: { digest },
      include: { user: true },
    });
    if (!link || link.purpose !== purpose || link.expiresAt <= new Date())
      throw invalid();
    const user = link.user;
    if (
      link.sessionVersion !== user.sessionVersion ||
      link.email !==
        (purpose === 'VERIFY'
          ? (user.pendingEmail ?? user.email)
          : user.email) ||
      (purpose === 'INVITATION' && !user.invitationPending) ||
      (purpose === 'VERIFY' && user.invitationPending) ||
      (purpose === 'RESET' && (!user.emailVerifiedAt || user.invitationPending))
    )
      throw invalid();
    const passwordHash =
      purpose === 'VERIFY' ? undefined : await hashPassword(password!);
    await this.db.$transaction(async (tx) => {
      const consumed = await tx.authEmailToken.deleteMany({
        where: { digest, purpose, expiresAt: { gt: new Date() } },
      });
      if (!consumed.count) throw invalid();
      const changed = await tx.user
        .updateMany({
          where: {
            ...accountAvailable,
            id: user.id,
            sessionVersion: link.sessionVersion,
            email: user.email,
            pendingEmail: user.pendingEmail,
          },
          data: {
            sessionVersion: { increment: 1 },
            ...(purpose !== 'RESET' ? { emailVerifiedAt: new Date() } : {}),
            ...(purpose === 'VERIFY' && user.pendingEmail
              ? { email: link.email, pendingEmail: null }
              : {}),
            ...(passwordHash
              ? {
                  passwordHash,
                  invitationPending: false,
                  temporaryPasswordExpiresAt: null,
                  temporaryPasswordClaimedAt: null,
                  temporaryPasswordFailures: 0,
                }
              : {}),
          },
        })
        .catch((error: unknown) => {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          )
            throw new ConflictException(
              'This email change can no longer be completed.',
            );
          throw error;
        });
      if (!changed.count) throw invalid();
      await tx.auditLog.create({
        data: {
          ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
          userId: user.id,
          entityId: user.id,
          entityType: 'User',
          action:
            purpose === 'RESET'
              ? 'AUTH_PASSWORD_RESET'
              : purpose === 'VERIFY'
                ? 'AUTH_EMAIL_VERIFIED'
                : 'AUTH_ACTIVATED',
        },
      });
    });
    if (passwordHash && purpose === 'RESET')
      await this.passwordChanged(user.email);
  }

  async passwordChanged(email: string) {
    await this.deliver(
      email,
      'Your Clinic CMS password changed',
      'Your Clinic CMS password was changed. Contact the clinic if you did not make this change.',
      '<h1>Clinic CMS</h1><p>Your password was changed. Contact the clinic if you did not make this change.</p>',
    );
  }

  private async deliver(
    email: string,
    subject: string,
    text: string,
    html: string,
  ) {
    try {
      const config = smtpConfiguration();
      if (!config) return false;
      const transport = nodemailer.createTransport(config.options);
      try {
        await transport.sendMail({
          from: config.from,
          to: email,
          subject,
          text,
          html,
        });
        return true;
      } finally {
        transport.close();
      }
    } catch {
      this.logger.warn('Account email could not be delivered.');
      return false;
    }
  }
}
