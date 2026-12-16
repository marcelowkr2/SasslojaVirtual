import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env.SUBSCRIPTION_PORT ?? 3003);
  await app.listen(port, "0.0.0.0");
  Logger.log(`Subscription service listening on port ${port}`, "Bootstrap");
}
void bootstrap();
