import "reflect-metadata";
import express from "express";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { AppConfigService } from "./config/app-config.service";
import { DbService } from "./db/db.service";
import { AuthService } from "./auth/auth.service";
import { SeedService } from "./seed/seed.service";
import { FlightPollerService } from "./flights/flights.service";
import { RatesService } from "./rates/rates.service";
import { HttpExceptionFilter } from "./common/http-exception.filter";

/**
 * Bootstrap — mirrors the original Express start():
 *   wait for the DB (retry loop) → initSchema → ensureScotlandTrip →
 *   ensureAdminUser → seedIfEmpty → start flight poller → start rate
 *   fetcher → listen.
 */
async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Open CORS, same as the original app.use(cors()).
  app.enableCors();
  // 1mb JSON bodies (avatar/logo data URLs). Registered before Nest's
  // internal parser, so it wins: express.json skips bodies that are
  // already parsed, and the limit here is the one that applies.
  app.use(express.json({ limit: "1mb" }));
  app.setGlobalPrefix("api");
  // Every error leaves as { error: "<message>" } — the shape the frontend
  // has always parsed.
  app.useGlobalFilters(new HttpExceptionFilter());

  // Wait for the database to accept connections (useful with docker-compose).
  const db = app.get(DbService);
  for (let i = 0; i < 30; i++) {
    try {
      await db.initSchema();
      await db.ensureScotlandTrip();
      await app.get(AuthService).ensureAdminUser();
      await app.get(SeedService).seedIfEmpty();
      app.get(FlightPollerService).start();
      app.get(RatesService).start();
      break;
    } catch (e: any) {
      console.log(`Database not ready (${e.code || e.message}), retrying in 2s...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  const port = app.get(AppConfigService).port;
  await app.listen(port);
  console.log(`API listening on :${port}`);
}

bootstrap();