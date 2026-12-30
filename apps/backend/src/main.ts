import type { Request, Response, NextFunction } from "express";
import cookieParser from "cookie-parser";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.setGlobalPrefix("api/v1", {
    exclude: ["health"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  const allowed = buildOriginPolicy();
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!allowed(req.headers.origin)) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.enableCors({
    origin: true,
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle("Trading Card API")
    .setDescription(
      "Scan, catalog, and import endpoints for the Trading Card app",
    )
    .setVersion("0.1.0")
    .addCookieAuth("trading_card_session")
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("api/docs", app, swaggerDocument);

  const port = process.env.PORT ? Number(process.env.PORT) : 3001;
  if (process.env.HOST) await app.listen(port, process.env.HOST);
  else await app.listen(port);
}

function buildOriginPolicy() {
  const configuredOrigins = (process.env.CORS_ORIGIN || "http://localhost:3000")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return (origin?: string) =>
    origin === undefined ||
    configuredOrigins.includes(origin) ||
    (process.env.NODE_ENV !== "production" && isLocalDevOrigin(origin));
}

function isLocalDevOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return (
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      ["http:", "https:"].includes(url.protocol)
    );
  } catch {
    return false;
  }
}

void bootstrap();
