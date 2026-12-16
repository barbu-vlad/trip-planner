"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { api } from "@/lib/api";
import { seedAssistant } from "@/lib/assistantBus";
import { Icon } from "./Icon";
import type { Accommodation, Activity } from "@/lib/types";

/**
 * Flow for content shared into the installed PWA (Web Share Target →
 * /share-target → query params on /). Handles everything shareable:
 *
 *   • photo   — pick a trip, then tap the stay/activity it belongs to
 *               (stored as that item's image_url), or hand it to the
 *               booking assistant to build a NEW item around it;
 *   • PDF     — booking confirmations/tickets go to the assistant with the
 *               file attached; it proposes a create or an update to an
 *               existing item (the trip data is in its context);
 *   • link    — maps/booking-site/article links go to the assistant, which
 *               already knows how to digest them;
 *   • text    — addresses, notes, opening hours — seeded straight into the
 *               assistant input.
 *
 * The assistant sees the trip's existing items, so "map it to something we
 * already have" is always one confirmed proposal away.
 */

/** Seed message for the photo → new item path. */
const CREATE_TEXT =
  "Create a NEW item for this trip from the attached photo — suggest a fitting title, " +
  "category and dates from the picture. Keep the photo on the new item.";

/** Seed message for a shared PDF. */
const pdfText = (name: string) =>
  `Here is a shared document (${name}) — read it and propose the trip item it belongs to: ` +
  `create a new one, or update an existing item if it matches something already in the trip.`;

/** Seed message for a shared link. */
const linkText = (title: string | undefined, url: string) =>
  `Check this link for the trip${title ? ` — "${title}"` : ""}: ${url}. ` +
  `If it matches an existing item, propose an update to it; otherwise propose creating the item.`;

/** Fetch a URL and return it as a data URL (used for PDF attachments). */
async function fileToDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  if (blob.size > 8 * 1024 * 1024) throw new Error("too large");
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error("read failed"));
    fr.readAsDataURL(blob);
  });
}

/** Fetch the shared upload and downscale it to a JPEG data URL (the same
 *  budget the assistant uses for its own attachments). */
async function photoToDataUrl(url: string): Promise<string> {
  const dataUrl = await fileToDataUrl(url);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 1280;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      if (scale === 1 && dataUrl.length < 900_000) return resolve(dataUrl);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/** Parse a shared .ics into a plain-text event list for the assistant.
 *  Returns "" when nothing usable was found (caller then falls back). */
function icsToSeedText(raw: string): string {
  const unfolded = raw.replace(/\r\n[ \t]/g, ""); // RFC 5545 line folding
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const prop = (block: string, key: string) => {
    const m = block.match(new RegExp(`^${key}[;][^:]*:(.*)$|^${key}:(.*)$`, "mi"));
    return m ? (m[1] ?? m[2] ?? "").trim() : "";
  };
  const fmtDate = (v: string) => {
    // 20260713 or 20260713T100000[Z]
    const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (!m) return v;
    const d = new Date(
      Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4] || 0), Number(m[5] || 0)
    );
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) +
      (m[4] ? `, ${m[4]}:${m[5]}` : "");
  };
  const events = blocks.slice(0, 20).map((b) => {
    const title = prop(b, "SUMMARY");
    const start = prop(b, "DTSTART");
    const end = prop(b, "DTEND");
    const location = prop(b, "LOCATION");
    const desc = prop(b, "DESCRIPTION").replace(/\\n/gi, " ").slice(0, 200);
    if (!title && !start) return "";
    const when = start ? fmtDate(start) + (end ? ` – ${fmtDate(end)}` : "") : "";
    return [title, when, location, desc].filter(Boolean).join(" — ");
  }).filter(Boolean);
  if (!events.length) return "";
  return (
    `Add these events from a shared calendar to the trip — one item per event, ` +
    `with fitting titles, categories and dates (skip any that duplicate existing items):\n` +
    events.map((e, i) => `${i + 1}. ${e}`).join("\n")
  );
}

/** Extract coordinates from a geo: URI or a Google-Maps q=lat,lng link. */
function coordsFromLink(url: string): { lat: number; lng: number } | null {
  const geo = url.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
  if (geo) return { lat: Number(geo[1]), lng: Number(geo[2]) };
  try {
    const q = new URL(url).searchParams.get("q");
    const m = q?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
  } catch {
    /* not a parseable URL */
  }
  return null;
}

