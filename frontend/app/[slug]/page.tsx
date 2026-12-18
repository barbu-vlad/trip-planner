"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, Card, Chip, Modal, toast, useOverlayState } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useTripData } from "@/lib/useTripData";
import { useTrip } from "@/lib/trip";
import { useAuth } from "@/lib/auth";
import { TimelineAccordion } from "@/components/TimelineAccordion";
import { TimelineBullet, bulletMeta, chipTint, TIMELINE_STYLE } from "@/components/TimelineBullet";
import { PhotoSlot } from "@/components/PhotoSlot";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { EmptyState } from "@/components/EmptyState";
import { StatusSelect, type PlanStatus } from "@/components/StatusSelect";
import { api } from "@/lib/api";
import { useStatusFilter, passesStatusFilter, setStatusFilter } from "@/lib/statusFilter";
import { usePendingFocus, takePendingFocus } from "@/lib/focusBus";
import Reveal from "@/components/Reveal";
import { fmtDate, money, tripDateLabel } from "@/lib/types";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-common-types";
import { TRIP_ICONS } from "@/lib/icons";
import type { Accommodation, Activity, Flight, Transport } from "@/lib/types";
import { Icon, type IconName } from "@/components/Icon";
import { AnimatePresence, motion } from "motion/react";
import { useRouteLegs, fmtDuration, type TravelLeg, type RouteWaypoint } from "@/lib/useRouteLegs";
import { setMapLegFocus, setMapItemFocus } from "@/lib/mapFocusBus";
import ItineraryMapPane from "@/components/ItineraryMapPane";
import ScrollFade from "@/components/ScrollFade";
import { orderDayItems } from "@/lib/dayRoute";
import { useResolvedRoute } from "@/lib/useResolvedRoute";
import { extractBoardingEndpoints } from "@/lib/flightArc";
import { useMediaQuery } from "@/lib/useMediaQuery";

type EventPayload =
  | { kind: "flight"; flight: Flight }
  | { kind: "checkout"; stay: Accommodation }
  | { kind: "activity"; activity: Activity }
  | { kind: "checkin"; stay: Accommodation };

type EventType = "flight" | "checkout" | "checkin" | "activity" | "transport";

type TimelineEvent = {
  date: string | null;
  order: number;
  kind: EventType;
  node: ReactNode;
  /** Draft/confirmed workflow state of the underlying item. */
  status?: string | null;
  /** Sub-category (activity/transport) — drives bullet icon + card border. */
  category?: string | null;
  /** Timeline bullet tint for this entry (card border uses the same). */
  accent?: string;
  /** Key of the routed waypoint this event corresponds to (flights have no
   *  coordinates, so they carry none). Used to attach the driving leg that
   *  arrives at this event. */
  wpKey?: string;
  /** Underlying item (entity + id) — the card's DOM anchor so the booking
   *  assistant can scroll to & highlight a freshly applied suggestion. */
  entity?: string;
  itemId?: number;
  /** Same-day sequence within the entity. */
  sortOrder?: number | null;
};

const NIGHT_LABEL = (n: number | null) =>
  `${n ?? 0} night${Number(n) === 1 ? "" : "s"}`;

/** Stat-card tints — the timeline bullet palette, so each stat card and the
 *  nodes it summarises tell one colour story (bed = blue check-in bullet,
 *  car = teal transport bullet, pin = orange activity bullet, plane = purple
 *  flight bullet, calendar = neutral day marker). */
const STAT_TINT: Partial<Record<IconName, string>> = {
  calendar: TIMELINE_STYLE.day.color,
  bed: TIMELINE_STYLE.checkin.color,
  car: TIMELINE_STYLE.transport.color,
  pin: TIMELINE_STYLE.activity.color,
  plane: TIMELINE_STYLE.flight.color,
};



/** Timeline type filter: one toggle per event category. All active by
 *  default; toggling one off hides that kind of card from the timeline. */
const TYPE_FILTERS: { kind: EventType; icon: IconName; label: string }[] = [
  { kind: "flight", icon: "plane", label: "Flights" },
  { kind: "checkout", icon: "suitcase", label: "Check out" },
  { kind: "checkin", icon: "bed", label: "Check in" },
  { kind: "activity", icon: "pin", label: "Activities" },
  { kind: "transport", icon: "car", label: "Transports" },
];

const filterChipCls = (active: boolean) =>
  `inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
    active
      ? "bg-accent text-accent-foreground shadow-sm"
      : "border border-border/70 bg-surface text-foreground/85 hover:border-accent/40 hover:text-foreground"
  }`;

