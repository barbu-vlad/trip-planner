"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { onAssistantSeed } from "@/lib/assistantBus";
import { parseFlightRefs } from "@/lib/flightArc";
import { setPendingFocus } from "@/lib/focusBus";
import { useRates, convert } from "@/lib/rates";
import { notifyTripDataChanged } from "@/lib/useTripData";
import { extractPdfImages } from "@/lib/pdfImages";
import { Icon, type IconName } from "@/components/Icon";

/**
 * Floating booking assistant for a trip: paste a Booking.com/airline link or
 * drop a screenshot and Claude (Haiku) extracts the booking; the user reviews
 * each proposal card and applies it with one click through the normal CRUD
 * API (so roles, audit log and currency conversion all stay consistent).
 *
 * Attached screenshots are uploaded to /api/uploads when a proposal is
 * applied, so the booking keeps the photo the user shared.
 */

interface Proposal {
  entity: "accommodations" | "flights" | "activities" | "transports";
  action: "create" | "update" | "delete";
  id?: number;
  fields: Record<string, unknown>;
  label?: string;
}

interface Msg {
  role: "user" | "assistant";
  text: string;
  images?: string[];
  /** Names of PDF attachments shown on the user's bubble. */
  pdfNames?: string[];
  /** Photos extracted client-side from attached PDFs — available in the
   *  inline photo picker on every proposal card of this message. */
  pdfImages?: string[];
  proposals?: Proposal[];
  /** True when the model has more items to propose in a follow-up batch. */
  hasMore?: boolean;
  /** Trip slug this response was generated for (prevents cross-trip applies). */
  tripSlug?: string;
  /** Per-proposal apply state, keyed by index. */
  applied?: ("idle" | "busy" | "done" | "error")[];
  /** System divider (e.g. "context cleared") — shown, never sent as history. */
  note?: boolean;
}

const ENTITY_META: Record<
  Proposal["entity"],
  { label: string; icon: IconName; tint: string }
> = {
  accommodations: { label: "Stay", icon: "bed", tint: "#2563EB" },
  flights: { label: "Flight", icon: "plane", tint: "#6750A4" },
  activities: { label: "Activity", icon: "pin", tint: "#B06000" },
  transports: { label: "Transport", icon: "car", tint: "#146C2E" },
};

/** Entities whose table has an image_url column. */
// Flights are deliberately absent: a photo on a flight card is noise —
// booking confirmations never get their picture imported anymore.
const IMAGE_ENTITIES = new Set<Proposal["entity"]>(["accommodations", "activities", "transports"]);

/** Pretty labels for the fields shown on proposal cards. */
const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  title: "Title",
  location: "Location",
  address: "Address",
  check_in: "Check-in",
  check_out: "Check-out",
  nights: "Nights",
  flight_date: "Date",
  dep_time: "Departs",
  arr_time: "Arrives",
  route: "Route",
  airline: "Airline",
  code: "Flight number",
  booking_ref: "Booking reference",
  activity_date: "Date",
  transport_date: "Date",
  category: "Category",
  cost_original: "Price",
  cost_currency: "Currency",
  cost_ron: "Total price",
  booking_url: "Link",
  lat: "Lat",
  lng: "Lng",
};

/** Fields worth showing on the card (the rest stays in the payload). */
const HIDDEN_FIELDS = new Set(["notes", "details", "description", "source_url", "sort_order", "image_url", "arr_date", "dep_tz", "arr_tz", "duration_min", "check_in_time", "check_out_time", "activity_time"]);

/** Sparkle mark used for the assistant (no sparkles glyph in the icon set). */
function SparkleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M12 2.6c.3 0 .56.2.64.48l1.32 4.6a7.4 7.4 0 0 0 5.16 5.16l4.6 1.32a.67.67 0 0 1 0 1.28l-4.6 1.32a7.4 7.4 0 0 0-5.16 5.16l-1.32 4.6a.67.67 0 0 1-1.28 0l-1.32-4.6a7.4 7.4 0 0 0-5.16-5.16L.28 15.44a.67.67 0 0 1 0-1.28l4.6-1.32a7.4 7.4 0 0 0 5.16-5.16l1.32-4.6c.08-.28.34-.48.64-.48Z" />
      <path d="M19.3 1.05c.14 0 .26.09.3.22l.5 1.75c.2.7.75 1.25 1.45 1.45l1.75.5a.31.31 0 0 1 0 .6l-1.75.5c-.7.2-1.25.75-1.45 1.45l-.5 1.75a.31.31 0 0 1-.6 0l-.5-1.75a2.1 2.1 0 0 0-1.45-1.45l-1.75-.5a.31.31 0 0 1 0-.6l1.75-.5c.7-.2 1.25-.75 1.45-1.45l.5-1.75c.04-.13.16-.22.3-.22Z" />
    </svg>
  );
}

/** Read a PDF file as a base64 data URL (capped at 8MB by the caller). */
function fileToPdfDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read PDF"));
    reader.readAsDataURL(file);
  });
}

/** Downscale an image file to a JPEG data URL (max 1280px, ~0.8 quality). */
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1280;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas unavailable"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unsupported image"));
    };
    img.src = url;
  });
}

/** Flatten any value to a displayable string (never "[object Object]"). */
function displayValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(displayValue).filter(Boolean).join(" · ");
  if (typeof v === "object") {
    const s = Object.values(v as Record<string, unknown>).map(displayValue).filter(Boolean);
    return s.join(" · ");
  }
  return String(v);
}

/** Payload sent to the CRUD API: convert the recorded price into the trip
 *  currency and round, keeping cost_original/cost_currency as the source. */
function toApiPayload(p: Proposal, tripCurrency: string, rates: Record<string, number> | undefined) {
  const fields: Record<string, unknown> = { ...p.fields };
  const original = Number(fields.cost_original);
  const from = String(fields.cost_currency || "");
  if (Number.isFinite(original) && from && from !== tripCurrency && rates?.[from]) {
    fields.cost_ron = Math.round(convert(original, from, tripCurrency, rates) * 100) / 100;
  }
  return fields;
}

/** Store a data-URL image on the frontend upload endpoint; returns its URL. */
async function uploadImage(dataUrl: string): Promise<string | null> {
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const form = new FormData();
    form.append("file", blob, "assistant.jpg");
    const res = await fetch("/api/uploads", { method: "POST", body: form });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.url === "string" ? data.url : null;
  } catch {
    return null;
  }
}

