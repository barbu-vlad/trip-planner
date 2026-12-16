"use client";

import { useEffect, useState } from "react";

/**
 * Reactive media query. False on the server and first paint, then synced —
 * components use it to swap between mobile and desktop layouts (e.g. the
 * costs sections render as accordions on phones and as tabs on desktop).
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);
  return matches;
}