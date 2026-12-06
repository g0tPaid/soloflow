import { Module } from '@nestjs/common';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { GoogleCalendarController } from './google-calendar.controller';
import { GoogleCalendarService } from './google-calendar.service';
@Module({controllers:[GoogleCalendarController],providers:[GoogleCalendarService,TenantMemberGuard]})
export class GoogleCalendarModule {}
