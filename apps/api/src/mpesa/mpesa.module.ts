import { auditContext, requestCorrelation } from '../prisma/audit-event';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  ForbiddenException,
  Injectable,
  Logger,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  isUUID,
  IsDefined,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreatePatientDto } from '../patients/dto/create-patient.dto';
import {
  duplicatePatientIdNumber,
  normalizePatientIdNumber,
} from '../patients/patient-id-number';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { MpesaAttempt, Prisma, UserRole } from '@prisma/client';
import { canPerform, rolesFor } from '@cms/access';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser } from '../auth/current-user.decorator';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import {
  ApplyEvidenceDto,
  AssociatePatientDto,
  ProviderEvidenceDto,
  ReviewReason,
} from './reconciliation.dto';

class StartDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreatePatientDto)
  patient!: CreatePatientDto;
  @IsOptional() @IsUUID() operationId?: string;
  @IsInt() @Min(1) @Max(150000) amount!: number;
  @IsString() @Matches(/^(?:\+?254|0)[17]\d{8}$/) phone!: string;
}
const endpoint = 'https://sandbox.safaricom.co.ke';
const unresolvedStatuses = [
  'INITIATING',
  'PENDING',
  'AWAITING_RECEIPT',
  'UNKNOWN',
  'VERIFIED_PENDING_POSTING',
];
const terminalFailureStatuses = ['FAILED', 'CANCELLED'];
const callbackStatuses = [...unresolvedStatuses, ...terminalFailureStatuses];
const statusProjection = { id: true, status: true, message: true } as const;
const statusCheckInterval = 15_000;
const workerBatchSize = 2;
const workerClaimMs = 60_000;
const staleCheckoutMs = 24 * 60 * 60 * 1000;
const registrationRequiresReview =
  'Payment verified. Registration requires reconciliation. Do not resend.';
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const timestamp = () =>
  new Date(Date.now() + 3 * 3600000)
    .toISOString()
    .replace(/[-:TZ.]/g, '')
    .slice(0, 14);

