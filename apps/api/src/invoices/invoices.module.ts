import { TenantMemberGuard } from '../common/tenant-member.guard';
import { Module, forwardRef } from '@nestjs/common';
import { StaffShipmentSync } from './staff-shipment-sync';
import { InvoicesService } from './invoices.service';
import { InvoicesController } from './invoices.controller';
import { PublicInvoicesController } from './public-invoices.controller';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { InventoryModule } from '../inventory/inventory.module';

@Module({
  imports: [forwardRef(() => InventoryModule), WhatsAppModule],
  controllers: [InvoicesController, PublicInvoicesController],
  providers: [TenantMemberGuard, InvoicesService, StaffShipmentSync],
})
export class InvoicesModule {}
