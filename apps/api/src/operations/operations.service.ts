import { parseReportFilters, ReportFilters } from '../reports/report-filters';
import {
  ADMIN_ROLES,
  STAFF_MENU_KEYS,
  STAFF_ROLES,
  canPerform,
  careDepartmentsFor,
  hasAnyRole,
  modulesFor,
  rolesFor,
  staffMenusFor,
} from '@cms/access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AccountEmailService } from '../auth/account-email.service';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword, validateNewPassword } from '../auth/password-policy';
import { createTemporaryPassword } from '../auth/temporary-password';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { ListQuery, pagination } from '../common/pagination';
import { isUUID } from 'class-validator';
import {
  UpdateEmployeeDto,
  ExpenseDto,
  AppointmentDto,
  CareDto,
  InvoiceDto,
  LabDto,
  MovementDto,
  PaymentDto,
  PrescriptionDto,
  StaffDto,
  StockDto,
} from './operations.dto';
import { patientIdentitySelect } from '../visits/visit.projections';
import {
  amendmentSelect,
  appointmentSelect,
  careEntrySelect,
  invoiceSelect,
  labOrderSelect,
  paymentSelect,
  prescriptionSelect,
} from './operations.projections';

const ADMINS = ADMIN_ROLES;
export const ACCESS: Record<string, string[]> = Object.fromEntries(
  [
    'care',
    'labs',
    'stock',
    'movements',
    'prescriptions',
    'invoices',
    'appointments',
    'expenses',
    'staff',
    'reports',
    'audit',
  ].map((area) => [area, rolesFor(area + '.read')]),
);
const employeeProfile = { employeeIdNumber: true, employeeContact: true };
const patient = { select: patientIdentitySelect };
const visit = {
  select: { id: true, visitNumber: true, status: true, patient },
};
const amendments = {
  orderBy: { createdAt: 'asc' as const },
  select: amendmentSelect,
};
@Injectable()
export class OperationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly accountEmail: AccountEmailService = new AccountEmailService(
      db,
    ),
  ) {}
  allow(user: AuthenticatedUser, area: string, roles = ACCESS[area]) {
    if (
      !hasAnyRole(assignedRoles(user), ADMINS) &&
      !hasAnyRole(assignedRoles(user), roles ?? [])
    )
      throw new ForbiddenException('Your role cannot perform this action.');
  }
  async transaction<T>(
    user: AuthenticatedUser,
    action: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.$transaction(
        async (tx) => {
          const result = await work(tx);
          await tx.auditLog.create({
            data: {
              userId: user.sub,
              action,
              entityType: action.split('_')[0],
              entityId: (result as { id?: string }).id ?? user.sub,
            },
          });
          return result;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException(
            'A record with this reference already exists.',
          );
        if (error.code === 'P2003' || error.code === 'P2025')
          throw new NotFoundException('The referenced record was not found.');
        if (error.code === 'P2034')
          throw new ConflictException(
            'Another user changed this record. Refresh and try again.',
          );
      }
      throw error;
    }
  }
  async openVisit(tx: Prisma.TransactionClient, id: string) {
    const record = await tx.visit.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Visit was not found.');
    if (record.archivedAt) throw new ConflictException('Visit is archived.');
    if (['COMPLETED', 'DISCHARGED', 'CANCELLED'].includes(record.status))
      throw new BadRequestException('This visit is closed.');
    return record;
  }
  async list(area: string, user: AuthenticatedUser, query: ListQuery = {}) {
    this.allow(user, area);
    const { skip, take, search } = pagination(query);
    if (query.visitId !== undefined && !isUUID(query.visitId))
      throw new BadRequestException('Invalid visit ID.');
    const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const text = search
      ? { contains: search, mode: 'insensitive' as const }
      : undefined;
    const visitSearch = text
      ? {
          OR: [
            { visitNumber: text },
            {
              patient: {
                OR: [
                  { firstName: text },
                  { lastName: text },
                  { patientNumber: text },
                ],
              },
            },
          ],
        }
      : undefined;
    const visitWhere = {
      visitId: query.visitId,
      ...(visitSearch ? { visit: visitSearch } : {}),
    };
    const paged = { skip, take };
    switch (area) {
      case 'care': {
        const departments = careDepartmentsFor(assignedRoles(user));
        if (query.department && !departments.includes(query.department))
          throw new ForbiddenException('Department is unavailable.');
        return this.db.careEntry.findMany({
          where: {
            ...visitWhere,
            department: query.department ?? { in: departments },
          },
          select: { ...careEntrySelect, visit, amendments },
          orderBy,
          ...paged,
        });
      }
      case 'labs':
        if (query.status && !['REQUESTED', 'RESULTED'].includes(query.status))
          throw new BadRequestException('Invalid laboratory status.');
        return this.db.labOrder.findMany({
          where: { ...visitWhere, status: query.status },
          select: { ...labOrderSelect, visit, amendments },
          orderBy,
          ...paged,
        });
      case 'stock':
        if (query.status && query.status !== 'AVAILABLE')
          throw new BadRequestException('Invalid stock status.');
        return this.db.stockItem.findMany({
          where: {
            ...(text ? { OR: [{ name: text }, { batch: text }] } : {}),
            ...(query.status === 'AVAILABLE'
              ? { quantity: { gt: 0 }, expiresAt: { gt: new Date() } }
              : {}),
          },
          orderBy: [{ name: 'asc' }, { expiresAt: 'asc' }, { id: 'asc' }],
          ...paged,
        });
      case 'movements':
        return this.db.stockMovement.findMany({
          where: text
            ? { stockItem: { OR: [{ name: text }, { batch: text }] } }
            : undefined,
          omit: { prescriptionId: true },
          include: { stockItem: true },
          orderBy,
          ...paged,
        });
      case 'prescriptions':
        if (query.status && !['PENDING', 'DISPENSED'].includes(query.status))
          throw new BadRequestException('Invalid prescription status.');
        return this.db.prescription.findMany({
          where: {
            ...visitWhere,
            dispensedAt:
              query.status === 'PENDING'
                ? null
                : query.status === 'DISPENSED'
                  ? { not: null }
                  : undefined,
          },
          select: {
            ...prescriptionSelect,
            visit,
            stockItem: { select: { name: true } },
          },
          orderBy,
          ...paged,
        });
      case 'invoices':
        return this.db.invoice.findMany({
          where: visitWhere,
          select: {
            ...invoiceSelect,
            visit,
            payments: {
              select: {
                ...paymentSelect,
                reversal: { select: { reason: true } },
              },
            },
            mpesaAttempt: { select: { status: true, message: true } },
          },
          orderBy,
          ...paged,
        });
      case 'appointments':
        if (
          query.status &&
          !['BOOKED', 'ATTENDED', 'CANCELLED'].includes(query.status)
        )
          throw new BadRequestException('Invalid appointment status.');
        return this.db.appointment.findMany({
          where: {
            status: query.status,
            ...(text
              ? {
                  patient: {
                    OR: [
                      { firstName: text },
                      { lastName: text },
                      { patientNumber: text },
                    ],
                  },
                }
              : {}),
          },
          select: { ...appointmentSelect, patient },
          orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
          ...paged,
        });
      case 'expenses':
        return this.db.expense.findMany({
          where: text
            ? { OR: [{ description: text }, { reference: text }] }
            : undefined,
          orderBy,
          ...paged,
        });
      case 'staff':
        return this.db.user.findMany({
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            additionalRoles: true,
            menuItems: true,
            active: true,
            ...employeeProfile,
          },
          orderBy: { firstName: 'asc' },
        });
      case 'audit':
        return this.db.auditLog.findMany({
          where: text
            ? { OR: [{ action: text }, { entityId: text }] }
            : undefined,
          include: { user: { select: { firstName: true, lastName: true } } },
          orderBy,
          ...paged,
        });
      default:
        throw new NotFoundException('Unknown module.');
    }
  }
  care(data: CareDto, user: AuthenticatedUser) {
    this.allow(user, 'care', rolesFor('care.' + data.department.toLowerCase()));
    if (!data.summary.trim())
      throw new BadRequestException('Summary is required.');
    if (
      Object.keys(data.details).length > 30 ||
      JSON.stringify(data.details).length > 12000 ||
      Object.values(data.details).some(
        (v) => typeof v !== 'string' && typeof v !== 'number',
      )
    )
      throw new BadRequestException('Invalid care details.');
    const ranges = new Map<string, [number, number?]>([
      ['temperature', [25, 45]],
      ['systolic', [30, 300]],
      ['diastolic', [10, 200]],
      ['pulse', [10, 300]],
      ['weight', [0.1, 700]],
      ['oxygen', [1, 100]],
      ['respiratoryRate', [0]],
      ['height', [0.1]],
      ['rbs', [0]],
    ]);
    const fields: Record<string, string[]> = {
      TRIAGE: [...ranges.keys()],
      CLINICAL: ['diagnosis', 'plan'],
      RECOVERY: ['observation'],
      CATERING: ['diet', 'restrictions'],
    };
    if (
      Object.keys(data.details).some(
        (key) => !fields[data.department].includes(key),
      )
    )
      throw new BadRequestException('Unknown care detail.');
    for (const [key, value] of Object.entries(data.details)) {
      if (data.department === 'TRIAGE') {
        const [min, max = Infinity] = ranges.get(key)!;
        if (
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < min ||
          value > max ||
          (key === 'respiratoryRate' && !Number.isInteger(value))
        ) {
          throw new BadRequestException(
            'Vital signs are outside the supported input range.',
          );
        }
      } else if (typeof value !== 'string')
        throw new BadRequestException('Care details must be text.');
    }
    return this.transaction(user, 'CARE_RECORDED', async (tx) => {
      await this.openVisit(tx, data.visitId);
      return tx.careEntry.create({
        data: {
          ...data,
          summary: data.summary.trim(),
          details: data.details as Prisma.InputJsonObject,
          recordedBy: user.sub,
        },
        select: careEntrySelect,
      });
    });
  }
  lab(data: LabDto, user: AuthenticatedUser) {
    this.allow(user, 'labs', rolesFor('labs.create'));
    return this.transaction(user, 'LAB_REQUESTED', async (tx) => {
      await this.openVisit(tx, data.visitId);
      return tx.labOrder.create({
        data: { ...data, requestedBy: user.sub },
        select: labOrderSelect,
      });
    });
  }
  result(id: string, result: string, user: AuthenticatedUser) {
    this.allow(user, 'labs', rolesFor('labs.result'));
    return this.transaction(user, 'LAB_RESULTED', async (tx) => {
      const order = await tx.labOrder.findUnique({ where: { id } });
      if (!order) throw new NotFoundException('Lab order was not found.');
      if (order.status !== 'REQUESTED')
        throw new ConflictException('This order already has a final result.');
      return tx.labOrder.update({
        where: { id },
        data: {
          result,
          status: 'RESULTED',
          resultedBy: user.sub,
          resultedAt: new Date(),
        },
        select: labOrderSelect,
      });
    });
  }
  stock(data: StockDto, user: AuthenticatedUser) {
    this.allow(user, 'stock', rolesFor('stock.create'));
    if (new Date(data.expiresAt) <= new Date())
      throw new BadRequestException(
        'New stock must have a future expiry date.',
      );
    return this.transaction(user, 'STOCK_CREATED', (tx) =>
      tx.stockItem.create({
        data: {
          ...data,
          expiresAt: new Date(data.expiresAt),
          movements: {
            create: {
              quantity: data.quantity,
              reason: 'Opening balance',
              recordedBy: user.sub,
            },
          },
        },
      }),
    );
  }
  movement(id: string, data: MovementDto, user: AuthenticatedUser) {
    this.allow(user, 'stock', rolesFor('stock.create'));
    if (!data.quantity)
      throw new BadRequestException('Quantity must not be zero.');
    return this.transaction(user, 'STOCK_ADJUSTED', async (tx) => {
      const item = await tx.stockItem.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Stock item was not found.');
      if (item.quantity + data.quantity < 0)
        throw new BadRequestException('Insufficient stock.');
      await tx.stockItem.update({
        where: { id },
        data: { quantity: { increment: data.quantity } },
      });
      return tx.stockMovement.create({
        data: { stockItemId: id, ...data, recordedBy: user.sub },
        omit: { prescriptionId: true },
      });
    });
  }
  prescribe(data: PrescriptionDto, user: AuthenticatedUser) {
    this.allow(user, 'prescriptions', rolesFor('prescriptions.create'));
    return this.transaction(user, 'PRESCRIPTION_CREATED', async (tx) => {
      await this.openVisit(tx, data.visitId);
      const stock = await tx.stockItem.findUnique({
        where: { id: data.stockItemId },
      });
      if (!stock) throw new NotFoundException('Medicine batch was not found.');
      if (stock.expiresAt <= new Date() || stock.quantity < data.quantity)
        throw new BadRequestException('Stock is expired or insufficient.');
      return tx.prescription.create({
        data: { ...data, prescribedBy: user.sub },
        select: prescriptionSelect,
      });
    });
  }
  dispense(id: string, user: AuthenticatedUser) {
    this.allow(user, 'prescriptions', rolesFor('prescriptions.dispense'));
    return this.transaction(user, 'PRESCRIPTION_DISPENSED', async (tx) => {
      const rx = await tx.prescription.findUnique({
        where: { id },
        include: { stockItem: true },
      });
      if (!rx) throw new NotFoundException('Prescription was not found.');
      if (rx.dispensedAt)
        throw new ConflictException('Prescription already dispensed.');
      await this.openVisit(tx, rx.visitId);
      if (
        rx.stockItem.expiresAt <= new Date() ||
        rx.stockItem.quantity < rx.quantity
      )
        throw new BadRequestException('Stock is expired or insufficient.');
      await tx.stockItem.update({
        where: { id: rx.stockItemId },
        data: { quantity: { decrement: rx.quantity } },
      });
      await tx.stockMovement.create({
        data: {
          stockItemId: rx.stockItemId,
          prescriptionId: rx.id,
          quantity: -rx.quantity,
          reason: `Prescription ${id}`,
          recordedBy: user.sub,
        },
      });
      return tx.prescription.update({
        where: { id },
        data: { dispensedAt: new Date(), dispensedBy: user.sub },
        select: prescriptionSelect,
      });
    });
  }
  invoice(data: InvoiceDto, user: AuthenticatedUser) {
    this.allow(user, 'invoices', rolesFor('invoices.create'));
    return this.transaction(user, 'INVOICE_CREATED', async (tx) => {
      await this.openVisit(tx, data.visitId);
      return tx.invoice.create({
        data: { ...data, createdBy: user.sub },
        select: invoiceSelect,
      });
    });
  }
  payment(id: string, data: PaymentDto, user: AuthenticatedUser) {
    this.allow(user, 'invoices', rolesFor('invoices.payment'));
    return this.transaction(user, 'PAYMENT_RECORDED', async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id },
        include: {
          payments: { where: { reversal: null } },
          mpesaAttempt: true,
        },
      });
      if (!invoice) throw new NotFoundException('Invoice was not found.');
      if (invoice.mpesaAttempt)
        throw new BadRequestException(
          'Consultation STK payments cannot be recorded manually. Reconcile the M-Pesa request first.',
        );
      const paid = invoice.payments.reduce((sum, p) => sum + p.amountCents, 0);
      if (paid + data.amountCents > invoice.amountCents)
        throw new BadRequestException('Payment exceeds outstanding balance.');
      return tx.payment.create({
        data: {
          ...data,
          reference: data.reference.trim(),
          invoiceId: id,
          recordedBy: user.sub,
        },
        select: paymentSelect,
      });
    });
  }
  appointment(data: AppointmentDto, user: AuthenticatedUser) {
    this.allow(user, 'appointments', rolesFor('appointments.create'));
    if (new Date(data.scheduledAt) <= new Date())
      throw new BadRequestException('Appointment must be in the future.');
    return this.transaction(user, 'APPOINTMENT_BOOKED', async (tx) => {
      const patient = await tx.patient.findUnique({
        where: { id: data.patientId },
        select: { archivedAt: true },
      });
      if (!patient) throw new NotFoundException('Patient was not found.');
      if (patient.archivedAt)
        throw new BadRequestException(
          'Archived patients cannot book appointments.',
        );
      return tx.appointment.create({
        data: {
          ...data,
          scheduledAt: new Date(data.scheduledAt),
          createdBy: user.sub,
        },
        select: appointmentSelect,
      });
    });
  }
  appointmentStatus(id: string, status: string, user: AuthenticatedUser) {
    this.allow(user, 'appointments', rolesFor('appointments.create'));
    return this.transaction(user, 'APPOINTMENT_UPDATED', async (tx) => {
      const item = await tx.appointment.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Appointment was not found.');
      if (item.status !== 'BOOKED')
        throw new ConflictException('Appointment is already closed.');
      return tx.appointment.update({
        where: { id },
        data: { status },
        select: appointmentSelect,
      });
    });
  }
  async staff(data: StaffDto, user: AuthenticatedUser) {
    this.allow(user, 'staff');
    if (data.password != null) validateNewPassword(data.password);
    if (data.role !== 'PATIENT' && data.patientId)
      throw new BadRequestException(
        'Only patient accounts may link to a patient record.',
      );
    if (data.role === 'PATIENT' && data.additionalRoles?.length)
      throw new BadRequestException(
        'Patient accounts cannot have staff roles.',
      );
    const [primaryRole, ...additionalRoles] =
      data.role === 'PATIENT'
        ? [UserRole.PATIENT]
        : this.staffRoles([data.role, ...(data.additionalRoles ?? [])]);
    if (primaryRole === 'CLINIC_ADMIN' && user.role !== 'SUPER_ADMIN')
      throw new ForbiddenException(
        'Only a super administrator can assign clinic administrators.',
      );
    const menuItems = this.employeeMenu(data.menuItems ?? null, [
      primaryRole,
      ...additionalRoles,
    ]);
    const profile =
      data.role === 'PATIENT' ? {} : this.employeeProfileData(data);
    const temporary =
      data.assisted && data.password == null ? createTemporaryPassword() : null;
    const invitationPending = !temporary && data.password == null;
    const passwordHash = await hashPassword(
      temporary?.password ??
        data.password ??
        randomBytes(32).toString('base64url'),
    );
    const employee = await this.transaction(
      user,
      'STAFF_CREATED',
      async (tx) => {
        if (data.role === 'PATIENT')
          await this.activePatient(tx, data.patientId);
        return tx.user.create({
          data: {
            email: data.email.trim().toLowerCase(),
            firstName: data.firstName.trim(),
            lastName: data.lastName.trim(),
            role: primaryRole,
            additionalRoles,
            patientId: data.patientId,
            passwordHash,
            invitationPending,
            temporaryPasswordExpiresAt: temporary?.temporaryPasswordExpiresAt,
            ...profile,
            ...(data.menuItems == null ? {} : { menuItems }),
          },
          select: {
            id: true,
            email: true,
            role: true,
            additionalRoles: true,
            sessionVersion: true,
            pendingEmail: true,
          },
        });
      },
    );
    const { sessionVersion, pendingEmail, ...profileResult } = employee;
    const delivered = invitationPending
      ? await this.accountEmail
          .sendLink(
            { ...profileResult, sessionVersion, pendingEmail },
            'INVITATION',
          )
          .catch(() => false)
      : undefined;
    return temporary
      ? { ...profileResult, ...temporary }
      : {
          ...profileResult,
          ...(invitationPending ? { invitationPending, delivered } : {}),
        };
  }
  private async activePatient(
    tx: Prisma.TransactionClient,
    id?: string | null,
  ) {
    if (!id) throw new BadRequestException('A patient record is required.');
    const record = await tx.patient.findUnique({
      where: { id },
      select: { archivedAt: true },
    });
    if (!record) throw new NotFoundException('Patient was not found.');
    if (record.archivedAt)
      throw new BadRequestException(
        'Archived patients cannot access the portal.',
      );
  }
  private staffRoles(requested: string[]): UserRole[] {
    const unique = [...new Set(requested)];
    if (!unique.length || unique.some((role) => !STAFF_ROLES.includes(role)))
      throw new BadRequestException('Choose at least one valid staff role.');
    if (unique.includes('CLINIC_ADMIN')) {
      return [
        UserRole.CLINIC_ADMIN,
        ...(unique.filter((role) => role !== 'CLINIC_ADMIN') as UserRole[]),
      ];
    }
    return unique as UserRole[];
  }

  updateRole(
    id: string,
    requested: string | string[],
    user: AuthenticatedUser,
  ) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot change your own role.');
    const [role, ...additionalRoles] = this.staffRoles(
      typeof requested === 'string' ? [requested] : requested,
    );
    return this.transaction(user, 'STAFF_ROLE_CHANGED', async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw new NotFoundException('Staff member was not found.');
      if (target.role === 'PATIENT' || target.role === 'SUPER_ADMIN')
        throw new ForbiddenException('This account role cannot be changed.');
      if (
        user.role !== 'SUPER_ADMIN' &&
        (target.role === 'CLINIC_ADMIN' || role === 'CLINIC_ADMIN')
      )
        throw new ForbiddenException(
          'Only a super administrator can assign or manage clinic administrators.',
        );
      return tx.user.update({
        where: { id },
        data: { role, additionalRoles },
        select: { id: true, role: true, additionalRoles: true },
      });
    });
  }
  private async manageableEmployee(
    tx: Prisma.TransactionClient,
    id: string,
    user: AuthenticatedUser,
  ) {
    const target = await tx.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('Employee account was not found.');
    if (
      target.role === 'SUPER_ADMIN' ||
      (target.role === 'CLINIC_ADMIN' && user.role !== 'SUPER_ADMIN')
    )
      throw new ForbiddenException(
        'This administrator account cannot be managed by your account.',
      );
    return target;
  }
  private employeeMenu(menuItems: string[] | null, roles: UserRole[]) {
    if (menuItems === null) return Prisma.DbNull;
    const allowed = staffMenusFor(roles);
    if (
      roles.includes('PATIENT') ||
      menuItems.some((key) => !allowed.includes(key))
    ) {
      throw new BadRequestException('Choose menus available to this employee.');
    }
    return menuItems;
  }
  private editableAccessRole(
    requested: string,
    user: AuthenticatedUser,
  ): UserRole {
    this.allow(user, 'staff', rolesFor('staff.update'));
    const [role] = this.staffRoles([requested]);
    if (role === 'CLINIC_ADMIN' && user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only a super administrator can edit administrator access.',
      );
    }
    return role;
  }
  async workspaceAccess(user: AuthenticatedUser) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    const defaults = await this.db.workspaceMenuDefault.findUnique({
      where: { id: 1 },
    });
    return {
      menuItems: defaults?.menuItems ?? null,
      labels: defaults?.labels ?? {},
      shortcuts: defaults?.shortcuts ?? [],
    };
  }
  updateWorkspaceAccess(
    menuItems: string[] | null,
    user: AuthenticatedUser,
    labels?: Record<string, string>,
    shortcuts?: { target: string; label: string }[],
  ) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (menuItems !== null && !menuItems.includes('staff')) {
      throw new BadRequestException(
        'Keep Employees available to manage access.',
      );
    }
    const names = Object.entries(labels ?? {});
    if (
      names.some(
        ([key, name]) =>
          !STAFF_MENU_KEYS.includes(key) ||
          typeof name !== 'string' ||
          !name.trim() ||
          name.trim().length > 60,
      )
    ) {
      throw new BadRequestException(
        'Use a name of 1 to 60 characters for each workspace menu.',
      );
    }
    return this.transaction(user, 'WORKSPACE_ACCESS_UPDATED', async (tx) => {
      if (
        menuItems === null &&
        labels === undefined &&
        shortcuts === undefined
      ) {
        await tx.workspaceMenuDefault.deleteMany({ where: { id: 1 } });
      } else {
        const settings = {
          menuItems: menuItems ?? [...STAFF_MENU_KEYS],
          ...(labels === undefined
            ? {}
            : {
                labels: Object.fromEntries(
                  names.map(([key, name]) => [key, name.trim()]),
                ),
              }),
          ...(shortcuts === undefined
            ? {}
            : {
                shortcuts: shortcuts.map(({ target, label }) => ({
                  target,
                  label,
                })),
              }),
        };
        await tx.workspaceMenuDefault.upsert({
          where: { id: 1 },
          create: { id: 1, ...settings },
          update: settings,
        });
      }
      return { id: 'menus', menuItems };
    });
  }
  async roleAccess(requested: string, user: AuthenticatedUser) {
    const role = this.editableAccessRole(requested, user);
    const defaults = await this.db.roleMenuDefault.findUnique({
      where: { role },
    });
    return { menuItems: defaults?.menuItems ?? null };
  }
  updateRoleAccess(
    requested: string,
    menuItems: string[] | null,
    user: AuthenticatedUser,
  ) {
    const role = this.editableAccessRole(requested, user);
    this.employeeMenu(menuItems, [role]);
    return this.transaction(user, 'ROLE_ACCESS_UPDATED', async (tx) => {
      if (menuItems === null) {
        await tx.roleMenuDefault.deleteMany({ where: { role } });
      } else {
        await tx.roleMenuDefault.upsert({
          where: { role },
          create: { role, menuItems },
          update: { menuItems },
        });
      }
      return { id: role, menuItems };
    });
  }
  updateEmployeeMenu(
    id: string,
    menuItems: string[] | null,
    user: AuthenticatedUser,
  ) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot change your own menu here.');
    return this.transaction(user, 'STAFF_MENU_UPDATED', async (tx) => {
      const target = await this.manageableEmployee(tx, id, user);
      if (target.role === 'PATIENT')
        throw new BadRequestException(
          'Patient portal accounts use the patient menu.',
        );
      return tx.user.update({
        where: { id },
        data: {
          menuItems: this.employeeMenu(menuItems, assignedRoles(target)),
        },
        select: { id: true, menuItems: true },
      });
    });
  }
  private employeeProfileData(
    data: Pick<UpdateEmployeeDto, 'employeeIdNumber' | 'employeeContact'>,
  ) {
    return {
      ...(data.employeeIdNumber === undefined
        ? {}
        : { employeeIdNumber: data.employeeIdNumber?.trim() || null }),
      ...(data.employeeContact === undefined
        ? {}
        : { employeeContact: data.employeeContact?.trim() || null }),
    };
  }

  async updateEmployee(
    id: string,
    data: UpdateEmployeeDto,
    user: AuthenticatedUser,
  ) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot edit your own account here.');
    if (!data.firstName.trim() || !data.lastName.trim())
      throw new BadRequestException('Employee names cannot be blank.');
    const result = await this.transaction(user, 'STAFF_UPDATED', async (tx) => {
      const target = await this.manageableEmployee(tx, id, user);
      const nextEmail = data.email.trim().toLowerCase();
      if (nextEmail !== target.email) {
        const alreadyUsed = await tx.user.findUnique({
          where: { email: nextEmail },
          select: { id: true },
        });
        if (alreadyUsed && alreadyUsed.id !== id)
          throw new ConflictException('This email is already in use.');
      }
      const replaceInvitation =
        target.invitationPending && nextEmail !== target.email;
      const profile =
        target.role === 'PATIENT' ? {} : this.employeeProfileData(data);
      return tx.user
        .update({
          where: {
            id,
            ...(replaceInvitation
              ? {
                  invitationPending: true,
                  sessionVersion: target.sessionVersion,
                }
              : {}),
          },
          data: {
            firstName: data.firstName.trim(),
            lastName: data.lastName.trim(),
            ...(replaceInvitation
              ? {
                  email: nextEmail,
                  pendingEmail: null,
                  sessionVersion: { increment: 1 },
                }
              : {
                  pendingEmail: nextEmail === target.email ? null : nextEmail,
                }),
            ...profile,
          },
          select: {
            id: true,
            email: true,
            pendingEmail: true,
            invitationPending: true,
            sessionVersion: true,
            firstName: true,
            lastName: true,
            role: true,
            active: true,
            ...employeeProfile,
          },
        })
        .catch((error: unknown) => {
          if (
            replaceInvitation &&
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2025'
          )
            throw new ConflictException(
              'Account activation changed. Refresh and try again.',
            );
          throw error;
        })
        .then((employee) => ({ ...employee, replaceInvitation }));
    });
    const {
      sessionVersion,
      invitationPending,
      replaceInvitation,
      ...profileResult
    } = result;
    if (replaceInvitation || profileResult.pendingEmail) {
      const delivered = await this.accountEmail
        .sendLink(
          { ...profileResult, sessionVersion },
          replaceInvitation ? 'INVITATION' : 'VERIFY',
        )
        .catch(() => false);
      return {
        ...profileResult,
        ...(invitationPending ? { invitationPending } : {}),
        delivered,
      };
    }
    return profileResult;
  }
  async resetEmployeePassword(
    id: string,
    password: string | undefined,
    user: AuthenticatedUser,
    assisted = false,
  ) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot reset your own password here.');
    if (password != null) validateNewPassword(password);
    const temporary =
      assisted && password == null ? createTemporaryPassword() : null;
    const invitationPending = !temporary && password == null;
    const passwordHash = await hashPassword(
      temporary?.password ?? password ?? randomBytes(32).toString('base64url'),
    );
    const employee = await this.transaction(
      user,
      'STAFF_PASSWORD_RESET',
      async (tx) => {
        await this.manageableEmployee(tx, id, user);
        return tx.user.update({
          where: { id },
          data: {
            passwordHash,
            invitationPending,
            temporaryPasswordClaimedAt: null,
            temporaryPasswordExpiresAt:
              temporary?.temporaryPasswordExpiresAt ?? null,
            temporaryPasswordFailures: 0,
            sessionVersion: { increment: 1 },
          },
          select: {
            id: true,
            email: true,
            role: true,
            additionalRoles: true,
            sessionVersion: true,
            pendingEmail: true,
          },
        });
      },
    );
    const { sessionVersion, pendingEmail, ...profileResult } = employee;
    const delivered = invitationPending
      ? await this.accountEmail
          .sendLink(
            { ...profileResult, sessionVersion, pendingEmail },
            'INVITATION',
          )
          .catch(() => false)
      : undefined;
    return temporary
      ? { ...profileResult, ...temporary }
      : {
          ...profileResult,
          ...(invitationPending ? { invitationPending, delivered } : {}),
        };
  }
  reactivate(id: string, user: AuthenticatedUser) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot reactivate your own account.');
    return this.transaction(user, 'STAFF_REACTIVATED', async (tx) => {
      const target = await this.manageableEmployee(tx, id, user);
      if (target.role === 'PATIENT')
        await this.activePatient(tx, target.patientId);
      return tx.user.update({
        where: { id },
        data: { active: true, sessionVersion: { increment: 1 } },
        select: { id: true, active: true },
      });
    });
  }
  deleteEmployee(id: string, user: AuthenticatedUser) {
    this.allow(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot delete your own account.');
    return this.transaction(user, 'STAFF_REMOVED', async (tx) => {
      await this.manageableEmployee(tx, id, user);
      const activity = await Promise.all([
        tx.visit.count({ where: { createdById: id } }),
        tx.auditLog.count({ where: { userId: id } }),
        tx.workflowEvent.count({ where: { changedById: id } }),
        tx.careEntry.count({ where: { recordedBy: id } }),
        tx.labOrder.count({
          where: { OR: [{ requestedBy: id }, { resultedBy: id }] },
        }),
        tx.stockMovement.count({ where: { recordedBy: id } }),
        tx.prescription.count({
          where: { OR: [{ prescribedBy: id }, { dispensedBy: id }] },
        }),
        tx.invoice.count({ where: { createdBy: id } }),
        tx.payment.count({ where: { recordedBy: id } }),
        tx.appointment.count({ where: { createdBy: id } }),
        tx.expense.count({ where: { recordedBy: id } }),
        tx.admission.count({ where: { clinicianId: id } }),
        tx.admissionEvent.count({ where: { recordedBy: id } }),
        tx.recordAmendment.count({ where: { recordedBy: id } }),
        tx.paymentReversal.count({ where: { recordedBy: id } }),
      ]);
      if (activity.some((count) => count > 0)) {
        await tx.user.update({
          where: { id },
          data: { active: false, sessionVersion: { increment: 1 } },
        });
        return {
          id,
          deleted: false,
          active: false,
          message:
            'This account has clinic history. It has been deactivated and its history preserved.',
        };
      }
      await tx.user.delete({ where: { id } });
      return {
        id,
        deleted: true,
        message: 'Employee account permanently deleted.',
      };
    });
  }
  deactivate(id: string, user: AuthenticatedUser) {
    this.allow(user, 'staff');
    if (id === user.sub)
      throw new BadRequestException('You cannot deactivate your own account.');
    return this.transaction(user, 'STAFF_DEACTIVATED', async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw new NotFoundException('Staff member was not found.');
      if (
        target.role === 'SUPER_ADMIN' ||
        (target.role === 'CLINIC_ADMIN' && user.role !== 'SUPER_ADMIN')
      )
        throw new ForbiddenException(
          'Only a super administrator can manage clinic administrators.',
        );
      return tx.user.update({
        where: { id },
        data: { active: false, sessionVersion: { increment: 1 } },
        select: { id: true, active: true },
      });
    });
  }

  expense(data: ExpenseDto, user: AuthenticatedUser) {
    this.allow(user, 'expenses');
    if (!data.description.trim() || !data.reference.trim())
      throw new BadRequestException('Description and reference are required.');
    if (new Date(data.incurredAt) > new Date())
      throw new BadRequestException('Expense date cannot be in the future.');
    return this.transaction(user, 'EXPENSE_RECORDED', (tx) =>
      tx.expense.create({
        data: {
          ...data,
          description: data.description.trim(),
          reference: data.reference.trim(),
          incurredAt: new Date(data.incurredAt),
          recordedBy: user.sub,
        },
      }),
    );
  }
  async portal(user: AuthenticatedUser) {
    if (user.role !== 'PATIENT')
      throw new ForbiddenException('Patient access is required.');
    const account = await this.db.user.findUnique({
      where: {
        id: user.sub,
        active: true,
        role: 'PATIENT',
        sessionVersion: user.sessionVersion,
      },
      select: { patientId: true },
    });
    if (!account?.patientId)
      throw new NotFoundException(
        'No patient record is linked to this account.',
      );
    const ownedPatient = {
      archivedAt: null,
      portalAccount: {
        is: {
          id: user.sub,
          active: true,
          role: 'PATIENT',
          sessionVersion: user.sessionVersion,
        },
      },
    } satisfies Prisma.PatientWhereInput;
    const [record, nextAppointment] = await Promise.all([
      this.db.patient.findUnique({
        where: { id: account.patientId, ...ownedPatient },
        select: {
          patientNumber: true,
          firstName: true,
          lastName: true,
          allergies: true,
          medicalAlerts: true,
          appointments: {
            orderBy: { scheduledAt: 'desc' },
            take: 100,
            select: { id: true, scheduledAt: true, reason: true, status: true },
          },
          visits: {
            orderBy: { createdAt: 'desc' },
            take: 100,
            select: {
              id: true,
              visitNumber: true,
              status: true,
              reason: true,
              arrivedAt: true,
              labOrders: {
                where: { status: 'RESULTED' },
                select: {
                  id: true,
                  testName: true,
                  result: true,
                  resultedAt: true,
                  amendments: {
                    orderBy: { createdAt: 'asc' },
                    select: {
                      id: true,
                      text: true,
                      reason: true,
                      createdAt: true,
                    },
                  },
                },
              },
              prescriptions: {
                select: {
                  id: true,
                  instructions: true,
                  quantity: true,
                  dispensedAt: true,
                  stockItem: { select: { name: true } },
                },
              },
              invoices: {
                select: {
                  id: true,
                  description: true,
                  amountCents: true,
                  payments: {
                    where: { reversal: null },
                    select: {
                      amountCents: true,
                      method: true,
                      reference: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.db.appointment.findFirst({
        where: {
          patientId: account.patientId,
          patient: ownedPatient,
          status: 'BOOKED',
          scheduledAt: { gte: new Date() },
        },
        orderBy: { scheduledAt: 'asc' },
        select: { scheduledAt: true },
      }),
    ]);
    if (!record)
      throw new NotFoundException(
        'No patient record is linked to this account.',
      );
    return { ...record, nextAppointment: nextAppointment?.scheduledAt ?? null };
  }
  async patientFlow(user: AuthenticatedUser, input: ReportFilters) {
    this.allow(user, 'reports');
    if (!input.from || !input.to)
      throw new BadRequestException('Choose a start and end date.');
    const { dateRange, status, filters } = parseReportFilters(input);
    if (
      !dateRange?.gte ||
      !dateRange.lt ||
      dateRange.lt.getTime() - dateRange.gte.getTime() > 366 * 86400000
    )
      throw new BadRequestException('Choose a period of at most 366 days.');
    const visits = await this.db.visit.findMany({
      where: { arrivedAt: dateRange, status },
      orderBy: [{ arrivedAt: 'asc' }, { id: 'asc' }],
      take: 5001,
      select: {
        id: true,
        visitNumber: true,
        arrivedAt: true,
        status: true,
        patient: {
          select: {
            id: true,
            patientNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        createdBy: { select: { firstName: true, lastName: true } },
        workflowEvents: {
          orderBy: { changedAt: 'asc' },
          select: {
            toStatus: true,
            changedAt: true,
            changedBy: { select: { firstName: true, lastName: true } },
          },
        },
        careEntries: {
          orderBy: { createdAt: 'asc' },
          select: {
            department: true,
            createdAt: true,
            author: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    if (visits.length > 5000)
      throw new BadRequestException(
        'More than 5,000 visits match. Choose a shorter period.',
      );
    return { filters, visits };
  }
  async dashboard(user: AuthenticatedUser) {
    const roles = assignedRoles(user);
    if (!hasAnyRole(roles, [...ADMINS, ...STAFF_ROLES]))
      throw new ForbiddenException('This dashboard is for clinic staff.');
    const now = new Date();
    const date = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const today = parseReportFilters({ from: date, to: date }).dateRange;
    const modules = modulesFor(roles);
    const metrics: {
      key: string;
      menu: string;
      read: () => Promise<number>;
    }[] = [];
    const add = (key: string, menu: string, read: () => Promise<number>) =>
      metrics.push({ key, menu, read });

    if (canPerform(roles, 'visits.read'))
      add('visitsToday', 'desk', () =>
        this.db.visit.count({ where: { arrivedAt: today } }),
      );
    if (canPerform(roles, 'care.read')) {
      for (const department of careDepartmentsFor(roles)) {
        add(department, department.toLowerCase(), () =>
          this.db.careEntry.count({ where: { department, createdAt: today } }),
        );
      }
    }
    if (canPerform(roles, 'labs.read'))
      add('pendingLabs', 'labs', () =>
        this.db.labOrder.count({ where: { status: 'REQUESTED' } }),
      );
    if (
      modules.includes('prescriptions') &&
      canPerform(roles, 'prescriptions.read')
    ) {
      add('pendingPrescriptions', 'prescriptions', () =>
        this.db.prescription.count({
          where: {
            dispensedAt: null,
            visit: {
              status: { notIn: ['COMPLETED', 'DISCHARGED', 'CANCELLED'] },
            },
          },
        }),
      );
    }
    if (canPerform(roles, 'stock.read'))
      add('stockAlerts', 'stock', () =>
        this.db.stockItem.count({
          where: {
            OR: [
              { quantity: { lte: this.db.stockItem.fields.reorderLevel } },
              { expiresAt: { lte: new Date(now.getTime() + 30 * 86_400_000) } },
            ],
          },
        }),
      );
    if (canPerform(roles, 'movements.read'))
      add('stockMovements', 'movements', () =>
        this.db.stockMovement.count({ where: { createdAt: today } }),
      );
    if (modules.includes('inpatient'))
      add('currentAdmissions', 'inpatient', () =>
        this.db.admission.count({ where: { dischargedAt: null } }),
      );
    const appointmentMenu = canPerform(roles, 'appointments.read')
      ? 'appointments'
      : 'reports';
    if (
      canPerform(roles, 'appointments.read') ||
      canPerform(roles, 'reports.read')
    ) {
      add('appointmentsToday', appointmentMenu, () =>
        this.db.appointment.count({
          where: { status: 'BOOKED', scheduledAt: today },
        }),
      );
    }
    if (canPerform(roles, 'invoices.read'))
      add(
        'collectionsToday',
        'invoices',
        async () =>
          (
            await this.db.payment.aggregate({
              where: { createdAt: today, reversal: null },
              _sum: { amountCents: true },
            })
          )._sum.amountCents ?? 0,
      );
    if (canPerform(roles, 'expenses.read'))
      add(
        'expensesToday',
        'expenses',
        async () =>
          (
            await this.db.expense.aggregate({
              where: { incurredAt: today },
              _sum: { amountCents: true },
            })
          )._sum.amountCents ?? 0,
      );
    if (canPerform(roles, 'staff.read'))
      add('activeStaff', 'staff', () =>
        this.db.user.count({
          where: { active: true, role: { not: 'PATIENT' } },
        }),
      );

    return {
      generatedAt: now.toISOString(),
      metrics: await Promise.all(
        metrics.map(async ({ key, menu, read }) => ({
          key,
          menu,
          value: await read(),
        })),
      ),
    };
  }

  async reports(user: AuthenticatedUser, input: ReportFilters = {}) {
    this.allow(user, 'reports');
    const { dateRange, status, department, method, filters } =
      parseReportFilters(input);
    const visitWhere = { arrivedAt: dateRange, status };
    const [
      patients,
      visits,
      invoices,
      payments,
      stock,
      labPending,
      appointments,
      departments,
      drugUsage,
      expenses,
      allInvoices,
      allPayments,
      served,
    ] = await this.db.$transaction(
      [
        this.db.patient.count({ where: { createdAt: dateRange } }),
        this.db.visit.groupBy({
          by: ['status'],
          orderBy: { status: 'asc' },
          where: visitWhere,
          _count: true,
        }),
        this.db.invoice.aggregate({
          where: { createdAt: dateRange },
          _sum: { amountCents: true },
        }),
        this.db.payment.groupBy({
          by: ['method'],
          orderBy: { method: 'asc' },
          where: { createdAt: dateRange, method, reversal: null },
          _sum: { amountCents: true },
        }),
        this.db.stockItem.findMany({
          select: {
            id: true,
            name: true,
            batch: true,
            quantity: true,
            reorderLevel: true,
            expiresAt: true,
          },
        }),
        this.db.labOrder.count({
          where: { status: 'REQUESTED', createdAt: dateRange },
        }),
        this.db.appointment.count({
          where: { status: 'BOOKED', scheduledAt: dateRange },
        }),
        this.db.careEntry.groupBy({
          by: ['department'],
          orderBy: { department: 'asc' },
          where: { createdAt: dateRange, department },
          _count: true,
        }),
        this.db.prescription.groupBy({
          by: ['stockItemId'],
          orderBy: { stockItemId: 'asc' },
          where: { dispensedAt: dateRange ?? { not: null } },
          _sum: { quantity: true },
        }),
        this.db.expense.aggregate({
          where: { incurredAt: dateRange },
          _sum: { amountCents: true },
        }),
        this.db.invoice.aggregate({ _sum: { amountCents: true } }),
        this.db.payment.aggregate({
          where: { reversal: null },
          _sum: { amountCents: true },
        }),
        this.db.$queryRaw<
          { count: bigint }[]
        >(Prisma.sql`SELECT COUNT(DISTINCT "patientId") AS count FROM "Visit" WHERE TRUE
        ${dateRange?.gte ? Prisma.sql`AND "arrivedAt" >= ${dateRange.gte}` : Prisma.empty}
        ${dateRange?.lt ? Prisma.sql`AND "arrivedAt" < ${dateRange.lt}` : Prisma.empty}
        ${status ? Prisma.sql`AND "status" = ${status}::"VisitStatus"` : Prisma.empty}`),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const billedCents = invoices._sum.amountCents ?? 0;
    const collectedCents = payments.reduce(
      (sum, p) => sum + (p._sum?.amountCents ?? 0),
      0,
    );
    return {
      filters,
      generatedAt: new Date().toISOString(),
      patients,
      patientsServed: Number(served[0]?.count ?? 0),
      visits,
      billedCents,
      collectedCents,
      expensesCents: expenses._sum.amountCents ?? 0,
      outstandingCents:
        (allInvoices._sum.amountCents ?? 0) -
        (allPayments._sum.amountCents ?? 0),
      departments,
      payments,
      labPending,
      appointments,
      drugUsage: drugUsage.map((d) => ({
        ...d,
        name: stock.find((s) => s.id === d.stockItemId)?.name ?? d.stockItemId,
      })),
      stockAlerts: stock.filter(
        (s) =>
          s.quantity <= s.reorderLevel ||
          s.expiresAt <= new Date(Date.now() + 30 * 86400000),
      ),
    };
  }
}
