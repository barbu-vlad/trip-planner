import { Injectable, Logger } from "@nestjs/common";
import { DbService } from "../db/db.service";

/**
 * Exchange rates, cached in the exchange_rates table.
 *
 * Source: open.er-api.com — free, no API key, updated daily. Rates are stored
 * as RON per 1 unit of each currency (RON itself = 1).
 *
 * Refresh policy: on boot (if stale) and then checked every 15 minutes — a
 * fetch happens once per day, at/after 15:00 Europe/Bucharest.
 */

export const SUPPORTED_CURRENCIES = [
  "RON", "EUR", "USD", "GBP", "CHF", "HUF", "CZK", "PLN", "BGN", "TRY",
];

const API_URL = "https://open.er-api.com/v6/latest/RON";
const SOURCE = "open.er-api.com";

/** Current date parts in Bucharest (Romania = UTC+2/+3). */
function bucharestNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
  };
}

@Injectable()
export class RatesService {
  private readonly logger = new Logger("rates");

  constructor(private readonly db: DbService) {}

  /** Fetch rates from the API and upsert into the cache table. */
  async fetchAndStoreRates() {
    const res = await fetch(API_URL, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`rates API returned ${res.status}`);
    const data: any = await res.json();
    if (data.result !== "success" || !data.rates) throw new Error("rates API: unexpected payload");

    // API gives "1 RON = rates[C] of currency C"; we store RON per 1 C.
    const rows: [string, number][] = [["RON", 1]];
    for (const cur of SUPPORTED_CURRENCIES) {
      const perRon = Number(data.rates[cur]);
      if (!Number.isFinite(perRon) || perRon <= 0) continue;
      if (cur === "RON") continue;
      rows.push([cur, 1 / perRon]);
    }

    const { date } = bucharestNow();
    for (const [cur, rate] of rows) {
      await this.db.query(
        `INSERT INTO exchange_rates (currency, rate, date, source, fetched_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (currency) DO UPDATE
         SET rate = EXCLUDED.rate, date = EXCLUDED.date, source = EXCLUDED.source, fetched_at = now()`,
        [cur, rate, date, SOURCE]
      );
    }
    this.logger.log(`stored ${rows.length} rates for ${date} (${SOURCE})`);
    return rows.length;
  }

  /** Cached rates as a map: { RON: 1, EUR: 5.34, ... } = RON per 1 unit. */
  async getRatesMap(): Promise<Record<string, number>> {
    const { rows } = await this.db.query(
      "SELECT currency, rate FROM exchange_rates WHERE currency = ANY($1)",
      [SUPPORTED_CURRENCIES]
    );
    const map: Record<string, number> = { RON: 1 };
    for (const r of rows) map[r.currency] = Number(r.rate);
    return map;
  }

  /** Info about the cached rates (date/source) for the UI. */
  async getRatesInfo() {
    const { rows } = await this.db.query(
      "SELECT date, source, MAX(fetched_at) AS fetched_at FROM exchange_rates GROUP BY date, source ORDER BY date DESC LIMIT 1"
    );
    return rows[0]
      ? { date: rows[0].date, source: rows[0].source, fetchedAt: rows[0].fetched_at }
      : null;
  }

  /**
   * Start the refresh loop: fetch if today's rates aren't cached yet (or the
   * cache is from an older day), then re-check every 15 minutes. The daily
   * fetch happens at/after 15:00 Europe/Bucharest.
   */
  start() {
    const check = async () => {
      try {
        const { date } = bucharestNow();
        const { rows } = await this.db.query(
          "SELECT COUNT(*)::int AS c, MAX(date) AS d FROM exchange_rates"
        );
        const empty = Number(rows[0]?.c ?? 0) === 0;
        const haveToday = rows[0]?.d && String(rows[0].d).slice(0, 10) >= date;
        // Fetch immediately when we have nothing cached (first boot); otherwise
        // once per day at/after 15:00 Europe/Bucharest.
        if (empty || (!haveToday && bucharestNow().hour >= 15)) {
          await this.fetchAndStoreRates();
        }
      } catch (e: any) {
        this.logger.error(`refresh failed: ${e.message}`);
      }
    };
    // First pass shortly after boot (covers deploys made after 15:00), then
    // every 15 minutes. unref() so it never holds the process open.
    setTimeout(() => check(), 10_000).unref?.();
    setInterval(() => check(), 15 * 60_000).unref?.();
  }
}