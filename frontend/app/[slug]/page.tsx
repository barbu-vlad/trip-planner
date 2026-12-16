"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, Card, Chip } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useTripData } from "@/lib/useTripData";
import { useTrip } from "@/lib/trip";
import { useAuth } from "@/lib/auth";
import { TimelineAccordion } from "@/components/TimelineAccordion";
import { TimelineBullet, bulletMeta, chipTint, TIMELINE_STYLE } from "@/components/TimelineBullet";
import EditLink from "@/components/EditLink";
import { PhotoSlot } from "@/components/PhotoSlot";
import { ChatAssistant } from "@/components/ChatAssistant";
import { ShareModal } from "@/components/ShareModal";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { EmptyState } from "@/components/EmptyState";
import { StatusSelect, type PlanStatus } from "@/components/StatusSelect";
import { api } from "@/lib/api";
import { useStatusFilter, passesStatusFilter, setStatusFilter } from "@/lib/statusFilter";
import { usePendingFocus, takePendingFocus } from "@/lib/focusBus";
import Reveal from "@/components/Reveal";
import { fmtDate, money, tripDateLabel } from "@/lib/types";
import type { Accommodation, Activity, Flight, Transport } from "@/lib/types";
import { Icon, type IconName } from "@/components/Icon";
import { useRouteLegs, fmtDuration, type TravelLeg } from "@/lib/useRouteLegs";
import { useResolvedRoute } from "@/lib/useResolvedRoute";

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
  /** Same-day sequence within the entity (drag & drop rewrites it). */
  sortOrder?: number | null;
};

/** Date column per entity — the field drag & drop rewrites when an event
 *  moves to another day. Accommodations are absent on purpose: their
 *  check-in/check-out pair can't be dragged as one unit. */
