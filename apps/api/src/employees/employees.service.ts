import {
  rolesFor,
  STAFF_MENU_KEYS,
  STAFF_ROLES,
  staffMenusFor,
} from '@cms/access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, User, UserRole } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { backgroundEmailEnabled } from '../auth/account-email-outbox';
import { AccountEmailService } from '../auth/account-email.service';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { hashPassword, validateNewPassword } from '../auth/password-policy';
import { createTemporaryPassword } from '../auth/temporary-password';
import { PrismaService } from '../prisma/prisma.service';
import { StaffDto, UpdateEmployeeDto } from './employees.dto';

import { allowOperation } from '../auth/operations-access';
import { AuditedTransaction } from '../prisma/audited-transaction.service';

const employeeProfile = { employeeIdNumber: true, employeeContact: true };

@Injectable()
export class EmployeesService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
    private readonly accountEmail: AccountEmailService,
  ) {}
  async staff(data: StaffDto, user: AuthenticatedUser) {
    allowOperation(user, 'staff');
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
    const employee = await this.audit.run(user, 'STAFF_CREATED', async (tx) => {
      if (data.role === 'PATIENT') await this.activePatient(tx, data.patientId);
      const employee = await tx.user.create({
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
      const queued =
        invitationPending && backgroundEmailEnabled()
          ? await this.accountEmail.queueLink(tx, employee, 'INVITATION')
          : undefined;
      return { ...employee, queued };
    });
    return this.registrationResult(employee, invitationPending, temporary);
  }

  private async registrationResult(
    employee: Pick<
      User,
      | 'id'
      | 'email'
      | 'role'
      | 'additionalRoles'
      | 'sessionVersion'
      | 'pendingEmail'
    > & { queued?: boolean },
    invitationPending: boolean,
    temporary: ReturnType<typeof createTemporaryPassword> | null,
  ) {
    const { sessionVersion, pendingEmail, queued, ...profile } = employee;
    if (temporary) return { ...profile, ...temporary };
    if (!invitationPending) return profile;
    if (backgroundEmailEnabled())
      return { ...profile, invitationPending, queued };
    const delivered = await this.accountEmail
      .sendLink({ ...profile, sessionVersion, pendingEmail }, 'INVITATION')
      .catch(() => false);
    return { ...profile, invitationPending, delivered };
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot change your own role.');
    const [role, ...additionalRoles] = this.staffRoles(
      typeof requested === 'string' ? [requested] : requested,
    );
    return this.audit
      .run(
        user,
        'STAFF_ROLE_CHANGED',
        async (tx) => {
          const target = await tx.user.findUnique({ where: { id } });
          if (!target)
            throw new NotFoundException('Staff member was not found.');
          if (target.role === 'PATIENT' || target.role === 'SUPER_ADMIN')
            throw new ForbiddenException(
              'This account role cannot be changed.',
            );
          if (
            user.role !== 'SUPER_ADMIN' &&
            (target.role === 'CLINIC_ADMIN' || role === 'CLINIC_ADMIN')
          )
            throw new ForbiddenException(
              'Only a super administrator can assign or manage clinic administrators.',
            );
          const employee = await tx.user.update({
            where: { id },
            data: { role, additionalRoles },
            select: { id: true, role: true, additionalRoles: true },
          });
          return {
            employee,
            previousRoles: [target.role, ...target.additionalRoles],
          };
        },
        ({ employee, previousRoles }) => ({
          entityType: 'User',
          entityId: employee.id,
          changedFields: ['role', 'additionalRoles'],
          previousRoles,
          resultingRoles: [employee.role, ...employee.additionalRoles],
        }),
      )
      .then(({ employee }) => employee);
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
    const [role] = this.staffRoles([requested]);
    if (role === 'CLINIC_ADMIN' && user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only a super administrator can edit administrator access.',
      );
    }
    return role;
  }
  async workspaceAccess(user: AuthenticatedUser) {
    allowOperation(user, 'staff', rolesFor('staff.update'));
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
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
    return this.audit.run(user, 'WORKSPACE_ACCESS_UPDATED', async (tx) => {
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
    return this.audit.run(user, 'ROLE_ACCESS_UPDATED', async (tx) => {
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot change your own menu here.');
    return this.audit.run(user, 'STAFF_MENU_UPDATED', async (tx) => {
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot edit your own account here.');
    if (!data.firstName.trim() || !data.lastName.trim())
      throw new BadRequestException('Employee names cannot be blank.');
    const { employee, replaceInvitation, queued } = await this.audit.run(
      user,
      'STAFF_UPDATED',
      async (tx) => {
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
        const employee = await tx.user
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
          });
        const changedFields = [
          ...(target.firstName !== employee.firstName ? ['firstName'] : []),
          ...(target.lastName !== employee.lastName ? ['lastName'] : []),
          ...(target.email !== employee.email ||
          target.pendingEmail !== employee.pendingEmail
            ? ['email']
            : []),
          ...(Object.hasOwn(profile, 'employeeIdNumber') &&
          target.employeeIdNumber !== employee.employeeIdNumber
            ? ['employeeIdNumber']
            : []),
          ...(Object.hasOwn(profile, 'employeeContact') &&
          target.employeeContact !== employee.employeeContact
            ? ['employeeContact']
            : []),
        ];
        const queued =
          backgroundEmailEnabled() &&
          (replaceInvitation || employee.pendingEmail)
            ? await this.accountEmail.queueLink(
                tx,
                employee,
                replaceInvitation ? 'INVITATION' : 'VERIFY',
              )
            : undefined;
        return { employee, replaceInvitation, changedFields, queued };
      },
      ({ employee, changedFields }) => ({
        entityType: 'User',
        entityId: employee.id,
        changedFields,
      }),
    );
    const { sessionVersion, invitationPending, ...profileResult } = employee;
    if (replaceInvitation || profileResult.pendingEmail) {
      const result = {
        ...profileResult,
        ...(invitationPending ? { invitationPending } : {}),
      };
      if (backgroundEmailEnabled()) return { ...result, queued };
      const delivered = await this.accountEmail
        .sendLink(
          { ...profileResult, sessionVersion },
          replaceInvitation ? 'INVITATION' : 'VERIFY',
        )
        .catch(() => false);
      return { ...result, delivered };
    }
    return profileResult;
  }
  async resetEmployeePassword(
    id: string,
    password: string | undefined,
    user: AuthenticatedUser,
    assisted = false,
  ) {
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot reset your own password here.');
    if (password != null) validateNewPassword(password);
    const temporary =
      assisted && password == null ? createTemporaryPassword() : null;
    const invitationPending = !temporary && password == null;
    const passwordHash = await hashPassword(
      temporary?.password ?? password ?? randomBytes(32).toString('base64url'),
    );
    const employee = await this.audit.run(
      user,
      'STAFF_PASSWORD_RESET',
      async (tx) => {
        await this.manageableEmployee(tx, id, user);
        const employee = await tx.user.update({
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
        const queued =
          invitationPending && backgroundEmailEnabled()
            ? await this.accountEmail.queueLink(tx, employee, 'INVITATION')
            : undefined;
        return { ...employee, queued };
      },
    );
    return this.registrationResult(employee, invitationPending, temporary);
  }
  reactivate(id: string, user: AuthenticatedUser) {
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot reactivate your own account.');
    return this.audit.run(user, 'STAFF_REACTIVATED', async (tx) => {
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
    allowOperation(user, 'staff', rolesFor('staff.update'));
    if (id === user.sub)
      throw new BadRequestException('You cannot delete your own account.');
    return this.audit.run(user, 'STAFF_REMOVED', async (tx) => {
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
    allowOperation(user, 'staff');
    if (id === user.sub)
      throw new BadRequestException('You cannot deactivate your own account.');
    return this.audit.run(user, 'STAFF_DEACTIVATED', async (tx) => {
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
  staffList() {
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
  }
}