/* ---------- Photo suggestions (Wikipedia/Wikimedia lead images) ---------- */

interface PhotoSuggestion {
  url: string;
  source: string | null;
}

/** Module-wide cache so the same title isn't looked up twice per session
 *  (nulls cached too — a failed lookup isn't retried on every render). */
const suggestionCache = new Map<string, PhotoSuggestion | null>();

async function fetchPhotoSuggestion(title: string, context?: string): Promise<PhotoSuggestion | null> {
  const key = `${title.trim().toLowerCase()}|${(context || "").trim().toLowerCase()}`;
  if (!title.trim()) return null;
  const cached = suggestionCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const qs = new URLSearchParams({ title });
    if (context?.trim()) qs.set("context", context.trim());
    const res = await api.get<{ image_url: string | null; source_url: string | null }>(
      `/assistant/suggest-image?${qs.toString()}`
    );
    const value = res.image_url ? { url: res.image_url, source: res.source_url } : null;
    suggestionCache.set(key, value);
    return value;
  } catch {
    return null; // network failure — don't cache, allow a later retry
  }
}

export function ChatAssistant({ onChanged }: { onChanged?: () => void }) {
  const { canEdit } = useAuth();
  const { trip, slug } = useTrip();
  const router = useRouter();
  const rates = useRates();
  const [open, setOpen] = useState(false);
  /** Last successfully applied create/update — handed to the itinerary page
   *  when the assistant closes, so it can scroll to & highlight the item. */
  const [pendingFocus, setPending] = useState<{ entity: string; id: number } | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [pdfs, setPdfs] = useState<{ name: string; dataUrl: string; extractedImages: string[] }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Proposal card currently open in inline quick-edit mode ("msgIdx:propIdx"). */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  /** Proposal card currently showing the inline photo picker ("msgIdx:propIdx"). */
  const [photoPickerKey, setPhotoPickerKey] = useState<string | null>(null);
  const [photoQuery, setPhotoQuery] = useState("");
  const [photoResults, setPhotoResults] = useState<
    { url: string; thumb: string; title: string; source: string }[]
  >([]);
  const [photoSearching, setPhotoSearching] = useState(false);
  const [uploadingPdfPhoto, setUploadingPdfPhoto] = useState<string | null>(null);
  /**
   * Index into `messages` where the sent conversation history starts. After a
   * proposal is applied (the trip changed) it jumps to the end, so the model
   * gets a clean context instead of a transcript of stale suggestions.
   */
  const [historyStart, setHistoryStart] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Mobile-only direct camera capture (separate input with capture attr). */
  const camRef = useRef<HTMLInputElement>(null);
  /** Hidden input behind each proposal card's "Add photo" button. */
  const overrideInputRef = useRef<HTMLInputElement>(null);
  /** Which proposal card the override input should feed ("msgIdx:propIdx"). */
  const overrideKeyRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  /** Photos the user attached to a specific proposal after the fact
   *  ("msgIdx:propIdx" → uploaded URL) — they win over attached messages
   *  and suggestions when the proposal is applied. */
  const [photoOverrides, setPhotoOverrides] = useState<Record<string, string>>({});
  /** Wikipedia/Wikimedia photo suggestions per proposal card. */
  const [suggestions, setSuggestions] = useState<Record<string, PhotoSuggestion | null>>({});

  // ChatAssistant is mounted once in Shell so it stays open with the same
  // session when navigating between pages of a trip. Only reset the
  // conversation if the user switches to a DIFFERENT trip.
  const activeTripRef = useRef<string | null>(slug);
  useEffect(() => {
    if (!slug) return;
    if (activeTripRef.current && activeTripRef.current !== slug) {
      setMessages([]);
      setHistoryStart(0);
      setPending(null);
      setPhotoOverrides({});
      setSuggestions({});
      setError(null);
    }
    activeTripRef.current = slug;
  }, [slug]);

  // Lazily fetch a photo suggestion for every image-less proposal so the
  // user doesn't have to find and attach a picture themselves.
  useEffect(() => {
    for (const [mi, m] of messages.entries()) {
      if (m.role !== "assistant" || !m.proposals) continue;
      m.proposals.forEach((p, pi) => {
        const key = `${mi}:${pi}`;
        if (p.action === "delete" || !IMAGE_ENTITIES.has(p.entity)) return;
        if (displayValue(p.fields.image_url)) return; // model already has one
        const title = displayValue(p.fields.name || p.fields.title);
        if (!title) return;
        if (key in suggestions) return;
        const ctx = displayValue(p.fields.location) || trip?.title || "";
        const cacheKey = `${title.trim().toLowerCase()}|${ctx.trim().toLowerCase()}`;
        if (suggestionCache.has(cacheKey)) {
          const cached = suggestionCache.get(cacheKey) ?? null;
          setSuggestions((prev) => ({ ...prev, [key]: cached }));
          return;
        }
        void fetchPhotoSuggestion(title, ctx).then((s) =>
          setSuggestions((prev) => ({ ...prev, [key]: s }))
        );
      });
    }
  }, [messages, suggestions, trip?.title]);

  /** Upload a photo picked/dropped for one proposal card. */
  const addProposalPhoto = useCallback(async (key: string, file: File) => {
    try {
      const { uploadPhotoFile } = await import("@/components/PhotoSlot");
      const url = await uploadPhotoFile(file);
      setPhotoOverrides((prev) => ({ ...prev, [key]: url }));
    } catch {
      /* the card keeps its previous tile */
    }
  }, []);

  // Grow the textarea with its content (1 → ~7 lines) so the whole message
  // stays visible; beyond that it scrolls inside the box.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 168)}px`;
  }, [input, open]);

  const editable = canEdit(slug);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, open]);

  // Mobile: the panel is full-screen, so freeze the page behind it while it
  // is open (same body-overflow approach as the shell drawer). Desktop keeps
  // the floating card, which doesn't need the lock.
  useEffect(() => {
    if (!open) return;
    if (!window.matchMedia("(max-width: 639px)").matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // The trip map / shared-photo flow can seed this assistant (e.g. "Add
  // activity here" or "create an item from this photo"): open the panel with
  // the message (and any attached photo) ready in the input so the user only
  // has to refine and hit send.
  useEffect(() => {
    return onAssistantSeed((seed) => {
      if (seed.toggle && !seed.text && !seed.images?.length && !seed.pdfs?.length) {
        setOpen((prev) => !prev);
        return;
      }
      setOpen(true);
      if (seed.text !== undefined) setInput(seed.text);
      if (seed.images?.length)
        setImages((prev) => [...prev, ...seed.images!].slice(0, 4));
      if (seed.pdfs?.length)
        setPdfs((prev) =>
          [
            ...prev,
            ...seed.pdfs!.map((p) => ({ ...p, extractedImages: [] as string[] })),
          ].slice(0, 4)
        );
      // Focus once the panel has rendered.
      window.setTimeout(() => taRef.current?.focus(), 80);
    });
  }, []);

  // Pending seed from the shared-photo flow: that flow may navigate here
  // (full page load) when the photo was shared on a page without an
  // assistant, so it parks the seed in sessionStorage and this picks it up
  // once the trip page — and with it the assistant — has mounted.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("assistant-seed");
      if (!raw) return;
      sessionStorage.removeItem("assistant-seed");
      const seed = JSON.parse(raw) as {
        slug?: string;
        text?: string;
        images?: string[];
        pdfs?: { name: string; dataUrl: string }[];
      };
      if (!seed.text || (seed.slug && seed.slug !== slug)) return;
      setOpen(true);
      setInput(seed.text);
      if (seed.images?.length) setImages(seed.images);
      if (seed.pdfs?.length)
        setPdfs(
          seed.pdfs
            .slice(0, 4)
            .map((p) => ({ ...p, extractedImages: [] as string[] }))
        );
    } catch {
      /* corrupt seed — ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Search Wikimedia / Wikipedia for real photos in the inline picker. */
  const runPhotoSearch = useCallback(
    async (q: string, ctx?: string) => {
      const clean = q.trim();
      if (!clean) return;
      setPhotoSearching(true);
      try {
        const qs = new URLSearchParams({ q: clean });
        if (ctx?.trim()) qs.set("context", ctx.trim());
        const res = await api.get<{ url: string; thumb: string; title: string; source: string }[]>(
          `/assistant/search-images?${qs.toString()}`
        );
        setPhotoResults(Array.isArray(res) ? res : []);
      } catch {
        setPhotoResults([]);
      } finally {
        setPhotoSearching(false);
      }
    },
    []
  );

  const openPhotoPicker = useCallback(
    (key: string, defaultQuery: string, ctx?: string) => {
      if (photoPickerKey === key) {
        setPhotoPickerKey(null);
        return;
      }
      setEditingKey(null);
      setPhotoPickerKey(key);
      setPhotoQuery(defaultQuery);
      setPhotoResults([]);
      if (defaultQuery.trim()) void runPhotoSearch(defaultQuery, ctx);
    },
    [photoPickerKey, runPhotoSearch]
  );

  const pickPdfPhoto = useCallback(async (key: string, dataUrl: string) => {
    setUploadingPdfPhoto(dataUrl);
    try {
      const url = await uploadImage(dataUrl);
      if (url) {
        setPhotoOverrides((prev) => ({ ...prev, [key]: url }));
        setPhotoPickerKey(null);
      }
    } finally {
      setUploadingPdfPhoto(null);
    }
  }, []);

  /** Mutate a single field on a proposal card during inline quick-edit. */
  const updateProposalField = useCallback(
    (msgIdx: number, propIdx: number, fieldKey: string, val: string) => {
      setMessages((prev) =>
        prev.map((m, mi) => {
          if (mi !== msgIdx || !m.proposals) return m;
          return {
            ...m,
            proposals: m.proposals.map((p, pi) => {
              if (pi !== propIdx) return p;
              const nextFields = { ...p.fields };
              if (val === "") {
                delete nextFields[fieldKey];
              } else if (["cost_original", "cost_ron", "nights"].includes(fieldKey)) {
                const n = Number(val);
                nextFields[fieldKey] = Number.isFinite(n) ? n : val;
              } else {
                nextFields[fieldKey] = val;
              }
              return {
                ...p,
                ...(fieldKey === "name" || fieldKey === "title" ? { label: val || p.label } : {}),
                fields: nextFields,
              };
            }),
          };
        })
      );
    },
    []
  );

  /** Reset the current assistant chat cleanly. */
  const resetChat = useCallback(() => {
    setMessages([]);
    setHistoryStart(0);
    setPending(null);
    setPhotoOverrides({});
    setSuggestions({});
    setEditingKey(null);
    setPhotoPickerKey(null);
    setError(null);
  }, []);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const nextImages: string[] = [];
    const nextPdfs: { name: string; dataUrl: string; extractedImages: string[] }[] = [];
    for (const f of Array.from(files).slice(0, 6)) {
      try {
        if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
          if (f.size > 8 * 1024 * 1024) {
            setError(`"${f.name}" is larger than 8 MB`);
            continue;
          }
          const [dataUrl, extractedImages] = await Promise.all([
            fileToPdfDataUrl(f),
            extractPdfImages(f, 12),
          ]);
          nextPdfs.push({ name: f.name, dataUrl, extractedImages });
        } else if (f.type.startsWith("image/")) {
          nextImages.push(await fileToDataUrl(f));
        }
      } catch {
        /* skip unreadable files */
      }
    }
    if (nextImages.length) setImages((prev) => [...prev, ...nextImages].slice(0, 6));
    if (nextPdfs.length) setPdfs((prev) => [...prev, ...nextPdfs].slice(0, 4));
  }, []);

  const sendMessage = useCallback(
    async (overrideText?: string) => {
      const isOverride = typeof overrideText === "string";
      const message = (isOverride ? overrideText : input).trim();
      const attached = isOverride ? [] : images;
      const attachedPdfs = isOverride ? [] : pdfs.map((p) => p.dataUrl);
      const pdfNames = isOverride ? [] : pdfs.map((p) => p.name);
      const pdfImages = isOverride
        ? []
        : pdfs.flatMap((p) => p.extractedImages).slice(0, 16);
      if ((!message && !attached.length && !attachedPdfs.length) || busy || !slug) return;
      if (!isOverride) {
        setInput("");
        setImages([]);
        setPdfs([]);
      }
      setError(null);
      setMessages((m) => [
        ...m,
        {
          role: "user",
          text: message,
          images: attached.length ? attached : undefined,
          pdfNames: pdfNames.length ? pdfNames : undefined,
          pdfImages: pdfImages.length ? pdfImages : undefined,
        },
      ]);
      setBusy(true);
      try {
        const history = messages
          .slice(historyStart)
          .filter((m) => m.text.trim() && !m.note)
          .slice(-16)
          .map((m) => ({ role: m.role, text: m.text }));
        const res = await api.create<{ reply: string; items: Proposal[]; hasMore?: boolean }>(
          "/assistant/chat",
          { tripSlug: slug, message, images: attached, pdfs: attachedPdfs, history }
        );
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            text: res.reply,
            images: attached.length ? attached : undefined,
            pdfImages: pdfImages.length ? pdfImages : undefined,
            proposals: res.items?.length ? res.items : undefined,
            hasMore: Boolean(res.hasMore),
            tripSlug: slug,
            applied: res.items?.length ? res.items.map(() => "idle") : undefined,
          },
        ]);
      } catch (e) {
        setError(e instanceof ApiError ? e.message.replace(/^API .*?: /, "") : "Assistant failed");
      } finally {
        setBusy(false);
      }
    },
    [input, images, pdfs, busy, slug, messages, historyStart]
  );

  const send = useCallback(() => sendMessage(), [sendMessage]);

  const applyProposal = useCallback(
    async (msgIdx: number, pIdx: number) => {
      const msg = messages[msgIdx];
      const p = msg?.proposals?.[pIdx];
      if (!p || !slug) return;
      // Strict trip guard: never apply/delete a proposal generated for a different trip.
      if (msg.tripSlug && msg.tripSlug !== slug) {
        setError("This suggestion belongs to a different trip — ask again on the current trip.");
        return;
      }
      setMessages((m) =>
        m.map((mm, i) =>
          i === msgIdx && mm.applied
            ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "busy" : s)) }
            : mm
        )
      );
      try {
        // A flight without BOTH endpoints is useless to the map (no arc can
        // be drawn) and to the itinerary — prompt for the missing airport
        // instead of saving an incomplete booking.
        if (p.entity === "flights" && p.action !== "delete") {
          const route = String((p.fields as Record<string, unknown>)?.route ?? "").trim();
          const refs = parseFlightRefs(route).filter((r) => r.code || r.name);
          if (refs.length < 2) {
            setMessages((m) =>
              m.map((mm, i) =>
                i === msgIdx && mm.applied
                  ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "idle" : s)) }
                  : mm
              )
            );
            setError(
              `"${p.label || "This flight"}" is missing its departure or destination. ` +
                `Tell me which airport (name or code) and I'll add it.`
            );
            return;
          }
        }
        const path = `/trips/${slug}/${p.entity}`;
        const payload = toApiPayload(p, trip?.currency || "RON", rates?.rates);
        // Photo priority: explicit user override (picker / PDF / upload) ALWAYS
        // wins, otherwise keep the enriched image_url, else fallback suggestion
        // or screenshot attached to the message.
        if (p.action !== "delete" && IMAGE_ENTITIES.has(p.entity)) {
          const oKey = `${msgIdx}:${pIdx}`;
          const override = photoOverrides[oKey];
          const sug = suggestions[oKey];
          if (override) {
            payload.image_url = override;
          } else if (!payload.image_url) {
            if (sug) {
              payload.image_url = sug.url;
            } else if (msg?.images?.length) {
              const url = await uploadImage(msg.images[0]);
              if (url) payload.image_url = url;
            }
          }
        }
        // Remember the item so closing the assistant can navigate to the
        // itinerary and highlight it (creates return the full inserted row).
        let focusId: number | undefined;
        if (p.action === "delete" && p.id) {
          if (!window.confirm(`Delete ${p.label || `#${p.id}`} from ${trip?.title || "this trip"}?`)) {
            setMessages((m) =>
              m.map((mm, i) =>
                i === msgIdx && mm.applied
                  ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "idle" : s)) }
                  : mm
              )
            );
            return;
          }
          await api.remove(path, p.id);
        } else if (p.action === "update" && p.id) {
          await api.update(path, p.id, payload);
          focusId = p.id;
        } else {
          const created = await api.create<{ id?: number }>(path, payload);
          focusId = created?.id;
        }
        if (focusId != null) setPending({ entity: p.entity, id: focusId });
        // Keep history intact while a multi-batch sequence has more items
        // pending, so "Continue next batch" remembers the original request.
        if (!msg.hasMore) {
          setHistoryStart((s) => Math.max(s, messages.length));
        }
        setMessages((m) => {
          const marked = m.map((mm, i) =>
            i === msgIdx && mm.applied
              ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "done" : s)) }
              : mm
          );
          if (msg.hasMore) return marked;
          const last = marked[marked.length - 1];
          return last?.note
            ? marked
            : [
                ...marked,
                {
                  role: "assistant" as const,
                  text: "Trip updated — conversation context cleared.",
                  note: true,
                },
              ];
        });
        onChanged?.();
        notifyTripDataChanged(slug);
      } catch {
        setMessages((m) =>
          m.map((mm, i) =>
            i === msgIdx && mm.applied
              ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "error" : s)) }
              : mm
          )
        );
      }
    },
    [messages, slug, trip, rates, onChanged, photoOverrides, suggestions]
  );

  /** Apply every not-yet-added non-delete proposal of one message in order.
   *  Deletes are intentionally excluded from batch apply for safety. */
  const addAll = useCallback(
    async (msgIdx: number) => {
      const m = messages[msgIdx];
      if (!m?.proposals?.length) return;
      for (let i = 0; i < m.proposals.length; i++) {
        if (m.proposals[i].action === "delete") continue;
        if (m.applied?.[i] === "done") continue;
        await applyProposal(msgIdx, i);
      }
    },
    [messages, applyProposal]
  );

  /**
   * Close the panel. If suggestions were applied before closing: refresh the
   * trip data mounted on the current pages (invalidate), hand the last
   * applied item to the itinerary via the focus bus and navigate there — the
   * itinerary then scrolls to and highlights it (and widens the global
   * status filter to "all" if the item is a draft that would stay hidden).
   */
  const closeAssistant = useCallback(() => {
    setOpen(false);
    if (!pendingFocus) return;
    onChanged?.();
    notifyTripDataChanged(slug);
    setPendingFocus(pendingFocus);
    setPending(null);
    if (slug) router.push(`/${slug}`);
  }, [pendingFocus, onChanged, slug, router]);

  if (!editable) return null;

  const currency = trip?.currency || "RON";

  return (
    <>
      {/* Desktop pill trigger — hidden on mobile (<sm) because the mobile
          bottom dock now hosts a dedicated Co-Pilot button with zero card/map
          occlusion. */}
      <button
        type="button"
        onClick={() => (open ? closeAssistant() : setOpen(true))}
        aria-label={open ? "Close Co-Pilot" : "Open Co-Pilot booking assistant"}
        className="fixed bottom-5 right-5 z-[1150] hidden cursor-pointer items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-xl shadow-foreground/20 ring-1 ring-white/15 transition hover:scale-[1.03] active:scale-95 sm:inline-flex"
        style={{
          background: open
            ? "color-mix(in srgb, var(--color-foreground) 90%, transparent)"
            : "linear-gradient(135deg, #0B5D51, #0F766E)",
          color: open ? "var(--color-background)" : "#FAF8F5",
        }}
      >
        {open ? (
          <>
            <Icon name="xmark" className="text-sm" />
            <span>Close</span>
          </>
        ) : (
          <>
            <SparkleIcon className="h-4 w-4" />
            <span>Co-Pilot</span>
          </>
        )}
      </button>

      {/* Panel — on mobile a full-screen sheet; from sm: up a high-elevation
          floating studio card above all Leaflet map controls (z-[1200]). */}
      {open && (
        <div
          className="fixed inset-0 z-[1200] flex flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] sm:inset-x-auto sm:bottom-20 sm:right-5 sm:top-auto sm:max-h-[80vh] sm:w-[min(29rem,calc(100vw-2.5rem))] sm:rounded-2xl sm:border sm:border-border sm:bg-surface sm:shadow-2xl"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          role="dialog"
          aria-label="Booking assistant"
        >
          {/* Header */}
          <div
            className="flex items-center gap-3 px-5 py-4"
            style={{ background: "linear-gradient(135deg, rgba(103,80,164,0.12), rgba(11,87,208,0.12))" }}
          >
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white"
              style={{ background: "linear-gradient(135deg, #134E4A, #0F766E)" }}
            >
              <SparkleIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-base font-semibold leading-tight">Booking assistant</div>
              <div className="truncate text-xs text-muted">
                {trip ? `${trip.title} · costs in ${currency}` : "Paste a link or a screenshot — I'll fill the forms"}
              </div>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={resetChat}
                title="Start a new chat"
                aria-label="Start a new chat"
                className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted transition hover:bg-foreground/8 hover:text-foreground"
              >
                <Icon name="plus" className="text-[11px]" />
                <span>New</span>
              </button>
            )}
            <button
              type="button"
              onClick={closeAssistant}
              aria-label="Close assistant"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-foreground/8 hover:text-foreground"
            >
              <Icon name="xmark" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {messages.length === 0 && (
              <div className="space-y-3 text-sm">
                <p className="text-muted">I can add bookings from anything you share:</p>
                {[
                  { icon: "compass" as IconName, text: "A Booking.com / airline / event link" },
                  { icon: "star" as IconName, text: "A screenshot of a confirmation or receipt" },
                  { icon: "suitcase" as IconName, text: "A PDF booking confirmation (flights, hotels, rentals)" },
                  { icon: "pencil" as IconName, text: "Plain text — “wine tasting in Barolo, May 3, ~€40 pp”" },
                  { icon: "mountain" as IconName, text: "A whole list — paste an itinerary from another AI and I'll add it item by item" },
                  { icon: "pin" as IconName, text: "A pasted photo — to put a picture on a stay or activity" },
                ].map((s) => (
                  <div key={s.text} className="flex items-center gap-2.5 rounded-xl border border-foreground/10 bg-foreground/4 px-3 py-2">
                    <Icon name={s.icon} className="shrink-0 text-accent" />
                    <span className="text-[13px]">{s.text}</span>
                  </div>
                ))}
                {/* Quick actions: one-tap imports & AI trip helpers */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-accent/30 bg-accent/8 px-3 py-2 text-left text-xs font-semibold text-accent transition hover:bg-accent/15"
                  >
                    <Icon name="suitcase" className="shrink-0" />
                    <span>Import PDF / tickets</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => camRef.current?.click()}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-foreground/15 bg-foreground/4 px-3 py-2 text-left text-xs font-medium transition hover:bg-foreground/8"
                  >
                    <Icon name="camera" className="shrink-0 text-accent" />
                    <span>Snap / attach photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage(
                        "Suggest 5 memorable activities with short descriptions and locations for our free time on this trip."
                      )
                    }
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-foreground/15 bg-foreground/4 px-3 py-2 text-left text-xs font-medium transition hover:bg-foreground/8"
                  >
                    <Icon name="mountain" className="shrink-0 text-accent" />
                    <span>Suggest activities</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage(
                        "Review our current trip itinerary for any scheduling conflicts, unbooked nights, or missing airport/city transfers."
                      )
                    }
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-foreground/15 bg-foreground/4 px-3 py-2 text-left text-xs font-medium transition hover:bg-foreground/8"
                  >
                    <Icon name="calendar" className="shrink-0 text-accent" />
                    <span>Check schedule</span>
                  </button>
                </div>
                <p className="text-xs text-muted">
                  <strong>PDFs &amp; Photos:</strong> Upload a PDF itinerary or brochure — I&apos;ll extract
                  activities AND pull embedded photos so you can attach them in one tap, or browse
                  Wikimedia photos right on each card.
                </p>
                <p className="text-xs text-muted">
                  Nothing is saved until you press <strong>Add</strong> on a suggestion.
                </p>
              </div>
            )}
            {messages.map((m, mi) => (
              <div key={mi} className={m.role === "user" ? "text-right" : ""}>
                {m.note ? (
                  <div className="flex items-center gap-3 py-1 text-[11px] text-muted">
                    <span className="h-px flex-1 bg-foreground/10" />
                    <span className="shrink-0">{m.text}</span>
                    <span className="h-px flex-1 bg-foreground/10" />
                  </div>
                ) : m.role === "user" ? (
                  <div className="inline-block max-w-[88%] rounded-2xl rounded-br-sm bg-foreground/8 px-4 py-2.5 text-left text-sm">
                    {m.images?.map((src, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i} src={src} alt="" className="mb-2 max-h-44 rounded-xl" />
                    ))}
                    {m.pdfNames?.map((name, i) => (
                      <div key={i} className="mb-1.5 flex items-center gap-2 rounded-xl border border-foreground/12 bg-background/60 px-2.5 py-1.5 text-xs">
                        <span aria-hidden>📄</span>
                        <span className="truncate">{name}</span>
                      </div>
                    ))}
                    {m.text}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
                        style={{ background: "linear-gradient(135deg, #134E4A, #0F766E)" }}
                      >
                        <SparkleIcon className="h-3.5 w-3.5" />
                      </span>
                      <div className="flex-1 rounded-2xl rounded-tl-sm border border-foreground/10 px-4 py-2.5 text-sm leading-relaxed">
                        {m.text}
                      </div>
                    </div>
                    {/* Batch replies (pasted itineraries/lists): one tap adds
                        every non-delete suggestion; hidden once all are applied. */}
                    {(() => {
                      const batchable = (m.proposals ?? []).filter((p) => p.action !== "delete");
                      const remaining = (m.proposals ?? []).some(
                        (p, idx) => p.action !== "delete" && m.applied?.[idx] !== "done"
                      );
                      return batchable.length > 1 && remaining ? (
                        <div className="ml-9.5 flex justify-end">
                          <button
                            type="button"
                            onClick={() => addAll(mi)}
                            className="cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
                            style={{ background: "linear-gradient(135deg, #134E4A, #0F766E)" }}
                          >
                            Add all {batchable.length}
                          </button>
                        </div>
                      ) : null;
                    })()}
                    {m.proposals?.map((p, pi) => {
                      const state = m.applied?.[pi] ?? "idle";
                      const meta = ENTITY_META[p.entity];
                      const title =
                        p.label ||
                        displayValue(p.fields.name || p.fields.title) ||
                        [displayValue(p.fields.airline), displayValue(p.fields.code)].filter(Boolean).join(" ") ||
                        `#${p.id ?? "new"}`;
                      const price =
                        Number(p.fields.cost_original) > 0 && p.fields.cost_currency
                          ? `${displayValue(p.fields.cost_original)} ${displayValue(p.fields.cost_currency)}`
                          : Number(p.fields.cost_ron) > 0
                            ? displayValue(p.fields.cost_ron)
                            : null;
                      const shown = Object.entries(p.fields)
                        .filter(([k, v]) => !HIDDEN_FIELDS.has(k) && displayValue(v))
                        .slice(0, 8);
                      const imgUrl = displayValue(p.fields.image_url);
                      // Photo shown on the tile, in priority order: model's
                      // own URL → user's after-the-fact upload → screenshot
                      // attached to the message → Wikipedia suggestion.
                      const oKey = `${mi}:${pi}`;
                      const override = photoOverrides[oKey];
                      const sug = suggestions[oKey];
                      const attachedPhoto = m.images?.[0];
                      const photoSrc = override || imgUrl || attachedPhoto || sug?.url || "";
                      const isSuggested = !override && !imgUrl && !attachedPhoto && !!sug;
                      const hasPhoto = !!photoSrc;
                      const sugSettled = oKey in suggestions;
                      const canDropPhoto = p.action !== "delete" && IMAGE_ENTITIES.has(p.entity);
                      // The assistant may write the description/details itself
                      // (from its knowledge or link digests) — show it in full
                      // below the field grid so the user can review it before
                      // adding, instead of hiding it with the other long texts.
                      const descText = displayValue(
                        p.fields.description || p.fields.details
                      );
                      return (
                        <div
                          key={pi}
                          className="ml-9.5 overflow-hidden rounded-2xl border border-foreground/12 bg-foreground/4"
                          // Drag a photo straight onto the card to attach it.
                          onDragOver={canDropPhoto ? (e) => e.preventDefault() : undefined}
                          onDrop={
                            canDropPhoto
                              ? (e) => {
                                  const f = Array.from(e.dataTransfer.files).find((x) =>
                                    x.type.startsWith("image/")
                                  );
                                  if (f) {
                                    e.preventDefault();
                                    void addProposalPhoto(oKey, f);
                                  }
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-center gap-2.5 px-3.5 pt-3">
                            {photoSrc ? (
                              <span className="relative shrink-0">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photoSrc}
                                  alt=""
                                  className="h-11 w-11 rounded-xl object-cover"
                                  title={isSuggested ? "Suggested photo (Wikipedia) — use the camera button to replace" : undefined}
                                />
                                {isSuggested && (
                                  <span className="absolute -right-1 -bottom-1 rounded-full bg-foreground/85 px-1 text-[8px] font-semibold text-background">
                                    sugg.
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                                style={{ background: meta.tint }}
                              >
                                <Icon name={meta.icon} className="text-base" />
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: meta.tint }}>
                                {meta.label}
                                {p.action !== "create" && (
                                  <span className="rounded-full border border-foreground/15 px-1.5 text-[9px] normal-case text-muted">
                                    {p.action} #{p.id}
                                  </span>
                                )}
                                {p.entity !== "flights" &&
                                  p.action !== "delete" &&
                                  typeof p.fields.lat === "number" &&
                                  typeof p.fields.lng === "number" && (
                                    <span
                                      title={`${p.fields.lat}, ${p.fields.lng}`}
                                      className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[9px] font-semibold normal-case text-emerald-700 dark:text-emerald-400"
                                    >
                                      <Icon name="pin" className="text-[8px]" /> GPS
                                    </span>
                                  )}
                              </div>
                              <div className="truncate text-sm font-semibold">{title}</div>
                            </div>
                            {price && (
                              <span className="shrink-0 rounded-full border border-foreground/15 bg-background/60 px-2.5 py-1 text-xs font-semibold">
                                {price}
                              </span>
                            )}
                          </div>
                          {(shown.length > 0 || descText) && (
                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 px-3.5 py-2.5 text-[11px]">
                              {shown.map(([k, v]) => {
                                const val = displayValue(v).slice(0, 60);
                                // Categories are stored lowercase — show a capital.
                                const shownVal =
                                  k === "category" && val ? val.charAt(0).toUpperCase() + val.slice(1) : val;
                                return (
                                  <div key={k} className="min-w-0">
                                    <span className="text-muted">{FIELD_LABELS[k] || k.replaceAll("_", " ")}: </span>
                                    <span className="break-words">{shownVal}</span>
                                  </div>
                                );
                              })}
                              {descText && (
                                <div className="col-span-2 border-t border-foreground/8 pt-1.5">
                                  <span className="text-muted">Description: </span>
                                  <span className="break-words leading-relaxed">{descText}</span>
                                </div>
                              )}
                            </div>
                          )}
                          {canDropPhoto && !hasPhoto && sugSettled && (
                            <p className="px-3.5 pt-2 text-[10px] leading-snug text-muted/80">
                              No photo yet — click <strong>Photos</strong> to search Wikimedia
                              {m.pdfImages?.length ? ", pick from your PDF" : ""} or drop an image onto the card.
                            </p>
                          )}

                          {/* Inline Quick-Edit drawer */}
                          {editingKey === oKey && state !== "done" && p.action !== "delete" && (() => {
                            const titleField = p.entity === "accommodations" ? "name" : "title";
                            const dateField =
                              p.entity === "accommodations"
                                ? "check_in"
                                : p.entity === "flights"
                                  ? "flight_date"
                                  : p.entity === "transports"
                                    ? "transport_date"
                                    : "activity_date";
                            const timeField =
                              p.entity === "accommodations"
                                ? "check_in_time"
                                : p.entity === "flights"
                                  ? "dep_time"
                                  : p.entity === "activities"
                                    ? "activity_time"
                                    : null;
                            return (
                              <div className="space-y-2 border-t border-foreground/10 bg-background/60 px-3.5 py-2.5 text-xs">
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {p.entity !== "flights" && (
                                    <label className="flex flex-col gap-0.5 sm:col-span-2">
                                      <span className="text-[10px] font-semibold text-muted">Title</span>
                                      <input
                                        type="text"
                                        value={displayValue(p.fields[titleField])}
                                        onChange={(e) =>
                                          updateProposalField(mi, pi, titleField, e.target.value)
                                        }
                                        className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                      />
                                    </label>
                                  )}
                                  <label className="flex flex-col gap-0.5">
                                    <span className="text-[10px] font-semibold text-muted">Date</span>
                                    <input
                                      type="date"
                                      value={displayValue(p.fields[dateField]).slice(0, 10)}
                                      onChange={(e) =>
                                        updateProposalField(mi, pi, dateField, e.target.value)
                                      }
                                      className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                    />
                                  </label>
                                  {timeField && (
                                    <label className="flex flex-col gap-0.5">
                                      <span className="text-[10px] font-semibold text-muted">Time</span>
                                      <input
                                        type="time"
                                        value={displayValue(p.fields[timeField]).slice(0, 5)}
                                        onChange={(e) =>
                                          updateProposalField(mi, pi, timeField, e.target.value)
                                        }
                                        className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                      />
                                    </label>
                                  )}
                                  <label className="flex flex-col gap-0.5">
                                    <span className="text-[10px] font-semibold text-muted">Price</span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      placeholder="0"
                                      value={displayValue(p.fields.cost_original)}
                                      onChange={(e) =>
                                        updateProposalField(mi, pi, "cost_original", e.target.value)
                                      }
                                      className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-0.5">
                                    <span className="text-[10px] font-semibold text-muted">Currency</span>
                                    <input
                                      type="text"
                                      placeholder={currency}
                                      value={displayValue(p.fields.cost_currency)}
                                      onChange={(e) =>
                                        updateProposalField(
                                          mi,
                                          pi,
                                          "cost_currency",
                                          e.target.value.toUpperCase().slice(0, 3)
                                        )
                                      }
                                      className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs uppercase focus:border-accent focus:outline-none"
                                    />
                                  </label>
                                  {p.entity !== "flights" && (
                                    <label className="flex flex-col gap-0.5 sm:col-span-2">
                                      <span className="text-[10px] font-semibold text-muted">Description</span>
                                      <textarea
                                        rows={2}
                                        value={displayValue(p.fields.description || p.fields.details)}
                                        onChange={(e) =>
                                          updateProposalField(
                                            mi,
                                            pi,
                                            p.entity === "accommodations" ? "details" : "description",
                                            e.target.value
                                          )
                                        }
                                        className="rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                      />
                                    </label>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Inline Photo Picker drawer (PDF photos + Wikimedia search + Upload) */}
                          {photoPickerKey === oKey && state !== "done" && canDropPhoto && (
                            <div className="space-y-2.5 border-t border-foreground/10 bg-background/60 px-3.5 py-2.5 text-xs">
                              {m.pdfImages && m.pdfImages.length > 0 && (
                                <div className="space-y-1">
                                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                                    Extracted from PDF ({m.pdfImages.length})
                                  </div>
                                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                                    {m.pdfImages.map((src, idx) => (
                                      <button
                                        key={idx}
                                        type="button"
                                        disabled={uploadingPdfPhoto === src}
                                        onClick={() => void pickPdfPhoto(oKey, src)}
                                        className="relative h-14 w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-foreground/15 transition hover:border-accent disabled:opacity-50"
                                        title="Use this PDF photo"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={src} alt="" className="h-full w-full object-cover" />
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={photoQuery}
                                    onChange={(e) => setPhotoQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        void runPhotoSearch(
                                          photoQuery,
                                          displayValue(p.fields.location) || trip?.title
                                        );
                                      }
                                    }}
                                    placeholder="Search Wikimedia photos…"
                                    className="min-w-0 flex-1 rounded-lg border border-foreground/15 bg-surface px-2 py-1 text-xs focus:border-accent focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={photoSearching}
                                    onClick={() =>
                                      void runPhotoSearch(
                                        photoQuery,
                                        displayValue(p.fields.location) || trip?.title
                                      )
                                    }
                                    className="cursor-pointer rounded-lg bg-foreground/8 px-2.5 py-1 text-[11px] font-semibold hover:bg-foreground/15 disabled:opacity-50"
                                  >
                                    {photoSearching ? "…" : "Search"}
                                  </button>
                                </div>
                                {photoResults.length > 0 ? (
                                  <div className="grid grid-cols-3 gap-1.5">
                                    {photoResults.map((img, idx) => (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() => {
                                          setPhotoOverrides((prev) => ({ ...prev, [oKey]: img.url }));
                                          setPhotoPickerKey(null);
                                        }}
                                        title={img.title}
                                        className="h-16 cursor-pointer overflow-hidden rounded-lg border border-foreground/15 transition hover:border-accent"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={img.thumb}
                                          alt={img.title}
                                          className="h-full w-full object-cover"
                                        />
                                      </button>
                                    ))}
                                  </div>
                                ) : !photoSearching ? (
                                  <p className="text-[11px] text-muted">
                                    No matches — try a broader place name or upload your own.
                                  </p>
                                ) : null}
                              </div>

                              <div className="flex items-center justify-between border-t border-foreground/8 pt-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    overrideKeyRef.current = oKey;
                                    overrideInputRef.current?.click();
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-accent hover:underline"
                                >
                                  <Icon name="image" /> Upload from device
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPhotoPickerKey(null)}
                                  className="cursor-pointer text-[11px] text-muted hover:text-foreground"
                                >
                                  Close
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-foreground/8 px-3.5 py-2">
                            {p.action !== "delete" && state !== "done" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPhotoPickerKey(null);
                                  setEditingKey(editingKey === oKey ? null : oKey);
                                }}
                                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition ${
                                  editingKey === oKey
                                    ? "border-accent bg-accent/10 text-accent"
                                    : "border-foreground/15 text-muted hover:bg-foreground/8"
                                }`}
                                title="Edit fields before adding"
                              >
                                <Icon name="pencil" className="text-[10px]" /> Edit
                              </button>
                            )}
                            {canDropPhoto && state !== "done" && (
                              <button
                                type="button"
                                onClick={() =>
                                  openPhotoPicker(
                                    oKey,
                                    displayValue(p.fields.name || p.fields.title) || title,
                                    displayValue(p.fields.location) || trip?.title
                                  )
                                }
                                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition ${
                                  photoPickerKey === oKey
                                    ? "border-accent bg-accent/10 text-accent"
                                    : "border-foreground/15 text-muted hover:bg-foreground/8"
                                }`}
                                title={hasPhoto ? "Browse or replace photo" : "Find or upload a photo"}
                              >
                                <Icon name="camera" className="text-[10px]" />{" "}
                                {hasPhoto ? "Photos" : "Find photo"}
                              </button>
                            )}
                            {state === "done" ? (
                              <span className="flex items-center gap-1 text-xs font-medium text-emerald-600">
                                <Icon name="check" />{" "}
                                {p.action === "delete"
                                  ? "Deleted"
                                  : p.action === "update"
                                    ? "Updated"
                                    : "Added to trip"}
                              </span>
                            ) : state === "error" ? (
                              <span className="text-xs font-medium text-red-500">Couldn&apos;t save — try again</span>
                            ) : (
                              <button
                                type="button"
                                disabled={state === "busy"}
                                onClick={() => applyProposal(mi, pi)}
                                className="rounded-full px-4 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                                style={{
                                  background:
                                    p.action === "delete" ? "#B3261E" : "linear-gradient(135deg, #134E4A, #0F766E)",
                                }}
                              >
                                {state === "busy"
                                  ? "Saving…"
                                  : p.action === "delete"
                                    ? "Delete"
                                    : p.action === "update"
                                      ? "Update"
                                      : "Add to trip"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {m.hasMore && mi === messages.length - 1 && !busy && (
                      <div className="ml-9.5 flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            void sendMessage(
                              "Continue with the next batch of items from my previous request (skip anything already proposed)."
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-4 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent/15"
                        >
                          <span>Continue next batch</span>
                          <Icon name="arrowRight" className="text-[10px]" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                Reading your link / image / PDF…
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs text-red-500">
                {error}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Attachments + input */}
          {images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto border-t border-foreground/10 px-5 py-2.5">
              {images.map((src, i) => (
                <div key={i} className="relative shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-14 w-14 rounded-xl object-cover" />
                  <button
                    type="button"
                    aria-label="Remove image"
                    onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[10px] text-background"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="self-center text-[10px] leading-tight text-muted">
                Photos are attached to the booking when you add it.
              </div>
            </div>
          )}
          {pdfs.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-foreground/10 px-5 py-2.5">
              {pdfs.map((p, i) => (
                <span
                  key={i}
                  className="flex max-w-full items-center gap-1.5 rounded-xl border border-foreground/12 bg-foreground/4 px-2.5 py-1.5 text-xs"
                >
                  <span aria-hidden>📄</span>
                  <span className="truncate">{p.name}</span>
                  {p.extractedImages.length > 0 && (
                    <span className="shrink-0 rounded-full bg-accent/12 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                      {p.extractedImages.length} {p.extractedImages.length === 1 ? "photo" : "photos"}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setPdfs((prev) => prev.filter((_, j) => j !== i))}
                    className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-foreground/15 text-[10px] hover:bg-foreground/30"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2 border-t border-foreground/10 px-4 py-3">
            {/* Attach: images + PDFs (gallery/file picker). */}
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {/* Direct camera capture (mobile): opens the camera app instead
                of the file picker — one tap from photo to chat. */}
            <input
              ref={camRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {/* Shared by every proposal card's "Photo" button. */}
            <input
              ref={overrideInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const f = e.target.files?.[0];
                const key = overrideKeyRef.current;
                if (f && key) void addProposalPhoto(key, f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Take a photo"
              title="Take a photo"
              onClick={() => camRef.current?.click()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-foreground/15 text-muted transition hover:bg-foreground/8"
            >
              <Icon name="camera" />
            </button>
            <button
              type="button"
              aria-label="Attach image or PDF"
              title="Attach screenshot or PDF"
              onClick={() => fileRef.current?.click()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-foreground/15 text-muted transition hover:bg-foreground/8"
            >
              <Icon name="image" />
            </button>
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              onPaste={(e) => {
                const imgs = Array.from(e.clipboardData.items)
                  .filter((it) => it.type.startsWith("image/"))
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => !!f);
                if (imgs.length) {
                  e.preventDefault();
                  addFiles(imgs);
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
              }}
              rows={1}
              placeholder="Paste a link, drop a photo/PDF, or type… (Shift+Enter = new line)"
              aria-label="Message the assistant"
              // py-2 + leading-5 makes one line of text exactly as tall as
              // the 36px send/attach buttons, so the placeholder sits centered
              // in the row; the box grows upward for multiline input.
              className="max-h-[168px] flex-1 resize-none overflow-y-auto bg-transparent py-2 text-sm leading-5 outline-none placeholder:text-muted"
            />
            <button
              type="button"
              onClick={send}
              disabled={busy || (!input.trim() && !images.length && !pdfs.length)}
              aria-label="Send"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, #134E4A, #0F766E)" }}
            >
              ↑
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default ChatAssistant;