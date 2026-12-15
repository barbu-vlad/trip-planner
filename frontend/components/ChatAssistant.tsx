"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { useRates, convert } from "@/lib/rates";

/**
 * Floating booking assistant for a trip: paste a Booking.com/airline link or
 * drop a screenshot and Claude (Haiku) extracts the booking; the user reviews
 * each proposal card and applies it with one click through the normal CRUD
 * API (so roles, audit log and currency conversion all stay consistent).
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
  proposals?: Proposal[];
  /** Per-proposal apply state, keyed by index. */
  applied?: ("idle" | "busy" | "done" | "error")[];
}

const ENTITY_LABEL: Record<Proposal["entity"], string> = {
  accommodations: "Stay",
  flights: "Flight",
  activities: "Activity",
  transports: "Transport",
};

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

export function ChatAssistant({ onChanged }: { onChanged?: () => void }) {
  const { canEdit } = useAuth();
  const { trip, slug } = useTrip();
  const rates = useRates();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const editable = canEdit(slug);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, open]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const next: string[] = [];
    for (const f of Array.from(files).slice(0, 4)) {
      if (!f.type.startsWith("image/")) continue;
      try {
        next.push(await fileToDataUrl(f));
      } catch {
        /* skip unreadable images */
      }
    }
    if (next.length) setImages((prev) => [...prev, ...next].slice(0, 4));
  }, []);

  const send = useCallback(async () => {
    const message = input.trim();
    if ((!message && !images.length) || busy || !slug) return;
    const attached = images;
    setInput("");
    setImages([]);
    setError(null);
    setMessages((m) => [...m, { role: "user", text: message, images: attached }]);
    setBusy(true);
    try {
      const res = await api.create<{ reply: string; items: Proposal[] }>(
        "/assistant/chat",
        { tripSlug: slug, message, images: attached }
      );
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: res.reply,
          proposals: res.items?.length ? res.items : undefined,
          applied: res.items?.length ? res.items.map(() => "idle") : undefined,
        },
      ]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message.replace(/^API .*?: /, "") : "Assistant failed");
    } finally {
      setBusy(false);
    }
  }, [input, images, busy, slug]);

  const applyProposal = useCallback(
    async (msgIdx: number, pIdx: number) => {
      const msg = messages[msgIdx];
      const p = msg?.proposals?.[pIdx];
      if (!p || !slug) return;
      setMessages((m) =>
        m.map((mm, i) =>
          i === msgIdx && mm.applied
            ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "busy" : s)) }
            : mm
        )
      );
      try {
        const path = `/trips/${slug}/${p.entity}`;
        const payload = toApiPayload(p, trip?.currency || "RON", rates?.rates);
        if (p.action === "delete" && p.id) {
          if (!window.confirm(`Delete ${p.label || `#${p.id}`}?`)) return;
          await api.remove(path, p.id);
        } else if (p.action === "update" && p.id) {
          await api.update(path, p.id, payload);
        } else {
          await api.create(path, payload);
        }
        setMessages((m) =>
          m.map((mm, i) =>
            i === msgIdx && mm.applied
              ? { ...mm, applied: mm.applied.map((s, j) => (j === pIdx ? "done" : s)) }
              : mm
          )
        );
        onChanged?.();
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
    [messages, slug, trip, rates, onChanged]
  );

  if (!editable) return null;

  return (
    <>
      {/* Floating toggle */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close assistant" : "Open booking assistant"}
        className="fixed bottom-5 right-5 z-50 flex h-13 w-13 items-center justify-center rounded-full border border-foreground/15 bg-background/90 text-2xl shadow-lg backdrop-blur-md transition hover:border-foreground/35 hover:bg-foreground/6"
        style={{ width: 52, height: 52 }}
      >
        {open ? "×" : "✨"}
      </button>

      {open && (
        <div className="fixed bottom-22 right-5 z-50 flex max-h-[75vh] w-[min(24rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-foreground/15 bg-background/95 shadow-2xl backdrop-blur-xl">
          <div className="border-b border-foreground/10 px-4 py-3">
            <div className="text-sm font-semibold">Booking assistant</div>
            <div className="text-xs text-muted">
              Paste a link or drop a screenshot — I&apos;ll fill the forms for you.
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messages.length === 0 && (
              <div className="space-y-1.5 text-xs text-muted">
                <p>Try:</p>
                <p>• https://www.booking.com/hotel/…</p>
                <p>• Screenshot of a flight confirmation</p>
                <p>• &ldquo;Add a wine tasting in Barolo on May 3, ~€40 pp&rdquo;</p>
              </div>
            )}
            {messages.map((m, mi) => (
              <div key={mi} className={m.role === "user" ? "text-right" : ""}>
                {m.role === "user" ? (
                  <div className="inline-block max-w-[85%] rounded-2xl rounded-br-sm bg-foreground/8 px-3 py-2 text-left text-sm">
                    {m.images?.map((src, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i} src={src} alt="" className="mb-1.5 max-h-40 rounded-lg" />
                    ))}
                    {m.text}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="rounded-2xl rounded-bl-sm border border-foreground/10 px-3 py-2 text-sm">
                      {m.text}
                    </div>
                    {m.proposals?.map((p, pi) => {
                      const state = m.applied?.[pi] ?? "idle";
                      const title =
                        p.label ||
                        String(p.fields.name || p.fields.title || [p.fields.airline, p.fields.code].filter(Boolean).join(" ")) ||
                        `#${p.id ?? "new"}`;
                      return (
                        <div key={pi} className="rounded-xl border border-foreground/12 bg-foreground/4 px-3 py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">
                              <span className="mr-1 rounded-full border border-foreground/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted">
                                {ENTITY_LABEL[p.entity]}
                              </span>
                              {title}
                            </span>
                            {state === "done" ? (
                              <span className="shrink-0 text-[11px] text-emerald-600">✓ added</span>
                            ) : state === "error" ? (
                              <span className="shrink-0 text-[11px] text-red-500">failed</span>
                            ) : (
                              <button
                                type="button"
                                disabled={state === "busy"}
                                onClick={() => applyProposal(mi, pi)}
                                className="shrink-0 rounded-full border border-foreground/20 px-2.5 py-1 font-medium transition hover:bg-foreground/8 disabled:opacity-50"
                              >
                                {state === "busy" ? "…" : p.action === "delete" ? "Delete" : p.action === "update" ? "Update" : "Add"}
                              </button>
                            )}
                          </div>
                          {Object.keys(p.fields).length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted">
                              {Object.entries(p.fields)
                                .filter(([k]) => !["notes", "details", "description"].includes(k))
                                .slice(0, 6)
                                .map(([k, v]) => (
                                  <span key={k}>
                                    {k.replaceAll("_", " ")}: {String(v)}
                                  </span>
                                ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="text-xs text-muted">Thinking…</div>}
            {error && <div className="text-xs text-red-500">{error}</div>}
            <div ref={endRef} />
          </div>

          {/* Attachments + input */}
          {images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto border-t border-foreground/10 px-4 py-2">
              {images.map((src, i) => (
                <div key={i} className="relative shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-12 w-12 rounded-lg object-cover" />
                  <button
                    type="button"
                    aria-label="Remove image"
                    onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                    className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-[9px] text-background"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2 border-t border-foreground/10 px-3 py-2.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Attach image"
              title="Attach screenshot"
              onClick={() => fileRef.current?.click()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-foreground/15 text-sm transition hover:bg-foreground/8"
            >
              📷
            </button>
            <textarea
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
              rows={1}
              placeholder="Link, screenshot or text…"
              className="max-h-28 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted"
            />
            <button
              type="button"
              onClick={send}
              disabled={busy || (!input.trim() && !images.length)}
              aria-label="Send"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition disabled:opacity-40"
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