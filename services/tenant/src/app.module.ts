import { Module } from "@nestjs/common";
import { TenantController } from "./tenant.controller";
import { TenantService } from "./tenant.service";
import { TenantRepository } from "./tenant.repository";
import { TenantObjectStorage } from "./tenant-object-storage";

@Module({
  controllers: [TenantController],
  providers: [TenantService, TenantRepository, TenantObjectStorage],
})
export class AppModule {}
