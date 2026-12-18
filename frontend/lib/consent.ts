"use client";

import { useSyncExternalStore } from "react";

/**
 * Cookie / local-storage consent (GDPR + ePrivacy Art. 5(3)).
 *
 *  • necessary   — always on: sign-in session, security, remembering this very
 *                  choice. Exempt from consent because the service cannot work
 *                  without them.
 *  • preferences — optional: theme, status filter, last opened trip, cached
 *                  airport look-ups, install-prompt dismissal. Written to the
 *                  device ONLY after the user opted in; otherwise they live in
 *                  memory for the current page session and are never stored.
 *
 * No analytics, advertising or tracking storage exists in this app.
 */

export const CONSENT_KEY = "tp-consent";
/** Bump when categories/purposes change so everyone is asked again. */
export const CONSENT_VERSION = 1;
/** Re-ask after this long (CNIL/EDPB-style 12 month refresh). */
const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export interface ConsentState {
  v: number;
  /** ISO timestamp of the decision (proof of consent). */
  ts: string;
  necessary: true;
  preferences: boolean;
}

/** localStorage keys that belong to the optional "preferences" category. */
export const PREFERENCE_KEYS = [
  "tp-theme",
  "trip_status_filter",
  "last_trip_slug",
  "airport-coords-v2",
  "pwa-dismissed",
] as const;

const listeners = new Set<() => void>();
let cached: ConsentState | null | undefined; // undefined = not read yet

function read(): ConsentState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ConsentState;
    if (parsed.v !== CONSENT_VERSION) return null;
    if (Date.now() - new Date(parsed.ts).getTime() > MAX_AGE_MS) return null;
    return { v: parsed.v, ts: parsed.ts, necessary: true, preferences: !!parsed.preferences };
  } catch {
    return null;
  }
}

export function getConsent(): ConsentState | null {
  if (cached === undefined) cached = read();
  return cached;
}

function emit() {
  listeners.forEach((l) => l());
}

/** Persist the user's decision; withdrawing preferences wipes stored values. */
export function setConsent(preferences: boolean) {
  const state: ConsentState = {
    v: CONSENT_VERSION,
    ts: new Date().toISOString(),
    necessary: true,
    preferences,
  };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(state));
  } catch {
    /* storage blocked — the choice just lasts for this page view */
  }
  cached = state;
  if (preferences) {
    // Flush choices made while undecided (kept in memory until now).
    for (const [k, v] of memory) {
      try {
        localStorage.setItem(k, v);
      } catch {
        /* ignore */
      }
    }
  } else {
    for (const k of PREFERENCE_KEYS) {
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    }
  }
  emit();
}

export function hasPreferenceConsent(): boolean {
  return getConsent()?.preferences === true;
}

/** Open the consent dialog again ("Cookie settings" links). */
export function openCookieSettings() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("open-cookie-settings"));
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Reactive consent (null = undecided). Server snapshot is null. */
export function useConsent(): ConsentState | null {
  return useSyncExternalStore(subscribe, getConsent, () => null);
}

/* ---------- Consent-aware storage for the optional category ---------- */

const memory = new Map<string, string>();

/** Read a preference: from disk when consented, else from page-session memory. */
export function prefGet(key: string): string | null {
  if (hasPreferenceConsent()) {
    try {
      return localStorage.getItem(key);
    } catch {
      /* fall through */
    }
  }
  return memory.get(key) ?? null;
}

/** Write a preference: to disk ONLY with consent; otherwise memory only. */
export function prefSet(key: string, value: string) {
  memory.set(key, value);
  if (hasPreferenceConsent()) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode */
    }
  }
}

export function prefRemove(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
