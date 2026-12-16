import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import helmet from "helmet";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.use(helmet());
  app.enableCors({
    origin: process.env.CORS_ORIGINS?.split(",") ?? false,
    credentials: true,
  });
  const port = Number(process.env.GATEWAY_PORT ?? 3000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`API Gateway listening on port ${port}`, "Bootstrap");
}

void bootstrap();
