"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { api } from "@/lib/api";
import { seedAssistant } from "@/lib/assistantBus";
import { Icon, type IconName } from "./Icon";
import type {
  Accommodation,
  Activity,
  Flight,
  Transport,
} from "@/lib/types";

/**
 * Flow for content shared into the installed PWA (Web Share Target →
 * /share-target → query params on /). Everything shareable walks the same
 * guided path:
 *
 *   1. pick the trip,
 *   2. pick the item type (stay / activity / transport / flight — plus a
 *      category for activities and transports),
 *   3. choose UPDATE an existing item — with possible matches proposed
 *      automatically from the shared content — or ADD a new one.
 *
 * Photos keep their fast path (tap an item to set it as that item's photo);
 * everything else is handed to the booking assistant with the file/photo
 * attached and the chosen action spelled out, so it proposes a confirmation
 * card instead of guessing.
 */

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
  return events.map((e, i) => `${i + 1}. ${e}`).join("\n");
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

type EntityKind = "accommodations" | "activities" | "transports" | "flights";

const ENTITY_LABEL: Record<EntityKind, string> = {
  accommodations: "stay",
  activities: "activity",
  transports: "transport",
  flights: "flight",
};

const ENTITY_TYPES: { kind: EntityKind; label: string; icon: IconName; color: string }[] = [
  { kind: "accommodations", label: "Stay", icon: "bed", color: "#2563EB" },
  { kind: "activities", label: "Activity", icon: "pin", color: "#EA580C" },
  { kind: "transports", label: "Transport", icon: "car", color: "#0891B2" },
  { kind: "flights", label: "Flight", icon: "plane", color: "#7C3AED" },
];

/** Category chips for the two entities that carry one (assistant's taxonomy). */
const ACTIVITY_CATEGORIES = ["activity", "sight", "nature", "transport", "food", "other"];
const TRANSPORT_CATEGORIES = ["car", "taxi", "ferry", "train", "bus", "other"];

interface Candidate {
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
  const [entitySel, setEntitySel] = useState<EntityKind | null>(null);
  const [catSel, setCatSel] = useState<string | null>(null);
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [loadingItems, setLoadingItems] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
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

  /** Load the selected entity's items (the update/possible-match list). */
  const loadFor = useCallback(async (s: string, e: EntityKind) => {
    setLoadingItems(true);
    setItems(null);
    setError(null);
    try {
      let list: Candidate[] = [];
      if (e === "accommodations") {
        list = (await api.list<Accommodation>(`/trips/${s}/accommodations`)).map((a) => ({
          id: a.id, title: a.name, subtitle: a.location || "", image: a.image_url,
        }));
      } else if (e === "activities") {
        list = (await api.list<Activity>(`/trips/${s}/activities`)).map((a) => ({
          id: a.id, title: a.title, subtitle: a.description || "", image: a.image_url,
        }));
      } else if (e === "transports") {
        list = (await api.list<Transport>(`/trips/${s}/transports`)).map((t) => ({
          id: t.id, title: t.title, subtitle: t.description || "", image: t.image_url,
        }));
      } else {
        list = (await api.list<Flight>(`/trips/${s}/flights`)).map((f) => ({
          id: f.id,
          title: `${f.code || ""} ${f.airline || ""}`.trim() || "Flight",
          subtitle: f.route || "",
          image: f.image_url,
        }));
      }
      setItems(list);
    } catch {
      setError("Could not load the trip items");
    } finally {
      setLoadingItems(false);
    }
  }, []);

