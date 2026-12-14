import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";

/**
 * Flight status poller (AeroDataBox via RapidAPI).
 *
 * Disabled unless AERODATABOX_API_KEY is set. For each flight row with a code
 * and a date it calls GET /flights/number/{code}/{flight_date} and keeps the
 * response in sync with the flights table:
 *
 *  - AeroDataBox answers per exact date; an empty array simply means the
 *    schedule for that day is not published yet.
 *  - Schedule changes are detected two ways: the API's revisedTime field and
 *    by comparing scheduled times with the previously stored ones.
 *  - Polling only starts FLIGHT_POLL_WINDOW_DAYS (default 7) before
 *    departure. Inside the window: every 6h within a week, hourly
 *    (FLIGHT_POLL_INTERVAL_MIN) within 72h, every 15 min in the final 3h;
 *    stops 6h after departure.
 *  - Flights flagged sched_manual keep their stored dep_sched/arr_sched —
 *    status and gates still update.
 */

const RAPID_HOST = "aerodatabox.p.rapidapi.com";
const TICK_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;

/** "2027-05-13T06:15:00+03:00" or "2027-05-13 06:15" → "2027-05-13 06:15" (local). */
function loc(t: any): string | null {
  if (!t || typeof t.local !== "string") return null;
  return t.local.replace("T", " ").slice(0, 16);
}

function parseLocal(s: string | null | undefined): Date | null {
  if (!s || s.length < 16) return null;
  const d = new Date(s.replace(" ", "T") + ":00");
  return Number.isNaN(d.getTime()) ? null : d;
}

const hhmm = (s: string | null | undefined) => (s && s.length >= 16 ? s.slice(11, 16) : null);

/**
 * Best-known departure moment from the stored row: the scheduled dep time if
 * we have one, otherwise midnight of the flight date.
 */
function depAtFromRow(row: Record<string, any>): Date | null {
  return (
    parseLocal(row.dep_sched) ||
    (row.flight_date ? parseLocal(`${row.flight_date} 00:00`) : null)
  );
}

/** Minutes between depAt and refAt, floored at 0 — used for the delay field. */
function delayMinutes(sched: string | null, ref: string | null): number | null {
  const a = parseLocal(sched);
  const b = parseLocal(ref);
  if (!a || !b) return null;
  const m = Math.round((b.getTime() - a.getTime()) / 60_000);
  return m > 0 ? m : 0;
}

