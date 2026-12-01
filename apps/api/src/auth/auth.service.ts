import { BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { staffMenusFor, WORKSPACE_DESTINATIONS } from '@cms/access';
import { type RoleMenuDefault, type UserRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { createHmac, randomInt } from 'node:crypto';
import { TEMPORARY_PASSWORD_MAX_FAILURES } from './temporary-password';
import { validateNewPassword } from './password-policy';
import { validateProfilePhoto } from './profile-photo';
import { PrismaService } from '../prisma/prisma.service';
const nodemailer = require('nodemailer') as typeof import('nodemailer');
const DUMMY_PASSWORD_HASH = '$2b$12$Fdi9tlurYZVfG1QKHgt/yeyz3FRkQA9rGg78pVTOIpsQt4r1Q5uqG';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private recoveryHash(userId:string, code:string) {
    return createHmac('sha256', process.env.JWT_SECRET!).update(`${userId}:${code}`).digest('hex');
  }

  async requestRecovery(email:string) {
    const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) throw new ServiceUnavailableException('Password recovery email is not configured.');
    const user = await this.prisma.user.findUnique({where:{email:email.trim().toLowerCase()},select:{id:true,email:true,active:true,sessionVersion:true,patient:{select:{archivedAt:true}}}});
    if (!user?.active || user.patient?.archivedAt) return;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = this.recoveryHash(user.id,code);
    const changed = await this.prisma.$executeRaw`INSERT INTO "PasswordRecovery" ("userId","codeHash","sessionVersion","expiresAt") VALUES (${user.id}::uuid,${codeHash},${user.sessionVersion},NOW() + INTERVAL '10 minutes') ON CONFLICT ("userId") DO UPDATE SET "codeHash"=EXCLUDED."codeHash", "sessionVersion"=EXCLUDED."sessionVersion", "expiresAt"=EXCLUDED."expiresAt", "attempts"=0, "createdAt"=NOW() WHERE "PasswordRecovery"."createdAt" < NOW() - INTERVAL '60 seconds'`;
    if (!changed) return;
    const port = Number(process.env.SMTP_PORT ?? 465);
    const transport = nodemailer.createTransport({host:SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:SMTP_USER,pass:SMTP_PASSWORD},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
    try { await transport.sendMail({from:SMTP_FROM,to:user.email,subject:'Your clinic password reset code',text:`Your password reset code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`}); }
    catch { this.logger.error('Password recovery email could not be delivered. Check SMTP settings.'); await this.prisma.$executeRaw`DELETE FROM "PasswordRecovery" WHERE "userId"=${user.id}::uuid AND "codeHash"=${codeHash}`; }
    finally { transport.close(); }
  }

  async resetRecovery(email:string, code:string, password:string) {
    validateNewPassword(password);
    const user = await this.prisma.user.findUnique({where:{email:email.trim().toLowerCase()},select:{id:true,active:true,sessionVersion:true,patient:{select:{archivedAt:true}}}});
    if (!user?.active || user.patient?.archivedAt) throw new BadRequestException('The code is invalid or expired.');
    const passwordHash = await hash(password,12);
    const codeHash = this.recoveryHash(user.id,code);
    const success = await this.prisma.$transaction(async tx => {
      const attempted = await tx.$executeRaw`UPDATE "PasswordRecovery" SET "attempts"="attempts"+1 WHERE "userId"=${user.id}::uuid AND "expiresAt">NOW() AND "attempts"<5 AND "sessionVersion"=${user.sessionVersion}`;
      if (!attempted) return false;
      const consumed = await tx.$executeRaw`DELETE FROM "PasswordRecovery" WHERE "userId"=${user.id}::uuid AND "codeHash"=${codeHash} AND "expiresAt">NOW() AND "sessionVersion"=${user.sessionVersion}`;
      if (!consumed) return false;
      const changed = await tx.user.updateMany({where:{id:user.id,active:true,sessionVersion:user.sessionVersion},data:{passwordHash,temporaryPasswordExpiresAt:null,temporaryPasswordFailures:0,sessionVersion:{increment:1}}});
      if (!changed.count) return false;
      await tx.auditLog.create({data:{userId:user.id,action:'AUTH_PASSWORD_RESET',entityType:'User',entityId:user.id}});
      return true;
    });
    if (!success) throw new BadRequestException('The code is invalid or expired.');
  }

  async signIn(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    const matches = await compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (user?.active && user.temporaryPasswordExpiresAt) {
      if (!matches) {
        await this.prisma.user.updateMany({
          where:{id:user.id,active:true,sessionVersion:user.sessionVersion,temporaryPasswordExpiresAt:{gt:new Date()},temporaryPasswordFailures:{lt:TEMPORARY_PASSWORD_MAX_FAILURES}},
          data:{temporaryPasswordFailures:{increment:1}},
        });
      } else if (user.temporaryPasswordExpiresAt.getTime() <= Date.now() || user.temporaryPasswordFailures >= TEMPORARY_PASSWORD_MAX_FAILURES) {
        throw new UnauthorizedException('Temporary password expired or locked. Ask an administrator for a new one.');
      }
    }
    if (!user || !user.active || !matches) {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    if (user.patientId) {
      const patient = await this.prisma.patient.findUnique({where:{id:user.patientId},select:{archivedAt:true}});
      if (!patient || patient.archivedAt) throw new UnauthorizedException('Account is unavailable.');
    }
    await this.prisma.auditLog.create({data:{userId:user.id,action:'AUTH_LOGIN',entityType:'User',entityId:user.id}});

    const payload = {
      sub: user.id,
      sessionVersion: user.sessionVersion,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    };
    const token = await this.jwt.signAsync(payload);
    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        additionalRoles: user.additionalRoles,
        ...await this.resolveWorkspaceMenus(user),
        profilePhoto: user.profilePhoto,
        mustChangePassword: Boolean(user.temporaryPasswordExpiresAt),
      },
    };
  }

  async signOut(token?: string) {
    if (!token) return;
    let payload: {sub:string; sessionVersion?:number};
    try { payload = await this.jwt.verifyAsync(token); } catch { return; }
    if (!payload.sub) return;
    await this.prisma.$transaction(async tx => {
      const changed = await tx.user.updateMany({where:{id:payload.sub,sessionVersion:payload.sessionVersion??0},data:{sessionVersion:{increment:1}}});
      if (changed.count) await tx.auditLog.create({data:{userId:payload.sub,action:'AUTH_LOGOUT',entityType:'User',entityId:payload.sub}});
    });
  }

  async changePassword(id:string, currentPassword:string, password:string, profilePhoto?:string|null) {
    validateNewPassword(password);
    const user = await this.prisma.user.findUnique({where:{id}});
    if (!user?.active || !(await compare(currentPassword,user.passwordHash))) throw new UnauthorizedException('Current password is incorrect.');
    if (user.temporaryPasswordExpiresAt && (user.temporaryPasswordExpiresAt.getTime() <= Date.now() || user.temporaryPasswordFailures >= TEMPORARY_PASSWORD_MAX_FAILURES)) {
      throw new UnauthorizedException('Temporary password expired or locked.');
    }
    const photo = profilePhoto === undefined ? {} : {profilePhoto:validateProfilePhoto(profilePhoto)};
    if (await compare(password,user.passwordHash)) throw new BadRequestException('Choose a different password.');
    const passwordHash = await hash(password,12);
    await this.prisma.$transaction(async tx => {
      const changed = await tx.user.updateMany({
        where:{
          id, active:true, passwordHash:user.passwordHash, sessionVersion:user.sessionVersion,
          ...(user.temporaryPasswordExpiresAt ? {
            temporaryPasswordExpiresAt:{gt:new Date()},
            temporaryPasswordFailures:{lt:TEMPORARY_PASSWORD_MAX_FAILURES},
          } : {}),
        },
        data:{passwordHash,temporaryPasswordExpiresAt:null,temporaryPasswordFailures:0,sessionVersion:{increment:1},...photo},
      });
      if (!changed.count) throw new ConflictException('Account changed. Sign in and try again.');
      await tx.auditLog.create({data:{userId:id,action:'AUTH_PASSWORD_CHANGED',entityType:'User',entityId:id}});
    });
  }

  async updateProfile(userId: string, photo: string | null) {
    const profilePhoto = validateProfilePhoto(photo);
    return this.prisma.user.update({where:{id:userId}, data:{profilePhoto}, select:{profilePhoto:true}});
  }

  async getActiveUser(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, active: true },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, additionalRoles: true, menuItems: true, profilePhoto: true, temporaryPasswordExpiresAt: true },
    });
    if (!user) throw new UnauthorizedException('Account is unavailable.');
    const { temporaryPasswordExpiresAt, ...profile } = user;
    return {...profile,...await this.resolveWorkspaceMenus(user),mustChangePassword:Boolean(temporaryPasswordExpiresAt)};
  }

  private async resolveWorkspaceMenus(user: { role: UserRole; additionalRoles: UserRole[]; menuItems: unknown }) {
    if (user.role === 'PATIENT') return {menuItems:user.menuItems};
    const roles = [user.role, ...user.additionalRoles];
    const [workspace, defaults] = await Promise.all([
      this.prisma.workspaceMenuDefault.findUnique({ where: { id: 1 } }),
      user.menuItems == null && user.role !== 'SUPER_ADMIN'
        ? this.prisma.roleMenuDefault.findMany({ where: { role: { in: roles } } })
        : [] as RoleMenuDefault[],
    ]);
    const individual = Array.isArray(user.menuItems)
      ? staffMenusFor(roles, user.menuItems)
      : defaults.length ? [...new Set(roles.flatMap(role => staffMenusFor(role, defaults.find(item => item.role === role)?.menuItems)))] : null;
    const menuItems = workspace ? (individual ?? staffMenusFor(roles)).filter(key => workspace.menuItems.includes(key)) : individual;
    const visibleMenus = menuItems ?? staffMenusFor(roles);
    return {
      menuItems,
      menuLabels: workspace?.labels ?? {},
      menuShortcuts: Array.isArray(workspace?.shortcuts) ? workspace.shortcuts.filter(shortcut =>
        shortcut && typeof shortcut === 'object' && !Array.isArray(shortcut)
        && typeof shortcut.target === 'string' && (visibleMenus.includes(shortcut.target)
          || (Object.hasOwn(WORKSPACE_DESTINATIONS, shortcut.target)
            && WORKSPACE_DESTINATIONS[shortcut.target].some(menu => visibleMenus.includes(menu))))
      ) : [],
    };
  }
}
