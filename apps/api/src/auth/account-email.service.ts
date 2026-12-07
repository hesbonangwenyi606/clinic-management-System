import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import {
  AuthEmailOutbox,
  AuthEmailPurpose,
  Prisma,
  User,
} from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { auditContext, requestCorrelation } from '../prisma/audit-event';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword, validateNewPassword } from './password-policy';

import {
  accountEmailKey,
  backgroundEmailEnabled,
  readEmailWork,
  writeEmailWork,
} from './account-email-outbox';

type LinkAccount = Pick<
  User,
  'id' | 'email' | 'pendingEmail' | 'sessionVersion'
>;
const linkAccountSelect = {
  id: true,
  email: true,
  pendingEmail: true,
  sessionVersion: true,
  invitationPending: true,
  emailVerifiedAt: true,
} satisfies Prisma.UserSelect;
type EligibleLinkAccount = Prisma.UserGetPayload<{
  select: typeof linkAccountSelect;
}>;
const maxAttempts = 6;
const claimDurationMs = 120_000;
const requestLifetimeMs = 10 * 60_000;
const noticeLifetimeMs = 60 * 60_000;
const expiryMinutes = (purpose: AuthEmailPurpose) =>
  purpose === 'INVITATION' ? 1440 : 30;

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
export class AccountEmailService implements OnModuleInit {
  private readonly logger = new Logger(AccountEmailService.name);
  constructor(private readonly db: PrismaService) {}

  onModuleInit() {
    if (backgroundEmailEnabled() && smtpConfiguration()) accountEmailKey();
  }

  async sendLink(user: LinkAccount, purpose: AuthEmailPurpose) {
    if (!smtpConfiguration()) {
      this.logger.warn(
        'Account email is unavailable. Check SMTP and APP_PUBLIC_URL.',
      );
      return false;
    }
    if (backgroundEmailEnabled()) {
      return this.db.$transaction((tx) => this.queueLink(tx, user, purpose));
    }
    const link = await this.db.$transaction((tx) =>
      this.issue(tx, user, purpose),
    );
    return this.deliverLink(link.email, purpose, link.token);
  }

  async queueLink(
    tx: Prisma.TransactionClient,
    user: LinkAccount,
    purpose: AuthEmailPurpose,
  ) {
    if (!smtpConfiguration()) return false;
    const { email, token, expiresAt } = await this.issue(tx, user, purpose);
    await writeEmailWork(
      tx,
      { kind: 'LINK', purpose, userId: user.id, expiresAt },
      { email, token },
    );
    return true;
  }

  async queuePasswordChanged(
    tx: Prisma.TransactionClient,
    user: Pick<User, 'id' | 'email'>,
  ) {
    if (!smtpConfiguration()) return;
    await writeEmailWork(
      tx,
      {
        kind: 'PASSWORD_CHANGED',
        purpose: null,
        userId: user.id,
        expiresAt: new Date(Date.now() + noticeLifetimeMs),
      },
      { email: user.email },
    );
  }

  private async issue(
    tx: Prisma.TransactionClient,
    user: LinkAccount,
    purpose: AuthEmailPurpose,
  ) {
    const token = randomBytes(32).toString('base64url');
    const email =
      purpose === 'VERIFY' ? (user.pendingEmail ?? user.email) : user.email;
    const expiresAt = new Date(Date.now() + expiryMinutes(purpose) * 60_000);
    const data = {
      digest: tokenDigest(token),
      email,
      sessionVersion: user.sessionVersion,
      expiresAt,
    };
    await tx.authEmailToken.upsert({
      where: { userId_purpose: { userId: user.id, purpose } },
      create: { userId: user.id, purpose, ...data },
      update: data,
    });
    await tx.auditLog.create({
      select: { id: true },
      data: {
        ...auditContext('SYSTEM'),
        action: `AUTH_${purpose}_LINK_ISSUED`,
        entityType: 'User',
        entityId: user.id,
      },
    });
    return { email, token, expiresAt };
  }

  private eligible(user: EligibleLinkAccount, purpose: AuthEmailPurpose) {
    if (purpose === 'RESET')
      return !!user.emailVerifiedAt && !user.invitationPending;
    if (purpose === 'INVITATION') return user.invitationPending;
    return (
      !user.invitationPending && (!user.emailVerifiedAt || !!user.pendingEmail)
    );
  }

