"use client";

import type { CSSProperties } from "react";
import { Icon, type IconName } from "@/components/Icon";

/**
 * Round icon node that sits on the itinerary's vertical rail, one per event —
 * the "activity timeline" pattern: the bullet's icon and tint communicate the
 * category of the entry (flight / stay / activity / transport, down to the
 * sub-category — nature sight, ferry, train…) at a glance. Draft items get a
 * hairline ring, matching the map's draft halo (gray).
 *
 * Positioning assumes the parent is `relative` inside a container whose left
 * border is the rail (border-l-2 + a 2px strip at -left-[2px]): the rail's
 * centre is -1px from the padding box, so a 30px bullet sits at -left-4.
 * The bullet background is opaque (tint mixed over --background) so the rail
 * never shows through it.
 */

export type TimelineKind =
  | "flight"
  | "checkout"
  | "checkin"
  | "activity"
  | "transport"
  | "day";

/** Base icon + tint per timeline kind (tints echo the stat cards / markers). */
export const TIMELINE_STYLE: Record<TimelineKind, { icon: IconName; color: string }> = {
  flight: { icon: "plane", color: "#7C3AED" },
  checkout: { icon: "suitcase", color: "#D97706" },
  checkin: { icon: "bed", color: "#2563EB" },
  activity: { icon: "pin", color: "#EA580C" },
  transport: { icon: "car", color: "#0891B2" },
  day: { icon: "calendar", color: "#64748B" },
};

/** Tinted label style for category chips (soft background + coloured text and
 *  hairline border), matching the bullet's icon colour so a label and its
 *  timeline node read as the same category. */
export function chipTint(color: string): CSSProperties {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 55%, transparent)`,
    color,
  };
}

/** Sub-category overrides: the bullet (and card border) follow the exact
 *  category the entry displays — nature sights get the mountain, ferries the
 *  ship, trains the train… each with its own slightly different tint. */
export function bulletMeta(
  kind: TimelineKind,
  category?: string | null
): { icon: IconName; color: string } {
  if (kind === "activity") {
    if (category === "nature") return { icon: "mountain", color: "#16A34A" };
    if (category === "transport") return { icon: "car", color: "#0891B2" };
    // Sights (landmarks, viewpoints…) get their own vivid fuchsia + compass so
    // they read distinctly from generic activities (orange pin).
    if (category === "sight") return { icon: "compass", color: "#C026D3" };
    return { icon: "pin", color: "#EA580C" };
  }
  if (kind === "transport") {
    switch (category) {
      case "taxi":
        return { icon: "taxi", color: "#CA8A04" };
      case "ferry":
        return { icon: "ship", color: "#0284C7" };
      case "train":
        return { icon: "train", color: "#4F46E5" };
      case "bus":
        return { icon: "bus", color: "#DC2626" };
      default:
        return { icon: "car", color: "#0891B2" };
    }
  }
  return TIMELINE_STYLE[kind];
}

export function TimelineBullet({
  kind,
  category,
  draft = false,
  className = "",
  draggable,
  onDragStart,
  onDragEnd,
  title,
}: {
  kind: TimelineKind;
  /** Sub-category of the entry (activity/transport) — picks icon + tint. */
  category?: string | null;
  /** Hairline ring for draft items (same signal as the map halo). */
  draft?: boolean;
  /** Extra positioning classes (top offset etc.). */
  className?: string;
  /** Timeline reordering: the bullet doubles as the drag handle. */
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  title?: string;
}) {
  const s = bulletMeta(kind, category);
  return (
    <span
      aria-hidden={!draggable}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={title}
      className={`absolute -left-4 z-10 flex size-[30px] items-center justify-center rounded-full ring-4 ring-background ${
        draft ? "outline outline-1" : ""
      } ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${className}`}
      style={{
        // Opaque tint over the page background so the rail line never shows
        // through the bullet.
        backgroundColor: `color-mix(in srgb, ${s.color} 16%, var(--background))`,
        color: s.color,
        boxShadow: `0 0 0 1px color-mix(in srgb, ${s.color} 35%, transparent)`,
        // Draft marker: a hairline ring in the category's own colour, floated
        // slightly away from the bullet (small + subtle, no amber block).
        ...(draft
          ? {
              outlineColor: `color-mix(in srgb, ${s.color} 65%, transparent)`,
              outlineOffset: "3px",
            }
          : {}),
      }}
    >
      <Icon name={s.icon} className="text-[12px]" />
    </span>
  );
}