export default function ItineraryPage() {
  const { accommodations, flights, transports, activities, loading, error, refresh } = useTripData();
  const { trip, slug, loading: tripsLoading } = useTrip();
  const { user, canEdit } = useAuth();
  const editable = canEdit(slug);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [mobilePane, setMobilePane] = useState<"timeline" | "map">("timeline");
  const [activeDayKey, setActiveDayKey] = useState<string | null>(null);
  // Event kinds currently hidden by the type filter (empty = show all).
  const [hiddenTypes, setHiddenTypes] = useState<Set<EventType>>(new Set());
  // Draft/confirmed filter — global store, shared with the map & costs page.
  const statusFilter = useStatusFilter();
  const toggleType = (kind: EventType) =>
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  // Isolate: show ONLY this type (Alt/Ctrl/Cmd+click on desktop, long-press
  // on touch). Tapping it again while it's the only one shown resets to all.
  const isolateType = (kind: EventType) =>
    setHiddenTypes((prev) => {
      const others = new Set(TYPE_FILTERS.map((t) => t.kind).filter((k) => k !== kind));
      const alreadyOnly =
        prev.size === others.size && [...others].every((k) => prev.has(k));
      return alreadyOnly ? new Set() : others;
    });
  // Long-press bookkeeping: the timer fires the isolate, and the flag eats
  // the click that follows so it doesn't toggle the chip on top of it.
  const longPressRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const pressHandlers = (kind: EventType) => ({
    onTouchStart: () => {
      suppressClickRef.current = false;
      longPressRef.current = window.setTimeout(() => {
        suppressClickRef.current = true;
        isolateType(kind);
      }, 450);
    },
    onTouchEnd: () => {
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
    },
    onTouchMove: () => {
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
    },
  });
  // Deep link into the costs editor for one item: /<slug>/costs?edit=<kind>:<id>.
  const editHref = (kind: string, id: number) =>
    editable ? `/${slug}/costs?edit=${kind}:${id}` : undefined;

  // Delete confirmation modal — quick removal from any timeline card.
  const [pendingDelete, setPendingDelete] = useState<{
    k: "accommodations" | "flights" | "transports" | "activities";
    id: number;
    label: string;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteState = useOverlayState({
    isOpen: deleteOpen,
    onOpenChange: (open: boolean) => {
      setDeleteOpen(open);
      if (!open) setPendingDelete(null);
    },
  });
  const requestDelete = (
    k: "accommodations" | "flights" | "transports" | "activities",
    id: number,
    label: string
  ) => {
    setPendingDelete({ k, id, label });
    deleteState.open();
  };
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const { k, id } = pendingDelete;
    setDeleteBusy(true);
    try {
      await api.remove(`/trips/${slug}/${k}`, id);
      deleteState.close();
      refresh();
      toast("Item deleted", { variant: "warning" });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete item", { variant: "danger" });
    } finally {
      setDeleteBusy(false);
    }
  };

  // Quick draft/confirmed switch from the status chip on any card.
  const changeStatus = async (
    kind: "accommodations" | "flights" | "activities" | "transports",
    id: number,
    status: PlanStatus
  ) => {
    try {
      await api.update(`/trips/${slug}/${kind}`, id, { plan_status: status });
      refresh();
    } catch {
      /* keep the previous state; the chip re-renders from the data */
    }
  };

  const uploadPhoto =
    (kind: "accommodations" | "activities", id: number) => async (url: string) => {
      try {
        await api.update(`/trips/${slug}/${kind}`, id, { image_url: url });
        refresh();
      } catch {
        /* the slot keeps its placeholder on failure */
      }
    };


  // Handoff from the booking assistant: an item was just applied and the
  // assistant closed, navigating here. Un-hide anything that would keep it
  // invisible, then scroll to its card and flash it once.
  const pendingFocus = usePendingFocus();
  useEffect(() => {
    if (loading || !pendingFocus) return;
    const { entity, id } = pendingFocus;
    const lists = {
      accommodations,
      flights,
      activities,
      transports,
    } as Record<string, { id: number; plan_status?: string | null }[]>;
    const item = lists[entity]?.find((x) => x.id === id);
    takePendingFocus(); // consume once — later renders must not re-trigger
    if (!item) return;
    // A draft hidden by the global "confirmed only" filter: widen it to "all".
    if ((item.plan_status ?? "confirmed") === "draft" && statusFilter === "confirmed")
      setStatusFilter("all");
    // Also un-hide the type filter covering this entity's cards, otherwise
    // the item would still be filtered out of the timeline.
    const kinds: EventType[] =
      entity === "accommodations"
        ? ["checkin", "checkout"]
        : entity === "flights"
          ? ["flight"]
          : entity === "activities"
            ? ["activity"]
            : entity === "transports"
              ? ["transport"]
              : [];
    setHiddenTypes((prev) => {
      if (!kinds.some((k) => prev.has(k))) return prev;
      const next = new Set(prev);
      kinds.forEach((k) => next.delete(k));
      return next;
    });
    // After the filter changes re-render: scroll into view + one flash.
    // (No cleanup: takePendingFocus above notifies subscribers and re-runs
    // this effect; cancelling the timer there would kill the scroll. The
    // lookup guard makes it safe if the page unmounts in the meantime.)
    window.setTimeout(() => {
      const el = document.getElementById(`item-${entity}:${id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("item-focus-flash");
      window.setTimeout(() => el.classList.remove("item-focus-flash"), 2800);
    }, 180);
  }, [pendingFocus, loading, accommodations, flights, activities, transports, statusFilter]);

  // Road distance / driving time between consecutive stops (shared OSRM
  // routing with the map page; empty until loaded or if OSRM is unreachable).
  const { legs, waypoints } = useRouteLegs({ accommodations, activities, transports, loading });

  // The filter row stays on ONE line and scrolls horizontally when it does
  // not fit — gradient shadows mark whichever side has more chips. (Hooks
  // live above the early returns below.)
  const filterRowRef = useRef<HTMLDivElement>(null);
  const filterContentRef = useRef<HTMLDivElement>(null);
  const [filterFadeL, setFilterFadeL] = useState(false);
  const [filterFadeR, setFilterFadeR] = useState(false);
  const updateFilterFades = () => {
    const el = filterRowRef.current;
    if (!el) return;
    const overflows = el.scrollWidth > el.clientWidth + 4;
    setFilterFadeL(overflows && el.scrollLeft > 4);
    setFilterFadeR(overflows && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useEffect(() => {
    updateFilterFades();
    // The first measurement can be stale: webfonts swap in a moment later
    // and chip widths change, and the "Show all" button appears after
    // filtering. Re-measure after paint + once fonts settle, watch the
    // CONTENT (its box grows/shrinks with the chips — the scroll container's
    // own box does not), and on window resize.
    const t = window.setTimeout(updateFilterFades, 150);
    document.fonts?.ready.then(() => updateFilterFades()).catch(() => {});
    window.addEventListener("resize", updateFilterFades);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateFilterFades);
      if (filterRowRef.current) ro.observe(filterRowRef.current);
      if (filterContentRef.current) ro.observe(filterContentRef.current);
    }
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", updateFilterFades);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading || (!trip && tripsLoading))
    return (
      /* Page skeleton: hero, stat-card row, then day sections with cards */
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-12 w-2/3 rounded-xl" />
          <Skeleton className="h-3.5 w-full max-w-xl" />
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-20 rounded-3xl" />
          ))}
        </div>
        <div className="flex flex-col gap-6 pl-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-2.5">
              <Skeleton className="h-7 w-44 rounded-full" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-11/12 rounded-2xl" />
            </div>
          ))}
        </div>
      </div>
    );

  if (slug && !trip)
    return (
      <Card className="bg-danger/10 p-6">
        <h1 className="font-display text-xl font-bold">
          {user ? "Trip unavailable" : "Sign in to view this trip"}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {user
            ? `The trip /${slug} doesn't exist or isn't assigned to your account. Ask an admin to assign you.`
            : "Trips are private — create a passkey account (an admin will activate it and assign the trip) or sign in if you already have one."}
        </p>
        {!user && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              onPress={() =>
                window.dispatchEvent(
                  new CustomEvent("open-login", { detail: { view: "signup" } })
                )
              }
            >
              <Icon name="key" className="mr-1.5" /> Create account
            </Button>
            <Button
              variant="secondary"
              onPress={() =>
                window.dispatchEvent(
                  new CustomEvent("open-login", { detail: { view: "signin" } })
                )
              }
            >
              Sign in
            </Button>
          </div>
        )}
      </Card>
    );

  if (error)
    return (
      <Card className="bg-danger/10 p-4">
        <p className="text-danger">Could not reach the API: {error}</p>
        <p className="mt-1 text-sm text-muted">
          Make sure the backend is running and reachable.
        </p>
      </Card>
    );

  // The accommodation that is active on a given date, used to show
  // "doing this activity while staying at X" context on activity cards.
  // The check-in day itself is excluded: activities on that day happen
  // before arriving (the check-in card follows them in the timeline).
  const stayOn = (date: string | null): Accommodation | null => {
    if (!date) return null;
    return (
      accommodations.find(
        (a) =>
          a.check_in &&
          a.check_out &&
          date > a.check_in &&
          date < a.check_out
      ) ?? null
    );
  };

  // Build a single chronological list mixing flights, check-outs,
  // activities and check-ins. `order` fixes the sequence within one day.
  // An arrival flight (its date matches a stay's check-in) goes first:
  // flight -> check out -> activity -> check in. A departure flight
  // (its date matches a stay's check-out) goes last, after the check-out
  // and the car-return activity: check out -> activity -> check in -> flight.
  const events: TimelineEvent[] = [];

  for (const f of flights) {
    const isArrival = accommodations.some((a) => a.check_in === f.flight_date);
    const isDeparture = accommodations.some((a) => a.check_out === f.flight_date);
    const meta = bulletMeta("flight");
    events.push({
      date: f.flight_date,
      order: isDeparture && !isArrival ? 4 : 0,
      kind: "flight",
      status: f.plan_status,
      accent: meta.color,
      entity: "flights",
      itemId: f.id,
      sortOrder: f.sort_order,
      node: (
        <FlightCard
          flight={f}
          accent={meta.color}
          editHref={editHref("flights", f.id)}
          onStatusChange={editable ? (st) => changeStatus("flights", f.id, st) : undefined}
          onDelete={
            editable
              ? () => requestDelete("flights", f.id, f.route || f.airline || f.code || "Flight")
              : undefined
          }
        />
      ),
    });
  }

  for (const a of accommodations) {
    if (a.check_out) {
      const meta = bulletMeta("checkout");
      events.push({ date: a.check_out, order: 1, kind: "checkout", status: a.plan_status, accent: meta.color, wpKey: `checkout-${a.id}`, entity: "accommodations", itemId: a.id, node: (
        <CheckOutCard
          stay={a}
          accent={meta.color}
          editHref={editHref("accommodations", a.id)}
          onStatusChange={editable ? (st) => changeStatus("accommodations", a.id, st) : undefined}
          onDelete={editable ? () => requestDelete("accommodations", a.id, a.name) : undefined}
          photoSlot={
            editable ? <PhotoSlot onUploaded={uploadPhoto("accommodations", a.id)} label="Add photo" hint="click or drop" /> : undefined
          }
        />
      ) });
    }
    if (a.check_in) {
      const meta = bulletMeta("checkin");
      events.push({ date: a.check_in, order: 3, kind: "checkin", status: a.plan_status, accent: meta.color, wpKey: `checkin-${a.id}`, entity: "accommodations", itemId: a.id, node: (
        <CheckInCard
          stay={a}
          accent={meta.color}
          editHref={editHref("accommodations", a.id)}
          onStatusChange={editable ? (st) => changeStatus("accommodations", a.id, st) : undefined}
          onDelete={editable ? () => requestDelete("accommodations", a.id, a.name) : undefined}
          photoSlot={
            editable ? <PhotoSlot onUploaded={uploadPhoto("accommodations", a.id)} label="Add photo" hint="click or drop" /> : undefined
          }
        />
      ) });
    }
  }

  for (const act of activities) {
    const meta = bulletMeta("activity", act.category);
    events.push({
      date: act.activity_date,
      order: 2,
      kind: "activity",
      status: act.plan_status,
      category: act.category,
      accent: meta.color,
      wpKey: `activity-${act.id}`,
      entity: "activities",
      itemId: act.id,
      sortOrder: act.sort_order,
      node: (
        <ActivityCard
          activity={act}
          stay={stayOn(act.activity_date)}
          accent={meta.color}
          editHref={editHref("activities", act.id)}
          onStatusChange={editable ? (st) => changeStatus("activities", act.id, st) : undefined}
          onDelete={editable ? () => requestDelete("activities", act.id, act.title) : undefined}
          photoSlot={
            editable ? <PhotoSlot onUploaded={uploadPhoto("activities", act.id)} label="Add photo" hint="click or drop" /> : undefined
          }
        />
      ),
    });
  }

  for (const t of transports) {
    const meta = bulletMeta("transport", t.category);
    events.push({
      date: t.transport_date,
      order: 2,
      kind: "transport",
      status: t.plan_status,
      category: t.category,
      accent: meta.color,
      wpKey: `transport-${t.id}`,
      entity: "transports",
      itemId: t.id,
      sortOrder: t.sort_order,
      node: (
        <TransportCard
          transport={t}
          accent={meta.color}
          editHref={editHref("transports", t.id)}
          onStatusChange={editable ? (st) => changeStatus("transports", t.id, st) : undefined}
          onDelete={editable ? () => requestDelete("transports", t.id, t.title) : undefined}
        />
      ),
    });
  }

  events.sort((x, y) => {
    if (x.date === y.date) {
      // Same day: the fixed category slot first (flight → checkout →
      // activity → check-in → flight), then the stored sort_order.
      if (x.order !== y.order) return x.order - y.order;
      return (x.sortOrder ?? 0) - (y.sortOrder ?? 0);
    }
    if (!x.date) return 1;
    if (!y.date) return -1;
    return x.date.localeCompare(y.date);
  });

  // Order each day's activities along the optimal route between the day's
  // stay anchors — the map polyline and the drive legs use the same order,
  // so timeline, legs and map never disagree about the day's sequence.
  {
    const actById = new Map(activities.map((a) => [a.id, a]));
    let di = 0;
    while (di < events.length) {
      const date = events[di].date;
      if (!date) {
        di++;
        continue;
      }
      let dj = di;
      while (dj < events.length && events[dj].date === date) dj++;
      const actIdx: number[] = [];
      for (let k = di; k < dj; k++) if (events[k].kind === "activity") actIdx.push(k);
      if (actIdx.length >= 2) {
        const slots = actIdx.map((k) => {
          const a = events[k].itemId != null ? actById.get(events[k].itemId!) : undefined;
          return { lat: a?.lat ?? null, lng: a?.lng ?? null, ev: events[k] };
        });
        const ordered = orderDayItems(slots, accommodations, date);
        actIdx.forEach((k, pos) => {
          events[k] = ordered[pos].ev;
        });
      }
      di = dj;
    }
  }

  // Apply the type + status filters before grouping into days.
  const visibleEvents = events.filter(
    (ev) =>
      !hiddenTypes.has(ev.kind) &&
      passesStatusFilter(ev.status, statusFilter)
  );

  // Group events into per-day sections: each day renders as one block with a
  // sticky date header, so the day stays visible while its events scroll
  // (the modern itinerary-app pattern).
  // Waypoint index lookup: legs[i] is the drive between waypoint i and i+1,
  // so the connector shown above an event is legs[waypointIndex - 1].
  const wpIndex = new Map(waypoints.map((w, i) => [w.key, i]));
  const days: {
    key: string;
    date: string | null;
    label: string;
    events: {
      id: string;
      node: ReactNode;
      leg: TravelLeg | null;
      /** Index of this event's waypoint — lets the leg connector above the
       *  card resolve the drive's exact from/to coordinates. */
      wpIndex: number | undefined;
      kind: EventType;
      status?: string | null;
      category?: string | null;
      entity?: string;
      itemId?: number;
    }[];
  }[] = [];
  visibleEvents.forEach((ev, i) => {
    let day = days[days.length - 1];
    if (!day || day.date !== ev.date) {
      day = {
        key: `day-${ev.date ?? "tbd"}-${i}`,
        date: ev.date,
        label: ev.date ? fmtDate(ev.date) : "To be planned",
        events: [],
      };
      days.push(day);
    }
    const wi = ev.wpKey ? wpIndex.get(ev.wpKey) : undefined;
    const leg = wi !== undefined && wi >= 1 ? legs[wi - 1] ?? null : null;
    day.events.push({
      id: `event-${i}`,
      node: ev.node,
      leg,
      wpIndex: wi,
      kind: ev.kind,
      status: ev.status,
      category: ev.category,
      entity: ev.entity,
      itemId: ev.itemId,
    });
  });

  // Days covered by the trip dates (fallback: span of dated events).
  const dayCount = (() => {
    if (trip?.start_date && trip?.end_date) {
      const s = new Date(trip.start_date + "T00:00:00").getTime();
      const e = new Date(trip.end_date + "T00:00:00").getTime();
      return Math.round((e - s) / 86_400_000) + 1;
    }
    const dates = new Set<string>();
    for (const f of flights) if (f.flight_date) dates.add(f.flight_date);
    for (const a of activities) if (a.activity_date) dates.add(a.activity_date);
    for (const t of transports) if (t.transport_date) dates.add(t.transport_date);
    for (const a of accommodations) {
      if (a.check_in) dates.add(a.check_in);
      if (a.check_out) dates.add(a.check_out);
    }
    return dates.size || 1;
  })();

  // ---------- KPI strip ----------
  // Six compact cards under the hero. The category ones isolate that
  // category in the timeline (tap again to show all); legs/budget jump to
  // the map / ledger pages.
  const cur = trip?.currency || "RON";
  const totalKm = legs.reduce((acc, l) => acc + l.km, 0);
  const totalCost = [...accommodations, ...activities, ...transports, ...flights].reduce(
    (acc, x) => acc + (Number(x.cost_ron) || 0),
    0
  );
  const staysConfirmed = accommodations.filter((a) => a.plan_status !== "draft").length;
  const isolateKinds = (kinds: EventType[]) => {
    setHiddenTypes((prev) => {
      const all = TYPE_FILTERS.map((t) => t.kind);
      const alreadyIsolated = all.every((k) =>
        kinds.includes(k) ? !prev.has(k) : prev.has(k)
      );
      return alreadyIsolated
        ? new Set<EventType>()
        : new Set(all.filter((k) => !kinds.includes(k)));
    });
  };
  const kpis: {
    icon: IconDefinition;
    tint: string;
    label: string;
    value: string;
    sub?: string;
    href?: string;
    onClick?: () => void;
  }[] = [
    {
      icon: TRIP_ICONS.itinerary,
      tint: "var(--cat-flight)",
      label: "Days",
      value: String(dayCount),
      sub: trip ? tripDateLabel(trip) : undefined,
      onClick: () => {
        setHiddenTypes(new Set());
        setStatusFilter("all");
      },
    },
    {
      icon: TRIP_ICONS.stay,
      tint: "var(--cat-stay)",
      label: "Stays",
      value: String(accommodations.length),
      sub: `${staysConfirmed} confirmed`,
      onClick: () => isolateKinds(["checkin", "checkout"]),
    },
    {
      icon: TRIP_ICONS.route,
      tint: "var(--cat-drive)",
      label: "Legs",
      value: String(legs.length),
      sub: `${Math.round(totalKm).toLocaleString("en-GB")} km`,
      href: slug ? `/${slug}/map` : undefined,
    },
    {
      icon: TRIP_ICONS.activity,
      tint: "var(--cat-activity)",
      label: "Activities",
      value: String(activities.length),
      onClick: () => isolateKinds(["activity"]),
    },
    {
      icon: TRIP_ICONS.flight,
      tint: "var(--cat-flight)",
      label: "Flights",
      value: String(flights.length),
      onClick: () => isolateKinds(["flight"]),
    },
    {
      icon: TRIP_ICONS.costs,
      tint: "var(--cat-budget)",
      label: "Budget",
      value: money(totalCost, cur),
      sub: "total",
      href: slug ? `/${slug}/costs` : undefined,
    },
  ];

  // Hero chips come from the trip record; the crew is the list of users
  // the admin assigned to the trip. Flight chips are derived from the
  // flights list — a trip can have several bookings (different planes,
  // refs or travelers).
  const crew = (trip?.assigned_users ?? []).map((u) => u.fullName).join(" · ");
  const flightChips = [
    ...new Set(
      flights
        .map((f) => [f.airline, f.code, f.booking_ref].filter(Boolean).join(" "))
        .filter(Boolean)
    ),
  ].slice(0, 3);
  const chips = [
    crew && { icon: "users" as IconName, text: crew },
    ...flightChips.map((text) => ({ icon: "plane" as IconName, text })),
    trip?.transport && { icon: "car" as IconName, text: trip.transport },
  ].filter(Boolean) as { icon: IconName; text: string }[];

  const jumpToDay = (dayKey: string) => {
    setActiveDayKey(dayKey);
    if (!isDesktop && mobilePane === "map") {
      setMobilePane("timeline");
      window.setTimeout(() => {
        document.getElementById(dayKey)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
      return;
    }
    document.getElementById(dayKey)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    // Desktop: cohesive studio layout filling viewport without vertical header bloat!
    // Mobile: natural page scroll with an instant Timeline | Map toggle.
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-6.25rem)] lg:gap-3 lg:overflow-hidden">
      {/* ---------- Compact Editorial Studio Sub-Header ---------- */}
      <div className="flex flex-col gap-3 border-b border-border/75 pb-3 lg:shrink-0">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: Destination serif title + dates & crew summary */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-accent">
              <span>{trip ? tripDateLabel(trip) : "Itinerary"}</span>
              <span className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-2 py-0.5 text-[11px] tracking-normal">
                <FontAwesomeIcon icon={TRIP_ICONS.clock} className="text-[10px]" />
                {dayCount} {dayCount === 1 ? "day" : "days"}
              </span>
              {trip?.transport && (
                <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-surface px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-muted">
                  <Icon name="car" className="text-[10px]" /> {trip.transport}
                </span>
              )}
            </div>
            <h1 className="mt-0.5 font-display text-3xl leading-tight sm:text-4xl lg:text-[2.15rem]">
              {trip?.title || "Trip"}{" "}
              {trip?.subtitle && <span className="text-gradient italic">{trip.subtitle}</span>}
            </h1>
          </div>

          {/* Right: 6 compact interactive KPI tiles */}
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 xl:shrink-0">
            {kpis.map((k) => {
              const inner = (
                <span className="flex h-full min-h-13 w-full min-w-0 items-center gap-2 rounded-xl border border-border/75 bg-surface px-2.5 py-1.5 text-left shadow-2xs transition-colors hover:border-accent/45">
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: `color-mix(in oklab, ${k.tint} 14%, transparent)`,
                      color: k.tint,
                    }}
                  >
                    <FontAwesomeIcon icon={k.icon} className="text-[11px]" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate font-mono text-xs font-bold tabular-nums text-foreground sm:text-[13px]">
                      {k.value}
                    </span>
                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted">
                      {k.label}
                    </span>
                  </span>
                </span>
              );
              return k.href ? (
                <a key={k.label} href={k.href} className="block min-w-0 no-underline">
                  {inner}
                </a>
              ) : (
                <button
                  key={k.label}
                  type="button"
                  onClick={k.onClick}
                  className="block w-full min-w-0 cursor-pointer text-left"
                >
                  {inner}
                </button>
              );
            })}
          </div>
        </div>

        {/* ---------- Filter & Mobile Timeline/Map Toggle Row ---------- */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-0 flex-1">
            <div
              ref={filterRowRef}
              onScroll={updateFilterFades}
              className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
            >
              <div ref={filterContentRef} className="flex shrink-0 items-center gap-1.5">
                <div
                  role="group"
                  aria-label="Filter timeline by type"
                  className="flex shrink-0 items-center gap-1.5"
                >
                  {TYPE_FILTERS.map((tf) => {
                    const active = !hiddenTypes.has(tf.kind);
                    return (
                      <button
                        key={tf.kind}
                        type="button"
                        onClick={(e) => {
                          if (suppressClickRef.current) {
                            suppressClickRef.current = false;
                            return;
                          }
                          if (e.altKey || e.metaKey || e.ctrlKey) isolateType(tf.kind);
                          else toggleType(tf.kind);
                        }}
                        {...pressHandlers(tf.kind)}
                        aria-pressed={active}
                        title="Click to toggle · Alt+click (or long-press) to isolate"
                        className={`${filterChipCls(active)} shrink-0`}
                      >
                        <Icon name={tf.icon} /> {tf.label}
                      </button>
                    );
                  })}
                  {hiddenTypes.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setHiddenTypes(new Set())}
                      className="min-h-9 shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/10"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <span aria-hidden className="hidden h-5 w-px shrink-0 bg-border lg:block" />
                <div className="hidden shrink-0 lg:block">
                  <StatusFilterChips chipClassName="min-h-9 px-3 py-1.5 text-xs" />
                </div>
              </div>
            </div>
            <div
              aria-hidden
              className={`scroll-fade-left ${filterFadeL ? "opacity-100" : "opacity-0"}`}
            />
            <div
              aria-hidden
              className={`scroll-fade-right ${filterFadeR ? "opacity-100" : "opacity-0"}`}
            />
          </div>

          {/* Mobile status filter + Timeline | Map switch */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 lg:hidden">
            <StatusFilterChips chipClassName="min-h-9 px-3 py-1.5 text-xs" />
            <div
              role="tablist"
              aria-label="Mobile view mode"
              className="inline-flex rounded-xl border border-border bg-surface-secondary/80 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "timeline"}
                onClick={() => setMobilePane("timeline")}
                className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  mobilePane === "timeline"
                    ? "bg-surface text-foreground shadow-2xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Icon name="list" className="text-[11px]" /> Timeline
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "map"}
                onClick={() => setMobilePane("map")}
                className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  mobilePane === "map"
                    ? "bg-surface text-foreground shadow-2xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Icon name="map" className="text-[11px]" /> Map
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Split-Screen Workspace ---------- */}
      <div className="lg:flex lg:min-h-0 lg:flex-1 lg:gap-5">
        {/* Left Pane: Day Jump Strip + Scrollable Timeline */}
        <div
          className={`flex flex-col gap-2.5 lg:h-full lg:min-w-0 lg:flex-1 ${
            !isDesktop && mobilePane === "map" ? "hidden" : ""
          }`}
        >
          {/* Quick Day Jump Strip — scalable horizontal rail with edge fades,
              left/right scroll buttons, wheel-to-scroll & active-day tracking. */}
          {days.length > 1 && (
            <DayJumpStrip
              days={days}
              activeDayKey={activeDayKey}
              onJump={jumpToDay}
            />
          )}

          <ScrollFade className="lg:min-h-0 lg:flex-1">
            <div className="relative ml-1 flex flex-col border-l-2 border-foreground/12 lg:ml-5 lg:pb-8 lg:pr-1.5">
              <span
                aria-hidden
                className="timeline-rail absolute -left-[2px] top-0 bottom-0 w-[2px]"
              />
              {days.map((day, dayIdx) => (
                <section
                  key={day.key}
                  id={day.key}
                  className="relative scroll-mt-24 lg:scroll-mt-3"
                >
                  <TimelineBullet kind="day" className="top-[24px]" />
                  {/* Solid surface sticky day bar — crisp Plus Jakarta Sans mixed-case hierarchy */}
                  <div className="sticky top-[68px] z-20 -mr-1 ml-5 mt-4 bg-background/95 py-1.5 backdrop-blur-md lg:top-0">
                    <h2 className="inline-flex w-fit items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-1.5 font-sans shadow-2xs">
                      <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-bold tracking-wide text-accent-foreground">
                        Day {dayIdx + 1}
                      </span>
                      <span className="text-sm font-semibold tracking-tight text-foreground">
                        {day.label}
                      </span>
                      <span className="rounded-md bg-surface-secondary px-2 py-0.5 font-mono text-xs font-medium text-muted">
                        {day.events.length} {day.events.length === 1 ? "item" : "items"}
                      </span>
                    </h2>
                  </div>
                  <AnimatePresence mode="popLayout">
                    {day.events.map((ev) => (
                      <motion.div
                        key={ev.id}
                        layout
                        initial={{ y: 8, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ opacity: 0, transition: { duration: 0.15 } }}
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                        id={
                          ev.entity && ev.itemId != null
                            ? `item-${ev.entity}:${ev.itemId}`
                            : undefined
                        }
                      >
                        {ev.leg &&
                        ev.wpIndex != null &&
                        waypoints[ev.wpIndex - 1] &&
                        waypoints[ev.wpIndex] ? (
                          <div className="relative pl-6 pt-2">
                            <span
                              aria-hidden
                              className="absolute -left-[5px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-foreground/25"
                            />
                            <LegCard
                              leg={ev.leg}
                              from={waypoints[ev.wpIndex - 1]}
                              to={waypoints[ev.wpIndex]}
                            />
                          </div>
                        ) : ev.leg ? (
                          <div className="relative ml-6 flex items-center gap-1.5 pl-6 pt-1 text-xs text-muted">
                            <span
                              aria-hidden
                              className="absolute -left-[5px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-foreground/25"
                            />
                            <Icon name="car" className="text-[10px] opacity-70" />
                            <span className="tabular-nums">
                              {Math.round(ev.leg.km)} km · ~{fmtDuration(ev.leg.minutes)} drive
                            </span>
                          </div>
                        ) : null}
                        <div className="relative py-1.5 pl-6">
                          <TimelineBullet
                            kind={ev.kind}
                            category={ev.category}
                            draft={ev.status === "draft"}
                            className="top-[16px]"
                          />
                          {ev.node}
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </section>
              ))}
              {days.length === 0 && (
                <div className="mt-6 pl-4">
                  <EmptyState
                    icon="compass"
                    title="Nothing matches your filters"
                    hint="No itinerary items match the active category or status filters."
                    action={
                      hiddenTypes.size > 0 || statusFilter !== "all" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => {
                            setHiddenTypes(new Set());
                            setStatusFilter("all");
                          }}
                        >
                          Show all items
                        </Button>
                      ) : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollFade>
        </div>

        {/* Right Pane (Desktop permanent split-screen, Mobile on-demand Map tab):
            Only mounted when visible so Leaflet always measures a real container! */}
        {(isDesktop || mobilePane === "map") && (
          <div className="h-[64vh] min-h-[420px] w-full lg:h-full lg:min-h-0 lg:min-w-0 lg:flex-1">
            <div className="h-full overflow-hidden rounded-2xl border border-border/80 shadow-sm">
              <ItineraryMapPane />
            </div>
          </div>
        )}
      </div>

      {/* Delete confirmation modal */}
      <Modal state={deleteState}>
        <Modal.Backdrop>
          <Modal.Container size="sm">
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>
                  Delete {pendingDelete ? `“${pendingDelete.label}”` : "this item"}?
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <p className="text-sm text-muted">
                  {pendingDelete?.k === "accommodations"
                    ? "This will permanently remove this stay (both check-in and check-out) and its costs. This action cannot be undone."
                    : "This will permanently remove the item from the trip and its costs. This action cannot be undone."}
                </p>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="ghost" onPress={deleteState.close}>
                  Cancel
                </Button>
                <Button variant="danger" isPending={deleteBusy} onPress={confirmDelete}>
                  Delete
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </div>
  );
}

/**
 * Scalable horizontal day jump strip: supports any number of trip days with
 * left/right scroll buttons, edge fades, mouse-wheel horizontal scrolling, and
 * auto-centering of the active day pill.
 */
function DayJumpStrip({
  days,
  activeDayKey,
  onJump,
}: {
  days: { key: string; date: string | null }[];
  activeDayKey: string | null;
  onJump: (dayKey: string) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const [canL, setCanL] = useState(false);
  const [canR, setCanR] = useState(false);

  const syncScroll = () => {
    const el = railRef.current;
    if (!el) return;
    const overflows = el.scrollWidth > el.clientWidth + 4;
    setCanL(overflows && el.scrollLeft > 4);
    setCanR(overflows && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    syncScroll();
    const t = window.setTimeout(syncScroll, 120);
    window.addEventListener("resize", syncScroll);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined" && railRef.current) {
      ro = new ResizeObserver(syncScroll);
      ro.observe(railRef.current);
    }
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", syncScroll);
      ro?.disconnect();
    };
  }, [days.length]);

  // Keep the active day pill scrolled into view when navigating days.
  useEffect(() => {
    if (!activeDayKey || !railRef.current) return;
    const btn = railRef.current.querySelector<HTMLElement>(
      `[data-day-pill="${CSS.escape(activeDayKey)}"]`
    );
    btn?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [activeDayKey]);

  const scrollByDir = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.6));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  return (
    <div className="relative shrink-0">
      <div
        ref={railRef}
        aria-label="Jump to day"
        onScroll={syncScroll}
        onWheel={(e) => {
          const el = railRef.current;
          if (!el || el.scrollWidth <= el.clientWidth + 4) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            el.scrollLeft += e.deltaY;
          }
        }}
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 scroll-smooth"
      >
        {days.map((d, idx) => {
          const shortDate = d.date
            ? new Date(d.date + "T00:00:00").toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
              })
            : "TBD";
          const isCurr = activeDayKey ? activeDayKey === d.key : idx === 0;
          return (
            <button
              key={d.key}
              data-day-pill={d.key}
              type="button"
              onClick={() => onJump(d.key)}
              className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                isCurr
                  ? "border-accent/45 bg-accent/10 font-semibold text-accent"
                  : "border-border/70 bg-surface text-muted hover:border-accent/30 hover:text-foreground"
              }`}
            >
              <span className="font-semibold">Day {idx + 1}</span>
              <span className="font-mono text-[11px] opacity-80">{shortDate}</span>
            </button>
          );
        })}
      </div>

      {canL && (
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center bg-gradient-to-r from-background via-background/90 to-transparent pr-4">
          <button
            type="button"
            aria-label="Scroll days left"
            onClick={() => scrollByDir(-1)}
            className="pointer-events-auto flex size-7 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-surface text-xs text-foreground shadow-sm transition-colors hover:border-accent/50 hover:text-accent"
          >
            <Icon name="chevronDown" className="rotate-90 text-[10px]" />
          </button>
        </div>
      )}

      {canR && (
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center bg-gradient-to-l from-background via-background/90 to-transparent pl-4">
          <button
            type="button"
            aria-label="Scroll days right"
            onClick={() => scrollByDir(1)}
            className="pointer-events-auto flex size-7 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-surface text-xs text-foreground shadow-sm transition-colors hover:border-accent/50 hover:text-accent"
          >
            <Icon name="chevronDown" className="-rotate-90 text-[10px]" />
          </button>
        </div>
      )}
    </div>
  );
}

