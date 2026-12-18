import { Module } from "@nestjs/common";
import { CatalogController } from "./catalog.controller";
import { CatalogObjectStorage } from "./catalog-object-storage";
import { CatalogRepository } from "./catalog.repository";
import { CatalogService } from "./catalog.service";

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, CatalogRepository, CatalogObjectStorage],
})
export class AppModule {}