const DATE_FIELD: Record<string, string> = {
  activities: "activity_date",
  transports: "transport_date",
  flights: "flight_date",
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
  `inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-all ${
    active
      ? "bg-accent text-accent-foreground shadow-md shadow-accent/25"
      : "bg-foreground/[0.05] hover:bg-foreground/[0.1] dark:bg-foreground/[0.08] dark:hover:bg-foreground/[0.14]"
  }`;

export default function ItineraryPage() {
  const { accommodations, flights, transports, activities, loading, error, refresh } = useTripData();
  const { trip, slug, loading: tripsLoading } = useTrip();
  const { user, canEdit } = useAuth();
  const editable = canEdit(slug);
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

  // ---- Timeline drag & drop (editors only) — pointer events ------------
  // One gesture system for mouse AND touch: on desktop, press and drag
  // anywhere on a card; on touch, press & hold (~0.3 s) picks the card up
  // (a normal swipe keeps scrolling). Dropping on another event of the
  // SAME entity rewrites the sort_order sequence within that day; dropping
  // on another day also moves the item's date. Stays are excluded
  // (check-in/check-out pair). The API lists items by sort_order, so the
  // re-sequenced values are exactly what the next render shows.
  type DragState = {
    entity: string;
    itemId: number;
    fromId: string;
    dx: number;
    dy: number;
    overId: string | null;
    overPos: "before" | "after";
  };
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const gestureRef = useRef<{
    ev: { id: string; entity?: string; itemId?: number };
    startX: number;
    startY: number;
    pointerType: string;
    timer: number;
    active: boolean;
  } | null>(null);
  const clickSuppressRef = useRef(false);

  // One-time reordering tip (editors), dismissed per browser.
  const [hintDismissed, setHintDismissed] = useState(true);
  useEffect(() => {
    try {
      setHintDismissed(localStorage.getItem("itin-dnd-hint") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const dismissHint = () => {
    setHintDismissed(true);
    try {
      localStorage.setItem("itin-dnd-hint", "1");
    } catch {
      /* ignore */
    }
  };

  const setDragBoth = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  /** The event under the pointer (same entity only), plus before/after. */
  const findOver = (x: number, y: number, entity: string, fromId: string) => {
    for (const el of document.elementsFromPoint(x, y)) {
      const host = (el as HTMLElement).closest?.("[data-ev-id]");
      if (!host) continue;
      const id = host.getAttribute("data-ev-id")!;
      if (id === fromId || host.getAttribute("data-entity") !== entity) return null;
      const r = host.getBoundingClientRect();
      return {
        id,
        pos: (y < r.top + r.height / 2 ? "before" : "after") as "before" | "after",
      };
    }
    return null;
  };

  // While a card is lifted, touch moves must not scroll the page.
  const blockTouch = (e: TouchEvent) => {
    if (dragRef.current) e.preventDefault();
  };

  const endGesture = () => {
    const g = gestureRef.current;
    if (g?.timer) window.clearTimeout(g.timer);
    gestureRef.current = null;
    window.removeEventListener("pointermove", onWinMove);
    window.removeEventListener("pointerup", onWinUp);
    window.removeEventListener("pointercancel", onWinCancel);
    window.removeEventListener("touchmove", blockTouch, true);
  };

  const onWinMove = (e: PointerEvent) => {
    const g = gestureRef.current;
    if (!g || !g.ev.entity || g.ev.itemId == null) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.active) {
      const moved = Math.hypot(dx, dy);
      // Touch: movement before the hold fires means the user is scrolling.
      if (g.pointerType !== "mouse" && moved > 10) return endGesture();
      // Mouse: a few px of movement starts the drag (clicks stay clicks).
      if (g.pointerType === "mouse" && moved < 6) return;
      g.active = true;
      try {
        navigator.vibrate?.(10);
      } catch {
        /* ignore */
      }
    }
    const over = findOver(e.clientX, e.clientY, g.ev.entity, g.ev.id);
    setDragBoth({
      entity: g.ev.entity,
      itemId: g.ev.itemId,
      fromId: g.ev.id,
      dx,
      dy,
      overId: over?.id ?? null,
      overPos: over?.pos ?? "before",
    });
  };

  const onWinUp = () => {
    const g = gestureRef.current;
    const d = dragRef.current;
    if (g?.active && d?.overId) {
      // Swallow the click that would otherwise follow the drag.
      clickSuppressRef.current = true;
      window.setTimeout(() => {
        clickSuppressRef.current = false;
      }, 400);
      const host = document.querySelector(`[data-ev-id="${CSS.escape(d.overId)}"]`);
      const overEntity = host?.getAttribute("data-entity") || undefined;
      const overItemId = host ? Number(host.getAttribute("data-item-id")) : NaN;
      const dayDate = host?.getAttribute("data-day-date") || null;
      if (overEntity && Number.isFinite(overItemId))
        void moveEvent({ entity: d.entity, itemId: d.itemId }, dayDate, overEntity, overItemId);
    }
    setDragBoth(null);
    endGesture();
  };

  const onWinCancel = () => {
    setDragBoth(null);
    endGesture();
  };

  const startDragGesture = (
    e: React.PointerEvent,
    ev: { id: string; entity?: string; itemId?: number }
  ) => {
    if (!editable || !ev.entity || ev.itemId == null || !DATE_FIELD[ev.entity]) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (gestureRef.current) return;
    gestureRef.current = {
      ev,
      startX: e.clientX,
      startY: e.clientY,
      pointerType: e.pointerType,
      timer: 0,
      active: false,
    };
    if (e.pointerType !== "mouse") {
      // Press & hold picks the card up; a quick tap stays a tap.
      gestureRef.current.timer = window.setTimeout(() => {
        const g = gestureRef.current;
        if (!g || !g.ev.entity || g.ev.itemId == null) return;
        g.active = true;
        try {
          navigator.vibrate?.(10);
        } catch {
          /* ignore */
        }
        setDragBoth({
          entity: g.ev.entity,
          itemId: g.ev.itemId,
          fromId: g.ev.id,
          dx: 0,
          dy: 0,
          overId: null,
          overPos: "before",
        });
      }, 320);
    }
    window.addEventListener("pointermove", onWinMove);
    window.addEventListener("pointerup", onWinUp);
    window.addEventListener("pointercancel", onWinCancel);
    window.addEventListener("touchmove", blockTouch, true);
  };

  const moveEvent = async (
    source: { entity: string; itemId: number },
    targetDayDate: string | null,
    targetEntity: string,
    targetItemId?: number
  ) => {
    if (source.entity !== targetEntity) return;
    const field = DATE_FIELD[source.entity];
    if (!field || !slug) return;
    type LooseItem = { id: number; sort_order?: number | null; [k: string]: unknown };
    const all = (
      source.entity === "activities" ? activities
      : source.entity === "transports" ? transports
      : flights
    ) as unknown as LooseItem[];
    const item = all.find((i) => i.id === source.itemId);
    if (!item) return;
    // Items that will live on the target day after the move (the dragged
    // one included), in their current visual order.
    const onDay = (it: LooseItem) =>
      (it.id === source.itemId ? targetDayDate : (it[field] as string | null | undefined) ?? null) === targetDayDate;
    const others = all
      .filter((it) => it.id !== source.itemId && onDay(it))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id);
    // Insert the dragged item just before the drop target (or at the end).
    const tIdx =
      targetItemId != null ? others.findIndex((it) => it.id === targetItemId) : -1;
    const seq = [...others];
    seq.splice(tIdx === -1 ? seq.length : tIdx, 0, item);
    // Re-sequence the day (10, 20, …) and patch only what changed.
    const updates: Promise<unknown>[] = [];
    seq.forEach((it, idx) => {
      const patch: Record<string, unknown> = {};
      const newOrder = (idx + 1) * 10;
      if (it.sort_order !== newOrder) patch.sort_order = newOrder;
      if (it.id === source.itemId && ((it[field] as string | null | undefined) ?? null) !== targetDayDate)
        patch[field] = targetDayDate;
      if (Object.keys(patch).length)
        updates.push(api.update(`/trips/${slug}/${source.entity}`, it.id, patch));
    });
    try {
      await Promise.all(updates);
      refresh();
    } catch {
      /* keep the previous state; the timeline re-renders from the data */
    }
  };

  // Photo quick-upload from the empty-photo placeholder on stay/activity
  // cards (flights & transports intentionally have no slot).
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
        />
      ),
    });
  }

  events.sort((x, y) => {
    if (x.date === y.date) {
      // Same day: the fixed category slot first (flight → checkout →
      // activity → check-in → flight), then the stored sort_order — the
      // sequence drag & drop on the timeline rewrites.
      if (x.order !== y.order) return x.order - y.order;
      return (x.sortOrder ?? 0) - (y.sortOrder ?? 0);
    }
    if (!x.date) return 1;
    if (!y.date) return -1;
    return x.date.localeCompare(y.date);
  });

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

  const stats: { icon: IconName; label: string; value: number }[] = [
    { icon: "calendar", label: "Days", value: dayCount },
    { icon: "bed", label: "Stays", value: accommodations.length },
    { icon: "car", label: "Transports", value: transports.length },
    { icon: "pin", label: "Activities", value: activities.length },
    { icon: "plane", label: "Flights", value: flights.length },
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

  return (
    <div className="flex flex-col gap-8">
      {/* ---------- Hero ---------- */}
      <Reveal>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">
            {trip ? tripDateLabel(trip) : ""}
          </p>
          <h1 className="font-display text-4xl font-bold leading-tight sm:text-5xl">
            {trip?.title || "Trip"}{" "}
            {trip?.subtitle && <span className="text-gradient">{trip.subtitle}</span>}
          </h1>
          {chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              {chips.map((c) => (
                <span
                  key={c.text}
                  className="glass inline-flex items-center gap-1.5 rounded-full px-3 py-1"
                >
                  <Icon name={c.icon} /> {c.text}
                </span>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-muted">
              Day-by-day timeline — flights, stays and activities sorted by date.
              Tap a card to expand its photo and details.
            </p>
            {editable && slug && <ShareModal slug={slug} />}
          </div>
        </div>
      </Reveal>

      {/* ---------- Stat cards ----------
          Each card gets a different corner-tint shade (cycled deterministically
          so the row looks varied without random hydration flicker). */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s, i) => {
          const tint = STAT_TINT[s.icon] ?? TIMELINE_STYLE.day.color;
          return (
            <Reveal key={s.label} delay={i * 70}>
              <div
                className="stat-card group flex items-center gap-3 rounded-3xl p-4 sm:gap-3.5 sm:p-5"
                style={{ "--orb": tint } as CSSProperties}
              >
                <span
                  className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl text-lg ring-1 ring-inset ring-foreground/10 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-110 sm:size-12 sm:text-xl"
                  style={{
                    backgroundColor: `color-mix(in oklab, ${tint} 12%, transparent)`,
                    color: tint,
                  }}
                >
                  <Icon name={s.icon} />
                </span>
                <span className="relative flex flex-col leading-tight">
                  <span className="font-display text-xl font-bold tracking-tight sm:text-2xl">
                    {s.value}
                  </span>
                  <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {s.label}
                  </span>
                </span>
              </div>
            </Reveal>
          );
        })}
      </div>

      {/* ---------- Type filter ----------
          One toggle chip per event category; tapping hides/shows that kind
          of card across the whole timeline. */}
      <Reveal>
        <div
          role="group"
          aria-label="Filter timeline by type"
          className="flex flex-wrap items-center gap-1.5"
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
                title="Click to toggle · Alt+click (or long-press) to show only this"
                className={filterChipCls(active)}
              >
                <Icon name={tf.icon} /> {tf.label}
              </button>
            );
          })}
          {hiddenTypes.size > 0 && (
            <button
              type="button"
              onClick={() => setHiddenTypes(new Set())}
              className="cursor-pointer rounded-full px-3 py-1.5 text-sm font-medium text-accent transition-colors hover:bg-accent/10"
            >
              Show all
            </button>
          )}
        </div>
      </Reveal>

      {/* ---------- Status filter (draft / confirmed) — global store ---------- */}
      <Reveal>
        <StatusFilterChips className="-mt-4" />
      </Reveal>

      {/* ---------- Timeline ----------
          One section per day. The date pill is a direct child of the section
          and `sticky`, so it pins under the site header while that day's
          events scroll past; the pulse node marks the day on the rail. */}
      {editable && !hintDismissed && (
        <Reveal>
          <div className="glass mb-1 ml-1 flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs text-muted">
            <Icon name="route" className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              Tip: drag a card to reorder it — drop it on another day to move its date.
              <span className="hidden sm:inline"> On touch screens, press &amp; hold a card.</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss tip"
              onClick={dismissHint}
              className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-foreground/8 hover:text-foreground"
            >
              <Icon name="xmark" className="text-[10px]" />
            </button>
          </div>
        </Reveal>
      )}
      <div className="relative ml-1 flex flex-col border-l-2 border-foreground/10">
        {/* Gradient rail: a thin strip laid over the container's left border */}
        <span
          aria-hidden
          className="timeline-rail absolute -left-[2px] top-0 bottom-0 w-[2px]"
        />
        {days.map((day) => (
          <section key={day.key} className="relative">
            {/* Day node on the rail — calendar bullet, like the timeline
                reference's version markers. */}
            <TimelineBullet kind="day" className="top-[26px]" />
            <h2 className="glass sticky top-[74px] z-10 ml-6 mt-6 inline-flex w-fit items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-foreground/80 shadow-sm">
              {day.label}
              <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-accent">
                {day.events.length} {day.events.length === 1 ? "item" : "items"}
              </span>
            </h2>
            {day.events.map((ev) => {
              const canDrag =
                editable && !!ev.entity && ev.itemId != null && !!DATE_FIELD[ev.entity];
              const isDragged = drag?.fromId === ev.id;
              const isOver = !!drag && drag.overId === ev.id && drag.entity === ev.entity;
              return (
                <div
                  key={ev.id}
                  id={ev.entity && ev.itemId != null ? `item-${ev.entity}:${ev.itemId}` : undefined}
                  data-ev-id={ev.id}
                  data-entity={ev.entity}
                  data-item-id={ev.itemId}
                  data-day-date={day.date ?? ""}
                  onPointerDown={(e) => startDragGesture(e, ev)}
                  onClickCapture={(e) => {
                    // Eat the click that follows a drag so cards don't open.
                    if (clickSuppressRef.current) {
                      e.preventDefault();
                      e.stopPropagation();
                      clickSuppressRef.current = false;
                    }
                  }}
                  className={`relative rounded-2xl ${canDrag ? "cursor-grab active:cursor-grabbing" : ""}`}
                  style={
                    isDragged
                      ? {
                          transform: `translate(${drag.dx}px, ${drag.dy}px) scale(1.02) rotate(0.4deg)`,
                          position: "relative",
                          zIndex: 60,
                          opacity: 0.96,
                          touchAction: "none",
                          boxShadow: "0 18px 40px -12px rgb(0 0 0 / 0.35)",
                        }
                      : undefined
                  }
                >
                  {/* Insertion indicator at the drop position. */}
                  {isOver && drag.overPos === "before" && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -top-1 left-8 right-0 h-[3px] rounded-full bg-accent shadow-[0_0_8px] shadow-accent/60"
                    />
                  )}
                  {isOver && drag.overPos === "after" && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -bottom-1 left-8 right-0 h-[3px] rounded-full bg-accent shadow-[0_0_8px] shadow-accent/60"
                    />
                  )}
                  {/* Driving connector between the previous stop and this card
                      (road distance + estimated time, same OSRM data as the map) */}
                  {ev.leg && (
                    <Reveal className="relative ml-6 flex items-center gap-1.5 pl-6 pt-1 text-xs text-muted">
                      <span
                        aria-hidden
                        className="absolute -left-[5px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-foreground/20"
                      />
                      <Icon name="car" className="text-[10px] opacity-70" />
                      <span className="tabular-nums">
                        {Math.round(ev.leg.km)} km · ~{fmtDuration(ev.leg.minutes)} drive
                      </span>
                    </Reveal>
                  )}
                  <Reveal className="relative py-2 pl-6">
                    {/* Category bullet on the rail — icon + tint = entry type;
                        amber outline when the item is still a draft. */}
                    <TimelineBullet
                      kind={ev.kind}
                      category={ev.category}
                      draft={ev.status === "draft"}
                      className="top-[18px]"
                    />
                    {ev.node}
                  </Reveal>
                </div>
              );
            })}
          </section>
        ))}
        {days.length === 0 && (
          <Reveal className="mt-6">
            <EmptyState
              icon="compass"
              title="Nothing to show yet"
              hint="No entries match the current filters — turn some types back on."
              action={
                hiddenTypes.size > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => setHiddenTypes(new Set())}
                  >
                    Show all
                  </Button>
                ) : undefined
              }
            />
          </Reveal>
        )}
      </div>

      {/* Floating booking assistant (editors only — checks permissions itself). */}
      <ChatAssistant onChanged={refresh} />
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

