import { Module } from "@nestjs/common";
import { GatewayController } from "./gateway.controller";
import { RequestContextService } from "./request-context.service";

@Module({
  controllers: [GatewayController],
  providers: [RequestContextService],
})
export class AppModule {}
