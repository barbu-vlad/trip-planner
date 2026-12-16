"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { api } from "@/lib/api";
import { Icon } from "./Icon";
import type { Accommodation, Activity } from "@/lib/types";

/**
 * Flow for photos shared into the installed PWA (Web Share Target →
 * /share-target → /?shared_photo=<file>): instead of making the user type
 * the item's name into the assistant, this asks them to pick it — choose the
 * trip, then tap the stay/activity the picture belongs to. The photo is
 * stored as that item's image_url through the normal CRUD API.
 */

interface Candidate {
  entity: "accommodations" | "activities";
  id: number;
  title: string;
  subtitle: string;
  image?: string | null;
}

export function SharedPhotoAssign() {
  const { user, ready } = useAuth();
  const { trips } = useTrip();
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [slug, setSlug] = useState<string | null>(null);
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [loadingItems, setLoadingItems] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pick up the photo handed over by /share-target once auth has resolved.
  useEffect(() => {
    if (!ready || photoUrl || dismissed) return;
    const params = new URLSearchParams(window.location.search);
    const name = params.get("shared_photo");
    if (!name) return;
    params.delete("shared_photo");
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    if (!user) {
      // Anonymous visitors can't assign anything — drop it silently.
      setDismissed(true);
      return;
    }
    setPhotoUrl(`/uploads/${encodeURIComponent(name)}`);
  }, [ready, user, photoUrl, dismissed]);

  /** Trips the signed-in user can edit (photo assignment writes image_url). */
  const editorTrips =
    (user?.trips ?? [])
      .filter((m) => m.role === "editor")
      .map((m) => trips.find((t) => t.slug === m.slug))
      .filter((t): t is NonNullable<typeof t> => !!t) ?? [];

  const loadItems = useCallback(async (s: string) => {
    setSlug(s);
    setLoadingItems(true);
    setError(null);
    try {
      const [acc, acts] = await Promise.all([
        api.list<Accommodation>(`/trips/${s}/accommodations`),
        api.list<Activity>(`/trips/${s}/activities`),
      ]);
      setItems([
        ...acc.map((a) => ({
          entity: "accommodations" as const,
          id: a.id,
          title: a.name,
          subtitle: a.location || "",
          image: a.image_url,
        })),
        ...acts.map((a) => ({
          entity: "activities" as const,
          id: a.id,
          title: a.title,
          subtitle: a.description || "",
          image: a.image_url,
        })),
      ]);
    } catch {
      setError("Could not load the trip items");
    } finally {
      setLoadingItems(false);
    }
  }, []);

  // Exactly one editable trip → skip the trip picker.
  useEffect(() => {
    if (photoUrl && !slug && !loadingItems && !items && editorTrips.length === 1)
      void loadItems(editorTrips[0].slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoUrl, editorTrips.length]);

  const assign = async (c: Candidate) => {
    if (!photoUrl || !slug) return;
    setSavingKey(`${c.entity}:${c.id}`);
    setError(null);
    try {
      await api.update(`/trips/${slug}/${c.entity}`, c.id, { image_url: photoUrl });
      setDone(true);
      window.setTimeout(() => setDismissed(true), 1500);
    } catch {
      setError("Could not save the photo — try again");
    } finally {
      setSavingKey(null);
    }
  };

  if (!photoUrl || dismissed) return null;

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-foreground/40 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-label="Assign shared photo"
      onClick={() => setDismissed(true)}
    >
      <div
        className="max-h-[80vh] w-full overflow-hidden rounded-t-3xl border border-foreground/15 bg-background shadow-2xl sm:max-w-md sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — the shared photo + what's being asked. */}
        <div className="flex items-center gap-3 border-b border-foreground/10 px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt="Shared photo"
            className="h-12 w-12 shrink-0 rounded-xl object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">
              {done ? "Photo added ✓" : slug ? "Which item is this photo of?" : "Assign this photo"}
            </div>
            <div className="truncate text-xs text-muted">
              {done
                ? "It will show on the trip right away."
                : slug
                  ? editorTrips.find((t) => t.slug === slug)?.title
                  : "Pick a trip first"}
            </div>
          </div>
          {!done && (
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setDismissed(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-foreground/8 hover:text-foreground"
            >
              <Icon name="xmark" />
            </button>
          )}
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-3 py-3">
          {error && (
            <p className="mb-2 rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs text-red-500">
              {error}
            </p>
          )}

          {/* Step 1: pick the trip. */}
          {!slug && !loadingItems && (
            <div className="space-y-1.5">
              {editorTrips.length === 0 && (
                <p className="px-2 py-3 text-center text-sm text-muted">
                  You don&apos;t edit any trip yet — open a trip as editor first.
                </p>
              )}
              {editorTrips.map((t) => (
                <button
                  key={t.slug}
                  type="button"
                  onClick={() => void loadItems(t.slug)}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-foreground/10 bg-foreground/4 px-3 py-2.5 text-left transition hover:bg-foreground/8"
                >
                  <Icon name="compass" className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
                  <Icon name="chevronDown" className="shrink-0 -rotate-90 text-muted" />
                </button>
              ))}
            </div>
          )}

          {loadingItems && (
            <div className="space-y-1.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-foreground/8" />
              ))}
            </div>
          )}

          {/* Step 2: pick the item. */}
          {slug && items && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setSlug(null);
                  setItems(null);
                }}
                className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-accent"
              >
                ← Other trip
              </button>
              {items.length === 0 && (
                <p className="px-2 py-3 text-center text-sm text-muted">
                  This trip has no stays or activities yet.
                </p>
              )}
              {items.map((c) => {
                const key = `${c.entity}:${c.id}`;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={savingKey !== null}
                    onClick={() => void assign(c)}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-foreground/10 bg-foreground/4 px-3 py-2 text-left transition hover:bg-foreground/8 disabled:opacity-60"
                  >
                    {c.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                        style={{ background: c.entity === "accommodations" ? "#2563EB" : "#B06000" }}
                      >
                        <Icon name={c.entity === "accommodations" ? "bed" : "pin"} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.title}</span>
                      {c.subtitle && (
                        <span className="block truncate text-xs text-muted">{c.subtitle}</span>
                      )}
                    </span>
                    {savingKey === key && (
                      <span className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}