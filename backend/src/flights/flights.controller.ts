import { Controller, Post, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AdminGuard } from "../auth/auth.guards";
import { FlightPollerService } from "./flights.service";

@Controller("flights")
export class FlightsPollController {
  constructor(private readonly poller: FlightPollerService) {}

  /** Manual "check flight status now" trigger (admin-only). */
  @Post("poll")
  @UseGuards(AdminGuard)
  async poll(@Res({ passthrough: false }) res: Response) {
    try {
      const results = await this.poller.pollFlightsNow();
      return res.status(200).json({ ok: true, results });
    } catch (e: any) {
      // Original shape on failure: { ok: false, error } with 500.
      return res.status(500).json({ ok: false, error: e.message });
    }
  }
}