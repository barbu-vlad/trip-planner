/**
 * Per-entity configuration for the generic cost CRUD — the typed equivalent
 * of the ENTITIES map in the original index.js. Table/column names here are
 * a fixed internal whitelist; every value stays parameterized.
 */
export interface EntityConfig {
  table: string;
  /** Editable columns (whitelist). */
  fields: string[];
  orderBy: string;
  /** Human label used in audit summaries. */
  label: (row: Record<string, any>) => string | null | undefined;
}

export const ENTITIES: Record<string, EntityConfig> = {
  accommodations: {
    table: "accommodations",
    fields: [
      "name", "location", "address", "lat", "lng", "check_in", "check_out", "check_in_time", "check_out_time", "nights",
      "cost_ron", "cost_currency", "cost_original", "booking_url", "notes",
      "sort_order", "image_url", "details", "plan_status",
    ],
    orderBy: "sort_order, id",
    label: (r) => r.name,
  },
  flights: {
    // dep_sched/arr_sched + sched_manual are editor-editable so flight times
    // can be corrected by hand (e.g. from a Ryanair reschedule notification);
    // the poller then leaves those times alone.
    table: "flights",
    fields: [
      "code", "airline", "booking_ref", "route", "flight_date", "arr_date",
      "dep_time", "arr_time", "dep_tz", "arr_tz", "duration_min", "aircraft",
      "dep_sched", "arr_sched", "sched_manual", "cost_ron", "cost_currency",
      "cost_original", "notes", "sort_order", "image_url", "plan_status",
    ],
    orderBy: "sort_order, id",
    label: (r) => [r.airline, r.code].filter(Boolean).join(" ") || r.booking_ref,
  },
  activities: {
    table: "activities",
    fields: [
      "title", "description", "activity_date", "activity_time", "lat", "lng", "cost_ron",
      "cost_currency", "cost_original", "category", "notes", "image_url",
      "details", "source_url", "plan_status", "sort_order",
    ],
    // sort_order is the same-day sequence the itinerary's drag & drop
    // rewrites — id alone left activities stuck in insertion order.
    orderBy: "activity_date NULLS LAST, sort_order, id",
    label: (r) => r.title,
  },
  transports: {
    table: "transports",
    fields: [
      "title", "description", "transport_date", "lat", "lng", "cost_ron",
      "cost_currency", "cost_original", "category", "notes", "image_url",
      "details", "source_url", "sort_order", "plan_status",
    ],
    orderBy: "transport_date NULLS LAST, sort_order, id",
    label: (r) => r.title,
  },
};

export function singularEntity(entity: string): string {
  if (entity.endsWith("ies")) return entity.slice(0, -3) + "y";
  if (entity.endsWith("s")) return entity.slice(0, -1);
  return entity;
}