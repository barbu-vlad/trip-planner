"use client";

import { createContext, useContext } from "react";

/**
 * Read-only trip data behind a share link, provided by the share gate
 * (app/share/[token]/ShareGate.tsx) to the three shared pages (itinerary,
 * map, costs). The server strips per-person costs, payers and the crew list
 * when the link hides sensitive data, so `assignments`/`payers`/`assigned_users`
 * simply never arrive in that mode.
 */

export interface ShareAssignment {
  fullName: string;
  cost_ron: number | string;
}

export interface SharePayer {
  fullName: string;
  paid_ron: number | string;
}

export interface ShareItem {
  id: number;
  title?: string | null;
  name?: string | null;
  description?: string | null;
  details?: string | null;
  notes?: string | null;
  image_url?: string | null;
  source_url?: string | null;
  cost_ron?: number | string | null;
  cost_original?: number | string | null;
  cost_currency?: string | null;
  plan_status?: string | null;
  category?: string | null;
  activity_date?: string | null;
  transport_date?: string | null;
  flight_date?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  nights?: number | null;
  code?: string | null;
  airline?: string | null;
  route?: string | null;
  booking_url?: string | null;
  location?: string | null;
  address?: string | null;
  dep_time?: string | null;
  arr_time?: string | null;
  lat?: number | null;
  lng?: number | null;
  assignments?: ShareAssignment[];
  payers?: SharePayer[];
}

export interface ShareTrip {
  slug: string;
  title: string;
  subtitle?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  currency?: string | null;
  assigned_users?: { fullName: string; avatarUrl?: string | null; role?: string }[];
}

export interface ShareData {
  hideSensitive: boolean;
  expiresAt: string | null;
  trip: ShareTrip;
  accommodations: ShareItem[];
  flights: ShareItem[];
  activities: ShareItem[];
  transports: ShareItem[];
}

export interface ShareState {
  /** Share-link token (also the URL segment). */
  token: string;
  data: ShareData;
  /** Re-fetch the payload (e.g. after the gate re-verified). */
  refresh: () => void;
}

export const ShareContext = createContext<ShareState | null>(null);

/** Share payload of the current shared trip — throws outside a share gate. */
export function useShare(): ShareState {
  const ctx = useContext(ShareContext);
  if (!ctx) throw new Error("useShare must be used inside the share gate");
  return ctx;
}