  // Exactly one editable trip → skip the trip picker (type step still shows).
  useEffect(() => {
    if (capture && !slug && editorTrips.length === 1) setSlug(editorTrips[0].slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capture, editorTrips.length]);

  // Words from the shared content — the signal for automatic matching.
  // Photos carry no text, so they get no match proposals (the full list).
  const sharedWords = useMemo(() => {
    if (!capture) return [];
    let t = "";
    if (capture.kind === "link") {
      let path = capture.url;
      try {
        path = decodeURIComponent(new URL(capture.url).pathname);
      } catch {
        /* keep the raw URL */
      }
      t = `${capture.title ?? ""} ${path}`;
    } else if (capture.kind === "text") t = capture.text;
    else if (capture.kind === "pdf" || capture.kind === "ics")
      t = (capture.name ?? "").replace(/[-_.]/g, " ");
    const stop = new Set(["the", "and", "for", "with", "www", "com", "https", "http", "share"]);
    return (t.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !stop.has(w));
  }, [capture]);

  /** Possible matches: items sharing enough words with the shared content. */
  const matches = useMemo(() => {
    if (!items || sharedWords.length === 0) return [];
    const scored = items
      .map((it) => {
        const hay = `${it.title} ${it.subtitle}`.toLowerCase();
        const hits = sharedWords.filter((w) => hay.includes(w)).length;
        return { it, hits };
      })
      .filter((s) => s.hits >= 2)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 3);
    return scored.map((s) => s.it);
  }, [items, sharedWords]);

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

  /** What the shared content is, in words for the seed messages. */
  const contentDesc = (): string => {
    if (!capture) return "this";
    switch (capture.kind) {
      case "pdf": return `shared document (${capture.name || "document.pdf"})`;
      case "ics": return `shared calendar file (${capture.name || "calendar.ics"})`;
      case "link": return `link ${capture.title ? `"${capture.title}" ` : ""}${capture.url}`;
      case "text": return `note: "${capture.text}"`;
      case "image": return "the attached photo";
      case "images": return `the ${capture.urls.length} attached photos`;
    }
  };

  /** Attachments (photo data URLs / PDF data URL) for the current capture. */
  const attachments = async (): Promise<{ images?: string[]; pdfs?: { name: string; dataUrl: string }[] }> => {
    if (!capture) return {};
    if (capture.kind === "image")
      return { images: [await photoToDataUrl(capture.url)] };
    if (capture.kind === "images")
      return { images: await Promise.all(capture.urls.slice(0, 4).map(photoToDataUrl)) };
    if (capture.kind === "pdf")
      return { pdfs: [{ name: capture.name || "document.pdf", dataUrl: await fileToDataUrl(capture.url) }] };
    return {};
  };

  /** Seed text for creating a new item of the chosen type. */
  const createSeed = async (): Promise<{ text: string; images?: string[]; pdfs?: { name: string; dataUrl: string }[] }> => {
    if (!entitySel) return { text: "" };
    const ent = ENTITY_LABEL[entitySel];
    const cat = catSel ? ` with category "${catSel}"` : "";
    const flightNote =
      entitySel === "flights"
        ? " The route must contain both airports as IATA codes (e.g. \"OTP-EDI\") — ask for any that are missing."
        : "";
    const att = await attachments();
    if (capture?.kind === "ics") {
      const raw = await (await fetch(capture.url)).text();
      const events = icsToSeedText(raw.slice(0, 200_000));
      return {
        ...att,
        text:
          `Create new ${ent}${cat} items for this trip from these shared calendar events ` +
          `(skip any that duplicate existing items):\n${events || "The calendar file could not be parsed — ask me for its contents."}` +
          flightNote,
      };
    }
    if (capture?.kind === "link") {
      const coords = coordsFromLink(capture.url);
      if (coords)
        return {
          ...att,
          text:
            `Create a NEW ${ent}${cat} for this trip at these coordinates: ${coords.lat}, ${coords.lng}. ` +
            `Suggest a fitting title and details for the place.${flightNote}`,
        };
    }
    return {
      ...att,
      text:
        `Create a NEW ${ent}${cat} for this trip from ${contentDesc()} — suggest a fitting title, ` +
        `category and dates, and keep the ${capture?.kind === "image" || capture?.kind === "images" ? "photo" : "content"} on the new item.` +
        flightNote,
    };
  };