  private async findRequestAccount(
    db: Prisma.TransactionClient,
    address: string,
    purpose: AuthEmailPurpose,
  ) {
    const user = await db.user.findFirst({
      select: linkAccountSelect,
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
    return user && this.eligible(user, purpose) ? user : null;
  }

  async request(email: string, purpose: AuthEmailPurpose) {
    const user = await this.findRequestAccount(
      this.db,
      email.trim().toLowerCase(),
      purpose,
    );
    if (user) await this.sendLink(user, purpose);
  }

  async queue(email: string, purpose: AuthEmailPurpose) {
    if (backgroundEmailEnabled()) {
      if (smtpConfiguration()) {
        await writeEmailWork(
          this.db,
          {
            kind: 'REQUEST',
            purpose,
            userId: null,
            expiresAt: new Date(Date.now() + requestLifetimeMs),
          },
          { email: email.trim().toLowerCase() },
        );
      }
      return;
    }
    setImmediate(
      () =>
        void this.request(email, purpose).catch(() => {
          this.logger.warn('An account email request could not be processed.');
        }),
    );
  }

  async processPending(limit = 4) {
    if (!backgroundEmailEnabled()) return;
    if (!Number.isInteger(limit) || limit < 1 || limit > 20)
      throw new Error('Email work batch must be between 1 and 20.');
    const now = new Date();
    const expired = await this.db.authEmailOutbox.findMany({
      where: { expiresAt: { lte: now }, availableAt: { lte: now } },
      select: { id: true },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      take: 50,
    });
    if (expired.length) {
      await this.db.authEmailOutbox.deleteMany({
        where: {
          id: { in: expired.map(({ id }) => id) },
          expiresAt: { lte: now },
          availableAt: { lte: now },
        },
      });
    }
    const due = await this.db.authEmailOutbox.findMany({
      where: {
        finishedAt: null,
        availableAt: { lte: now },
        expiresAt: { gt: now },
      },
      orderBy: [{ availableAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    for (const work of due) {
      const claimId = randomUUID();
      const startedAt = new Date();
      const where = { id: work.id, claimId };
      const claim = await this.db.authEmailOutbox.updateMany({
        where: {
          id: work.id,
          attempts: work.attempts,
          finishedAt: null,
          availableAt: { lte: startedAt },
          expiresAt: { gt: startedAt },
        },
        data: {
          claimId,
          availableAt: new Date(startedAt.getTime() + claimDurationMs),
          attempts: { increment: 1 },
        },
      });
      if (!claim.count) continue;
      try {
        if (work.attempts >= maxAttempts)
          throw new Error('Account email retries exhausted.');
        const process = () => this.processOne(work, claimId);
        await (work.correlationId
          ? requestCorrelation.run(work.correlationId, process)
          : process());
        await this.db.authEmailOutbox.updateMany({
          where,
          data: { finishedAt: new Date(), sealed: null, claimId: null },
        });
      } catch {
        const attempts = work.attempts + 1;
        const failed = attempts >= maxAttempts;
        await this.db.authEmailOutbox.updateMany({
          where,
          data: failed
            ? { finishedAt: new Date(), sealed: null, claimId: null, failed }
            : {
                availableAt: new Date(Date.now() + 5_000 * 2 ** work.attempts),
                claimId: null,
              },
        });
        if (failed) {
          this.logger.warn({
            message: 'Account email retries exhausted.',
            correlationId: work.correlationId,
          });
        }
      }
    }
  }

  private async processOne(work: AuthEmailOutbox, claimId: string) {
    if (!work.sealed) throw new Error('Account email payload unavailable.');
    const { email, token } = readEmailWork(work.id, work.sealed);
    if (work.kind === 'REQUEST' && work.purpose) {
      const purpose = work.purpose;
      await this.db.$transaction(async (tx) => {
        // Fence issuance so reclaimed work can never create a second token.
        const finished = await tx.authEmailOutbox.updateMany({
          where: { id: work.id, claimId, expiresAt: { gt: new Date() } },
          data: { finishedAt: new Date(), sealed: null, claimId: null },
        });
        if (!finished.count) return;
        const user = await this.findRequestAccount(tx, email, purpose);
        if (user && !(await this.queueLink(tx, user, purpose)))
          throw new Error('Account email configuration is unavailable.');
      });
      return;
    }
    if (!work.userId || work.expiresAt <= new Date()) return;
    const user = await this.db.user.findFirst({
      where: { ...accountAvailable, id: work.userId },
      select: linkAccountSelect,
    });
    if (!user) return;
    if (work.kind === 'PASSWORD_CHANGED') {
      if (email === user.email && !(await this.passwordChanged(email)))
        throw new Error('Account email submission failed.');
      return;
    }
    if (!work.purpose || !token || !this.eligible(user, work.purpose)) return;
    const link = await this.db.authEmailToken.findUnique({
      where: { userId_purpose: { userId: user.id, purpose: work.purpose } },
    });
    if (
      !link ||
      link.expiresAt <= new Date() ||
      link.sessionVersion !== user.sessionVersion ||
      link.email !== email ||
      email !==
        (work.purpose === 'VERIFY'
          ? (user.pendingEmail ?? user.email)
          : user.email) ||
      link.digest !== tokenDigest(token)
    )
      return;
    if (!(await this.deliverLink(email, work.purpose, token, link.expiresAt)))
      throw new Error('Account email submission failed.');
  }

  private async deliverLink(
    email: string,
    purpose: AuthEmailPurpose,
    token: string,
    expiresAt?: Date,
  ) {
    const config = smtpConfiguration();
    if (!config) return false;
    const minutes = expiresAt
      ? Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 60_000))
      : expiryMinutes(purpose);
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
      if (backgroundEmailEnabled() && purpose === 'RESET')
        await this.queuePasswordChanged(tx, user);
    });
    if (!backgroundEmailEnabled() && passwordHash && purpose === 'RESET')
      await this.passwordChanged(user.email);
  }

  async passwordChanged(email: string) {
    return this.deliver(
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
        const result = await transport.sendMail({
          from: config.from,
          to: { name: '', address: email },
          subject,
          text,
          html,
        });
        return result.accepted.length > 0;
      } finally {
        transport.close();
      }
    } catch {
      this.logger.warn('Account email could not be delivered.');
      return false;
    }
  }
}