/** OSRM road-trip card: one driving leg between two waypoints, with the
 *  route string and one-tap hand-off into Google / Apple / Waze. Hovering it
 *  highlights the matching polyline on the split-screen map (map-focus bus). */
function LegCard({ leg, from, to }: { leg: TravelLeg; from: RouteWaypoint; to: RouteWaypoint }) {
  const gmaps = `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=driving`;
  const apple = `https://maps.apple.com/?saddr=${from.lat},${from.lng}&daddr=${to.lat},${to.lng}&dirflg=d`;
  const waze = `https://www.waze.com/ul?ll=${to.lat},${to.lng}&navigate=yes`;
  const btn =
    "inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-xs text-muted no-underline transition-colors hover:border-accent/50 hover:text-accent";
  return (
    <div
      className="rounded-xl border border-border/80 bg-surface px-3 py-2 shadow-2xs transition-all hover:shadow-sm"
      style={{ borderLeft: "4px solid var(--cat-drive)" }}
      onMouseEnter={() =>
        setMapLegFocus({ fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng, fromLabel: from.name, toLabel: to.name })
      }
      onMouseLeave={() => setMapLegFocus(null)}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0 text-xs">
          <span className="font-semibold text-foreground">Road trip</span>
          <span className="text-muted"> · </span>
          <span className="text-muted">
            {leg.from} → {leg.to}
          </span>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {Math.round(leg.km)} km · ~{fmtDuration(leg.minutes)} drive
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <a href={gmaps} target="_blank" rel="noreferrer" title="Open in Google Maps" aria-label="Open in Google Maps" className={btn}>
            <Icon name="google" />
          </a>
          <a href={apple} target="_blank" rel="noreferrer" title="Open in Apple Maps" aria-label="Open in Apple Maps" className={btn}>
            <Icon name="apple" />
          </a>
          <a href={waze} target="_blank" rel="noreferrer" title="Navigate with Waze" aria-label="Navigate with Waze" className={btn}>
            <Icon name="waze" />
          </a>
        </div>
      </div>
    </div>
  );
}

