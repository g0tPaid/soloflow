import { Module } from '@nestjs/common';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { WhatsAppController } from './whatsapp.controller';
import { WhatsAppAutomationService } from './whatsapp-automation.service';
import { WHATSAPP_TRANSPORT, createTransportFromEnv } from './transport';

@Module({
  controllers: [WhatsAppController],
  providers: [
    TenantMemberGuard,
    WhatsAppAutomationService,
    { provide: WHATSAPP_TRANSPORT, useFactory: () => createTransportFromEnv() },
  ],
  exports: [WhatsAppAutomationService],
})
export class WhatsAppModule {}
