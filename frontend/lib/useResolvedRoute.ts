"use client";

import { useEffect, useState } from "react";
import { resolveRouteDisplay } from "./flightArc";

/**
 * Human-readable flight route: resolves the raw route text ("OTP-EDI") to
 * full airport names ("Henri Coandă Otopeni (OTP) → Edinburgh (EDI)") via
 * the cached Nominatim lookup. Returns null while resolving or when the
 * text doesn't name two airports — callers fall back to the raw route.
 */
export function useResolvedRoute(route: string | null): string | null {
  const [resolved, setResolved] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setResolved(null);
    if (!route) return;
    void resolveRouteDisplay(route).then((r) => {
      if (!cancelled) setResolved(r);
    });
    return () => {
      cancelled = true;
    };
  }, [route]);
  return resolved;
}