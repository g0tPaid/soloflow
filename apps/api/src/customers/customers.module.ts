import { CustomerNdaController } from './customer-nda.controller';
import { ProjectsController, PortalProjectsController } from './projects.controller';
import { ProjectAdminGuard } from './project-admin.guard';
import { DropshipPortalController } from './dropship-portal.controller';
import { DropshipPortalService } from './dropship-portal.service';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';

@Module({
  controllers: [CustomerNdaController, DropshipPortalController, CustomersController, ProjectsController, PortalProjectsController],
  providers: [DropshipPortalService, TenantMemberGuard, ProjectAdminGuard, CustomersService],
})
export class CustomersModule {}
