import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Pool, types } from "pg";

// Return DATE columns as plain "YYYY-MM-DD" strings (avoids timezone shifts).
types.setTypeParser(1082, (v) => v);

/**
 * Postgres access. The schema is created/migrated here with idempotent SQL
 * (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS) — byte-identical
 * to the original db.js, so existing databases keep working untouched.
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool: Pool;

  constructor() {
    this.pool = new Pool({
      host: process.env.PGHOST || "localhost",
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || "scotland",
      password: process.env.PGPASSWORD || "scotland",
      database: process.env.PGDATABASE || "scotland",
    });
  }

  async query(text: string, params?: unknown[]) {
    return this.pool.query(text, params);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async initSchema() {
    const q = (sql: string) => this.query(sql);
    await q(`
      CREATE TABLE IF NOT EXISTS accommodations (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        location TEXT,
        address TEXT,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        check_in DATE,
        check_out DATE,
        nights INTEGER,
        cost_ron NUMERIC(10,2) DEFAULT 0,
        booking_url TEXT,
        notes TEXT,
        sort_order INTEGER DEFAULT 0
      );
    `);
    await q(`
      CREATE TABLE IF NOT EXISTS flights (
        id SERIAL PRIMARY KEY,
        code TEXT,
        airline TEXT,
        booking_ref TEXT,
        route TEXT,
        flight_date DATE,
        dep_time TEXT,
        arr_time TEXT,
        cost_ron NUMERIC(10,2) DEFAULT 0,
        notes TEXT,
        sort_order INTEGER DEFAULT 0
      );
    `);
    // Flight status columns (populated by the AeroDataBox poller; safe to re-run).
    await q(`
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS status TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_sched TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_sched TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_estimated TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_estimated TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_actual TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_actual TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS delay_min INTEGER;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_gate TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_terminal TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_gate TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_baggage TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS schedule_note TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS last_checked TIMESTAMPTZ;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS poll_error TEXT;
      -- True when dep_sched/arr_sched were entered manually (e.g. from an airline
      -- reschedule notification) — the poller then never overwrites them.
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS sched_manual BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    await q(`
      CREATE TABLE IF NOT EXISTS activities (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        activity_date DATE,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        cost_ron NUMERIC(10,2) DEFAULT 0,
        category TEXT DEFAULT 'activity',
        notes TEXT
      );
    `);
    // Timeline enrichment columns: a hero photo and an extended description
    // shown inside the expandable accordion cards.
    await q(`
      ALTER TABLE accommodations ADD COLUMN IF NOT EXISTS image_url TEXT;
      ALTER TABLE accommodations ADD COLUMN IF NOT EXISTS details TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS image_url TEXT;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS image_url TEXT;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS details TEXT;
      -- Same-day sequence, like the other entities: the itinerary's drag &
      -- drop rewrites it (activities previously had no ordering at all).
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;
      -- Flight time zones & duration: booking confirmations carry each
      -- airport's local time and the printed flight time — store them so
      -- overnight/timezone-crossing legs display correctly.
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_date DATE;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS dep_tz TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS arr_tz TEXT;
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS duration_min INTEGER;
      -- Aircraft type as printed on the booking (e.g. "Boeing 737-800").
      ALTER TABLE flights ADD COLUMN IF NOT EXISTS aircraft TEXT;
      -- Check-in / check-out hours as printed on the booking ("15:00").
      ALTER TABLE accommodations ADD COLUMN IF NOT EXISTS check_in_time TEXT;
      ALTER TABLE accommodations ADD COLUMN IF NOT EXISTS check_out_time TEXT;
      -- Activity start time as printed ("19:30", 24h).
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS activity_time TEXT;
      -- Where the activity photo/description came from (Wikipedia/Commons),
      -- shown as a "read more" link + photo credit in the timeline accordion.
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS source_url TEXT;
    `);

    // ---- Multi-trip support ----
    await q(`
      CREATE TABLE IF NOT EXISTS trips (
        id SERIAL PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT,
        start_date DATE,
        end_date DATE,
        members TEXT,
        flight_ref TEXT,
        transport TEXT,
        flag TEXT DEFAULT '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
        participants INTEGER DEFAULT 4,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    // Trip logo image (data URL or remote URL) replaces the emoji flag.
    await q("ALTER TABLE trips ADD COLUMN IF NOT EXISTS logo_url TEXT");
    // Trip currency: all costs of the trip are stored & displayed in it.
    await q("ALTER TABLE trips ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'RON'");

    // Exchange rates cache: rate = RON per 1 unit of the currency (RON = 1).
    await q(`
      CREATE TABLE IF NOT EXISTS exchange_rates (
        currency TEXT PRIMARY KEY,
        rate NUMERIC(18,8) NOT NULL,
        date DATE NOT NULL,
        source TEXT,
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    // Transports: first-class cost items (car rental, taxis, ferries, trains…).
    await q(`
      CREATE TABLE IF NOT EXISTS transports (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        transport_date DATE,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        cost_ron NUMERIC(10,2) DEFAULT 0,
        category TEXT DEFAULT 'transport',
        notes TEXT,
        image_url TEXT,
        details TEXT,
        source_url TEXT,
        sort_order INTEGER DEFAULT 0,
        updated_by TEXT,
        updated_at TIMESTAMPTZ
      );
    `);

    for (const t of ["accommodations", "flights", "activities", "transports"]) {
      await q(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS trip_id INTEGER REFERENCES trips(id)`);
      // Original amount + currency the entry was recorded in; cost_ron is the
      // amount converted into the trip's currency.
      await q(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS cost_currency TEXT`);
      await q(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS cost_original NUMERIC(12,2)`);
    }

    // Draft/confirmed workflow: every tracked item is created as "draft" and
    // becomes "confirmed" either manually or automatically once a payer is
    // recorded (costs.service.putRelations). Named plan_status because
    // flights already owns `status` for the operational flight state.
    // Guarded by a column-existence check so the one-time backfill of
    // pre-existing rows (they were real bookings → confirmed) never re-runs.
    for (const t of ["accommodations", "flights", "activities", "transports"]) {
      const { rows: col } = await this.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_name = $1 AND column_name = 'plan_status'`,
        [t]
      );
      if (!col.length) {
        await q(`ALTER TABLE ${t} ADD COLUMN plan_status TEXT NOT NULL DEFAULT 'draft'`);
        await q(`UPDATE ${t} SET plan_status = 'confirmed'`);
        await q(
          `ALTER TABLE ${t} ADD CONSTRAINT ${t}_plan_status_check CHECK (plan_status IN ('draft','confirmed'))`
        );
      }
    }

    // ---- Public share links (read-only trip access for non-users) ----
    // Each link carries its own scrypt-hashed password, an optional expiry
    // and a flag deciding whether per-person costs/settlements are exposed.
    await q(`
      CREATE TABLE IF NOT EXISTS share_links (
        id SERIAL PRIMARY KEY,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        token TEXT UNIQUE NOT NULL,
        pass_hash TEXT NOT NULL,
        hide_sensitive BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMPTZ,
        short_url TEXT,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS share_links_trip_idx ON share_links(trip_id);
    `);

    // ---- Trip invite links (new-user signup with pre-set trip & role) ----
    await q(`
      CREATE TABLE IF NOT EXISTS invite_links (
        id SERIAL PRIMARY KEY,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        token TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor')),
        expires_at TIMESTAMPTZ,
        max_uses INTEGER,
        uses INTEGER NOT NULL DEFAULT 0,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS invite_links_trip_idx ON invite_links(trip_id);
    `);

    // ---- Users & passkeys ----
    await q(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
        full_name TEXT UNIQUE NOT NULL,
        avatar_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS passkey_credentials (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credential_id TEXT UNIQUE NOT NULL,
        public_key TEXT NOT NULL,
        counter BIGINT NOT NULL DEFAULT 0,
        transports TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS trip_members (
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor')),
        PRIMARY KEY (trip_id, user_id)
      );
    `);

    // Users now pick a username at signup; name is split first/last.
    // Invited users also record the trip & role from their invite link so
    // admin approval automatically assigns them.
    await q(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_role TEXT CHECK (invited_role IN ('viewer','editor'));
    `);
    // Backfill existing rows: split full_name, derive a username when missing.
    await q(`
      UPDATE users SET
        first_name = split_part(full_name, ' ', 1),
        last_name  = array_to_string((string_to_array(full_name, ' '))[2:], ' ')
      WHERE first_name IS NULL;
    `);
    // Derive usernames for users that signed up before usernames existed.
    await q(`
      DO $$
      DECLARE r RECORD; base TEXT; i INT; cand TEXT;
      BEGIN
        FOR r IN SELECT id, first_name FROM users WHERE username IS NULL LOOP
          base := lower(regexp_replace(COALESCE(r.first_name, 'user'), '[^a-zA-Z0-9_.-]', '', 'g'));
          IF base = '' THEN base := 'user'; END IF;
          cand := base; i := 1;
          WHILE EXISTS (SELECT 1 FROM users WHERE username = cand) LOOP
            i := i + 1;
            cand := base || i::text;
          END LOOP;
          UPDATE users SET username = cand WHERE id = r.id;
        END LOOP;
      END $$;
    `);
    // full_name must stay unique only as a display string; two people may now
    // share a name, so drop the unique constraint (username carries uniqueness).
    await q("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_full_name_key");

    // Per-person cost assignments, unified across ALL cost entities.
    await q(`
      CREATE TABLE IF NOT EXISTS item_assignments (
        entity TEXT NOT NULL CHECK (entity IN ('accommodations','activities','flights','transports')),
        entity_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cost_ron NUMERIC(10,2) NOT NULL DEFAULT 0,
        PRIMARY KEY (entity, entity_id, user_id)
      );
    `);

    // Who actually PAID for each item (Splitwise-style).
    await q(`
      CREATE TABLE IF NOT EXISTS item_payers (
        entity TEXT NOT NULL CHECK (entity IN ('accommodations','activities','flights','transports')),
        entity_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        paid_ron NUMERIC(10,2) NOT NULL DEFAULT 0,
        PRIMARY KEY (entity, entity_id, user_id)
      );
    `);
    // One-time migration from the flights-only flight_passengers table.
    await q(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'flight_passengers') THEN
          INSERT INTO item_assignments (entity, entity_id, user_id, cost_ron)
          SELECT 'flights', flight_id, user_id, cost_ron FROM flight_passengers
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `);
    await q("DROP TABLE IF EXISTS flight_passengers");

    // ---- Audit log ----
    await q(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        username TEXT,
        action TEXT NOT NULL,
        entity TEXT,
        entity_id TEXT,
        trip_id INTEGER,
        summary TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);
      CREATE INDEX IF NOT EXISTS audit_log_username_idx ON audit_log (username);
    `);

    // Who last touched each content row (and when).
    for (const t of ["accommodations", "flights", "activities"]) {
      await q(`
        ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS updated_by TEXT;
        ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
      `);
    }

    // One-time backfill: the founding trip owns all pre-existing rows.
    const { rows: tripCount } = await this.query("SELECT COUNT(*)::int AS c FROM trips");
    if (Number(tripCount[0].c) === 0) {
      const trip = await this.ensureScotlandTrip();
      for (const t of ["accommodations", "flights", "activities"]) {
        await this.query(`UPDATE ${t} SET trip_id = $1 WHERE trip_id IS NULL`, [trip.id]);
      }
    }
  }

  /** Scotland is the founding trip; create it (idempotent) and return the row. */
  async ensureScotlandTrip() {
    // The free-text "members" field is retired: the crew shown on a trip is
    // now the list of users the admin actually assigned to it (trip_members).
    await this.query("UPDATE trips SET members = NULL WHERE members IS NOT NULL");
    // Default logo: a Saltire (Scottish flag) as an inline SVG data URL —
    // only applied when no logo has been uploaded by an admin.
    const saltire =
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 60'><rect width='60' height='60' fill='#0065BD'/><path d='M0,0 L60,60 M60,0 L0,60' stroke='white' stroke-width='9'/></svg>`
      );
    const { rows } = await this.query(
      `INSERT INTO trips (slug, title, subtitle, start_date, end_date, flight_ref, transport, flag, participants, logo_url)
       VALUES ('scotland','Scotland','Highlands & Skye','2027-05-13','2027-05-22',
               'Ryanair D15NGF','Road trip','🏴󠁧󠁢󠁳󠁣󠁴󠁿',4,$1)
       ON CONFLICT (slug) DO UPDATE SET
         title = EXCLUDED.title, subtitle = COALESCE(trips.subtitle, EXCLUDED.subtitle),
         logo_url = COALESCE(trips.logo_url, EXCLUDED.logo_url)
       RETURNING *`,
      [saltire]
    );
    // One-time refresh: replace the old 2:1 Saltire with the square version
    // (only if no custom logo has been uploaded over it).
    await this.query(
      "UPDATE trips SET logo_url = $1 WHERE slug = 'scotland' AND logo_url LIKE '%0%200%2060%2030%'",
      [saltire]
    );
    return rows[0];
  }

  async isSeeded() {
    const { rows } = await this.query(
      "SELECT (SELECT COUNT(*) FROM accommodations) + (SELECT COUNT(*) FROM flights) AS c"
    );
    return Number(rows[0].c) > 0;
  }
}