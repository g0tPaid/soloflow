import { CustomerUpdatesController, PortalCustomerUpdatesController } from './customer-updates.controller';
import { PublicPortalQuoteRequestsController, AdminPortalQuoteRequestsController } from './portal-quote-requests.controller';
import { ProjectsController, PortalProjectsController } from './projects.controller';
import { CustomerCabinetController, PortalCustomerCabinetController } from './customer-cabinet.controller';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalController } from './dropship-portal.controller';
import { DropshipPortalService } from './dropship-portal.service';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { CustomerNdaController, PublicNdaController } from './customer-nda.controller';
import { CustomerNdaService } from './customer-nda.service';

@Module({
  controllers: [CustomerCabinetController, PortalCustomerCabinetController, CustomerUpdatesController, PortalCustomerUpdatesController, PublicPortalQuoteRequestsController, AdminPortalQuoteRequestsController, DropshipPortalController, CustomersController, ProjectsController, PortalProjectsController, CustomerNdaController, PublicNdaController],
  providers: [DropshipPortalService, TenantMemberGuard, ProjectAdminGuard, CustomersService, CustomerNdaService],
})
export class CustomersModule {}
