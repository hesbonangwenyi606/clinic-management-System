import { rolesFor } from '@cms/access';
import {
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { AuditedTransactionModule } from '../prisma/audited-transaction.service';
import {
  OpenPrivacyRequest,
  PatientExportQuery,
  ReviewPrivacyRequest,
} from './privacy.dto';
import { PrivacyService } from './privacy.service';

@Controller('privacy')
@Roles(...(rolesFor('audit.read') as UserRole[]))
class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('patients/:id/requests')
  list(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('after', new ParseUUIDPipe({ optional: true })) after?: string,
  ) {
    return this.privacy.list(id, after);
  }

  @Post('patients/:id/requests')
  open(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: OpenPrivacyRequest,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.privacy.open(id, input, user);
  }

  @Patch('requests/:id')
  review(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: ReviewPrivacyRequest,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.privacy.review(id, input, user);
  }

  @Get('patients/:id/export')
  @Header('Cache-Control', 'no-store')
  async export(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() range: PatientExportQuery,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const json = await this.privacy.export(id, range, user);
    return new StreamableFile(Buffer.from(json, 'utf8'), {
      type: 'application/json; charset=utf-8',
      disposition: 'attachment; filename="patient-record.json"',
    });
  }
}

@Module({
  imports: [AuditedTransactionModule],
  controllers: [PrivacyController],
  providers: [PrivacyService],
})
export class PrivacyModule {}
