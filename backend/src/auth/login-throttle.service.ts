import { Injectable, Logger } from "@nestjs/common";

/**
 * Brute-force protection for the admin password login.
 *
 * In-memory (single API instance, same pattern as the uploads rate limiter):
 * failed attempts are tracked per IP and per IP+username. After 5 failures
 * within 15 minutes the key is locked for 15 minutes. Repeat lockouts within
 * 24 hours escalate: 15 min → 30 min → 1 h → 2 h → 4 h → 8 h → 16 h → 24 h
 * (capped). A successful sign-in clears the record, and behaviour decays
 * back to the base cooldown after 24 hours of clean attempts. Locks reset on
 * restart — acceptable for a single-container deployment behind one proxy.
 */

interface Entry {
  /** Failures inside the current 15-minute window. */
  count: number;
  /** Start of the current failure window. */
  windowStart: number;
  /** Epoch ms until which attempts are rejected (0 = not locked). */
  lockedUntil: number;
  /** Timestamps of past lockouts, kept for 24h — drives escalation. */
  lockHistory: number[];
}

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;
const BASE_LOCK_MS = 15 * 60_000;
const MAX_LOCK_MS = 24 * 60 * 60_000;
const HISTORY_MS = 24 * 60 * 60_000;
const SWEEP_EVERY_MS = 10 * 60_000;

@Injectable()
export class LoginThrottleService {
  private readonly logger = new Logger("login-throttle");
  private readonly entries = new Map<string, Entry>();
  private lastSweep = Date.now();

  /** Seconds remaining on the lockout, or 0 when attempts are allowed. */
  lockedFor(key: string): number {
    const e = this.entries.get(key);
    if (!e) return 0;
    const now = Date.now();
    if (e.lockedUntil > now) return Math.ceil((e.lockedUntil - now) / 1000);
    // Lock expired — attempts allowed again. The record (incl. the 24h
    // lockout history that drives escalation) is kept; sweep() cleans up.
    return 0;
  }

  /**
   * Record one failed attempt. Returns the cooldown in MINUTES when this
   * failure triggered a lockout, else 0.
   */
  recordFailure(key: string): number {
    const now = Date.now();
    let e = this.entries.get(key);
    if (!e || now - e.windowStart > WINDOW_MS) {
      e = { count: 0, windowStart: now, lockedUntil: 0, lockHistory: e?.lockHistory ?? [] };
      this.entries.set(key, e);
    }
    e.count += 1;
    if (e.count < MAX_FAILURES) return 0;

    // Lock duration escalates with the number of lockouts in the last 24h:
    // 1st → 15 min, 2nd → 30 min, 3rd → 1 h, … capped at 24 h.
    e.lockHistory = e.lockHistory.filter((t) => now - t < HISTORY_MS);
    const tier = Math.min(e.lockHistory.length, 7);
    const lockMs = Math.min(BASE_LOCK_MS * 2 ** tier, MAX_LOCK_MS);
    e.lockHistory.push(now);
    e.lockedUntil = now + lockMs;
    // Restart the failure window; the next lockout uses the next tier.
    e.count = 0;
    e.windowStart = now;
    this.sweep(now);
    const minutes = Math.round(lockMs / 60_000);
    this.logger.warn(`Lockout triggered for ${key}: ${minutes} min`);
    return minutes;
  }

  /** Clear the record after a successful sign-in. */
  clear(key: string) {
    this.entries.delete(key);
  }

  /** Opportunistic cleanup of stale entries (no lock, old window). */
  private sweep(now: number) {
    if (now - this.lastSweep < SWEEP_EVERY_MS) return;
    this.lastSweep = now;
    for (const [key, e] of this.entries) {
      if (e.lockedUntil > now) continue;
      const recent =
        now - e.windowStart <= WINDOW_MS ||
        e.lockHistory.some((t) => now - t < HISTORY_MS);
      if (!recent) this.entries.delete(key);
    }
  }
}

/** Human-friendly wait, e.g. "15 minutes" / "2 hours" / "1 day". */
export function fmtWait(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}