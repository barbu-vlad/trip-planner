"use client";

/**
 * Draft/confirmed status as a chip that opens a select on click — the quick
 * way to change an item's status from the itinerary, the map popups or the
 * costs cards. Without an `onChange` (read-only views, shared links) it
 * renders the same chip as a static badge.
 */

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
  v === "draft" ? "bg-amber-500/15 text-amber-600" : "bg-emerald-500/15 text-emerald-600";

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

  return (
    <select
      value={value}
      aria-label={ariaLabel}
      // Cards may be tap-to-edit — don't let the select open/edit gesture.
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const v = e.target.value as PlanStatus;
        if (v !== value) onChange(v);
      }}
      className={`${chipBase} ${tone(value)} min-h-6 cursor-pointer appearance-none ${className}`}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='3'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "right 6px center",
      }}
    >
      <option value="draft">Draft</option>
      <option value="confirmed">Confirmed</option>
    </select>
  );
}

export default StatusSelect;