function FlightCard({ flight: f, editHref, onStatusChange, accent }: { flight: Flight; editHref?: string; onStatusChange?: (s: PlanStatus) => void; accent?: string }) {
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
  const durationLabel =
    f.duration_min && f.duration_min > 0
      ? `${String(Math.floor(f.duration_min / 60)).padStart(2, "0")}:${String(f.duration_min % 60).padStart(2, "0")}`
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
  return (
    <Card
      className="tl-card group overflow-hidden"
      // Hairline border in the timeline bullet's colour.
      style={
        accent
          ? { border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)` }
          : undefined
      }
    >
      {/* Category label — text-only Chip tinted in the flight colour; the
          plane icon lives on the timeline bullet (no duplication). */}
      <div className="mb-2">
        <Chip
          size="sm"
          variant="soft"
          className={accent ? "border" : undefined}
          style={accent ? chipTint(accent) : undefined}
        >
          Flight
        </Chip>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-display text-base font-semibold">{f.code}</span>
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          <StatusSelect status={f.plan_status} onChange={onStatusChange} ariaLabel="Flight status" />
          <FlightStatusChip flight={f} />
          <Chip size="sm" color="accent" variant="soft">
            {f.airline}
          </Chip>
          {editHref && <EditLink href={editHref} />}
        </span>
      </div>
      {/* Full airport names when they can be resolved ("Edinburgh Airport
          (EDI) → …"), falling back to the raw route text. */}
      <p className="mt-1 text-sm text-muted">{useResolvedRoute(f.route) ?? f.route}</p>
      <p className="text-sm">
        {dep ? `dep ${dep}${depZone ? ` ${depZone}` : ""}${depCity ? ` (${depCity})` : ""}` : ""}
        {dep && arr ? " · " : ""}
        {arr ? `arr ${arr}${arrZone ? ` ${arrZone}` : ""}${arrCity ? ` (${arrCity})` : ""}${arrPlus ? ` (+${arrPlus})` : ""}` : ""}
        {!dep && !arr && !f.dep_sched && !f.arr_sched ? "times TBC" : ""}
        {!dep && !arr && (f.dep_sched || f.arr_sched)
          ? `${schedDep ? `dep ${schedDep}` : ""}${schedDep && schedArr ? " · " : ""}${schedArr ? `arr ${schedArr}` : ""}`
          : ""}
        {durationLabel ? (
          <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-foreground/6 px-2 py-0.5 text-xs font-medium tabular-nums text-foreground/80">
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
      <p className="text-sm font-semibold">
        {money(f.cost_ron, cur)}
        {(() => {
          const n = f.assignments?.length || trip?.assigned_users?.length || 0;
          return n > 0 ? ` (${n} person${n === 1 ? "" : "s"})` : "";
        })()}
        {f.booking_ref ? ` · ref ${f.booking_ref}` : ""}
      </p>
      {f.notes && <p className="text-xs text-muted">{f.notes}</p>}
      {f.last_checked && (
        <p className="mt-1 text-[11px] text-muted/70">
          status checked{" "}
          {new Date(f.last_checked).toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      )}
    </Card>
  );
}

function CheckOutCard({ stay: a, editHref, onStatusChange, accent, photoSlot }: { stay: Accommodation; editHref?: string; onStatusChange?: (s: PlanStatus) => void; accent?: string; photoSlot?: ReactNode }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
    <TimelineAccordion
      accent={accent}
      category={{ label: "Check out" }}
      title={a.name}
      subtitle={a.location}
      editHref={editHref}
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
  );
}

function CheckInCard({ stay: a, editHref, onStatusChange, accent, photoSlot }: { stay: Accommodation; editHref?: string; onStatusChange?: (s: PlanStatus) => void; accent?: string; photoSlot?: ReactNode }) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
    <TimelineAccordion
      accent={accent}
      category={{ label: "Check in" }}
      title={a.name}
      subtitle={a.location}
      editHref={editHref}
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
  );
}

function ActivityCard({
  activity: act,
  stay,
  editHref,
  onStatusChange,
  accent,
  photoSlot,
}: {
  activity: Activity;
  stay: Accommodation | null;
  editHref?: string;
  onStatusChange?: (s: PlanStatus) => void;
  accent?: string;
  photoSlot?: ReactNode;
}) {
  const { trip } = useTrip();
  const cur = trip?.currency || "RON";
  return (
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
  );
}
function TransportCard({ transport: t, editHref, onStatusChange, accent }: { transport: Transport; editHref?: string; onStatusChange?: (s: PlanStatus) => void; accent?: string }) {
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
