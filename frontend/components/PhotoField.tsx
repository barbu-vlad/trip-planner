"use client";

import { useRef, useState, type DragEvent } from "react";
import AssetImage from "@/components/AssetImage";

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

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    pick(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className="text-sm font-medium text-foreground">{label}</span>}
      <div className="flex items-start gap-3">
        {/* Preview — doubles as the drag & drop zone and a file picker */}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          aria-label="Upload a photo from disk"
          title="Click or drop an image here"
          style={{ width: previewSize, height: previewSize }}
          className={`relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden border bg-foreground/[0.04] transition-all ${radius} ${
            dragOver
              ? "border-accent ring-2 ring-accent/40"
              : "border-foreground/10 hover:border-accent/50"
          }`}
        >
          {value ? (
            <AssetImage
              src={value}
              alt=""
              width={previewSize}
              height={previewSize}
              className="size-full object-cover"
            />
          ) : (
            <span className="text-xl text-muted" aria-hidden>
              🖼️
            </span>
          )}
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <input
            type="text"
            inputMode="url"
            value={isUploaded ? "" : (value ?? "")}
            onChange={(e) => {
              const v = e.target.value.trim();
              onChange(v || null);
            }}
            placeholder={isUploaded ? "Uploaded image — paste a link to replace it" : placeholder}
            className="w-full rounded-lg border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-sm text-foreground placeholder:text-muted/70 focus:border-accent/50 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="cursor-pointer rounded-lg bg-foreground/[0.06] px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-foreground/[0.12] disabled:opacity-50"
            >
              {busy ? "Uploading…" : "⬆ Upload from disk"}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setError(null);
                }}
                className="cursor-pointer text-xs text-danger underline-offset-2 hover:underline"
              >
                Remove
              </button>
            )}
          </div>
          {error ? (
            <span className="text-xs text-danger">{error}</span>
          ) : (
            hint && <span className="text-xs text-muted">{hint}</span>
          )}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          // Reset so picking the same file again still fires onChange.
          e.target.value = "";
        }}
      />
    </div>
  );
}