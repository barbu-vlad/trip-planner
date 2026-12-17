"use client";

import { useMemo, type ReactNode } from "react";
import { Chip } from "@heroui/react";
import { useShare, type ShareItem } from "@/lib/shareContext";
import { fmtDate, money } from "@/lib/types";
import { TimelineAccordion } from "@/components/TimelineAccordion";
import { TimelineBullet, bulletMeta } from "@/components/TimelineBullet";
import { StatusSelect } from "@/components/StatusSelect";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import { Icon } from "@/components/Icon";

/**
 * Read-only itinerary of a shared trip: the same day-grouped timeline as the
 * app (flights, check-in/out, activities, transports), driven by the share
 * payload and the global draft/confirmed filter. Nothing is editable.
 */

const num = (v: unknown) => Number(v || 0);

type EventKind = "flight" | "checkout" | "checkin" | "activity" | "transport";

interface Event {
  date: string | null;
  order: number;
  kind: EventKind;
  status?: string | null;
  /** Sub-category (activity/transport) — bullet icon + card border tint. */
  category?: string | null;
  node: ReactNode;
}

const dayLabel = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

function StatusChipStatic({ status }: { status?: string | null }) {
  return <StatusSelect status={status} />;
}

export default function ShareItineraryPage() {
  const { data } = useShare();
  const statusFilter = useStatusFilter();
  const cur = data.trip.currency || "RON";

  const {
    accommodations,
    flights,
    activities,
    transports,
  } = useMemo(() => {
    const f = <T extends ShareItem>(list: T[]) =>
      list.filter((x) => passesStatusFilter(x.plan_status, statusFilter));
    return {
      accommodations: f(data.accommodations),
      flights: f(data.flights),
      activities: f(data.activities),
      transports: f(data.transports),
    };
  }, [data, statusFilter]);

  // ---------- Build the timeline events (same ordering as the app) ----------
  const events = useMemo(() => {
    const evs: Event[] = [];

    for (const fl of flights)
      evs.push({
        date: fl.flight_date ?? null,
        order: 0,
        kind: "flight",
        status: fl.plan_status,
        node: (
          <TimelineAccordion
            accent={bulletMeta("flight").color}
            category={{ label: "flight" }}
            title={[fl.airline, fl.code].filter(Boolean).join(" ") || "Flight"}
            chips={
              <>
                <Chip size="sm" variant="soft">{money(fl.cost_ron, cur)}</Chip>
                <StatusChipStatic status={fl.plan_status} />
              </>
            }
            image={fl.image_url}
          >
            <p className="text-sm">
              {fl.route || ""}
              {fl.dep_time ? ` · dep ${fl.dep_time}` : ""}
              {fl.arr_time ? ` · arr ${fl.arr_time}` : ""}
            </p>
            {fl.notes && <p className="mt-1 text-sm text-muted">{fl.notes}</p>}
          </TimelineAccordion>
        ),
      });

    for (const a of accommodations) {
      if (a.check_out)
        evs.push({
          date: a.check_out ?? null,
          order: 1,
          kind: "checkout",
          status: a.plan_status,
          node: (
            <TimelineAccordion
              accent={bulletMeta("checkout").color}
              category={{ label: "check out" }}
              title={a.name || "Check out"}
              chips={
                <>
                  <Chip size="sm" variant="soft">moving day</Chip>
                  <StatusChipStatic status={a.plan_status} />
                </>
              }
              image={a.image_url}
              imageCredit="Photo: Booking.com"
            >
              <p className="text-sm text-muted">
                {money(a.cost_ron, cur)} · {a.nights ?? 0} night(s)
                {a.location ? ` · ${a.location}` : ""}
              </p>
              {a.address && <p className="mt-1 text-sm text-muted">{a.address}</p>}
              {a.notes && <p className="mt-1 text-sm">{a.notes}</p>}
              {a.details && <p className="mt-1 text-sm text-muted">{a.details}</p>}
            </TimelineAccordion>
          ),
        });
      if (a.check_in)
        evs.push({
          date: a.check_in ?? null,
          order: 3,
          kind: "checkin",
          status: a.plan_status,
          node: (
            <TimelineAccordion
              accent={bulletMeta("checkin").color}
              category={{ label: "check in" }}
              title={a.name || "Check in"}
              chips={
                <>
                  <Chip size="sm" variant="soft">
                    {a.nights ?? 0} night{(a.nights ?? 0) === 1 ? "" : "s"}
                  </Chip>
                  <StatusChipStatic status={a.plan_status} />
                </>
              }
              image={a.image_url}
              imageCredit="Photo: Booking.com"
            >
              <p className="text-sm text-muted">
                {money(a.cost_ron, cur)}
                {a.location ? ` · ${a.location}` : ""}
              </p>
              {a.address && <p className="mt-1 text-sm text-muted">{a.address}</p>}
              {a.notes && <p className="mt-1 text-sm">{a.notes}</p>}
              {a.details && <p className="mt-1 text-sm text-muted">{a.details}</p>}
            </TimelineAccordion>
          ),
        });
    }

    for (const act of activities) {
      evs.push({
        date: act.activity_date ?? null,
        order: 2,
        kind: "activity",
        status: act.plan_status,
        category: act.category,
        node: (
          <TimelineAccordion
            accent={bulletMeta("activity", act.category).color}
            category={{ label: act.category || "activity" }}
            title={act.title || "Activity"}
            chips={
              <>
                {num(act.cost_ron) > 0 && <Chip size="sm" variant="soft">{money(act.cost_ron, cur)}</Chip>}
                <StatusChipStatic status={act.plan_status} />
              </>
            }
            image={act.image_url}
          >
            {act.description && <p className="text-sm text-muted">{act.description}</p>}
            {act.details && <p className="mt-2 text-sm">{act.details}</p>}
            {act.notes && <p className="mt-1 text-sm text-muted">{act.notes}</p>}
            {act.source_url && (
              <a
                href={act.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-xs text-accent underline"
              >
                Read more ↗
              </a>
            )}
          </TimelineAccordion>
        ),
      });
    }

    for (const t of transports) {
      evs.push({
        date: t.transport_date ?? null,
        order: 2,
        kind: "transport",
        status: t.plan_status,
        category: t.category,
        node: (
          <TimelineAccordion
            accent={bulletMeta("transport", t.category).color}
            category={{ label: t.category || "transport" }}
            title={t.title || "Transport"}
            chips={
              <>
                <Chip size="sm" variant="soft">{money(t.cost_ron, cur)}</Chip>
                <StatusChipStatic status={t.plan_status} />
              </>
            }
            image={t.image_url}
          >
            {t.description && <p className="text-sm text-muted">{t.description}</p>}
            {t.details && <p className="mt-2 text-sm">{t.details}</p>}
            {t.notes && <p className="mt-1 text-sm text-muted">{t.notes}</p>}
          </TimelineAccordion>
        ),
      });
    }

    evs.sort((x, y) => {
      if (x.date === y.date) return x.order - y.order;
      if (!x.date) return 1;
      if (!y.date) return -1;
      return x.date.localeCompare(y.date);
    });
    return evs;
  }, [flights, accommodations, activities, transports, cur]);

  // ---------- Group into days ----------
  const days = useMemo(() => {
    const map = new Map<string, Event[]>();
    for (const ev of events) {
      const key = ev.date ?? "__undated";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ev);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [events]);

  const total =
    [...accommodations, ...flights, ...activities, ...transports].reduce(
      (s, x) => s + num(x.cost_ron),
      0
    );

  const dateRange =
    data.trip.start_date && data.trip.end_date
      ? `${fmtDate(data.trip.start_date)} → ${fmtDate(data.trip.end_date)}`
      : data.trip.start_date
        ? `from ${fmtDate(data.trip.start_date)}`
        : "";

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl">
          {data.trip.title}
        </h1>
        {data.trip.subtitle && <p className="text-muted">{data.trip.subtitle}</p>}
        {dateRange && <p className="text-sm text-muted">{dateRange}</p>}
      </header>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Stays", value: accommodations.length },
          { label: "Flights", value: flights.length },
          { label: "Activities", value: activities.length },
          { label: "Transports", value: transports.length },
          { label: "Total", value: money(total, cur) },
        ].map((s) => (
          <div key={s.label} className="glass rounded-2xl p-3 text-center">
            <div className="font-display text-lg font-bold">{s.value}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {s.label}
            </div>
          </div>
        ))}
      </div>

      {/* Global draft/confirmed filter (same store as the app pages) */}
      <div className="flex flex-col gap-1">
        <StatusFilterChips />
        {statusFilter !== "all" && (
          <p className="text-xs text-muted">
            Showing {statusFilter === "draft" ? "draft items" : "confirmed items"} only.
          </p>
        )}
      </div>

      {/* Day timeline */}
      {days.length === 0 ? (
        <p className="glass rounded-2xl p-6 text-center text-sm text-muted">
          Nothing to show for this filter yet.
        </p>
      ) : (
        <div className="relative ml-1 flex flex-col border-l-2 border-foreground/10">
          <span
            aria-hidden
            className="timeline-rail absolute -left-[2px] top-0 bottom-0 w-[2px]"
          />
          {days.map(([day, evs], dayIdx) => (
            <section key={day} className="relative flex flex-col gap-2">
              <TimelineBullet kind="day" className="top-[28px]" />
              <div className="ml-5 pt-5">
                <h2 className="inline-flex w-fit items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-1.5 font-sans shadow-2xs">
                  {day !== "__undated" && (
                    <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-bold tracking-wide text-accent-foreground">
                      Day {dayIdx + 1}
                    </span>
                  )}
                  <span className="text-sm font-semibold tracking-tight text-foreground">
                    {day === "__undated" ? "To be planned" : dayLabel(day)}
                  </span>
                  <span className="rounded-md bg-surface-secondary px-2 py-0.5 font-mono text-xs font-medium text-muted">
                    {evs.length} {evs.length === 1 ? "item" : "items"}
                  </span>
                </h2>
              </div>
              <div className="flex flex-col gap-2">
                {/* TimelineAccordion is itself a card — the bullet sits on
                    the rail next to it, icon = entry category. */}
                {evs.map((ev, i) => (
                  <div key={`${day}-${i}`} className="relative pl-6">
                    <TimelineBullet
                      kind={ev.kind}
                      category={ev.category}
                      draft={ev.status === "draft"}
                      className="top-[18px]"
                    />
                    {ev.node}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}