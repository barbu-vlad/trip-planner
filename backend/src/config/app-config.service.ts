import { Injectable } from "@nestjs/common";

/**
 * Typed view of the process environment (docker-compose supplies all of
 * these). Centralised so no service reads process.env directly.
 */
@Injectable()
export class AppConfigService {
  readonly port = Number(process.env.PORT || 4000);

  // Auth
  readonly authSecret = process.env.AUTH_SECRET || "change-me-auth-secret";
  readonly adminUser = process.env.ADMIN_USERNAME || "admin";
  readonly adminPass = process.env.ADMIN_PASSWORD || "scotland2027";
  /** Public URL of the frontend — WebAuthn origin/RP checks. */
  readonly publicUrl = process.env.PUBLIC_URL || "http://localhost:3000";

  // Flight poller (AeroDataBox via RapidAPI)
  readonly aeroBaseUrl = (
    process.env.AERODATABOX_BASE_URL || "https://aerodatabox.p.rapidapi.com"
  ).replace(/\/$/, "");
  readonly aeroApiKey = (process.env.AERODATABOX_API_KEY || "").trim();
  readonly pollIntervalMin = Math.max(5, Number(process.env.FLIGHT_POLL_INTERVAL_MIN || 60));
  /** Polling starts this many days before departure (0 = poll regardless). */
  readonly pollWindowDays: number = (() => {
    const n = Number(process.env.FLIGHT_POLL_WINDOW_DAYS);
    return Number.isFinite(n) ? Math.max(0, n) : 7;
  })();

  // MCP server (ChatGPT / Claude connectors). Empty = MCP endpoint disabled.
  // The token is a shared secret: whoever holds it gets full API access.
  readonly mcpToken = (process.env.MCP_TOKEN || "").trim();

  // In-app booking assistant (Anthropic Messages API). Empty key = disabled.
  readonly anthropicApiKey = (process.env.ANTHROPIC_API_KEY || "").trim();
  readonly anthropicModel = (process.env.ANTHROPIC_MODEL || "claude-haiku-5-5").trim();

  constructor() {
    if (this.adminPass === "scotland2027") {
      console.warn(
        "[auth] Using DEFAULT admin password. Set ADMIN_PASSWORD (and ADMIN_USERNAME) in your .env / docker-compose environment!"
      );
    }
  }
}