@Injectable()
export class MpesaService {
  constructor(private readonly db: PrismaService) {}
  private config() {
    const {
      MPESA_ENVIRONMENT,
      MPESA_CONSUMER_KEY,
      MPESA_CONSUMER_SECRET,
      MPESA_SHORTCODE,
      MPESA_PASSKEY,
      MPESA_CALLBACK_URL,
    } = process.env;
    if (
      process.env.NODE_ENV === 'production' ||
      MPESA_ENVIRONMENT !== 'sandbox' ||
      !MPESA_CONSUMER_KEY ||
      !MPESA_CONSUMER_SECRET ||
      !MPESA_SHORTCODE ||
      !MPESA_PASSKEY
    )
      throw new ServiceUnavailableException(
        'M-Pesa sandbox is not configured.',
      );
    if (!MPESA_CALLBACK_URL)
      throw new ServiceUnavailableException(
        'M-Pesa needs a public HTTPS callback URL before it can send a payment prompt.',
      );
    let callback: URL;
    try {
      callback = new URL(MPESA_CALLBACK_URL);
    } catch {
      throw new ServiceUnavailableException('M-Pesa callback URL is invalid.');
    }
    if (
      callback.protocol !== 'https:' ||
      callback.search ||
      callback.hash ||
      !callback.pathname
        .replace(/\/$/, '')
        .endsWith('/api/v1/mpesa/callback') ||
      !/^\d{5,10}$/.test(MPESA_SHORTCODE)
    )
      throw new ServiceUnavailableException(
        'M-Pesa sandbox settings are invalid.',
      );
    return {
      key: MPESA_CONSUMER_KEY,
      secret: MPESA_CONSUMER_SECRET,
      shortcode: MPESA_SHORTCODE,
      passkey: MPESA_PASSKEY,
      callback: callback.toString().replace(/\/$/, ''),
    };
  }
  private async token(c: ReturnType<MpesaService['config']>) {
    let response: Response;
    try {
      response = await fetch(
        `${endpoint}/oauth/v1/generate?grant_type=client_credentials`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${c.key}:${c.secret}`).toString('base64')}`,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'The clinic API could not reach M-Pesa sandbox. Check the API server’s internet access and try again.',
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ServiceUnavailableException(
        'M-Pesa sandbox refused authentication. Ask an administrator to check the Daraja sandbox consumer key and secret.',
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        `M-Pesa sandbox could not issue a token (HTTP ${response.status}). Try again later.`,
      );
    }
    const body = (await response.json().catch(() => null)) as {
      access_token?: unknown;
    } | null;
    if (typeof body?.access_token !== 'string' || !body.access_token.trim()) {
      throw new ServiceUnavailableException(
        'M-Pesa sandbox returned an invalid authentication response. Try again later.',
      );
    }
    return body.access_token;
  }
  fee() {
    const amount = Number(process.env.MPESA_CONSULTATION_FEE_KES);
    return {
      amount:
        process.env.NODE_ENV !== 'production' &&
        process.env.MPESA_ENVIRONMENT === 'sandbox' &&
        Number.isInteger(amount) &&
        amount >= 1 &&
        amount <= 150_000
          ? amount
          : null,
    };
  }
  async start(data: StartDto, user: AuthenticatedUser) {
    const c = this.config();
    const phone = data.phone.startsWith('0')
      ? `254${data.phone.slice(1)}`
      : data.phone.replace(/^\+/, '');
    const pendingPatient = JSON.parse(
      JSON.stringify(data.patient),
    ) as Prisma.InputJsonObject;
    const requestHash = digest(
      JSON.stringify([
        data.amount,
        phone,
        Object.entries(pendingPatient).sort(([a], [b]) => a.localeCompare(b)),
      ]),
    );
    const operation = data.operationId
      ? { createdById: user.sub, operationId: data.operationId }
      : undefined;
    const replay = async () => {
      if (!operation) return null;
      const existing = await this.db.mpesaAttempt.findUnique({
        where: { createdById_operationId: operation },
        select: { ...statusProjection, requestHash: true },
      });
      if (!existing) return null;
      if (existing.requestHash !== requestHash)
        throw new ConflictException(
          'This payment request identifier was already used with different details.',
        );
      return {
        id: existing.id,
        status: existing.status,
        message: existing.message,
      };
    };
    const existing = await replay();
    if (existing) return existing;
    const { amount } = this.fee();
    if (amount === null)
      throw new ServiceUnavailableException(
        'The clinic consultation fee is not configured.',
      );
    if (amount !== data.amount)
      throw new ConflictException(
        'The consultation fee changed. Reopen the payment preview.',
      );
    const token = randomBytes(32).toString('hex');
    if (
      !data.patient ||
      !data.patient.firstName.trim() ||
      !data.patient.lastName.trim()
    )
      throw new BadRequestException('Patient names cannot be blank.');
    if (
      data.patient.dateOfBirth &&
      new Date(data.patient.dateOfBirth) > new Date()
    )
      throw new BadRequestException('Date of birth cannot be in the future.');
    const idNumber = normalizePatientIdNumber(data.patient.idNumber);
    if (
      idNumber &&
      (await this.db.patient.findUnique({
        where: { idNumber },
        select: { id: true },
      }))
    )
      throw duplicatePatientIdNumber();
    const access = await this.token(c).catch((error: unknown) => {
      const message =
        error instanceof ServiceUnavailableException
          ? error.message
          : 'The clinic API could not authenticate with M-Pesa sandbox.';
      throw new ServiceUnavailableException(`No STK Push was sent. ${message}`);
    });
    const attempt = await this.db
      .$transaction(async (tx) => {
        const initiated = await tx.mpesaAttempt.create({
          data: {
            createdById: user.sub,
            phone,
            amount,
            tokenHash: digest(token),
            pendingPatient,
            ...(operation
              ? { operationId: operation.operationId, requestHash }
              : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            ...auditContext('EMPLOYEE'),
            userId: user.sub,
            action: 'MPESA_PROMPT_INITIATED',
            entityType: 'MpesaAttempt',
            entityId: initiated.id,
          },
        });
        return initiated;
      })
      .catch(async (error: unknown) => {
        if (
          operation &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const previous = await replay();
          if (previous) return { ...previous, replayed: true };
        }
        throw error;
      });
    if ('replayed' in attempt)
      return {
        id: attempt.id,
        status: attempt.status,
        message: attempt.message,
      };
    try {
      const time = timestamp();
      const res = await fetch(`${endpoint}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${access}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: c.shortcode,
          Password: Buffer.from(`${c.shortcode}${c.passkey}${time}`).toString(
            'base64',
          ),
          Timestamp: time,
          TransactionType: 'CustomerPayBillOnline',
          Amount: amount,
          PartyA: phone,
          PartyB: c.shortcode,
          PhoneNumber: phone,
          CallBackURL: `${c.callback}/${token}`,
          AccountReference: 'CONSULTATION',
          TransactionDesc: 'Consultation fee',
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
      const body = (await res.json()) as {
        ResponseCode?: string | number;
        CheckoutRequestID?: string;
        errorCode?: string;
      };
      const code = body.errorCode ?? body.ResponseCode;
      if (
        !body.CheckoutRequestID &&
        code !== undefined &&
        String(code) !== '0' &&
        res.status < 500 &&
        res.status !== 408 &&
        res.status !== 429
      ) {
        const reference = /^[\d.]{1,30}$/.test(String(code))
          ? ` (code ${code})`
          : '';
        const message = `M-Pesa sandbox rejected the STK Push${reference}.`;
        return await this.recordPromptOutcome(attempt.id, {
          status: 'FAILED',
          message,
        });
      }
      if (
        !res.ok ||
        String(body.ResponseCode) !== '0' ||
        typeof body.CheckoutRequestID !== 'string' ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(body.CheckoutRequestID)
      )
        throw new Error('M-Pesa did not confirm the request.');
      return await this.recordPromptOutcome(attempt.id, {
        status: 'PENDING',
        checkoutId: body.CheckoutRequestID,
      });
    } catch {
      const message =
        'Prompt status could not be determined. Do not retry until reconciled.';
      return this.recordPromptOutcome(attempt.id, {
        status: 'UNKNOWN',
        message,
      });
    }
  }
  private async recordPromptOutcome(
    id: string,
    data: {
      status: string;
      message?: string;
      checkoutId?: string;
    },
  ) {
    await this.db.mpesaAttempt.updateMany({
      where: {
        id,
        status: 'INITIATING',
        checkoutId: null,
        reconciliationIssue: null,
      },
      data,
    });
    return this.db.mpesaAttempt.findUniqueOrThrow({
      where: { id },
      select: statusProjection,
    });
  }
  async status(id: string, reconciledBy?: string) {
    if (!reconciledBy && process.env.CMS_BACKGROUND_JOBS === 'true') {
      const observed = await this.db.mpesaAttempt.findUnique({
        where: { id },
        select: { status: true, message: true },
      });
      if (!observed)
        throw new BadRequestException('Payment request not found.');
      return observed;
    }

    const attempt = await this.db.mpesaAttempt.findUnique({ where: { id } });
    if (!attempt) throw new BadRequestException('Payment request not found.');
    if (
      (attempt.checkoutId || attempt.reviewedEvidenceId) &&
      unresolvedStatuses.includes(attempt.status)
    ) {
      const now = new Date();
      const claimed = await this.db.mpesaAttempt.updateMany({
        where: {
          id,
          status: attempt.status,
          updatedAt: { lte: new Date(now.getTime() - statusCheckInterval) },
        },
        data: { updatedAt: now },
      });
      if (claimed.count) {
        try {
          await this.reconcile(attempt, reconciledBy);
        } catch (error) {
          await this.capturePostingFailure(id, error, reconciledBy);
        }
        return this.db.mpesaAttempt.findUniqueOrThrow({
          where: { id },
          select: { status: true, message: true },
        });
      }
    }
    return { status: attempt.status, message: attempt.message };
  }
  async reconcilePending(): Promise<{ claimed: number }> {
    if (
      process.env.CMS_BACKGROUND_JOBS !== 'true' ||
      process.env.NODE_ENV === 'production' ||
      process.env.MPESA_ENVIRONMENT !== 'sandbox'
    )
      return { claimed: 0 };

    const sweepStarted = new Date();
    const eligible: Prisma.MpesaAttemptWhereInput = {
      checkoutId: { not: null },
      reconciliationIssue: null,
      updatedAt: {
        lte: new Date(sweepStarted.getTime() - statusCheckInterval),
      },
      AND: [
        {
          OR: [
            { reconciliationAfter: null },
            { reconciliationAfter: { lte: sweepStarted } },
          ],
        },
        {
          OR: [
            {
              status: 'VERIFIED_PENDING_POSTING',
              AND: [
                {
                  OR: [
                    { message: null },
                    { message: { not: registrationRequiresReview } },
                  ],
                },
                {
                  OR: [
                    { callbackReceipt: { not: null } },
                    { reviewedEvidenceId: { not: null } },
                  ],
                },
                {
                  OR: [
                    { invoiceId: { not: null } },
                    { pendingPatient: { not: Prisma.AnyNull } },
                  ],
                },
              ],
            },
            {
              status: { in: ['INITIATING', 'PENDING', 'UNKNOWN'] },
              createdAt: {
                gte: new Date(sweepStarted.getTime() - staleCheckoutMs),
              },
            },
            {
              status: {
                in: ['INITIATING', 'PENDING', 'UNKNOWN', 'AWAITING_RECEIPT'],
              },
              callbackReceipt: { not: null },
              updatedAt: {
                gte: new Date(sweepStarted.getTime() - staleCheckoutMs),
                lte: new Date(sweepStarted.getTime() - statusCheckInterval),
              },
            },
          ],
        },
      ],
    };
    const candidates = await this.db.mpesaAttempt.findMany({
      where: eligible,
      orderBy: [
        { reconciliationAfter: { sort: 'asc', nulls: 'first' } },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      take: workerBatchSize,
      select: { id: true, updatedAt: true },
    });

    let claimed = 0;
    for (const candidate of candidates) {
      const lease = new Date(Date.now() + workerClaimMs);
      const result = await this.db.mpesaAttempt.updateMany({
        where: {
          AND: [eligible, { id: candidate.id, updatedAt: candidate.updatedAt }],
        },
        // Claim timestamps are coordination state and do not change the
        // business timestamp used to show an attempt's most recent activity.
        data: { reconciliationAfter: lease, updatedAt: candidate.updatedAt },
      });
      if (!result.count) continue;
      claimed++;
      await requestCorrelation.run(
        requestCorrelation.getStore() ?? randomUUID(),
        async () => {
          const attempt = await this.db.mpesaAttempt.findFirst({
            where: { id: candidate.id, reconciliationAfter: lease },
          });
          if (!attempt || attempt.reconciliationIssue) return;
          try {
            await this.reconcile(attempt, undefined, lease);
          } catch (error) {
            await this.capturePostingFailure(
              candidate.id,
              error,
              undefined,
              lease,
            );
          }
        },
      );
    }
    return { claimed };
  }

  reconciliation(before?: string, after?: string) {
    const cursor = before === undefined ? undefined : new Date(before);
    if (cursor && !Number.isFinite(cursor.getTime())) {
      throw new BadRequestException('Invalid reconciliation date.');
    }
    if (
      after !== undefined &&
      (typeof after !== 'string' || !isUUID(after, '4'))
    ) {
      throw new BadRequestException('Invalid reconciliation page.');
    }
    return this.db.mpesaAttempt.findMany({
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      where: {
        OR: [
          { status: { in: [...callbackStatuses, 'RECONCILIATION_REQUIRED'] } },
          { reconciliationIssue: { not: null } },
        ],
        ...(cursor ? { createdAt: { lt: cursor } } : {}),
      },
      select: {
        ...statusProjection,
        checkoutId: true,
        callbackReceipt: true,
        reconciliationIssue: true,
        providerVerifiedAt: true,
        exceptionReceipt: true,
        exceptionReceivedCents: true,
        amount: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
  }
  private requireReviewer(user: AuthenticatedUser) {
    if (!canPerform(assignedRoles(user), 'reports.read'))
      throw new ForbiddenException();
  }

  async reviewDetail(id: string, user: AuthenticatedUser) {
    this.requireReviewer(user);
    const attempt = await this.db.mpesaAttempt.findUniqueOrThrow({
      where: { id },
      select: {
        ...statusProjection,
        pendingPatient: true,
        amount: true,
        checkoutId: true,
        callbackReceipt: true,
        reconciliationIssue: true,
        providerVerifiedAt: true,
        exceptionReceipt: true,
        exceptionReceivedCents: true,
        invoice: {
          select: {
            id: true,
            visit: { select: { id: true, patientId: true } },
          },
        },
        reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 },
      },
    });
    const { pendingPatient, ...result } = attempt;
    const registration = pendingPatient as Pick<
      CreatePatientDto,
      'firstName' | 'lastName' | 'dateOfBirth' | 'idNumber'
    > | null;
    return {
      ...result,
      registration: registration && {
        firstName: registration.firstName,
        lastName: registration.lastName,
        dateOfBirth: registration.dateOfBirth,
        idNumber: registration.idNumber,
      },
    };
  }

  unmatchedEvidence(user: AuthenticatedUser, after?: string) {
    this.requireReviewer(user);
    if (after !== undefined && !isUUID(after, '4'))
      throw new BadRequestException('Invalid evidence page.');
    return this.db.mpesaReview.findMany({
      where: { kind: 'PROVIDER_EVIDENCE', attemptId: null },
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
  }

  async recordEvidence(data: ProviderEvidenceDto, user: AuthenticatedUser) {
    this.requireReviewer(user);
    const occurredAt = new Date(data.occurredAt);
    if (!Number.isFinite(occurredAt.getTime()) || occurredAt > new Date())
      throw new BadRequestException(
        'Enter a valid provider transaction date in the past.',
      );
    return this.reviewTransaction(async (tx) => {
      const attempt = data.attemptId
        ? await tx.mpesaAttempt.findUniqueOrThrow({
            where: { id: data.attemptId },
          })
        : null;
      return this.writeReview(tx, user, {
        ...data,
        occurredAt,
        receipt: data.receipt.toUpperCase(),
        kind: 'PROVIDER_EVIDENCE',
        previousStatus: attempt?.status,
        nextStatus: attempt?.status,
      });
    });
  }

  async recordFinding(id: string, data: ReviewReason, user: AuthenticatedUser) {
    this.requireReviewer(user);
    return this.reviewTransaction(async (tx) => {
      const attempt = await tx.mpesaAttempt.findUniqueOrThrow({
        where: { id },
      });
      return this.writeReview(tx, user, {
        attemptId: id,
        reason: data.reason,
        kind: 'FINDING',
        previousStatus: attempt.status,
        nextStatus: attempt.status,
      });
    });
  }

  async applyEvidence(
    id: string,
    data: ApplyEvidenceDto,
    user: AuthenticatedUser,
  ) {
    this.requireReviewer(user);
    const attempt = await this.db.mpesaAttempt.findUniqueOrThrow({
      where: { id },
    });
    const evidence = await this.db.mpesaReview.findUniqueOrThrow({
      where: { id: data.evidenceId },
    });
    if (attempt.invoiceId || attempt.status === 'CONFIRMED')
      throw new ConflictException('This consultation was already posted.');
    if (
      evidence.kind !== 'PROVIDER_EVIDENCE' ||
      !evidence.receipt ||
      (evidence.attemptId !== null && evidence.attemptId !== id)
    )
      throw new ConflictException(
        'Select provider evidence available for this attempt.',
      );
    const checkout = evidence.checkoutId;
    let issue: string | null = null;
    if (evidence.receivedCents !== attempt.amount * 100)
      issue =
        'Reviewed amount differs from the consultation charge. Funds remain unapplied.';
    else if (!checkout || attempt.checkoutId !== checkout)
      issue = 'Reviewed evidence lacks a matching checkout identifier.';
    const duplicate = await this.db.payment.findFirst({
      where: {
        OR: [
          { reference: evidence.receipt },
          {
            method: 'MPESA_RECORDED',
            reference: { equals: evidence.receipt, mode: 'insensitive' },
          },
        ],
      },
      select: { id: true },
    });
    if (duplicate)
      issue = 'This provider reference already belongs to a posted payment.';
    let checkedAt: Date | undefined;
    if (!issue && checkout) {
      try {
        if ((await this.queryOutcome(checkout)) === '0') checkedAt = new Date();
        else
          issue = 'The authenticated checkout query did not confirm success.';
      } catch {
        issue =
          'Checkout verification is unavailable. Reviewed evidence remains unapplied.';
      }
    }
    const status = checkedAt
      ? 'VERIFIED_PENDING_POSTING'
      : 'RECONCILIATION_REQUIRED';
    await this.reviewTransaction(async (tx) => {
      const claimed = await tx.mpesaAttempt.updateMany({
        where: {
          id,
          invoiceId: null,
          status: attempt.status,
          updatedAt: attempt.updatedAt,
          reviewedEvidenceId: attempt.reviewedEvidenceId,
          checkoutId: attempt.checkoutId,
          callbackReceipt: attempt.callbackReceipt,
          reconciliationIssue: attempt.reconciliationIssue,
        },
        data: {
          status,
          reconciliationIssue: issue,
          message: checkedAt
            ? 'Reviewed evidence and checkout verified. Clinic posting is pending.'
            : 'Payment evidence requires reconciliation. Do not resend.',
          ...(checkedAt
            ? {
                reviewedEvidenceId: evidence.id,
                providerVerifiedAt: checkedAt,
              }
            : {}),
        },
      });
      if (!claimed.count)
        throw new ConflictException(
          'This consultation changed. Reload before retrying.',
        );
      if (checkedAt) {
        const linked = await tx.mpesaReview.updateMany({
          where: {
            id: evidence.id,
            OR: [{ attemptId: null }, { attemptId: id }],
          },
          data: { attemptId: id },
        });
        if (!linked.count)
          throw new ConflictException(
            'Another consultation already claimed this evidence.',
          );
      }
      await this.writeReview(tx, user, {
        attemptId: id,
        kind: checkedAt ? 'EVIDENCE_VERIFIED' : 'EVIDENCE_HELD',
        reason: data.reason,
        source: evidence.source,
        sourceReference: evidence.sourceReference,
        receipt: evidence.receipt,
        checkoutId: checkout,
        receivedCents: evidence.receivedCents,
        occurredAt: evidence.occurredAt,
        previousStatus: attempt.status,
        nextStatus: status,
      });
    });
    return this.reviewDetail(id, user);
  }

  async associatePatient(
    id: string,
    data: AssociatePatientDto,
    user: AuthenticatedUser,
  ) {
    this.requireReviewer(user);
    const attempt = await this.db.mpesaAttempt.findUniqueOrThrow({
      where: { id },
    });
    if (
      attempt.invoiceId ||
      attempt.status !== 'VERIFIED_PENDING_POSTING' ||
      attempt.reconciliationIssue
    )
      throw new ConflictException(
        'Only verified, unposted consultations with eligible receipt evidence can be associated.',
      );
    // A concurrent status poll can update the attempt while a reviewer posts.
    // The settlement transaction checks the current status and evidence again.
    for (let retry = 0; ; retry++) {
      try {
        await this.postSettlement(attempt, user.sub, data);
        break;
      } catch (error) {
        if (
          retry < 2 &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034'
        )
          continue;
        await this.capturePostingFailure(id, error, user.sub);
        this.reviewError(error);
      }
    }
    return this.reviewDetail(id, user);
  }

  private async writeReview(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    data: Omit<Prisma.MpesaReviewUncheckedCreateInput, 'actorId'>,
  ) {
    const review = await tx.mpesaReview.create({
      data: { ...data, actorId: user.sub },
    });
    await tx.auditLog.create({
      data: {
        ...auditContext('EMPLOYEE'),
        userId: user.sub,
        action: 'MPESA_' + data.kind,
        entityType: 'MpesaReview',
        entityId: review.id,
      },
    });
    return review;
  }

  private async reviewTransaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.db.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      this.reviewError(error);
    }
  }

  private reviewError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025')
        throw new BadRequestException(
          'The selected reconciliation record does not exist.',
        );
      if (['P2002', 'P2034'].includes(error.code))
        throw new ConflictException(
          'This consultation or provider reference changed. Reload before retrying.',
        );
    }
    throw error;
  }
  async callback(token: string, body: unknown) {
    if (!/^[a-f0-9]{64}$/.test(token)) return;
    const attempt = await this.db.mpesaAttempt.findUnique({
      where: { tokenHash: digest(token) },
    });
    if (!attempt) return;
    if (
      ![...callbackStatuses, 'CONFIRMED', 'RECONCILIATION_REQUIRED'].includes(
        attempt.status,
      )
    )
      return;
    const callback = (
      body as {
        Body?: {
          stkCallback?: {
            CheckoutRequestID?: unknown;
            ResultCode?: unknown;
            CallbackMetadata?: { Item?: unknown };
          };
        };
      }
    )?.Body?.stkCallback;
    const checkoutId = callback?.CheckoutRequestID;
    const rawCode = callback?.ResultCode;
    if (
      typeof checkoutId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(checkoutId) ||
      (attempt.checkoutId && checkoutId !== attempt.checkoutId) ||
      !['string', 'number'].includes(typeof rawCode) ||
      !/^\d{1,9}$/.test(String(rawCode))
    )
      return;
    const resultCode = Number(rawCode);
    const items = callback?.CallbackMetadata?.Item;
    const metadata = new Map<string, string | number>();
    if (Array.isArray(items) && items.length <= 20) {
      for (const item of items as { Name?: unknown; Value?: unknown }[]) {
        if (typeof item?.Name !== 'string' || metadata.has(item.Name)) {
          throw new BadRequestException('Invalid M-Pesa callback metadata.');
        }
        if (typeof item.Value === 'string' || typeof item.Value === 'number')
          metadata.set(item.Name, item.Value);
      }
    }
    const receipt = metadata.get('MpesaReceiptNumber');
    const amount = metadata.get('Amount');
    const phone = metadata.get('PhoneNumber');
    if (
      resultCode === 0 &&
      (!/^\d{1,6}$/.test(String(amount)) ||
        Number(amount) !== attempt.amount ||
        String(phone) !== attempt.phone ||
        typeof receipt !== 'string' ||
        !/^[A-Z0-9]{5,30}$/i.test(receipt))
    ) {
      if (
        [...callbackStatuses, 'CONFIRMED', 'RECONCILIATION_REQUIRED'].includes(
          attempt.status,
        )
      ) {
        const receivedCents = /^\d{1,6}$/.test(String(amount))
          ? Number(amount) * 100
          : null;
        const exceptionReceipt =
          typeof receipt === 'string' && /^[A-Z0-9]{5,30}$/i.test(receipt)
            ? receipt.toUpperCase()
            : null;
        const issue =
          receivedCents !== null && receivedCents !== attempt.amount * 100
            ? 'Callback amount differs from the consultation charge.'
            : 'Callback details did not match the attempt.';
        const message =
          'Payment details require reconciliation. Do not resend.';
        await this.recordProviderTransition(
          attempt.id,
          {
            where: {
              id: attempt.id,
              status: attempt.status,
              OR: [{ checkoutId: null }, { checkoutId }],
              AND: [
                {
                  OR: [
                    { checkoutId: null },
                    { reconciliationIssue: null },
                    { reconciliationIssue: { not: issue } },
                    { exceptionReceivedCents: { not: receivedCents } },
                    ...(receivedCents !== null
                      ? [{ exceptionReceivedCents: null }]
                      : []),
                    { exceptionReceipt: { not: exceptionReceipt } },
                    ...(exceptionReceipt !== null
                      ? [{ exceptionReceipt: null }]
                      : []),
                    ...(attempt.status !== 'CONFIRMED'
                      ? [{ message: null }, { message: { not: message } }]
                      : []),
                  ],
                },
              ],
            },
            data: {
              checkoutId,
              ...(attempt.status === 'CONFIRMED' ? {} : { message }),
              reconciliationIssue: issue,
              exceptionReceivedCents: receivedCents,
              exceptionReceipt,
            },
          },
          'FAILURE',
          'MPESA_CALLBACK_EVIDENCE_REJECTED',
        );
      }
      throw new ServiceUnavailableException(
        'Payment details require reconciliation.',
      );
    }
    const normalizedReceipt =
      typeof receipt === 'string' ? receipt.toUpperCase() : null;
    if (
      [...callbackStatuses, 'RECONCILIATION_REQUIRED'].includes(
        attempt.status,
      ) &&
      !attempt.callbackReceipt
    ) {
      const evidenceWhere = {
        id: attempt.id,
        OR: [{ checkoutId: null }, { checkoutId }],
        callbackReceipt: null,
        reviewedEvidenceId: null,
      };
      const evidence = {
        checkoutId,
        callbackResultCode: resultCode,
        callbackReceipt: resultCode === 0 ? normalizedReceipt : null,
      };
      const saved = await this.recordProviderTransition(
        attempt.id,
        {
          where: {
            ...evidenceWhere,
            status: { in: [...unresolvedStatuses, 'RECONCILIATION_REQUIRED'] },
            AND: [
              {
                OR: [
                  { callbackResultCode: null },
                  { callbackResultCode: { not: resultCode } },
                  { checkoutId: null },
                  ...(resultCode === 0 ? [{ callbackReceipt: null }] : []),
                ],
              },
            ],
          },
          data: evidence,
        },
        'SUCCESS',
        'MPESA_CALLBACK_EVIDENCE_RECORDED',
      );
      if (!saved.count && resultCode === 0) {
        await this.recordProviderTransition(
          attempt.id,
          {
            where: {
              ...evidenceWhere,
              status: { in: terminalFailureStatuses },
            },
            data: {
              ...evidence,
              status: 'RECONCILIATION_REQUIRED',
              reconciliationIssue:
                'Success callback conflicts with an earlier terminal outcome.',
            },
          },
          'FAILURE',
          'MPESA_CALLBACK_EVIDENCE_CONFLICT',
        );
      }
    }
    const current = await this.db.mpesaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
    });
    if (current.checkoutId !== checkoutId) return;
    const reviewed = current.reviewedEvidenceId
      ? await this.db.mpesaReview.findUnique({
          where: { id: current.reviewedEvidenceId },
          select: { receipt: true },
        })
      : null;
    const expectedReceipt = reviewed?.receipt ?? current.callbackReceipt;
    if (
      expectedReceipt &&
      (resultCode !== 0 || normalizedReceipt !== expectedReceipt.toUpperCase())
    ) {
      const issue =
        resultCode === 0
          ? `Conflicting provider receipt ${normalizedReceipt}.`
          : 'Failure callback conflicts with earlier receipt evidence.';
      const associatedEvidence = {
        id: current.id,
        checkoutId,
        reviewedEvidenceId: current.reviewedEvidenceId ?? null,
        callbackReceipt: current.callbackReceipt,
      };
      const marked = await this.recordProviderTransition(
        current.id,
        {
          where: {
            ...associatedEvidence,
            OR: [
              { reconciliationIssue: null },
              { reconciliationIssue: { not: issue } },
              ...(normalizedReceipt
                ? [
                    { exceptionReceipt: null },
                    { exceptionReceipt: { not: normalizedReceipt } },
                  ]
                : []),
            ],
          },
          data: {
            reconciliationIssue: issue,
            ...(normalizedReceipt
              ? { exceptionReceipt: normalizedReceipt }
              : {}),
          },
        },
        'FAILURE',
        'MPESA_CALLBACK_EVIDENCE_CONFLICT',
      );
      if (
        !marked.count &&
        !(await this.db.mpesaAttempt.findFirst({
          where: associatedEvidence,
          select: { id: true },
        }))
      )
        throw new ServiceUnavailableException(
          'Payment evidence changed during callback processing.',
        );
      await this.recordProviderTransition(
        current.id,
        {
          where: {
            ...associatedEvidence,
            status: { in: unresolvedStatuses },
            reconciliationIssue: issue,
          },
          data: {
            status: 'RECONCILIATION_REQUIRED',
            message:
              'Conflicting payment evidence requires reconciliation. Do not resend.',
          },
        },
        'FAILURE',
        'MPESA_CALLBACK_RECONCILIATION_REQUIRED',
      );
      return;
    }
    try {
      await this.reconcile(current);
    } catch (error) {
      await this.capturePostingFailure(attempt.id, error);
      throw new ServiceUnavailableException(
        'Payment confirmation requires reconciliation.',
      );
    }
  }

  private async capturePostingFailure(
    id: string,
    error: unknown,
    actorId?: string,
    lease?: Date,
  ) {
    Logger.warn(
      {
        event: 'MPESA_RECONCILIATION_FAILED',
        correlationId: requestCorrelation.getStore(),
      },
      MpesaService.name,
    );
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== 'P2002'
    )
      return;
    const receiptConflict = String(error.meta?.target).includes('reference');
    const message = receiptConflict
      ? 'Payment reference requires reconciliation. Do not resend.'
      : registrationRequiresReview;
    await this.db.$transaction(async (tx) => {
      const changed = await tx.mpesaAttempt.updateMany({
        where: {
          id,
          status: 'VERIFIED_PENDING_POSTING',
          reconciliationIssue: null,
          ...(lease ? { reconciliationAfter: lease } : {}),
          OR: [{ message: null }, { message: { not: message } }],
        },
        data: {
          message,
          ...(receiptConflict
            ? {
                reconciliationIssue:
                  'This provider reference already belongs to a posted payment.',
              }
            : {}),
        },
      });
      if (changed.count) {
        await tx.auditLog.create({
          select: { id: true },
          data: {
            ...auditContext(actorId ? 'EMPLOYEE' : 'SYSTEM', 'FAILURE'),
            userId: actorId,
            action: 'MPESA_INTERNAL_POSTING_FAILED',
            entityType: 'MpesaAttempt',
            entityId: id,
          },
        });
      }
    });
  }

  private recordVerification(
    id: string,
    where: Prisma.MpesaAttemptWhereInput,
    data: Prisma.MpesaAttemptUpdateManyMutationInput,
    outcome: 'SUCCESS' | 'FAILURE',
  ) {
    return this.recordProviderTransition(
      id,
      { where, data },
      outcome,
      'MPESA_CHECKOUT_VERIFIED',
    );
  }

  private recordProviderTransition(
    id: string,
    mutation: Pick<Prisma.MpesaAttemptUpdateManyArgs, 'where' | 'data'>,
    outcome: 'SUCCESS' | 'FAILURE',
    action: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const changed = await tx.mpesaAttempt.updateMany(mutation);
      if (changed.count) {
        await tx.auditLog.create({
          select: { id: true },
          data: {
            ...auditContext('PROVIDER', outcome),
            action,
            entityType: 'MpesaAttempt',
            entityId: id,
          },
        });
      }
      return changed;
    });
  }

  private async reconcile(
    attempt: MpesaAttempt,
    reconciledBy?: string,
    lease?: Date,
  ) {
    if (!attempt.checkoutId || !unresolvedStatuses.includes(attempt.status))
      return;
    if (attempt.status === 'VERIFIED_PENDING_POSTING')
      return this.postSettlement(attempt, reconciledBy, undefined, lease);
    const result = await this.queryOutcome(attempt.checkoutId);
    const where = {
      id: attempt.id,
      ...(lease
        ? {
            reconciliationAfter: lease,
            checkoutId: attempt.checkoutId,
            reconciliationIssue: null,
          }
        : {}),
      status: {
        in: unresolvedStatuses.filter(
          (status) => status !== 'VERIFIED_PENDING_POSTING',
        ),
      },
    };
    if (result === '0') {
      if (!attempt.callbackReceipt) {
        await this.recordVerification(
          attempt.id,
          { ...where, callbackReceipt: null, providerVerifiedAt: null },
          {
            status: 'AWAITING_RECEIPT',
            providerVerifiedAt: new Date(),
            message:
              'M-Pesa confirmed payment. The receipt has not reached the clinic. Do not resend this payment.',
          },
          'SUCCESS',
        );
        return;
      }
    } else {
      const cancelled = result === '1032';
      if (
        attempt.callbackReceipt ||
        (!cancelled &&
          (attempt.callbackResultCode === null ||
            result !== String(attempt.callbackResultCode)))
      )
        return;
      await this.recordVerification(
        attempt.id,
        {
          ...where,
          status: { in: ['INITIATING', 'PENDING', 'UNKNOWN'] },
          callbackReceipt: null,
          reconciliationIssue: null,
          ...(lease ? { callbackResultCode: attempt.callbackResultCode } : {}),
        },
        {
          status: cancelled ? 'CANCELLED' : 'FAILED',
          message: cancelled
            ? 'Payment cancelled by the customer.'
            : 'M-Pesa reported that payment was not completed.',
        },
        'FAILURE',
      );
      return;
    }
    const receipt = attempt.callbackReceipt;
    const verified = await this.recordVerification(
      attempt.id,
      {
        ...where,
        checkoutId: attempt.checkoutId,
        callbackReceipt: receipt,
        reconciliationIssue: null,
        reviewedEvidenceId: null,
      },
      {
        status: 'VERIFIED_PENDING_POSTING',
        providerVerifiedAt: new Date(),
        message: 'M-Pesa confirmed payment. Clinic posting is pending.',
      },
      'SUCCESS',
    );
    if (verified.count)
      await this.postSettlement(attempt, reconciledBy, undefined, lease);
  }

  private async queryOutcome(checkoutId: string) {
    const c = this.config();
    const access = await this.token(c);
    const time = timestamp();
    const res = await fetch(`${endpoint}/mpesa/stkpushquery/v1/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${access}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        BusinessShortCode: c.shortcode,
        Password: Buffer.from(`${c.shortcode}${c.passkey}${time}`).toString(
          'base64',
        ),
        Timestamp: time,
        CheckoutRequestID: checkoutId,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    const query = (await res.json()) as {
      ResponseCode?: string | number;
      ResultCode?: string | number;
      CheckoutRequestID?: string;
    };
    if (
      !res.ok ||
      String(query.ResponseCode) !== '0' ||
      query.CheckoutRequestID !== checkoutId
    )
      throw new Error('Payment result not verified.');
    return String(query.ResultCode);
  }

  private async postSettlement(
    attempt: MpesaAttempt,
    reconciledBy?: string,
    association?: AssociatePatientDto,
    lease?: Date,
  ) {
    const evidence = attempt.reviewedEvidenceId
      ? await this.db.mpesaReview.findUniqueOrThrow({
          where: { id: attempt.reviewedEvidenceId },
        })
      : null;
    const receipt = evidence?.receipt ?? attempt.callbackReceipt;
    if (!receipt) {
      if (association)
        throw new ConflictException('Verified receipt evidence is required.');
      return;
    }
    const where = {
      id: attempt.id,
      status: 'VERIFIED_PENDING_POSTING',
      reconciliationIssue: null,
      ...(lease ? { reconciliationAfter: lease } : {}),
    };
    await this.db.$transaction(
      async (tx) => {
        const changed = await tx.mpesaAttempt.updateMany({
          where: {
            ...where,
            callbackReceipt: attempt.callbackReceipt,
            reviewedEvidenceId: attempt.reviewedEvidenceId ?? null,
          },
          data: {
            status: 'CONFIRMED',
            message: evidence
              ? 'Payment posted using reviewed provider evidence.'
              : 'Payment confirmed by M-Pesa.',
          },
        });
        if (!changed.count) {
          if (association)
            throw new ConflictException(
              'This consultation changed. Reload before retrying.',
            );
          return;
        }
        const actor = {
          ...auditContext(reconciledBy ? 'EMPLOYEE' : 'SYSTEM'),
          userId: reconciledBy ?? null,
        };
        let invoiceId = attempt.invoiceId;
        if (!invoiceId) {
          if (!attempt.pendingPatient && !association)
            throw new Error('Pending patient details are missing.');
          const data = attempt.pendingPatient as unknown as CreatePatientDto;
          const patient = association
            ? await tx.patient.findFirst({
                where: { id: association.patientId, archivedAt: null },
                select: { id: true, idNumber: true },
              })
            : await tx.patient.create({
                data: {
                  ...data,
                  idNumber: normalizePatientIdNumber(data.idNumber),
                  firstName: data.firstName.trim(),
                  lastName: data.lastName.trim(),
                  email: data.email?.trim().toLowerCase(),
                  dateOfBirth: data.dateOfBirth
                    ? new Date(data.dateOfBirth)
                    : undefined,
                },
              });
          if (!patient)
            throw new BadRequestException('Select an active patient.');
          if (association && reconciledBy) {
            const originalId = normalizePatientIdNumber(data?.idNumber);
            if (
              originalId &&
              patient.idNumber &&
              originalId !== normalizePatientIdNumber(patient.idNumber)
            )
              throw new BadRequestException(
                'The selected patient has a different identification number. Resolve the identity discrepancy before posting.',
              );
            await tx.mpesaReview.create({
              data: {
                attemptId: attempt.id,
                actorId: reconciledBy,
                patientId: patient.id,
                kind: 'PATIENT_ASSOCIATED',
                reason: association.reason,
                receipt,
                source: evidence?.source ?? 'CALLBACK_WITH_QUERY',
                previousStatus: attempt.status,
                nextStatus: 'CONFIRMED',
              },
            });
          }
          const visit = await tx.visit.create({
            data: {
              patientId: patient.id,
              type: 'OUTPATIENT',
              reason: 'Consultation',
              createdById: attempt.createdById,
              workflowEvents: {
                create: {
                  toStatus: 'REGISTERED',
                  note: 'Consultation visit registered',
                  changedById: attempt.createdById,
                },
              },
            },
          });
          const invoice = await tx.invoice.create({
            data: {
              visitId: visit.id,
              description: 'Consultation fee',
              amountCents: attempt.amount * 100,
              createdBy: attempt.createdById,
            },
          });
          invoiceId = invoice.id;
          await tx.mpesaAttempt.update({
            where: { id: attempt.id },
            data: {
              invoiceId,
              pendingPatient:
                association && data
                  ? {
                      firstName: data.firstName,
                      lastName: data.lastName,
                      ...(data.dateOfBirth
                        ? { dateOfBirth: data.dateOfBirth }
                        : {}),
                      ...(data.idNumber ? { idNumber: data.idNumber } : {}),
                    }
                  : Prisma.DbNull,
            },
          });
          if (!association)
            await tx.auditLog.create({
              select: { id: true },
              data: {
                ...actor,
                patientId: patient.id,
                action: 'PATIENT_CREATED',
                entityType: 'Patient',
                entityId: patient.id,
              },
            });
          await tx.auditLog.create({
            select: { id: true },
            data: {
              ...actor,
              patientId: patient.id,
              action: 'CONSULTATION_CREATED',
              entityType: 'Visit',
              entityId: visit.id,
            },
          });
        }
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: { payments: { where: { reversal: null } } },
        });
        if (
          invoice.payments.reduce((sum, p) => sum + p.amountCents, 0) +
            attempt.amount * 100 >
          invoice.amountCents
        )
          throw new Error('Invoice balance changed.');
        await tx.payment.create({
          data: {
            invoiceId,
            amountCents: attempt.amount * 100,
            method: 'MPESA_RECORDED',
            reference: receipt,
            recordedBy: attempt.createdById,
          },
        });
        await tx.auditLog.create({
          select: { id: true },
          data: {
            ...actor,
            action: reconciledBy
              ? 'MPESA_RECONCILIATION_POSTED'
              : 'MPESA_PAYMENT_CONFIRMED',
            entityType: 'Invoice',
            entityId: invoiceId,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
@Controller('mpesa')
class MpesaController {
  constructor(private readonly service: MpesaService) {}
  @Post('consultation')
  @Roles(...(rolesFor('patients.create') as UserRole[]))
  start(@Body() data: StartDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.start(data, user);
  }
  @Get('consultation/:id')
  @Roles(...(rolesFor('patients.create') as UserRole[]))
  status(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.status(id);
  }
  @Get('consultation-fee')
  @Roles(...(rolesFor('patients.create') as UserRole[]))
  fee() {
    return this.service.fee();
  }
  @Get('reconciliation')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  reconciliation(
    @Query('before') before?: string,
    @Query('after') after?: string,
  ) {
    return this.service.reconciliation(before, after);
  }
  @Get('reconciliation/evidence')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  unmatched(
    @Query('after') after: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.unmatchedEvidence(user, after);
  }

  @Post('reconciliation/evidence')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  evidence(
    @Body() data: ProviderEvidenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.recordEvidence(data, user);
  }

  @Post('reconciliation/:id')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.status(id, user.sub);
  }
  @Get('reconciliation/:id')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.reviewDetail(id, user);
  }

  @Post('reconciliation/:id/findings')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  finding(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: ReviewReason,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.recordFinding(id, data, user);
  }

  @Post('reconciliation/:id/apply-evidence')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  apply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: ApplyEvidenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.applyEvidence(id, data, user);
  }

  @Post('reconciliation/:id/associate-patient')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  associate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: AssociatePatientDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.associatePatient(id, data, user);
  }

  @Public() @Post('callback/:token') async callback(
    @Param('token') token: string,
    @Body() body: unknown,
  ) {
    await this.service.callback(token, body);
    return { ResultCode: 0, ResultDesc: 'Accepted' };
  }
}
@Module({ providers: [MpesaService], exports: [MpesaService] })
export class MpesaDomainModule {}

@Module({ imports: [MpesaDomainModule], controllers: [MpesaController] })
export class MpesaModule {}