  /** Seed text for updating one existing item. */
  const updateSeed = async (item: Candidate): Promise<{ text: string; images?: string[]; pdfs?: { name: string; dataUrl: string }[] }> => {
    if (!entitySel) return { text: "" };
    const ent = ENTITY_LABEL[entitySel];
    const att = await attachments();
    if (capture?.kind === "ics") {
      const raw = await (await fetch(capture.url)).text();
      const events = icsToSeedText(raw.slice(0, 200_000));
      return {
        ...att,
        text:
          `Update the existing ${ent} "${item.title}" (id #${item.id}) if the shared calendar ` +
          `contains changes for it:\n${events}`,
      };
    }
    return {
      ...att,
      text:
        `Update the existing ${ent} "${item.title}" (id #${item.id}) using ${contentDesc()} — ` +
        `merge in the details it carries and keep the item's other fields.`,
    };
  };

  const runAssistant = async (
    seed: () => Promise<{ text: string; images?: string[]; pdfs?: { name: string; dataUrl: string }[] }>,
    key: string
  ) => {
    setSavingKey(key);
    try {
      const { text, images, pdfs } = await seed();
      if (text) await sendToAssistant(text, images, pdfs);
    } catch {
      setError("Could not prepare the shared content — try again");
    } finally {
      setSavingKey(null);
    }
  };

  /** Photo fast path: set it as an item's picture directly. */
  const assignPhoto = async (c: Candidate) => {
    if (capture?.kind !== "image" || !slug || !entitySel) return;
    setSavingKey(`assign:${c.id}`);
    setError(null);
    try {
      await api.update(`/trips/${slug}/${entitySel}`, c.id, { image_url: capture.url });
      setDone(`Photo added to “${c.title}” ✓`);
      window.setTimeout(() => setDismissed(true), 1500);
    } catch {
      setError("Could not save the photo — try again");
    } finally {
      setSavingKey(null);
    }
  };

  if (!capture || dismissed) return null;

  const step = !slug ? "trip" : !entitySel ? "type" : "action";
  const cats =
    entitySel === "activities" ? ACTIVITY_CATEGORIES
    : entitySel === "transports" ? TRANSPORT_CATEGORIES
    : null;

  const heading = done ?? (
    step === "trip"
      ? "Add to your trip"
      : step === "type"
        ? "What kind of item is it?"
        : `Update or add a ${ENTITY_LABEL[entitySel!]}`
  );