const hhmm = (s?: string | null) => (s && s.length >= 16 ? s.slice(11, 16) : null);

/** Short time-zone label for an IANA zone ("EEST", "GMT") at a given date. */
function zoneAbbr(tz?: string | null, date?: string | null): string | null {
  if (!tz) return null;
  try {
    const d = date ? new Date(`${date}T12:00:00`) : new Date();
    const part = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      timeZoneName: "short",
    })
      .formatToParts(d)
      .find((p) => p.type === "timeZoneName");
    return part?.value ?? null;
  } catch {
    return null; // unknown/invalid zone — just show the time
  }
}

/** City part of an IANA zone ("Europe/Bucharest" → "Bucharest"). */
function zoneCity(tz?: string | null): string | null {
  if (!tz) return null;
  const i = tz.lastIndexOf("/");
  const city = (i >= 0 ? tz.slice(i + 1) : tz).replace(/_/g, " ").trim();
  return city || null;
}

/** UTC offset of a time zone at a given instant, in minutes. */
function tzOffsetMinutes(tz: string, instantMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const get = (t: string) =>
    Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUTC = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second")
  );
  return Math.round((asUTC - instantMs) / 60_000);
}

/** Flight duration in minutes: the printed duration when present, else
 *  derived from the departure/arrival wall-clock times + their time zones
 *  (so the boarding pass always shows how long the flight is). */
