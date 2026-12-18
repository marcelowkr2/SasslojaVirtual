import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import helmet from "helmet";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.use(helmet());
  const exactOrigins = process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [];
  const subdomainPattern = process.env.CORS_SUBDOMAIN_PATTERN
    ? new RegExp(process.env.CORS_SUBDOMAIN_PATTERN)
    : /^https?:\/\/(?:[a-z0-9-]+\.)?(?:localhost|plataforma\.local)(:\d+)?$/i;
  app.enableCors({
    origin(origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) {
      if (!origin || exactOrigins.includes(origin) || subdomainPattern.test(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  });
  const port = Number(process.env.GATEWAY_PORT ?? 3000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`API Gateway listening on port ${port}`, "Bootstrap");
}

void bootstrap();
