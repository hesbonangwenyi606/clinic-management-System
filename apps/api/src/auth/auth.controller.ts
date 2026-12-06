import { Body, Controller, Get, Patch, Post, Res, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { CurrentUser } from './current-user.decorator';
import { AuthenticatedUser } from './auth.types';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from './public.decorator';
import { ServiceAuthorized } from './service-authorized.decorator';
import { AllowTemporaryPassword } from './temporary-password';
import { ChangePasswordDto, ProfilePhotoDto } from './dto/change-password.dto';
import {
  EmailTokenDto,
  MfaChallengeDto,
  MfaResetDto,
  RequestRecoveryDto,
  ResetRecoveryDto,
} from './dto/password-recovery.dto';

import { AccountEmailService } from './account-email.service';
import { DistributedThrottler } from '../redis/distributed-throttler';
import { BadRequestException } from '@nestjs/common';

import {
  SESSION_COOKIE,
  sessionCookieOptions,
  setSessionCookie,
} from './session';

@Controller('auth')
@ServiceAuthorized()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly email: AccountEmailService,
    private readonly limiter: DistributedThrottler,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('login')
  async login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.limiter.limitAccount('login', body.email, 12, 300_000);
    const result = await this.auth.signIn(body.email, body.password);
    if ('challenge' in result)
      return { challenge: result.challenge, setupKey: result.setupKey };
    setSessionCookie(response, result);
    return { user: result.user };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('mfa')
  async completeMfa(
    @Body() body: MfaChallengeDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.completeMfa(body.challenge, body.code);
    setSessionCookie(response, result);
    return { user: result.user, recoveryCodes: result.recoveryCodes };
  }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('mfa/reset')
  async resetMfa(
    @Body() body: MfaResetDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.limiter.limitAccount('mfa-reset', user.sub, 5, 300_000);
    await this.auth.resetMfa(user.sub, body.password, body.recoveryCode ?? '');
    return { success: true };
  }

  @Public()
  @Post('logout')
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    await this.auth.signOut(request.cookies?.[SESSION_COOKIE]);
    return { success: true };
  }

  private async requestLink(
    email: string,
    purpose: 'RESET' | 'INVITATION' | 'VERIFY',
  ) {
    await this.limiter.limitAccount(purpose, email, 3, 300_000);
    await this.email.queue(email, purpose);
    return { accepted: true };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('password-recovery')
  requestRecovery(@Body() body: RequestRecoveryDto) {
    return this.requestLink(body.email, 'RESET');
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('invitation/resend')
  resendInvitation(@Body() body: RequestRecoveryDto) {
    return this.requestLink(body.email, 'INVITATION');
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('email-verification/resend')
  resendVerification(@Body() body: RequestRecoveryDto) {
    return this.requestLink(body.email, 'VERIFY');
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('email-verification')
  async verify(@Body() body: EmailTokenDto) {
    await this.email.consume('VERIFY', body.token);
    return { success: true };
  }

  private async setFromLink(
    purpose: 'RESET' | 'INVITATION',
    body: ResetRecoveryDto,
  ) {
    if (body.password !== body.confirmation)
      throw new BadRequestException('Passwords must match.');
    await this.email.consume(purpose, body.token, body.password);
    return { success: true };
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('password-recovery/reset')
  resetRecovery(@Body() body: ResetRecoveryDto) {
    return this.setFromLink('RESET', body);
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('invitation/activate')
  activate(@Body() body: ResetRecoveryDto) {
    return this.setFromLink('INVITATION', body);
  }

  @AllowTemporaryPassword()
  @Post('password')
  async changePassword(
    @Body() body: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.changePassword(
      user.sub,
      body.currentPassword,
      body.password,
      body.profilePhoto,
    );
    response.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    return { success: true };
  }

  @Patch('profile')
  updateProfile(
    @Body() body: ProfilePhotoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.auth.updateProfile(user.sub, body.profilePhoto);
  }

  @AllowTemporaryPassword()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.getActiveUser(user.sub);
  }
}