  /** Item row — tap = photo fast path (single photo) or assistant update. */
  const itemRow = (c: Candidate, highlight = false) => {
    const key = `item:${c.id}`;
    const clickable = capture.kind === "image" ? assignPhoto : (it: Candidate) =>
      runAssistant(() => updateSeed(it), key);
    return (
      <button
        key={c.id}
        type="button"
        disabled={savingKey !== null}
        onClick={() => void clickable(c)}
        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-60 ${
          highlight
            ? "border-accent/40 bg-accent/8 hover:bg-accent/12"
            : "border-foreground/10 bg-foreground/4 hover:bg-foreground/8"
        }`}
      >
        {c.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
        ) : (
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
            style={{ background: ENTITY_TYPES.find((t) => t.kind === entitySel)?.color }}
          >
            <Icon name={ENTITY_TYPES.find((t) => t.kind === entitySel)?.icon ?? "pin"} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{c.title}</span>
          {c.subtitle && <span className="block truncate text-xs text-muted">{c.subtitle}</span>}
        </span>
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted">
          {savingKey === key ? "…" : capture.kind === "image" ? "Set photo" : "Update"}
        </span>
      </button>
    );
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
        {/* Header — a preview of the shared content + the current step. */}
        <div className="flex items-center gap-3 border-b border-foreground/10 px-5 py-4">
          {capture.kind === "image" || capture.kind === "images" ? (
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
          {step === "trip" && (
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
                  onClick={() => {
                    setSlug(t.slug);
                    setError(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-foreground/10 bg-foreground/4 px-3 py-2.5 text-left transition hover:bg-foreground/8"
                >
                  <Icon name="compass" className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
                  <Icon name="chevronDown" className="shrink-0 -rotate-90 text-muted" />
                </button>
              ))}
            </div>
          )}

          {/* Step 2: pick the item type. */}
          {step === "type" && (
            <div className="grid grid-cols-2 gap-1.5">
              {ENTITY_TYPES.map((t) => (
                <button
                  key={t.kind}
                  type="button"
                  onClick={() => {
                    setEntitySel(t.kind);
                    setCatSel(null);
                    void loadFor(slug!, t.kind);
                  }}
                  className="flex items-center gap-2.5 rounded-xl border border-foreground/10 bg-foreground/4 px-3 py-3 text-left transition hover:bg-foreground/8"
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ background: t.color }}
                  >
                    <Icon name={t.icon} />
                  </span>
                  <span className="text-sm font-medium">{t.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Step 3: update an existing item (matches first) or add new. */}
          {step === "action" && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => {
                    setEntitySel(null);
                    setItems(null);
                    setCatSel(null);
                  }}
                  className="flex items-center gap-1.5 py-1 text-xs font-medium text-accent"
                >
                  ← Back
                </button>
                {slug && (
                  <button
                    type="button"
                    onClick={() => {
                      setSlug(null);
                      setEntitySel(null);
                      setItems(null);
                    }}
                    className="py-1 text-xs font-medium text-accent"
                  >
                    Other trip
                  </button>
                )}
              </div>

              {loadingItems && (
                <div className="space-y-1.5">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded-xl bg-foreground/8" />
                  ))}
                </div>
              )}

              {items && (
                <>
                  {/* Optional category for the two entities that carry one. */}
                  {cats && (
                    <div className="flex flex-wrap items-center gap-1.5 px-1 py-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                        Category
                      </span>
                      {cats.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCatSel(catSel === c ? null : c)}
                          className={`rounded-full px-2.5 py-1 text-xs transition ${
                            catSel === c
                              ? "bg-accent font-semibold text-accent-foreground"
                              : "bg-foreground/6 text-muted hover:bg-foreground/10"
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Automatic match proposals. */}
                  {matches.length > 0 && (
                    <>
                      <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
                        Possible match{matches.length > 1 ? "es" : ""}
                      </p>
                      {matches.map((c) => itemRow(c, true))}
                    </>
                  )}

                  {/* All items of this type. */}
                  {items.length === 0 ? (
                    <p className="px-2 py-2 text-center text-xs text-muted">
                      No {ENTITY_LABEL[entitySel!]}s in this trip yet — add the first one below.
                    </p>
                  ) : (
                    matches.length > 0 && (
                      <p className="px-2 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted">
                        All {ENTITY_LABEL[entitySel!]}s
                      </p>
                    )
                  )}
                  {items.filter((it) => !matches.includes(it)).map((c) => itemRow(c))}

                  {/* Add new — the assistant builds the item around the content. */}
                  <button
                    type="button"
                    disabled={savingKey !== null}
                    onClick={() =>
                      void runAssistant(createSeed, "create")
                    }
                    className="flex w-full items-center gap-2.5 rounded-xl border border-accent/30 bg-accent/8 px-3 py-3 text-left transition hover:bg-accent/12 disabled:opacity-60"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                      <Icon name="edit" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        Add as new {ENTITY_LABEL[entitySel!]}
                        {catSel ? ` (${catSel})` : ""}
                      </span>
                      <span className="block text-xs text-muted">
                        The assistant drafts it from the shared content — you confirm the card
                      </span>
                    </span>
                    {savingKey === "create" && (
                      <span className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}