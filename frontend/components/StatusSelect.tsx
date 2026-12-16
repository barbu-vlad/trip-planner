"use client";

/**
 * Draft/confirmed status as a chip that opens a select on click — the quick
 * way to change an item's status from the itinerary, the map popups or the
 * costs cards. Without an `onChange` (read-only views, shared links) it
 * renders the same chip as a static badge.
 */

import { ListBox, ListBoxItem, Select } from "@heroui/react";

export type PlanStatus = "draft" | "confirmed";

/**
 * Chip sizing notes: the select variant reserves room for the chevron with
 * pr-5 (the text must never run under it — "CONFIRMED" is the long case),
 * keeps everything on one line (whitespace-nowrap) and never squashes in
 * flex rows (shrink-0). py-1 + min-h-6 gives a 24px touch target on mobile.
 */
const chipBase =
  "inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded-full py-1 pl-2.5 pr-5 text-[10px] font-semibold uppercase leading-none tracking-wide outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

const tone = (v: PlanStatus) =>
  v === "draft" ? "bg-foreground/10 text-muted" : "bg-emerald-500/15 text-emerald-600";

export function StatusSelect({
  status,
  onChange,
  ariaLabel = "Item status",
  className = "",
}: {
  /** Current workflow state; anything other than "draft" reads as confirmed. */
  status?: string | null;
  /** Provide to make the chip an interactive select (editors only). */
  onChange?: (next: PlanStatus) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const value: PlanStatus = status === "draft" ? "draft" : "confirmed";

  if (!onChange) return <span className={`${chipBase} ${tone(value)} ${className}`}>{value}</span>;

  // HeroUI select so the dropdown matches the rest of the UI (the old
  // native <select> opened the OS picker); the chip itself stays the trigger.
  return (
    <Select
      selectedKey={value}
      aria-label={ariaLabel}
      onSelectionChange={(key) => {
        const v = String(key) as PlanStatus;
        if (v !== value) onChange(v);
      }}
    >
      <Select.Trigger
        // Cards may be tap-to-edit — don't let the select open/edit gesture.
        onClick={(e) => e.stopPropagation()}
        className={`relative ${chipBase} ${tone(value)} min-h-6 cursor-pointer ${className}`}
      >
        <span>{value}</span>
        <Select.Indicator className="absolute right-1.5 size-2 opacity-70" />
      </Select.Trigger>
      <Select.Popover>
        <ListBox aria-label={ariaLabel}>
          <ListBoxItem id="draft" textValue="Draft">
            Draft
          </ListBoxItem>
          <ListBoxItem id="confirmed" textValue="Confirmed">
            Confirmed
          </ListBoxItem>
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export default StatusSelect;