@Injectable()
export class FlightPollerService {
  private readonly logger = new Logger("flightPoller");
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DbService
  ) {}

  private apiKey() {
    return this.config.aeroApiKey;
  }

  private async fetchFlight(code: string, date: string) {
    const url = `${this.config.aeroBaseUrl}/flights/number/${encodeURIComponent(code)}/${date}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { "X-RapidAPI-Key": this.apiKey(), "X-RapidAPI-Host": RAPID_HOST },
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (data && (data.message || data.error?.message || data.title)) || `HTTP ${res.status}`;
        throw new Error(String(msg).slice(0, 200));
      }
      return Array.isArray(data) ? data : [];
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Minimum minutes between polls for a flight, based on time until departure.
   * Returns null when the flight must not be polled: departure past, no
   * departure info, or still outside the FLIGHT_POLL_WINDOW_DAYS window.
   */
  private pollIntervalMin(row: Record<string, any>, depAt: Date | null): number | null {
    if (!depAt) return null;
    const hours = (depAt.getTime() - Date.now()) / 3_600_000;
    if (hours <= -6) return null; // departure long past — stop polling
    if (this.config.pollWindowDays > 0 && hours > this.config.pollWindowDays * 24)
      return null; // not yet time
    if (hours <= 3) return 15;
    if (hours <= 72) return this.config.pollIntervalMin;
    if (hours <= 24 * 7) return 6 * 60;
    return 48 * 60; // only reachable with a window wider than a week
  }

  private async pollFlight(row: Record<string, any>) {
    // Window gate first — never spend API quota on a flight that is still far
    // from departure; its stored times (PDF / notification) stay authoritative.
    const depAtRow = depAtFromRow(row);
    if (depAtRow && this.config.pollWindowDays > 0) {
      const hours = (depAtRow.getTime() - Date.now()) / 3_600_000;
      if (hours > this.config.pollWindowDays * 24) {
        return {
          id: row.id,
          result: "skipped",
          reason: `departs in ${Math.ceil(hours / 24)} days — polling starts ${this.config.pollWindowDays} days before departure`,
        };
      }
    }

    const list = await this.fetchFlight(row.code, row.flight_date);
    if (!list.length) {
      // No schedule published for this date yet — normal far from departure.
      await this.db.query(
        "UPDATE flights SET last_checked = now(), poll_error = NULL WHERE id = $1",
        [row.id]
      );
      return { id: row.id, result: "not-yet-available" };
    }
    // Prefer the operating flight over any codeshare duplicates.
    const fl = list.find((f: any) => !f.codeshareStatus) || list[0];
    const dep = fl.departure || {};
    const arr = fl.arrival || {};

    const depSched = loc(dep.revisedTime) || loc(dep.scheduledTime);
    const arrSched = loc(arr.revisedTime) || loc(arr.scheduledTime);
    const depEst = loc(dep.predictedTime);
    const arrEst = loc(arr.predictedTime);
    const depAct = loc(dep.runwayTime);
    const arrAct = loc(arr.runwayTime);

    // Schedule-change detection: airline-revised times, or drift vs. last
    // stored. Manually corrected times (sched_manual) are never overwritten.
    const manual = !!row.sched_manual;
    const changes: string[] = [];
    const revDep = loc(dep.revisedTime);
    const origDep = loc(dep.scheduledTime);
    if (revDep && origDep && revDep !== origDep) {
      changes.push(`departure ${hhmm(origDep)} → ${hhmm(revDep)}`);
    } else if (!manual && row.dep_sched && depSched && hhmm(row.dep_sched) !== hhmm(depSched)) {
      changes.push(`departure ${hhmm(row.dep_sched)} → ${hhmm(depSched)}`);
    }
    const revArr = loc(arr.revisedTime);
    const origArr = loc(arr.scheduledTime);
    if (revArr && origArr && revArr !== origArr) {
      changes.push(`arrival ${hhmm(origArr)} → ${hhmm(revArr)}`);
    } else if (!manual && row.arr_sched && arrSched && hhmm(row.arr_sched) !== hhmm(arrSched)) {
      changes.push(`arrival ${hhmm(row.arr_sched)} → ${hhmm(arrSched)}`);
    }
    const note = changes.length
      ? `Schedule change detected ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC: ${changes.join(", ")}`
      : null;

    await this.db.query(
      `UPDATE flights SET
         status          = $2,
         dep_sched       = CASE WHEN $15 THEN dep_sched ELSE COALESCE($3, dep_sched) END,
         arr_sched       = CASE WHEN $15 THEN arr_sched ELSE COALESCE($4, arr_sched) END,
         dep_estimated   = CASE WHEN $15 THEN dep_estimated ELSE $5 END,
         arr_estimated   = CASE WHEN $15 THEN arr_estimated ELSE $6 END,
         dep_actual      = CASE WHEN $15 THEN dep_actual ELSE $7 END,
         arr_actual      = CASE WHEN $15 THEN arr_actual ELSE $8 END,
         delay_min       = CASE WHEN $15 THEN delay_min ELSE $9 END,
         dep_gate        = $10,
         dep_terminal    = $11,
         arr_gate        = $12,
         arr_baggage     = $13,
         schedule_note   = COALESCE($14, schedule_note),
         poll_error      = NULL,
         last_checked    = now()
       WHERE id = $1`,
      [
        row.id,
        fl.status || null,
        depSched,
        arrSched,
        depEst,
        arrEst,
        depAct,
        arrAct,
        delayMinutes(depSched, depAct || depEst),
        dep.gate || null,
        dep.terminal || null,
        arr.gate || null,
        arr.baggageBelt || null,
        note,
        manual,
      ]
    );
    return { id: row.id, result: note ? "schedule-changed" : "updated", status: fl.status };
  }

  private async runOnce() {
    if (!this.apiKey()) return [];
    const { rows } = await this.db.query("SELECT * FROM flights ORDER BY sort_order, id");
    const results: any[] = [];
    for (const row of rows) {
      if (!row.code || !row.flight_date) continue;
      const depAt = parseLocal(row.dep_sched) || new Date(`${row.flight_date}T12:00:00`);
      const interval = this.pollIntervalMin(row, depAt);
      if (interval === null) continue; // finished, or outside the polling window
      const last = row.last_checked ? new Date(row.last_checked).getTime() : 0;
      if (Date.now() - last < interval * 60_000) continue; // too soon
      try {
        results.push(await this.pollFlight(row));
      } catch (e: any) {
        await this.db.query(
          "UPDATE flights SET last_checked = now(), poll_error = $2 WHERE id = $1",
          [row.id, String(e.message || e).slice(0, 300)]
        );
        results.push({ id: row.id, result: "error", error: String(e.message || e) });
      }
    }
    if (results.length) this.logger.log(JSON.stringify(results));
    return results;
  }

  start() {
    if (!this.apiKey()) {
      this.logger.log(
        "disabled — set AERODATABOX_API_KEY (RapidAPI) in .env to enable flight status updates"
      );
      return;
    }
    if (this.timer) return;
    // First pass shortly after boot, then re-evaluate every minute which
    // flights are due (per-flight adaptive interval).
    setTimeout(
      () => this.runOnce().catch((e) => this.logger.error(e.message)),
      5_000
    ).unref?.();
    this.timer = setInterval(
      () => this.runOnce().catch((e) => this.logger.error(e.message)),
      TICK_MS
    );
    this.timer.unref?.();
    this.logger.log(
      `AeroDataBox enabled, base interval ${this.config.pollIntervalMin} min, ` +
        `polling starts ${this.config.pollWindowDays} day(s) before departure`
    );
  }

  /** Manual trigger (admin endpoint): ignores intervals, polls all flights. */
  async pollFlightsNow() {
    if (!this.apiKey())
      throw new ServiceUnavailableException("AERODATABOX_API_KEY is not set");
    const { rows } = await this.db.query("SELECT * FROM flights ORDER BY sort_order, id");
    const results: any[] = [];
    for (const row of rows) {
      if (!row.code || !row.flight_date) continue;
      try {
        results.push(await this.pollFlight(row));
      } catch (e: any) {
        results.push({ id: row.id, result: "error", error: String(e.message || e) });
      }
    }
    return results;
  }
}