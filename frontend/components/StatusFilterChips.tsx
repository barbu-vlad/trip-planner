"use client";

import {
  setStatusFilter,
  useStatusFilter,
  type StatusFilter,
} from "@/lib/statusFilter";

/**
 * The All / Confirmed / Drafts filter row, shared by the itinerary, the map
 * and the costs page. Backed by the global store (lib/statusFilter), so the
 * selection is the same — and persisted — across all three views.
 */

const OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All items" },
  { value: "confirmed", label: "Confirmed" },
  { value: "draft", label: "Drafts" },
];

const chipCls = (active: boolean) =>
  `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm whitespace-nowrap transition-all ${
    active
      ? "bg-accent text-accent-foreground shadow-md shadow-accent/25"
      : "bg-foreground/[0.05] hover:bg-foreground/[0.1] dark:bg-foreground/[0.08] dark:hover:bg-foreground/[0.14]"
  }`;

export function StatusFilterChips({
  className = "",
  chipClassName = "",
}: {
  className?: string;
  /** Extra classes for each chip (e.g. a compact size on small desktops). */
  chipClassName?: string;
}) {
  const active = useStatusFilter();
  return (
    <div
      role="group"
      aria-label="Filter by status"
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => setStatusFilter(o.value)}
          aria-pressed={active === o.value}
          className={`${chipCls(active === o.value)} ${chipClassName}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default StatusFilterChips;