function flightDurationMin(f: Flight): number | null {
  if (f.duration_min && f.duration_min > 0) return f.duration_min;
  const dep = f.dep_time && f.dep_time !== "-" ? f.dep_time.slice(11, 16) : null;
  const arr = f.arr_time && f.arr_time !== "-" ? f.arr_time.slice(11, 16) : null;
  if (!dep || !arr || !f.flight_date) return null;
  const arrDate = f.arr_date || f.flight_date;
  const naiveDep = Date.parse(`${f.flight_date}T${dep}:00Z`);
  const naiveArr = Date.parse(`${arrDate}T${arr}:00Z`);
  if (Number.isNaN(naiveDep) || Number.isNaN(naiveArr)) return null;
  let depInstant = naiveDep;
  let arrInstant = naiveArr;
  // Two passes so DST offsets are evaluated at the corrected instants.
  for (let i = 0; i < 2; i++) {
    const depOff = f.dep_tz ? tzOffsetMinutes(f.dep_tz, depInstant) : 0;
    const arrOff = f.arr_tz ? tzOffsetMinutes(f.arr_tz, arrInstant) : 0;
    depInstant = naiveDep - depOff * 60_000;
    arrInstant = naiveArr - arrOff * 60_000;
  }
  const mins = Math.round((arrInstant - depInstant) / 60_000);
  return mins > 0 && mins < 60 * 36 ? mins : null;
}

