"use client";

/**
 * Pulsing placeholder block used by the per-page loading skeletons. Mirrors
 * the muted surface tone so it reads in both light and dark themes.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`animate-pulse rounded-lg bg-foreground/10 ${className}`}
    />
  );
}