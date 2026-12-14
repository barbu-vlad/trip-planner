import {
  Controller,
  Get,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { AdminGuard } from "../auth/auth.guards";
import { RatesService, SUPPORTED_CURRENCIES } from "./rates.service";

@Controller()
export class RatesController {
  constructor(private readonly rates: RatesService) {}

  /** Exchange rates (public): RON per 1 unit of each supported currency. */
  @Get("rates")
  async getRates() {
    const [ratesMap, info] = await Promise.all([
      this.rates.getRatesMap(),
      this.rates.getRatesInfo(),
    ]);
    return {
      currencies: SUPPORTED_CURRENCIES,
      rates: ratesMap,
      date: info?.date ?? null,
      source: info?.source ?? null,
    };
  }

  /** Manual refresh trigger (admin): fetch fresh rates now. */
  @Post("admin/rates/refresh")
  @UseGuards(AdminGuard)
  async refresh(@Res({ passthrough: false }) res: Response) {
    try {
      const n = await this.rates.fetchAndStoreRates();
      return res.status(200).json({ ok: true, stored: n });
    } catch (e: any) {
      // Original shape on failure: { ok: false, error } with 500.
      return res.status(500).json({ ok: false, error: e.message });
    }
  }
}