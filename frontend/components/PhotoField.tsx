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
  /** Preview edge length in px (default 76). */
  previewSize?: number;
  placeholder?: string;
  /** Show an optional image URL input alongside device upload (default true). */
  allowUrl?: boolean;
}

export default function PhotoField({
  value,
  onChange,
  label,
  hint,
  shape = "rounded",
  previewSize = 76,
  placeholder = "https://… — paste a direct image URL",
  allowUrl = true,
}: PhotoFieldProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isUploaded = Boolean(
    value && (value.startsWith("/uploads/") || value.startsWith("data:"))
  );
  const radius = shape === "circle" ? "rounded-full" : "rounded-xl";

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
      setShowUrlInput(false);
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
        /* ---------- Filled: clean single-action preview card ---------- */
        <div
          {...dragProps}
          className={`flex flex-wrap items-center gap-3.5 rounded-xl border p-3 transition-all ${
            dragOver
              ? "border-accent bg-accent/8 ring-2 ring-accent/30"
              : "border-border bg-surface-secondary/45"
          }`}
        >
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Change photo"
            title="Click to upload a new photo"
            style={{ width: previewSize, height: previewSize }}
            className={`group relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden ${radius} ring-1 ring-foreground/12 transition-all hover:ring-2 hover:ring-accent/60`}
          >
            <AssetImage
              src={value}
              alt=""
              width={previewSize}
              height={previewSize}
              className="size-full object-cover transition duration-300 group-hover:scale-105 group-hover:brightness-75"
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <Icon name="camera" className="text-base text-white" />
            </span>
          </button>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="truncate text-xs text-muted">
              {isUploaded ? "Stored photo attached" : value}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-accent/50 hover:text-accent disabled:opacity-50"
              >
                <Icon name="camera" className="text-[11px]" />
                {busy ? "Uploading…" : "Change photo"}
              </button>
              {allowUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlDraft(isUploaded ? "" : value ?? "");
                    setShowUrlInput((s) => !s);
                  }}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted transition hover:text-foreground"
                >
                  Paste URL
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setError(null);
                  setShowUrlInput(false);
                }}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-danger transition hover:bg-danger/10"
              >
                <Icon name="trash" className="text-[11px]" />
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ---------- Empty: drop zone + optional URL toggle ---------- */
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            {...dragProps}
            aria-label="Upload a photo from disk"
            className={`group flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-5 text-center transition-all ${
              dragOver
                ? "scale-[1.01] border-accent bg-accent/10 ring-2 ring-accent/30"
                : "border-border bg-surface-secondary/35 hover:border-accent/45 hover:bg-accent/5"
            }`}
          >
            <span
              className={`flex size-10 items-center justify-center rounded-full text-accent transition-transform duration-200 ${
                dragOver ? "scale-110 bg-accent/20" : "bg-accent/12 group-hover:scale-105"
              }`}
            >
              <Icon name="image" className="text-base" />
            </span>
            <span className="text-sm font-medium text-foreground">
              {busy ? "Uploading…" : dragOver ? "Drop image here" : "Upload a photo"}
            </span>
            <span className="text-xs text-muted">
              Click to browse your device, or drag and drop
            </span>
          </button>
          {allowUrl && !showUrlInput && (
            <button
              type="button"
              onClick={() => {
                setUrlDraft("");
                setShowUrlInput(true);
              }}
              className="self-start text-xs font-medium text-accent hover:underline"
            >
              Or paste an image link…
            </button>
          )}
        </div>
      )}

      {allowUrl && showUrlInput && (
        <div className="flex items-center gap-2">
          <input
            type="url"
            inputMode="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder={placeholder}
            className="min-h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground placeholder:text-muted/70 focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const clean = urlDraft.trim();
              if (clean) onChange(clean);
              setShowUrlInput(false);
            }}
            className="min-h-9 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground"
          >
            Apply
          </button>
        </div>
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
          e.target.value = "";
        }}
      />
    </div>
  );
}
