import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { GoogleAdsController } from './google-ads.controller';
import { AdminService, SuperAdminGuard } from './admin.service';

@Module({
  controllers: [AdminController, GoogleAdsController],
  providers: [AdminService, SuperAdminGuard],
})
export class AdminModule {}
