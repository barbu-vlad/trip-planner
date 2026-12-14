import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { DbService } from "../db/db.service";

@Controller("health")
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Get()
  async health(@Res({ passthrough: false }) res: Response) {
    try {
      await this.db.query("SELECT 1");
      return res.status(200).json({ ok: true });
    } catch (e: any) {
      // Original shape on failure: { ok: false, error } with 500.
      return res.status(500).json({ ok: false, error: e.message });
    }
  }
}