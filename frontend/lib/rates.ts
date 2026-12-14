"use client";

import { useEffect, useState } from "react";
import type { RatesPayload } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

let cache: RatesPayload | null = null;

/**
 * Exchange rates (RON per 1 unit of each currency), fetched once per browser
 * session from the public /api/rates endpoint. `toTrip` converts an amount
 * from any currency into the trip's currency.
 */
export function useRates() {
  const [data, setData] = useState<RatesPayload | null>(cache);
  const [loading, setLoading] = useState(!cache);

  useEffect(() => {
    if (cache) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${BASE}/api/rates`, { cache: "no-store" });
        if (!res.ok) return;
        const payload: RatesPayload = await res.json();
        cache = payload;
        if (!cancelled) setData(payload);
      } catch {
        /* offline — currency selection falls back to RON only */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return data;
}

/**
 * Convert `amount` from `from` into `to` using the rates map
 * (rates are RON per 1 unit: value_RON = amount * rates[from]).
 */
export function convert(
  amount: number,
  from: string,
  to: string,
  rates: Record<string, number> | null | undefined
): number {
  if (!rates || from === to) return amount;
  const fromRate = rates[from];
  const toRate = rates[to];
  if (!fromRate || !toRate) return amount;
  return (amount * fromRate) / toRate;
}