const updatedLabel = (by?: string | null, at?: string | null) =>
  by && at
    ? `Updated by ${by} · ${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
    : null;

function FlightStatusChip({ flight: f }: { flight: Flight }) {
  if (!f.status) return null;
  const s = f.status.toLowerCase();
  if (s === "cancelled")
    return (
      <Chip size="sm" color="danger" variant="soft">
        Cancelled
      </Chip>
    );
  if (s === "diverted")
    return (
      <Chip size="sm" color="danger" variant="soft">
        Diverted
      </Chip>
    );
  if (Number(f.delay_min) > 0)
    return (
      <Chip size="sm" color="warning" variant="soft">
        Delayed {f.delay_min} min
      </Chip>
    );
  if (s === "landed")
    return (
      <Chip size="sm" variant="soft">
        Landed
      </Chip>
    );
  if (s === "active" || s === "en-route" || s === "enroute")
    return (
      <Chip size="sm" color="accent" variant="soft">
        En route
      </Chip>
    );
  return (
    <Chip size="sm" variant="soft">
      {(s === "scheduled" || s === "expected") ? "On schedule" : f.status}
    </Chip>
  );
}

function FlightCard({ flight: f, editHref, onStatusChange, onDelete, accent }: { flight: Flight; editHref?: string; onStatusChange?: (s: PlanStatus) => void; onDelete?: () => void; accent?: string }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  // Seed data uses "-" as a "time not booked yet" placeholder.
  const dep = f.dep_time && f.dep_time !== "-" ? f.dep_time : null;
  const arr = f.arr_time && f.arr_time !== "-" ? f.arr_time : null;
  const depEst = hhmm(f.dep_estimated);
  const arrEst = hhmm(f.arr_estimated);
  const depAct = hhmm(f.dep_actual);
  const arrAct = hhmm(f.arr_actual);
  const schedDep = hhmm(f.dep_sched);
  const schedArr = hhmm(f.arr_sched);
  // Only surface estimates/actuals that differ from the scheduled times.
  const showDepEst = depEst && depEst !== schedDep;
  const showArrEst = arrEst && arrEst !== schedArr;
  const hasLive = Boolean(depAct || arrAct || showDepEst || showArrEst);
  // Flight time in hh:mm (the confirmation's printed duration is already
  // time-zone aware) and the arrival-day shift for overnight legs.
  // Printed duration when available, else derived from dep/arr times + tz.
  const durationMin = flightDurationMin(f);
  const durationLabel = durationMin
    ? `${String(Math.floor(durationMin / 60)).padStart(2, "0")}:${String(durationMin % 60).padStart(2, "0")}`
    : null;
  const arrPlus = (() => {
    if (!f.arr_date || !f.flight_date) return null;
    const d = Math.round(
      (Date.parse(f.arr_date) - Date.parse(f.flight_date)) / 86_400_000
    );
    return d > 0 ? `${d}d` : null;
  })();
  const depZone = zoneAbbr(f.dep_tz, f.flight_date);
  const arrZone = zoneAbbr(f.arr_tz, f.arr_date || f.flight_date);
  const depCity = zoneCity(f.dep_tz);
  const arrCity = zoneCity(f.arr_tz);
  const logistics = [
    f.aircraft,
    f.dep_terminal && `Terminal ${f.dep_terminal}`,
    f.dep_gate && `Gate ${f.dep_gate}`,
    f.arr_gate && `Arr. gate ${f.arr_gate}`,
    f.arr_baggage && `Baggage ${f.arr_baggage}`,
  ].filter(Boolean);
  // Big-ticket IATA codes when the route names genuine uppercase IATA codes
  // (never false-matching lowercase substrings like "Departure" → "URE").
  const routeCodes = extractBoardingEndpoints(f.route);
  const resolvedRoute = useResolvedRoute(f.route);
  const [refCopied, setRefCopied] = useState(false);
  const copyRef = async () => {
    if (!f.booking_ref) return;
    try {
      await navigator.clipboard.writeText(f.booking_ref);
      setRefCopied(true);
      setTimeout(() => setRefCopied(false), 1500);
    } catch {
      /* clipboard blocked — the ref stays selectable */
    }
  };
  const passengerCount = f.assignments?.length || trip?.assigned_users?.length || 0;
  const stripe = accent ?? TIMELINE_STYLE.flight.color;
  // The whole boarding pass is the edit affordance now (the separate Edit
  // pill is gone): click/tap/Enter anywhere on the card opens the editor.
  // Inner controls (status select, copy-ref) stop propagation themselves.
  const openEditor = () => {
    if (editHref) window.location.assign(editHref);
  };
  return (
    <Card
      // `p-0! gap-0!` cancels HeroUI's default `.card { p-4; gap-3 }` so the
      // inner stubs' own padding is the only inset — same as TimelineAccordion,
      // otherwise the flight card is double-padded vs the other cards.
      className={`tl-card group overflow-hidden p-0! gap-0! ${editHref ? "cursor-pointer" : ""}`}
      // 4px category stripe on the left, hairline border in the bullet colour.
      style={{
        ...(accent
          ? { border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)` }
          : {}),
        borderLeft: `4px solid ${stripe}`,
      }}
      onClick={editHref ? openEditor : undefined}
      onKeyDown={
        editHref
          ? (e: React.KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openEditor();
              }
            }
          : undefined
      }
      role={editHref ? "link" : undefined}
      tabIndex={editHref ? 0 : undefined}
      aria-label={editHref ? `Edit flight ${f.code}` : undefined}
    >
      <div className="sm:grid sm:grid-cols-12">
        {/* ── Left ticket stub: flight identity, route, times ──
            `p-2.5 sm:p-3` matches the other timeline cards' content inset
            (accordion rows use px-2.5/px-3), so left edges line up across cards. */}
        <div className="flex flex-col gap-1.5 p-2.5 sm:col-span-7 sm:p-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted">
            Flight {f.code}
            {f.airline ? <span className="normal-case tracking-normal"> · {f.airline}</span> : null}
          </div>
          {routeCodes ? (
            <div className="flex items-center gap-2.5 font-mono text-2xl font-bold tracking-tight tabular-nums">
              <span>{routeCodes[0]}</span>
              <FontAwesomeIcon
                icon={TRIP_ICONS.arrowRight}
                className="text-sm opacity-70"
                style={{ color: stripe }}
              />
              <span>{routeCodes[1]}</span>
            </div>
          ) : null}
          {/* Full airport names when they can be resolved ("Edinburgh Airport
              (EDI) → …"), falling back to the raw route text. */}
          <p className={`text-sm text-muted ${routeCodes ? "" : "font-semibold"}`}>
            {resolvedRoute ?? f.route}
          </p>
          <p className="text-sm tabular-nums">
            {dep ? `dep ${dep}${depZone ? ` ${depZone}` : ""}${depCity ? ` (${depCity})` : ""}` : ""}
            {dep && arr ? " · " : ""}
            {arr ? `arr ${arr}${arrZone ? ` ${arrZone}` : ""}${arrCity ? ` (${arrCity})` : ""}${arrPlus ? ` (+${arrPlus})` : ""}` : ""}
            {!dep && !arr && !f.dep_sched && !f.arr_sched ? "times TBC" : ""}
            {!dep && !arr && (f.dep_sched || f.arr_sched)
              ? `${schedDep ? `dep ${schedDep}` : ""}${schedDep && schedArr ? " · " : ""}${schedArr ? `arr ${schedArr}` : ""}`
              : ""}
            {durationLabel ? (
              <span className="ml-2 inline-flex items-center gap-1 rounded-sm bg-foreground/6 px-2 py-0.5 text-xs font-medium tabular-nums text-foreground/80">
                <Icon name="stopwatch" className="text-[10px] opacity-70" />
                {durationLabel}
              </span>
            ) : null}
          </p>
          {hasLive && (
            <p className="text-sm text-muted">
              {(depAct || arrAct ? "actual" : "estimated") + ": "}
              {[
                depAct && `dep ${depAct}`,
                arrAct && `arr ${arrAct}`,
                !depAct && showDepEst && `dep ${depEst}`,
                !arrAct && showArrEst && `arr ${arrEst}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {logistics.length > 0 && (
            <p className="text-xs text-muted">{logistics.join(" · ")}</p>
          )}
          {f.schedule_note && (
            <p className="mt-1 rounded-md bg-warning/10 px-2 py-1 text-xs text-warning">
              <Icon name="warning" className="mr-1" /> {f.schedule_note}
            </p>
          )}
          {f.notes && <p className="text-xs text-muted">{f.notes}</p>}
          {f.last_checked && (
            <p className="text-[11px] text-muted/70">
              status checked{" "}
              {new Date(f.last_checked).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </div>

        {/* ── Right ticket stub, perforated divider: status, money, ref ── */}
        <div className="boarding-pass-divider mt-3 flex flex-col justify-between gap-3 bg-surface-secondary/40 p-2.5 sm:col-span-5 sm:mt-0 sm:p-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            <StatusSelect status={f.plan_status} onChange={onStatusChange} ariaLabel="Flight status" />
            <FlightStatusChip flight={f} />
            {onDelete && (
              <button
                type="button"
                aria-label={`Delete flight ${f.code}`}
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-xs text-muted/60 transition-colors hover:bg-danger/10 hover:text-danger"
              >
                <Icon name="trash" />
              </button>
            )}
            {/* No Edit pill here — the whole card opens the editor on click. */}
          </div>
          <div className="space-y-1 text-xs sm:text-right">
            <p className="text-sm font-semibold tabular-nums">{money(f.cost_ron, cur)}</p>
            {passengerCount > 0 && (
              <p className="flex items-center gap-1.5 sm:justify-end">
                <Icon name="users" className="opacity-60" />
                <span>
                  {passengerCount} passenger{passengerCount === 1 ? "" : "s"}
                </span>
              </p>
            )}
            {f.booking_ref && (
              <button
                type="button"
                // Don't bubble into the card's click-to-edit.
                onClick={(e) => {
                  e.stopPropagation();
                  void copyRef();
                }}
                title="Copy booking reference"
                className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-foreground/6"
              >
                <span>
                  Booking ref:{" "}
                  <span className="font-mono font-semibold">{f.booking_ref}</span>
                </span>
                <FontAwesomeIcon
                  icon={refCopied ? TRIP_ICONS.confirmed : TRIP_ICONS.copy}
                  className={`text-[10px] ${refCopied ? "text-success" : "opacity-50"}`}
                />
              </button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function CheckOutCard({ stay: a, editHref, onStatusChange, onDelete, accent, photoSlot }: { stay: Accommodation; editHref?: string; onStatusChange?: (s: PlanStatus) => void; onDelete?: () => void; accent?: string; photoSlot?: ReactNode }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
    // Hovering the card pulses this stay's pin on the split-screen map and
    // shows its name in a label beside the pin.
    <div
      onMouseEnter={() =>
        a.lat != null &&
        a.lng != null &&
        setMapItemFocus({
          entity: "accommodations",
          id: a.id,
          lat: a.lat,
          lng: a.lng,
          label: a.name,
        })
      }
      onMouseLeave={() => setMapItemFocus(null)}
    >
    <TimelineAccordion
      accent={accent}
      category={{ label: "Check out" }}
      title={a.name}
      subtitle={a.location}
      editHref={editHref}
      onDelete={onDelete}
      chips={
        <>
          <Chip size="sm" variant="soft">
            moving day
          </Chip>
          {a.check_out_time && (
            <Chip size="sm" variant="soft">
              by {a.check_out_time}
            </Chip>
          )}
          <StatusSelect status={a.plan_status} onChange={onStatusChange} ariaLabel="Stay status" />
        </>
      }
      image={a.image_url}
      imageCredit="Photo: Booking.com"
      photoSlot={photoSlot}
      updated={updatedLabel(a.updated_by, a.updated_at)}
    >
      {a.address && <p className="text-sm text-muted">{a.address}</p>}
      {a.notes && <p className="mt-1 text-sm">{a.notes}</p>}
      {a.details && <p className="mt-1 text-sm text-muted">{a.details}</p>}
    </TimelineAccordion>
    </div>
  );
}

function CheckInCard({ stay: a, editHref, onStatusChange, onDelete, accent, photoSlot }: { stay: Accommodation; editHref?: string; onStatusChange?: (s: PlanStatus) => void; onDelete?: () => void; accent?: string; photoSlot?: ReactNode }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
    // Hovering the card pulses this stay's pin on the split-screen map and
    // shows its name in a label beside the pin.
    <div
      onMouseEnter={() =>
        a.lat != null &&
        a.lng != null &&
        setMapItemFocus({
          entity: "accommodations",
          id: a.id,
          lat: a.lat,
          lng: a.lng,
          label: a.name,
        })
      }
      onMouseLeave={() => setMapItemFocus(null)}
    >
    <TimelineAccordion
      accent={accent}
      category={{ label: "Check in" }}
      title={a.name}
      subtitle={a.location}
      editHref={editHref}
      onDelete={onDelete}
      chips={
        <>
          <Chip size="sm" variant="soft">
            {NIGHT_LABEL(a.nights)}
          </Chip>
          {a.check_in_time && (
            <Chip size="sm" variant="soft">
              from {a.check_in_time}
            </Chip>
          )}
          <StatusSelect status={a.plan_status} onChange={onStatusChange} ariaLabel="Stay status" />
        </>
      }
      image={a.image_url}
      imageCredit="Photo: Booking.com"
      photoSlot={photoSlot}
      updated={updatedLabel(a.updated_by, a.updated_at)}
    >
      {a.address && <p className="text-sm text-muted">{a.address}</p>}
      {a.notes && <p className="mt-1 text-sm">{a.notes}</p>}
      {a.details && <p className="mt-1 text-sm text-muted">{a.details}</p>}
      <p className="mt-2 text-sm font-semibold">{money(a.cost_ron, cur)}</p>
      {a.booking_url && (
        <a
          href={a.booking_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-block text-sm text-accent underline"
        >
          Booking site ↗
        </a>
      )}
    </TimelineAccordion>
    </div>
  );
}

function ActivityCard({
  activity: act,
  stay,
  editHref,
  onStatusChange,
  onDelete,
  accent,
  photoSlot,
}: {
  activity: Activity;
  stay: Accommodation | null;
  editHref?: string;
  onStatusChange?: (s: PlanStatus) => void;
  onDelete?: () => void;
  accent?: string;
  photoSlot?: ReactNode;
}) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
    // Hovering the card pulses this activity's pin on the split-screen map
    // and shows its name in a label beside the pin.
    <div
      onMouseEnter={() =>
        act.lat != null &&
        act.lng != null &&
        setMapItemFocus({
          entity: "activities",
          id: act.id,
          lat: act.lat,
          lng: act.lng,
          label: act.title,
        })
      }
      onMouseLeave={() => setMapItemFocus(null)}
    >
    <TimelineAccordion
      accent={accent}
      category={{ label: act.category || "activity" }}
      title={act.title}
      chips={
        <>
          {act.activity_time && (
            <Chip size="sm" variant="soft">
              {act.activity_time}
            </Chip>
          )}
          <StatusSelect status={act.plan_status} onChange={onStatusChange} ariaLabel="Activity status" />
        </>
      }
      editHref={editHref}
      onDelete={onDelete}
      image={act.image_url}
      photoSlot={photoSlot}
      imageCredit={
        act.source_url ? (
          <>
            Photo via Wikipedia / Wikimedia Commons ·{" "}
            <a
              href={act.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline"
            >
              read more ↗
            </a>
          </>
        ) : (
          "Photo via Wikipedia / Wikimedia Commons"
        )
      }
      updated={updatedLabel(act.updated_by, act.updated_at)}
    >
      {act.description && <p className="text-sm text-muted">{act.description}</p>}
      {act.details && <p className="mt-2 text-sm">{act.details}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {stay && (
          <Chip size="sm" variant="soft">
            <Icon name="bed" className="mr-1" /> while staying at {stay.name}
          </Chip>
        )}
        {Number(act.cost_ron) > 0 && (
          <span className="text-xs font-semibold">{money(act.cost_ron, cur)}</span>
        )}
      </div>
    </TimelineAccordion>
    </div>
  );
}
function TransportCard({ transport: t, editHref, onStatusChange, onDelete, accent }: { transport: Transport; editHref?: string; onStatusChange?: (s: PlanStatus) => void; onDelete?: () => void; accent?: string }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  const assigned = (t.assignments ?? [])
    .map((a) => `${a.fullName} (${money(a.cost_ron, cur)})`)
    .join(" · ");
  return (
    <TimelineAccordion
      accent={accent}
      category={{ label: t.category || "transport" }}
      editHref={editHref}
      onDelete={onDelete}
      title={t.title}
      chips={
        <>
          <Chip size="sm" variant="soft">
            {money(t.cost_ron, cur)}
          </Chip>
          <StatusSelect status={t.plan_status} onChange={onStatusChange} ariaLabel="Transport status" />
        </>
      }
      image={t.image_url}
      updated={updatedLabel(t.updated_by, t.updated_at)}
    >
      {t.description && <p className="text-sm text-muted">{t.description}</p>}
      {t.details && <p className="mt-2 text-sm">{t.details}</p>}
      {t.notes && <p className="mt-1 text-sm text-muted">{t.notes}</p>}
      {assigned && (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted/80">
          <Icon name="car" /> {assigned}
        </div>
      )}
    </TimelineAccordion>
  );
}