type Capture =
  | { kind: "image"; url: string }
  | { kind: "images"; urls: string[] }
  | { kind: "pdf"; url: string; name?: string }
  | { kind: "ics"; url: string; name?: string }
  | { kind: "link"; url: string; title?: string }
  | { kind: "text"; text: string };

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
  const [capture, setCapture] = useState<Capture | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [slug, setSlug] = useState<string | null>(null);
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [loadingItems, setLoadingItems] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pick up whatever /share-target handed over once auth has resolved.
  useEffect(() => {
    if (!ready || capture || dismissed) return;
    const params = new URLSearchParams(window.location.search);
    // Read everything BEFORE clearing the params below.
    const name = params.get("shared_photo");
    const kind = params.get("shared_kind") || "image";
    const title = params.get("shared_title") || "";
    const link = params.get("shared_link");
    const text = params.get("shared_text");
    if (!name && !link && !text) return;
    for (const k of ["shared_photo", "shared_kind", "shared_link", "shared_title", "shared_text"])
      params.delete(k);
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    if (!user) {
      // Anonymous visitors can't assign anything — drop it silently.
      setDismissed(true);
      return;
    }
    if (name) {
      const urls = name.split(",").filter(Boolean).map((n) => `/uploads/${encodeURIComponent(n)}`);
      if (kind === "images" && urls.length >= 2) setCapture({ kind: "images", urls });
      else if (kind === "pdf") setCapture({ kind: "pdf", url: urls[0], name: title || "document.pdf" });
      else if (kind === "ics") setCapture({ kind: "ics", url: urls[0], name: title || "calendar.ics" });
      else setCapture({ kind: "image", url: urls[0] });
    } else if (link) {
      setCapture({ kind: "link", url: link, title: title || undefined });
    } else if (text) {
      setCapture({ kind: "text", text });
    }
  }, [ready, user, capture, dismissed]);

  /** Trips the signed-in user can edit (assignment writes to trip data). */
  const editorTrips =
    (user?.trips ?? [])
      .filter((m) => m.role === "editor")
      .map((m) => trips.find((t) => t.slug === m.slug))
      .filter((t): t is NonNullable<typeof t> => !!t) ?? [];

  const loadItems = useCallback(async (s: string) => {
    setSlug(s);
    setError(null);
    // Only the photo path shows the item list (direct image assignment).
    if (capture?.kind !== "image") return;
    setLoadingItems(true);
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
  }, [capture]);

  // Exactly one editable trip → skip the trip picker.
  useEffect(() => {
    if (capture && !slug && !loadingItems && !items && editorTrips.length === 1)
      void loadItems(editorTrips[0].slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capture, editorTrips.length]);

  /**
   * Hand the capture to the booking assistant. When the current page has no
   * assistant mounted (e.g. the share landed on the landing page), park the
   * seed in sessionStorage and navigate to the trip, where ChatAssistant
   * picks it up on mount.
   */
  const sendToAssistant = async (
    text: string,
    images?: string[],
    pdfs?: { name: string; dataUrl: string }[]
  ) => {
    if (!slug) return;
    setSavingKey("assistant");
    setError(null);
    try {
      const onTripPage =
        window.location.pathname === `/${slug}` ||
        window.location.pathname.startsWith(`/${slug}/`);
      if (onTripPage) {
        seedAssistant(text, images, pdfs);
      } else {
        sessionStorage.setItem(
          "assistant-seed",
          JSON.stringify({ slug, text, images, pdfs })
        );
        window.location.href = `/${slug}`;
        return;
      }
      setDismissed(true);
    } catch {
      setError("Could not prepare the shared content — try again");
    } finally {
      setSavingKey(null);
    }
  };

  /** Photo → assistant, creating a NEW item around the picture. */
  const createFromPhoto = async () => {
    if (capture?.kind !== "image") return;
    const image = await photoToDataUrl(capture.url);
    await sendToAssistant(CREATE_TEXT, [image]);
  };

  /** Several photos → assistant, one item per photo where sensible. */
  const sendImagesToAssistant = async () => {
    if (capture?.kind !== "images") return;
    const images = await Promise.all(capture.urls.slice(0, 4).map(photoToDataUrl));
    await sendToAssistant(
      `Create trip items from these ${images.length} shared photos — one item per photo ` +
        `where appropriate, with fitting titles, categories and dates. ` +
        `Keep each photo on its item.`,
      images
    );
  };

  /** PDF → assistant with the file attached (it creates or updates). */
  const sendPdfToAssistant = async () => {
    if (capture?.kind !== "pdf") return;
    const dataUrl = await fileToDataUrl(capture.url);
    await sendToAssistant(pdfText(capture.name || "document.pdf"), undefined, [
      { name: capture.name || "document.pdf", dataUrl },
    ]);
  };

  /** .ics → parsed event list (falls back to a note when unparseable). */
  const sendIcsToAssistant = async () => {
    if (capture?.kind !== "ics") return;
    const raw = await (await fetch(capture.url)).text();
    const parsed = icsToSeedText(raw.slice(0, 200_000));
    await sendToAssistant(
      parsed ||
        `Here is a shared calendar file (${capture.name || "calendar.ics"}) that I could not ` +
          `read automatically — ask me for its contents if you need them.`
    );
  };

  /** Link → coordinates text for geo: pins, digest text otherwise. */
  const sendLinkToAssistant = async () => {
    if (capture?.kind !== "link") return;
    const coords = coordsFromLink(capture.url);
    if (coords) {
      await sendToAssistant(
        `Add this shared location to the trip: coordinates ${coords.lat}, ${coords.lng}. ` +
          `Propose an activity or stop here — create one, or update an existing item if it matches.`
      );
      return;
    }
    await sendToAssistant(linkText(capture.title, capture.url));
  };

  const assign = async (c: Candidate) => {
    if (capture?.kind !== "image" || !slug) return;
    setSavingKey(`${c.entity}:${c.id}`);
    setError(null);
    try {
      await api.update(`/trips/${slug}/${c.entity}`, c.id, { image_url: capture.url });
      setDone(true);
      window.setTimeout(() => setDismissed(true), 1500);
    } catch {
      setError("Could not save the photo — try again");
    } finally {
      setSavingKey(null);
    }
  };

  if (!capture || dismissed) return null;

  const isImage = capture.kind === "image";
  const needsItems = isImage;
  const heading = done
    ? "Photo added ✓"
    : !slug
      ? "Add to your trip"
      : isImage
        ? "Which item is this photo of?"
        : capture.kind === "images"
          ? `Add these ${capture.urls.length} photos`
          : capture.kind === "pdf"
            ? "Add this document"
            : capture.kind === "ics"
              ? "Add this calendar"
              : capture.kind === "link"
                ? "Add this link"
                : "Add this note";

  /** One tap for the assistant path, dispatched by capture kind. */
  const onAssistantTap = () => {
    if (capture.kind === "pdf") return sendPdfToAssistant();
    if (capture.kind === "ics") return sendIcsToAssistant();
    if (capture.kind === "images") return sendImagesToAssistant();
    if (capture.kind === "link") return sendLinkToAssistant();
    if (capture.kind === "text") return sendToAssistant(capture.text);
    return Promise.resolve();
  };

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-foreground/40 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-label="Shared content"
      onClick={() => setDismissed(true)}
    >
      <div
        className="max-h-[80vh] w-full overflow-hidden rounded-t-3xl border border-foreground/15 bg-background shadow-2xl sm:max-w-md sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — a preview of the shared content + what's being asked. */}
        <div className="flex items-center gap-3 border-b border-foreground/10 px-5 py-4">
          {isImage || capture.kind === "images" ? (
            <span className="relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={capture.kind === "images" ? capture.urls[0] : capture.url}
                alt="Shared photo"
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
              />
              {capture.kind === "images" && capture.urls.length > 1 && (
                <span className="absolute -bottom-1 -right-1 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-foreground">
                  +{capture.urls.length - 1}
                </span>
              )}
            </span>
          ) : (
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent"
              aria-hidden
            >
              {capture.kind === "pdf" ? (
                <span className="text-[10px] font-bold tracking-wide">PDF</span>
              ) : capture.kind === "ics" ? (
                <Icon name="calendar" />
              ) : capture.kind === "link" ? (
                <Icon name="external" />
              ) : (
                <Icon name="edit" />
              )}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{heading}</div>
            <div className="truncate text-xs text-muted">
              {done
                ? "It will show on the trip right away."
                : capture.kind === "link"
                  ? capture.title || capture.url
                  : capture.kind === "text"
                    ? capture.text
                    : capture.kind === "pdf"
                      ? capture.name || "Shared document"
                      : capture.kind === "ics"
                        ? capture.name || "Shared calendar"
                        : capture.kind === "images"
                          ? `${capture.urls.length} photos`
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

          {/* Step 2a: multi-photos / PDF / calendar / link / text → one-tap
              hand-off to the assistant. It sees the trip's items, so it
              proposes an update when the content matches something existing
              and a create otherwise. */}
          {slug && !isImage && !loadingItems && (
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
              <button
                type="button"
                disabled={savingKey !== null}
                onClick={() => void onAssistantTap().catch(() => setError("Could not prepare the shared content — try again"))}
                className="flex w-full items-center gap-2.5 rounded-xl border border-accent/30 bg-accent/8 px-3 py-3 text-left transition hover:bg-accent/12 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Icon name="edit" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">Add with the assistant</span>
                  <span className="block text-xs text-muted">
                    {capture.kind === "images"
                      ? "It suggests an item per photo — keep or edit each proposal"
                      : capture.kind === "ics"
                        ? "It reads the events and proposes an item for each"
                        : "It creates a new item — or updates an existing one if this matches something in the trip"}
                  </span>
                </span>
                {savingKey === "assistant" && (
                  <span className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
                )}
              </button>
            </div>
          )}

          {/* Step 2b: photo → attach to an existing item or create a new one. */}
          {slug && isImage && needsItems && items && (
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
              {/* Nothing existing to attach to? Let the assistant build a
                  brand-new item around the photo instead. */}
              <button
                type="button"
                disabled={savingKey !== null}
                onClick={() => void createFromPhoto().catch(() => setError("Could not prepare the photo — try again"))}
                className="flex w-full items-center gap-2.5 rounded-xl border border-accent/30 bg-accent/8 px-3 py-2.5 text-left transition hover:bg-accent/12 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Icon name="edit" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {items.length === 0
                      ? "Create a new item with this photo"
                      : "None of these — create a new item"}
                  </span>
                  <span className="block text-xs text-muted">
                    The assistant suggests a stay/activity from the picture
                  </span>
                </span>
                {savingKey === "assistant" && (
                  <span className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
                )}
              </button>
              {items.length === 0 && (
                <p className="px-2 py-2 text-center text-xs text-muted">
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