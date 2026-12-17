"use client";

import Image from "next/image";

interface AssetImageProps {
  /** Image source: a same-origin `/uploads/...` path, a remote http(s) URL, or a data URL. */
  src?: string | null;
  alt: string;
  className?: string;
  /** Intrinsic size for next/image optimization + aspect ratio. */
  width?: number;
  height?: number;
  /** Responsive hints for next/image. */
  sizes?: string;
  /** Plain-<img> loading hint (remote/data fallback). */
  loading?: "lazy" | "eager";
  /** Optional hover tooltip. */
  title?: string;
}

/** True for images we store on disk and serve from this origin — those get
 *  next/image's on-the-fly optimization (resize + WebP/AVIF). Remote URLs and
 *  legacy data URLs are rendered as plain <img> (already-optimized CDNs, or
 *  too small to matter) so we don't need remote-pattern config for them. */
function isOptimizable(src: string): boolean {
  return src.startsWith("/uploads/") || (src.startsWith("/covers/") && !src.endsWith(".svg"));
}

/**
 * The one image component used everywhere a trip photo/logo/avatar is shown.
 * Renders our disk-backed uploads through next/image (optimized at serve
 * time); falls back to a plain <img> for remote links and old data URLs.
 */
export default function AssetImage({
  src,
  alt,
  className,
  width,
  height,
  sizes,
  loading = "lazy",
  title,
}: AssetImageProps) {
  if (!src) return null;

  if (isOptimizable(src) && width && height) {
    return (
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        sizes={sizes}
        title={title}
        className={className}
      />
    );
  }

  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src={src}
      alt={alt}
      title={title}
      className={className}
      width={width}
      height={height}
      loading={loading}
    />
  );
}