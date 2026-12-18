export interface Accommodation {
  id: number;
  name: string;
  location: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  check_in: string | null;
  check_out: string | null;
  /** Printed check-in / check-out hours ("15:00", 24h). */
  check_in_time?: string | null;
  check_out_time?: string | null;
  nights: number | null;
  cost_ron: number | string | null;
  booking_url: string | null;
  notes: string | null;
  sort_order: number | null;
  /** Hero photo (from the Booking.com listing) shown in the timeline accordion. */
  image_url?: string | null;
  /** Extended description shown in the timeline accordion. */
  details?: string | null;
  /** Last editor (username) and when the entry was last changed. */
  updated_by?: string | null;
  updated_at?: string | null;
  /** Draft/confirmed workflow state — new items start as draft. */
  plan_status?: "draft" | "confirmed" | null;
  /** Per-user cost assignments (empty = shared by all participants). */
  assignments?: ItemAssignment[];
  /** Who actually paid for this item (settlement input). */
  payers?: ItemPayer[];
  /** Currency & original amount this entry was recorded in. */
  cost_currency?: string | null;
  cost_original?: number | string | null;
}

export interface Flight {
  id: number;
  code: string | null;
  airline: string | null;
  booking_ref: string | null;
  route: string | null;
  flight_date: string | null;
  /** Arrival date — differs from flight_date on overnight legs. */
  arr_date?: string | null;
  dep_time: string | null;
  arr_time: string | null;
  /** IANA time zone of each endpoint's area (e.g. "Europe/Bucharest"). */
  dep_tz?: string | null;
  arr_tz?: string | null;
  /** Printed flight time in minutes (time-zone aware). */
  duration_min?: number | null;
  /** Aircraft type as printed on the booking (e.g. "Boeing 737-800"). */
  aircraft?: string | null;
  cost_ron: number | string | null;
  notes: string | null;
  sort_order: number | null;
  /** Hero photo (uploaded via the assistant or the editor). */
  image_url?: string | null;
  // Flight-status fields (filled by the backend AirLabs poller when a key is set).
  status?: string | null;
  dep_sched?: string | null;
  arr_sched?: string | null;
  dep_estimated?: string | null;
  arr_estimated?: string | null;
  dep_actual?: string | null;
  arr_actual?: string | null;
  delay_min?: number | null;
  dep_gate?: string | null;
  dep_terminal?: string | null;
  arr_gate?: string | null;
  arr_baggage?: string | null;
  schedule_note?: string | null;
  last_checked?: string | null;
  poll_error?: string | null;
  /** True when dep/arr times were entered by hand — the poller won't overwrite them. */
  sched_manual?: boolean | null;
  updated_by?: string | null;
  updated_at?: string | null;
  /** Draft/confirmed workflow state — new items start as draft. */
  plan_status?: "draft" | "confirmed" | null;
  /** Per-user cost assignments (empty = shared by all participants). */
  assignments?: ItemAssignment[];
  /** Who actually paid for this item (settlement input). */
  payers?: ItemPayer[];
  /** Currency & original amount this entry was recorded in. */
  cost_currency?: string | null;
  cost_original?: number | string | null;
}

/** Per-user cost assignment for any cost entity. */
export interface ItemAssignment {
  userId: number;
  fullName: string;
  avatarUrl: string | null;
  cost_ron: number | string;
}

/** Who actually paid (fronted the money) for a cost item. */
export interface ItemPayer {
  userId: number;
  fullName: string;
  avatarUrl: string | null;
  paid_ron: number | string;
}

/** Transports: car rentals, taxis, ferries, trains — first-class cost items. */
export interface Transport {
  id: number;
  title: string;
  description: string | null;
  transport_date: string | null;
  lat: number | null;
  lng: number | null;
  cost_ron: number | string | null;
  category: string | null;
  notes: string | null;
  image_url?: string | null;
  details?: string | null;
  source_url?: string | null;
  sort_order: number | null;
  updated_by?: string | null;
  updated_at?: string | null;
  /** Draft/confirmed workflow state — new items start as draft. */
  plan_status?: "draft" | "confirmed" | null;
  assignments?: ItemAssignment[];
  /** Who actually paid for this item (settlement input). */
  payers?: ItemPayer[];
  /** Currency & original amount this entry was recorded in. */
  cost_currency?: string | null;
  cost_original?: number | string | null;
}

