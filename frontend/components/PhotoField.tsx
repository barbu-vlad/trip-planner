"use client";

import { useRef, useState, type DragEvent } from "react";
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";

interface PhotoFieldProps {
  /** Current value: a `/uploads/...` path, a remote URL, or a legacy data URL. */
  value?: string | null;
  onChange: (value: string | null) => void;
  label?: string;
  /** Small helper text under the control. */
  hint?: string;
  /** Preview shape — use "circle" for avatars. */
  shape?: "rounded" | "circle";
  /** Preview edge length in px (default 84). */
  previewSize?: number;
  placeholder?: string;
}

/**
 * The one photo control used everywhere a picture is attached: paste a link,
 * pick a file from disk, or drag & drop onto the preview. Disk uploads are
 * POSTed to /api/uploads, stored on the server and served back as a same-origin
 * `/uploads/...` URL — which next/image then optimizes on the fly.
 *
 * Two states, both modern card layouts: an empty drop zone with a gradient
 * halo and a live drag state, and a filled preview with hover-to-change,
 * a floating remove badge and the link field tucked underneath.
 */
export default function PhotoField({
  value,
  onChange,
  label,
  hint,
  shape = "rounded",
  previewSize = 84,
  placeholder = "https://… — paste an image link",
}: PhotoFieldProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Uploaded (or legacy data) images aren't meaningful in the "paste a link"
  // box — show a friendly placeholder there instead of the raw value.
  const isUploaded = Boolean(
    value && (value.startsWith("/uploads/") || value.startsWith("data:"))
  );
  const radius = shape === "circle" ? "rounded-full" : "rounded-2xl";

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("That file is not an image");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/uploads", { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || `Upload failed (${res.status})`);
      }
      onChange(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const dragProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      void pick(e.dataTransfer.files?.[0]);
    },
  };

  return (
    <div className="flex flex-col gap-2">
      {label && <span className="text-sm font-medium text-foreground">{label}</span>}

      {value ? (
        /* ---------- Filled: preview card ---------- */
        <div
          {...dragProps}
          className={`flex items-center gap-3.5 rounded-2xl border p-3 transition-all ${
            dragOver
              ? "border-accent bg-accent/8 ring-2 ring-accent/30"
              : "border-foreground/10 bg-gradient-to-br from-accent/6 via-transparent to-transparent"
          }`}
        >
          <div className="relative shrink-0" style={{ width: previewSize, height: previewSize }}>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Replace the photo"
              title="Click to replace"
              className={`group relative flex size-full cursor-pointer items-center justify-center overflow-hidden ${radius} ring-1 ring-foreground/10 transition-all hover:ring-2 hover:ring-accent/60`}
            >
              <AssetImage
                src={value}
                alt=""
                width={previewSize}
                height={previewSize}
                className="size-full object-cover transition duration-300 group-hover:scale-[1.06] group-hover:brightness-70"
              />
              {/* Hover veil with the camera glyph. */}
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-foreground/45 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100">
                <Icon name="camera" className="text-lg text-white" />
              </span>
            </button>
            <button
              type="button"
              aria-label="Remove photo"
              title="Remove"
              onClick={() => {
                onChange(null);
                setError(null);
              }}
              className="absolute -right-1.5 -top-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-foreground text-background shadow-md transition hover:scale-110 hover:bg-danger"
            >
              <Icon name="xmark" className="text-[10px]" />
            </button>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="truncate text-xs text-muted">
              {isUploaded
                ? "Uploaded image — paste a link to replace it"
                : value}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent/12 px-3 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent/20 disabled:opacity-50"
              >
                <Icon name="camera" className="text-[10px]" />
                {busy ? "Uploading…" : "Replace"}
              </button>
              {!isUploaded && (
                <input
                  type="text"
                  inputMode="url"
                  value={value ?? ""}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    onChange(v || null);
                  }}
                  placeholder={placeholder}
                  className="min-w-0 flex-1 rounded-full border border-foreground/10 bg-foreground/5 px-3 py-1.5 text-xs text-foreground placeholder:text-muted/70 focus:border-accent/50 focus:outline-none"
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ---------- Empty: drop zone ---------- */
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          {...dragProps}
          aria-label="Upload a photo from disk"
          className={`group flex w-full cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-6 text-center transition-all ${
            dragOver
              ? "scale-[1.01] border-accent bg-accent/10 ring-2 ring-accent/30"
              : "border-foreground/15 bg-gradient-to-br from-accent/5 via-transparent to-transparent hover:border-accent/40 hover:from-accent/10"
          }`}
        >
          <span
            className={`flex size-11 items-center justify-center rounded-full text-accent transition-transform duration-200 ${
              dragOver ? "scale-110 bg-accent/20" : "bg-accent/12 group-hover:scale-110"
            }`}
          >
            <Icon name="image" className="text-lg" />
          </span>
          <span className="text-sm font-medium">
            {busy ? "Uploading…" : dragOver ? "Drop it!" : "Drop a photo here"}
          </span>
          <span className="text-xs text-muted">or click to browse your device</span>
        </button>
      )}

      {error ? (
        <span className="text-xs text-danger">{error}</span>
      ) : (
        hint && <span className="text-xs text-muted">{hint}</span>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          // Reset so picking the same file again still fires onChange.
          e.target.value = "";
        }}
      />
    </div>
  );
}