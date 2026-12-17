"use client";

import { useState } from "react";
import {
  Calendar,
  DatePicker,
  DateField as SegmentedDateField,
  Label,
  TimeField,
} from "@heroui/react";
import { parseDate, parseTime } from "@internationalized/date";

/**
 * The form's date / date+time control, composed exactly like the HeroUI
 * docs: a segmented DateField input (mm / dd / yyyy) with a DatePicker
 * trigger that opens a Calendar popover, plus a HeroUI TimeField (24h)
 * beside it when `withTime`. The stored value stays a plain string:
 * "YYYY-MM-DD", or "YYYY-MM-DDTHH:MM" with `withTime`.
 */

/** A DatePicker-emitted DateValue (CalendarDate/string) → "YYYY-MM-DD". */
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

/** A TimeField-emitted TimeValue (TimeObject/string) → "HH:MM". */
function toHM(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v.slice(0, 5);
  const o = v as { hour?: number; minute?: number };
  if (o.hour != null && o.minute != null) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(o.hour)}:${p(o.minute)}`;
  }
  return "";
}

export function DateTimeField({
  label,
  value,
  onChange,
  withTime = false,
}: {
  label: string;
  /** "YYYY-MM-DD" (or "YYYY-MM-DDTHH:MM" with `withTime`); "" = unset. */
  value: string;
  onChange: (v: string) => void;
  /** Add a 24h TimeField (stored as "YYYY-MM-DDTHH:MM"). */
  withTime?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const datePart = value.slice(0, 10);
  const timePart = value.length >= 16 ? value.slice(11, 16) : "";

  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2">
      <DatePicker
        // The state hook needs real @internationalized/date objects.
        value={datePart ? parseDate(datePart) : null}
        onChange={(v) => {
          const d = toISODate(v);
          if (!d) return;
          onChange(withTime ? `${d}T${timePart || "00:00"}` : d);
          setOpen(false); // a calendar selection closes the popover
        }}
        isOpen={open}
        onOpenChange={setOpen}
        className="min-w-0 flex-1"
      >
        <Label>{label}</Label>
        <SegmentedDateField.Group>
          <SegmentedDateField.Input>
            {(segment) => <SegmentedDateField.Segment segment={segment} />}
          </SegmentedDateField.Input>
          <SegmentedDateField.Suffix>
            <DatePicker.Trigger className="flex size-9 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-foreground/8 hover:text-foreground">
              <DatePicker.TriggerIndicator />
            </DatePicker.Trigger>
          </SegmentedDateField.Suffix>
        </SegmentedDateField.Group>
        <DatePicker.Popover>
          {/* Calendars are compound: the day grid must be composed
              explicitly or the popover opens with nothing to click. */}
          <Calendar aria-label={label}>
            <Calendar.Header>
              <Calendar.YearPickerTrigger>
                <Calendar.YearPickerTriggerHeading />
                <Calendar.YearPickerTriggerIndicator />
              </Calendar.YearPickerTrigger>
              <Calendar.NavButton slot="previous" />
              <Calendar.NavButton slot="next" />
            </Calendar.Header>
            <Calendar.Grid>
              <Calendar.GridHeader>
                {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
              </Calendar.GridHeader>
              <Calendar.GridBody>
                {(date) => <Calendar.Cell date={date} />}
              </Calendar.GridBody>
            </Calendar.Grid>
          </Calendar>
        </DatePicker.Popover>
      </DatePicker>
      {withTime && (
        <TimeField
          value={timePart ? parseTime(timePart) : null}
          onChange={(v) => {
            const t = toHM(v);
            if (!t || !datePart) return;
            onChange(`${datePart}T${t}`);
          }}
          aria-label={`${label} — time`}
          hourCycle={24}
          className="shrink-0"
        >
          <TimeField.Group>
            <TimeField.Input>
              {(segment) => <TimeField.Segment segment={segment} />}
            </TimeField.Input>
          </TimeField.Group>
        </TimeField>
      )}
    </div>
  );
}
/**
 * A standalone 24h time picker (HeroUI TimeField) for fields that store a
 * bare "HH:MM" — e.g. a stay's check-in/check-out hour next to its date.
 */
export function TimeOnlyField({
  label,
  value,
  onChange,
}: {
  label: string;
  /** "HH:MM" (24h); "" = unset. */
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label>{label}</Label>
      <TimeField
        value={value ? parseTime(value) : null}
        onChange={(v) => {
          const t = toHM(v);
          // Commit complete times; an explicit clear (null) empties the
          // field, while half-typed values keep the previous one.
          if (t) onChange(t);
          else if (v == null) onChange("");
        }}
        aria-label={label}
        hourCycle={24}
      >
        <TimeField.Group>
          <TimeField.Input>
            {(segment) => <TimeField.Segment segment={segment} />}
          </TimeField.Input>
        </TimeField.Group>
      </TimeField>
    </div>
  );
}