export interface Activity {
  id: number;
  title: string;
  description: string | null;
  activity_date: string | null;
  /** Start time as printed ("19:30", 24h), when known. */
  activity_time?: string | null;
  lat: number | null;
  lng: number | null;
  cost_ron: number | string | null;
  category: string | null;
  notes: string | null;
  /** Same-day sequence — the itinerary's drag & drop rewrites it. */
  sort_order?: number | null;
  /** Photo shown in the timeline accordion (Wikipedia / Wikimedia Commons). */
  image_url?: string | null;
  /** Extended description shown in the timeline accordion. */
  details?: string | null;
  /** Source page for the photo/description — shown as "read more" + credit. */
  source_url?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
  /** Draft/confirmed workflow state — new items start as draft. */
  plan_status?: "draft" | "confirmed" | null;
  /** Per-user cost assignments (empty = shared by all participants). */
  assignments?: ItemAssignment[];
  /** Who actually paid for this item (settlement input). */
  payers?: ItemPayer[];
  /** Currency & original amount this entry was recorded in. */
  cost_currency?: string | null;
  cost_original?: number | string | null;
}

export interface Summary {
  accommodations_ron: number;
  flights_ron: number;
  transports_ron: number;
  activities_ron: number;
  total_ron: number;
  participants: number;
  per_person_ron: number;
  /** Shared pool (unassigned cost remainders) / participants. */
  base_per_person_ron: number;
  per_person_breakdown: {
    userId: number;
    fullName: string;
    avatarUrl: string | null;
    assigned_ron: number;
    total_ron: number;
  }[];
}

export interface AssignedUser {
  id: number;
  fullName: string;
  avatarUrl: string | null;
  role: "viewer" | "editor";
}

export interface Trip {
  id: number;
  slug: string;
  title: string;
  subtitle: string | null;
  start_date: string | null;
  end_date: string | null;
  flight_ref: string | null;
  transport: string | null;
  flag: string | null;
  /** @deprecated legacy field; the participant count is computed from assigned_users. */
  participants?: number | null;
  /** Currency all trip costs are stored & displayed in. */
  currency?: string;
  /** Uploaded logo image (data or remote URL); replaces the emoji flag. */
  logo_url?: string | null;
  /** Active users the admin assigned to this trip. */
  assigned_users?: AssignedUser[];
}

export interface TripMembership {
  slug: string;
  role: "viewer" | "editor";
}

export interface AppUser {
  id: number;
  username: string | null;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
  role: "admin" | "user";
  status: "pending" | "active" | "disabled";
  trips: TripMembership[];
  /** Present on pending users who signed up via a trip invite link. */
  invitedTrip?: {
    tripId: number;
    slug: string;
    title: string;
    role: "viewer" | "editor";
  };
}

/** One audit-log record (who did what, where, when). */
export interface AuditEntry {
  id: number;
  user_id: number | null;
  username: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  trip_id: number | null;
  summary: string | null;
  created_at: string;
}

/** "13 – 22 May 2027" style label from a trip's start/end dates. */
export const tripDateLabel = (t: Pick<Trip, "start_date" | "end_date">) => {
  if (!t.start_date || !t.end_date) return "";
  const s = new Date(t.start_date + "T00:00:00");
  const e = new Date(t.end_date + "T00:00:00");
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const year = e.getFullYear();
  if (s.getMonth() === e.getMonth())
    return `${s.getDate()} – ${e.getDate()} ${e.toLocaleDateString("en-GB", { month: "long" })} ${year}`;
  return `${fmt(s)} – ${fmt(e)} ${year}`;
};

export const ron = (v: number | string | null | undefined) => money(v, "RON");

/**
 * Money formatted for its currency via Intl.NumberFormat: locale-aware
 * grouping with the currency SYMBOL where one exists (e.g. "£1,234", "2.500 €";
 * codes without a symbol, like RON, render as "RON 1,234"). Integers render
 * without decimals; fractional amounts get up to 2. Falls back to "1234 XXX"
 * if the currency code is not valid ISO 4217.
 */
export const money = (v: number | string | null | undefined, currency = "RON") => {
  const n = Number(v ?? 0);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
    }).format(n);
  } catch {
    return `${Number.isFinite(n) ? n : 0} ${currency}`;
  }
};

/**
 * The currency symbol for a code when one exists ("GBP" → "£"), else the code
 * itself ("RON" → "RON"). Used for suffixes inside numeric inputs.
 */
export const currencySymbol = (currency: string) => {
  try {
    const parts = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(1);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
};

export const fmtDate = (d: string | null) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
/** GET /api/rates response: rates are RON per 1 unit of each currency. */
export interface RatesPayload {
  currencies: string[];
  rates: Record<string, number>;
  date: string | null;
  source: string | null;
}
