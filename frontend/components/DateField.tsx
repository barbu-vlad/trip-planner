"use client";

import { useEffect, useState } from "react";
import { Calendar, DatePicker, Label } from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { Icon } from "@/components/Icon";

/**
 * The form's date / date+time control — HeroUI's calendar popover instead
 * of the browser's native `<input type="date">`, which looked (and behaved)
 * nothing like the rest of the UI. The stored value stays a plain string:
 * "YYYY-MM-DD", or "YYYY-MM-DDTHH:MM" with `withTime` (the time part is a
 * validated HH:MM field beside the calendar trigger).
 */

/** A DatePicker-emitted DateValue (CalendarDate/CalendarDateTime/string) → "YYYY-MM-DD". */
function toISODate(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v.slice(0, 10);
  const o = v as { year?: number; month?: number; day?: number };
  if (o.year != null && o.month != null && o.day != null) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${String(o.year).padStart(4, "0")}-${p(o.month)}-${p(o.day)}`;
  }
  return "";
}

const displayDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

/** "9:05" / "0905" / "09:05 am"? — keep it strict: H:MM or HH:MM. */
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

export function DateField({
  label,
  value,
  onChange,
  withTime = false,
  placeholder = "Pick a date",
}: {
  label: string;
  /** "YYYY-MM-DD" (or "YYYY-MM-DDTHH:MM" with `withTime`); "" = unset. */
  value: string;
  onChange: (v: string) => void;
  /** Add an HH:MM time field (stored as "YYYY-MM-DDTHH:MM"). */
  withTime?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const datePart = value.slice(0, 10);
  const storedTime = value.length >= 16 ? value.slice(11, 16) : "";

  // The time input keeps its own draft while typing; it commits on a valid
  // HH:MM and normalises on blur.
  const [timeDraft, setTimeDraft] = useState(storedTime);
  useEffect(() => setTimeDraft(storedTime), [storedTime]);

  const commitTime = (raw: string, normalise: boolean) => {
    const m = raw.trim().match(TIME_RE);
    const h = m ? Number(m[1]) : NaN;
    const mi = m ? Number(m[2]) : NaN;
    if (!m || h > 23 || mi > 59) {
      if (normalise) setTimeDraft(storedTime); // snap back on blur
      return;
    }
    const t = `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
    setTimeDraft(t);
    if (datePart) onChange(`${datePart}T${t}`);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker
          // @internationalized/date's CalendarDate — the state hook needs a
          // real object (it calls value.toDate() and `'hour' in value`),
          // a raw string crashes the whole editor.
          value={datePart ? parseDate(datePart) : null}
          onChange={(v) => {
            const d = toISODate(v);
            if (!d) return;
            onChange(withTime ? `${d}T${storedTime || "00:00"}` : d);
            setOpen(false); // a selection closes the popover
          }}
          isOpen={open}
          onOpenChange={setOpen}
          className="min-w-0"
        >
          <DatePicker.Trigger
            type="button"
            className={`flex w-full min-w-40 cursor-pointer items-center gap-2 rounded-xl border border-foreground/10 bg-foreground/5 px-3 py-2 text-left text-sm transition-colors hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              datePart ? "text-foreground" : "text-muted/70"
            }`}
          >
            <Icon name="calendar" className="shrink-0 text-xs opacity-70" />
            <span className="truncate">{datePart ? displayDate(datePart) : placeholder}</span>
          </DatePicker.Trigger>
          <DatePicker.Popover>
            <Calendar aria-label={label} />
          </DatePicker.Popover>
        </DatePicker>
        {withTime && (
          <label className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-sm text-foreground transition-colors focus-within:border-accent/40">
            <Icon name="stopwatch" className="text-xs opacity-60" />
            <input
              value={timeDraft}
              onChange={(e) => {
                setTimeDraft(e.target.value);
                commitTime(e.target.value, false);
              }}
              onBlur={(e) => commitTime(e.target.value, true)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTime((e.target as HTMLInputElement).value, true);
              }}
              placeholder="HH:MM"
              inputMode="numeric"
              maxLength={5}
              aria-label={`${label} — time`}
              className="w-14 bg-transparent tabular-nums outline-none placeholder:text-muted/60"
            />
          </label>
        )}
      </div>
    </div>
  );
}