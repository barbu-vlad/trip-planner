"use client";

import { useRef, useState, type DragEvent } from "react";
import { Icon } from "./Icon";

/**
 * Upload a File to the image endpoint; resolves with the served same-origin
 * URL (`/uploads/<name>`) ready to persist as an entity's image_url.
 */
export async function uploadPhotoFile(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file, file.name || "photo.jpg");
  const res = await fetch("/api/uploads", { method: "POST", body: form });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Upload failed (${res.status})`);
  }
  const data = (await res.json()) as { url?: string };
  if (!data.url) throw new Error("Upload failed");
  return data.url;
}

/**
 * Empty-photo placeholder: a dashed skeleton with an icon that doubles as a
 * quick-upload control — click it (file picker / camera on mobile) or drag a
 * photo straight onto it. Fills its parent's box, so wrap it in whatever
 * frame the surrounding layout uses (thumbnail or full-width figure).
 */
export function PhotoSlot({
  onUploaded,
  label = "Add photo",
  hint,
  className = "",
}: {
  /** Called with the uploaded image's URL once the file is stored. */
  onUploaded: (url: string) => void;
  label?: string;
  /** Small secondary line under the label (e.g. "click or drop a photo"). */
  hint?: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | File[]) => {
    const file = Array.from(files).find((f) => f.type.startsWith("image/"));
    if (!file) {
      setError("Only image files are accepted");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onUploaded(await uploadPhotoFile(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      title={label}
      // Cards with tap-to-edit gestures must not react to the slot's taps.
      onClick={(e) => {
        e.stopPropagation();
        inputRef.current?.click();
      }}
      onTouchEnd={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      className={`flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 border border-dashed text-center transition-colors select-none ${
        dragOver
          ? "border-accent bg-accent/10 text-accent"
          : "border-foreground/20 bg-foreground/[0.04] text-muted hover:border-foreground/35 hover:bg-foreground/[0.07]"
      } ${error ? "border-danger/50" : ""} ${className}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {busy ? (
        <span className="flex items-center gap-1.5 text-xs">
          <span className="inline-block size-1.5 animate-pulse rounded-full bg-accent" />
          Uploading…
        </span>
      ) : (
        <>
          <Icon name="image" className="text-base opacity-70" />
          <span className="px-1 text-[11px] leading-tight font-medium">
            {error || label}
          </span>
          {hint && !error && (
            <span className="px-1 text-[10px] leading-tight opacity-70">{hint}</span>
          )}
        </>
      )}
    </div>
  );
}