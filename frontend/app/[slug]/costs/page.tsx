"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button, Card, Input, InputGroup, Label, ListBox, ListBoxItem, Modal,
  Select, Tabs, TextArea, TextField, toast, useOverlayState,
} from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import Reveal from "@/components/Reveal";
import PhotoField from "@/components/PhotoField";
import { PhotoSlot } from "@/components/PhotoSlot";
import AssetImage from "@/components/AssetImage";
import { Icon, type IconName } from "@/components/Icon";
import { useTripData } from "@/lib/useTripData";
import { useTrip } from "@/lib/trip";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { currencySymbol, fmtDate, money } from "@/lib/types";
import type { Accommodation, Activity, Flight, Transport, ItemAssignment, ItemPayer, AssignedUser } from "@/lib/types";
import { useRates, convert } from "@/lib/rates";
import { ChatAssistant } from "@/components/ChatAssistant";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { StatusSelect, type PlanStatus } from "@/components/StatusSelect";
import { DateTimeField, TimeOnlyField } from "@/components/DateField";
import { EmptyState } from "@/components/EmptyState";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { SharedElementTransition } from "react-aria-components";
import { TIMELINE_STYLE } from "@/components/TimelineBullet";
import { useResolvedRoute } from "@/lib/useResolvedRoute";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import dynamic from "next/dynamic";

const MapPicker = dynamic(() => import("@/components/MapPicker"), {
  ssr: false,
  loading: () => <div className="h-[320px] animate-pulse rounded-lg bg-muted/20" />,
});

type Kind = "accommodations" | "flights" | "transports" | "activities";
type Item = Accommodation | Flight | Transport | Activity;

export default function CostsPage() {
  const { accommodations, flights, transports, activities, loading, error, refresh } = useTripData();
  const { user, canEdit } = useAuth();
  const { trip, slug, loading: tripsLoading } = useTrip();
  const rates = useRates();
  const editable = canEdit(slug);
  // Participants = users assigned to the trip (no stored field anymore).
  const participants = trip?.assigned_users?.length || 4;
  const cur = trip?.currency || "RON";
  const fmt = (v: number | string | null | undefined) => money(v, cur);
  const [editing, setEditing] = useState<Item | null>(null);
  const [kind, setKind] = useState<Kind>("accommodations");
  const [isOpen, setIsOpen] = useState(false);
  const modalState = useOverlayState({ isOpen, onOpenChange: setIsOpen });

  // Delete confirmation (HeroUI modal) — every destructive delete goes
  // through requestDelete → confirmDelete; nothing is deleted directly.
  const [pendingDelete, setPendingDelete] = useState<{
    k: string;
    id: number;
    label: string;
    fromEditor?: boolean;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteState = useOverlayState({
    isOpen: deleteOpen,
    onOpenChange: (open: boolean) => {
      setDeleteOpen(open);
      if (!open) setPendingDelete(null);
    },
  });

  const requestDelete = (k: string, id: number, label: string, fromEditor = false) => {
    setPendingDelete({ k, id, label, fromEditor });
    deleteState.open();
  };

  // Draft ⇄ confirmed by hand (the payer flow confirms automatically).
  const changeStatus = async (k: Kind, id: number, label: string, status: PlanStatus) => {
    try {
      await api.update(`/trips/${slug}/${k}`, id, { plan_status: status });
      refresh();
      toast(`"${label}" ${status}`, { variant: "success" });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not change status", { variant: "danger" });
    }
  };

  // Quick photo upload from the empty-photo placeholder on stay/activity
  // cards (flights & transports intentionally have no slot).
  const uploadPhoto =
    (kind: "accommodations" | "activities", id: number, label: string) =>
    async (url: string) => {
      try {
        await api.update(`/trips/${slug}/${kind}`, id, { image_url: url });
        refresh();
        toast(`Photo added to "${label}"`, { variant: "success" });
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not save photo", { variant: "danger" });
      }
    };

  // Global draft/confirmed filter — shared with the itinerary and the map.
  // All four lists are sorted chronologically so left-to-right grids follow trip order!
  const statusFilter = useStatusFilter();
  const visAccommodations = useMemo(
    () =>
      accommodations
        .filter((a) => passesStatusFilter(a.plan_status, statusFilter))
        .sort(
          (a, b) =>
            (a.check_in || "9999").localeCompare(b.check_in || "9999") ||
            (a.check_out || "9999").localeCompare(b.check_out || "9999") ||
            a.id - b.id
        ),
    [accommodations, statusFilter]
  );
  const visFlights = useMemo(
    () =>
      flights
        .filter((f) => passesStatusFilter(f.plan_status, statusFilter))
        .sort(
          (a, b) =>
            (a.flight_date || "9999").localeCompare(b.flight_date || "9999") ||
            (a.dep_time || "").localeCompare(b.dep_time || "") ||
            a.id - b.id
        ),
    [flights, statusFilter]
  );
  const visTransports = useMemo(
    () =>
      transports
        .filter((t) => passesStatusFilter(t.plan_status, statusFilter))
        .sort(
          (a, b) =>
            (a.transport_date || "9999").localeCompare(b.transport_date || "9999") ||
            a.id - b.id
        ),
    [transports, statusFilter]
  );
  const visActivities = useMemo(
    () =>
      activities
        .filter((a) => passesStatusFilter(a.plan_status, statusFilter))
        .sort(
          (a, b) =>
            (a.activity_date || "9999").localeCompare(b.activity_date || "9999") ||
            (a.activity_time || "99:99").localeCompare(b.activity_time || "99:99") ||
            (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
            a.id - b.id
        ),
    [activities, statusFilter]
  );

  // Desktop (lg+): the four cost kinds render as tabs instead of stacked
  // accordions; phones keep the accordion sections below.
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [activeKind, setActiveKind] = useState<Kind>("accommodations");

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const { k, id, fromEditor } = pendingDelete;
    setPendingDelete(null);
    deleteState.close();
    await api.remove(`/trips/${slug}/${k}`, id);
    if (fromEditor) {
      setEditing(null);
      modalState.close();
    }
    refresh();
    toast("Item deleted", { variant: "warning" });
  };

  // All money figures on this page follow the global status filter: the
  // summary cards, the per-person split and the settlement all aggregate the
  // filtered (visible) items only.
  const totals = useMemo(() => {
    const sum = (list: { cost_ron: number | string | null }[]) =>
      list.reduce((s, x) => s + Number(x.cost_ron || 0), 0);
    const acc = sum(visAccommodations);
    const fl = sum(visFlights);
    const tr = sum(visTransports);
    const act = sum(visActivities);
    return { acc, fl, tr, act, total: acc + fl + tr + act };
  }, [visAccommodations, visFlights, visTransports, visActivities]);

  // Unified per-person split across every cost entity: costs assigned to
  // specific users are charged to them; items assigned to no one (the
  // default — "all participants") go into a shared pool split evenly.
  const perPerson = useMemo(() => {
    let shared = 0;
    const byUser = new Map<number, { userId: number; fullName: string; avatarUrl: string | null; assigned: number }>();
    const scan = (list: { cost_ron: number | string | null; assignments?: ItemAssignment[] }[]) => {
      for (const item of list) {
        const asg = item.assignments ?? [];
        const assignedSum = asg.reduce((sum, a) => sum + Number(a.cost_ron || 0), 0);
        shared += Math.max(0, Number(item.cost_ron || 0) - assignedSum);
        for (const a of asg) {
          if (!byUser.has(a.userId))
            byUser.set(a.userId, { userId: a.userId, fullName: a.fullName, avatarUrl: a.avatarUrl, assigned: 0 });
          byUser.get(a.userId)!.assigned += Number(a.cost_ron || 0);
        }
      }
    };
    scan(visAccommodations);
    scan(visFlights);
    scan(visTransports);
    scan(visActivities);
    const base = shared / participants;
    return {
      base,
      users: [...byUser.values()].map((u) => ({ ...u, total: base + u.assigned })),
    };
  }, [visAccommodations, visFlights, visTransports, visActivities, participants]);


  // Splitwise-style settlement: what each user PAID vs what each user OWES
  // (explicit assignment shares, or an even split among the trip's users when
  // an item has no assignments). Items without payer records are skipped.
  const settle = useMemo(() => {
    const members = trip?.assigned_users ?? [];
    if (!members.length) return null;
    const paidM = new Map<number, number>();
    const owedM = new Map<number, number>();
    const add = (m: Map<number, number>, id: number, v: number) =>
      m.set(id, (m.get(id) ?? 0) + v);
    const scan = (
      list: { cost_ron: number | string | null; assignments?: ItemAssignment[]; payers?: ItemPayer[] }[]
    ) => {
      for (const item of list) {
        for (const pp of item.payers ?? []) add(paidM, pp.userId, Number(pp.paid_ron || 0));
        const asg = item.assignments ?? [];
        if (asg.length) {
          for (const a of asg) add(owedM, a.userId, Number(a.cost_ron || 0));
        } else {
          const share = Number(item.cost_ron || 0) / members.length;
          for (const m of members) add(owedM, m.id, share);
        }
      }
    };
    scan(visAccommodations);
    scan(visFlights);
    scan(visTransports);
    scan(visActivities);
    const rows = members.map((m) => ({
      user: m,
      paid: paidM.get(m.id) ?? 0,
      owed: owedM.get(m.id) ?? 0,
      net: (paidM.get(m.id) ?? 0) - (owedM.get(m.id) ?? 0),
    }));
    const hasPayments = rows.some((r) => r.paid > 0);
    // Greedy debt simplification: biggest debtor pays the biggest creditor.
    const debtors = rows.filter((r) => r.net < -0.5).map((r) => ({ ...r })).sort((a, b) => a.net - b.net);
    const creditors = rows.filter((r) => r.net > 0.5).map((r) => ({ ...r })).sort((a, b) => b.net - a.net);
    const transfers: { from: AssignedUser; to: AssignedUser; amount: number }[] = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(-debtors[i].net, creditors[j].net);
      transfers.push({ from: debtors[i].user, to: creditors[j].user, amount });
      debtors[i].net += amount;
      creditors[j].net -= amount;
      if (debtors[i].net > -0.5) i++;
      if (creditors[j].net < 0.5) j++;
    }
    return { rows, transfers, hasPayments };
  }, [visAccommodations, visFlights, visTransports, visActivities, trip]);

  const openAdd = (k: typeof kind) => {
    setKind(k);
    setEditing(null);
    modalState.open();
  };

  const openEdit = (k: typeof kind, item: Item) => {
    setKind(k);
    setEditing(item);
    modalState.open();
  };

  // (Delete flows through the confirmation modal: requestDelete/confirmDelete.)

  // Delete from inside the editor modal (existing item only) — asks for
  // confirmation first via the same modal.
  const deleteFromModal = () => {
    if (!editing) return;
    const label =
      "name" in editing && editing.name
        ? String(editing.name)
        : "title" in editing && editing.title
          ? String(editing.title)
          : "route" in editing && editing.route
            ? String(editing.route)
            : "code" in editing && editing.code
              ? String(editing.code)
              : "this item";
    requestDelete(kind, editing.id, label, true);
  };

  // Deep link from the itinerary page (?edit=<kind>:<id>) or header Quick-Add
  // menu (?add=<kind> or "open-cost-editor" custom event).
  const editParamDone = useRef(false);
  useEffect(() => {
    const onQuickAdd = (e: Event) => {
      const k = (e as CustomEvent).detail?.kind as Kind | undefined;
      if (k && editable) {
        setActiveKind(k);
        openAdd(k);
      }
    };
    window.addEventListener("open-cost-editor", onQuickAdd);
    return () => window.removeEventListener("open-cost-editor", onQuickAdd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable]);

  useEffect(() => {
    if (editParamDone.current || loading || !editable) return;
    const params = new URLSearchParams(window.location.search);
    const addRaw = params.get("add") as Kind | null;
    if (addRaw && ["accommodations", "flights", "transports", "activities"].includes(addRaw)) {
      editParamDone.current = true;
      setActiveKind(addRaw);
      openAdd(addRaw);
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }
    const raw = params.get("edit");
    if (!raw) return;
    editParamDone.current = true;
    const [k, idStr] = raw.split(":");
    const id = Number(idStr);
    const lists: Record<Kind, Item[]> = {
      accommodations,
      flights,
      transports,
      activities,
    };
    const item =
      k && Number.isFinite(id)
        ? (lists[k as Kind] ?? []).find((x) => x.id === id)
        : undefined;
    if (item) {
      setActiveKind(k as Kind);
      openEdit(k as Kind, item);
    }
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, editable, accommodations, flights, transports, activities]);

  if (loading || (!trip && tripsLoading))
    return (
      /* Page skeleton: heading, summary grid, then two section accordions */
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-52 rounded-xl" />
          <Skeleton className="h-3.5 w-44" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="glass flex flex-col gap-3 rounded-2xl p-4">
            <div className="flex items-center gap-2.5">
              <Skeleton className="size-7 rounded-full" />
              <Skeleton className="h-5 w-32" />
              <Skeleton className="ml-auto h-5 w-20 rounded-full" />
            </div>
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-11/12 rounded-2xl" />
          </div>
        ))}
      </div>
    );

  if (slug && !trip)
    return (
      <Card className="bg-danger/10 p-6">
        <h1 className="font-display text-2xl">
          {user ? "Trip unavailable" : "Sign in to view trip costs"}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {user
            ? `The trip /${slug} doesn't exist or isn't assigned to your account.`
            : "Trips are private — sign in with your passkey or admin account to view the ledger."}
        </p>
      </Card>
    );

  if (error)
    return (
      <Card className="bg-danger/10 p-4">
        <p className="text-danger">Could not reach the API: {error}</p>
      </Card>
    );

  // The four section bodies, extracted so the mobile accordions and the
  // desktop tabs render the exact same cards from one place.
  const staysGrid = visAccommodations.map((a) => (
    <div key={a.id} className="h-full">
      <ItemCard
        title={a.name}
        image={a.image_url}
        photoSlot={
          editable ? (
            <PhotoSlot
              onUploaded={uploadPhoto("accommodations", a.id, a.name)}
              label="Add photo"
              hint="click or drop"
            />
          ) : undefined
        }
        subtitle={a.location}
        meta={
          <span className="text-xs">
            {fmtDate(a.check_in)}
            {a.check_in_time && <> {a.check_in_time}</>}
            {" → "}
            {fmtDate(a.check_out)}
            {a.check_out_time && <> {a.check_out_time}</>}
          </span>
        }
        badge={`${a.nights} ${a.nights === 1 ? "night" : "nights"}`}
        planStatus={a.plan_status}
        onStatusChange={editable ? (st) => changeStatus("accommodations", a.id, a.name, st) : undefined}
        cost={fmt(a.cost_ron)}
        perPerson={ppLabel(a.cost_ron, a.assignments, participants, cur)}
        info={assignmentLine(a.assignments, "bed", cur)}
        paidInfo={paidLine(a.payers, cur)}
        original={originalLine(a, cur)}
        updated={updatedLabel(a.updated_by, a.updated_at)}
        onOpen={editable && (() => openEdit("accommodations", a))}
        onSwipeLeft={editable && (() => requestDelete("accommodations", a.id, a.name))}
      />
    </div>
  ));
  const flightsGrid = visFlights.map((f) => (
    <div key={f.id} className="h-full">
      <ItemCard
        title={`${f.code} · ${f.airline}`}
        image={f.image_url}
        subtitle={`Ref ${f.booking_ref}`}
        meta={<FlightRouteText route={f.route} />}
        badge={fmtDate(f.flight_date)}
        planStatus={f.plan_status}
        onStatusChange={editable ? (st) => changeStatus("flights", f.id, `${f.code} ${f.airline}`.trim(), st) : undefined}
        cost={fmt(f.cost_ron)}
        perPerson={ppLabel(f.cost_ron, f.assignments, participants, cur)}
        info={assignmentLine(f.assignments, "plane", cur)}
        paidInfo={paidLine(f.payers, cur)}
        original={originalLine(f, cur)}
        updated={updatedLabel(f.updated_by, f.updated_at)}
        onOpen={editable && (() => openEdit("flights", f))}
        onSwipeLeft={editable && (() => requestDelete("flights", f.id, f.route || f.airline || f.code || "Flight"))}
      />
    </div>
  ));
  const transportsGrid = visTransports.map((t) => (
    <div key={t.id} className="h-full">
      <ItemCard
        title={t.title}
        image={t.image_url}
        subtitle={t.description}
        meta={fmtDate(t.transport_date)}
        badge={t.category}
        planStatus={t.plan_status}
        onStatusChange={editable ? (st) => changeStatus("transports", t.id, t.title, st) : undefined}
        cost={fmt(t.cost_ron)}
        perPerson={ppLabel(t.cost_ron, t.assignments, participants, cur)}
        info={assignmentLine(t.assignments, "car", cur)}
        paidInfo={paidLine(t.payers, cur)}
        original={originalLine(t, cur)}
        updated={updatedLabel(t.updated_by, t.updated_at)}
        onOpen={editable && (() => openEdit("transports", t))}
        onSwipeLeft={editable && (() => requestDelete("transports", t.id, t.title))}
      />
    </div>
  ));
  const activitiesGrid = visActivities.map((a) => (
    <div key={a.id} className="h-full">
      <ItemCard
        title={a.title}
        image={a.image_url}
        photoSlot={
          editable ? (
            <PhotoSlot
              onUploaded={uploadPhoto("activities", a.id, a.title)}
              label="Add photo"
              hint="click or drop"
            />
          ) : undefined
        }
        subtitle={a.description}
        meta={
          <span className="text-xs">
            {fmtDate(a.activity_date)}
            {a.activity_time && <> {a.activity_time}</>}
          </span>
        }
        badge={a.category}
        planStatus={a.plan_status}
        onStatusChange={editable ? (st) => changeStatus("activities", a.id, a.title, st) : undefined}
        cost={fmt(a.cost_ron)}
        perPerson={ppLabel(a.cost_ron, a.assignments, participants, cur)}
        info={assignmentLine(a.assignments, "pin", cur)}
        paidInfo={paidLine(a.payers, cur)}
        original={originalLine(a, cur)}
        updated={updatedLabel(a.updated_by, a.updated_at)}
        onOpen={editable && (() => openEdit("activities", a))}
        onSwipeLeft={editable && (() => requestDelete("activities", a.id, a.title))}
      />
    </div>
  ));

  const kindTabs: {
    kind: Kind;
    title: string;
    icon: ReactNode;
    /** Glyph name for the EmptyState illustration of this tab. */
    iconKey: IconName;
    /** Caption for the empty placeholder, e.g. "No flights yet". */
    emptyTitle: string;
    color: string;
    count: number;
    total: string;
    onAdd: () => void;
    grid: ReactNode;
  }[] = [
    {
      kind: "accommodations",
      title: "Accommodations",
      icon: <Icon name="bed" />,
      iconKey: "bed",
      emptyTitle: "No stays yet",
      color: TIMELINE_STYLE.checkin.color,
      count: visAccommodations.length,
      total: fmt(totals.acc),
      onAdd: () => openAdd("accommodations"),
      grid: staysGrid,
    },
    {
      kind: "flights",
      title: "Flights",
      icon: <Icon name="plane" />,
      iconKey: "plane",
      emptyTitle: "No flights yet",
      color: TIMELINE_STYLE.flight.color,
      count: visFlights.length,
      total: fmt(totals.fl),
      onAdd: () => openAdd("flights"),
      grid: flightsGrid,
    },
    {
      kind: "transports",
      title: "Transports",
      icon: <Icon name="car" />,
      iconKey: "car",
      emptyTitle: "No transports yet",
      color: TIMELINE_STYLE.transport.color,
      count: visTransports.length,
      total: fmt(totals.tr),
      onAdd: () => openAdd("transports"),
      grid: transportsGrid,
    },
    {
      kind: "activities",
      title: "Activities & extras",
      icon: <Icon name="pin" />,
      iconKey: "pin",
      emptyTitle: "No activities yet",
      color: TIMELINE_STYLE.activity.color,
      count: visActivities.length,
      total: fmt(totals.act),
      onAdd: () => openAdd("activities"),
      grid: activitiesGrid,
    },
  ];

  /** Shared caption for empty tabs/sections: distinguishes "truly empty"
   *  from "hidden by the draft/confirmed filter". */
  const emptyHint = (
    statusFilter !== "all"
      ? `Nothing matches the ${statusFilter} filter — switch it back to “all” above.`
      : editable
        ? "Use “+ Add” to create the first one."
        : "Nothing has been added to this trip yet."
  );
  const emptyFor = (kind: Kind) =>
    emptyStateFor(kindTabs.find((t) => t.kind === kind)!);
  const emptyStateFor = (t: (typeof kindTabs)[number]) => (
    <EmptyState
      icon={t.iconKey}
      color={t.color}
      title={t.emptyTitle}
      hint={emptyHint}
      action={
        editable ? (
          <Button size="sm" variant="secondary" onPress={t.onAdd}>
            + Add
          </Button>
        ) : undefined
      }
    />
  );

  const pct = (part: number) =>
    totals.total > 0 && part > 0 ? `${Math.round((part / totals.total) * 100)}%` : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/75 pb-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            Group Ledger · {participants} travelers
          </p>
          <h1 className="font-display text-3xl sm:text-4xl">
            Costs &amp; <span className="text-gradient italic">Settle Up ({cur})</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusFilterChips chipClassName="min-h-9 px-3 py-1.5 text-xs" />
        </div>
      </div>

      {statusFilter !== "all" && (
        <p className="-mt-2 text-xs text-muted">
          Totals, per-person split and settlement below reflect{" "}
          <strong>{statusFilter === "draft" ? "draft items" : "confirmed items"}</strong> only.
        </p>
      )}

      {/* Slim stacked spend proportion bar + unified 5-card KPI grid (no duplicate text legend) */}
      <div className="flex flex-col gap-3">
        {totals.total > 0 && (
          <div
            className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary ring-1 ring-inset ring-foreground/8"
            role="img"
            aria-label="Spend split by category"
          >
            {(
              [
                ["Stays", totals.acc, "var(--cat-stay)"],
                ["Flights", totals.fl, "var(--cat-flight)"],
                ["Transports", totals.tr, "var(--cat-drive)"],
                ["Activities", totals.act, "var(--cat-activity)"],
              ] as const
            ).map(([label, v, color]) =>
              v > 0 ? (
                <span
                  key={label}
                  title={`${label}: ${fmt(v)}`}
                  style={{ width: `${(v / totals.total) * 100}%`, backgroundColor: color }}
                />
              ) : null
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <SummaryCard
            icon={<Icon name="bed" />}
            tint="var(--cat-stay)"
            label="Stays"
            value={fmt(totals.acc)}
            share={pct(totals.acc)}
          />
          <SummaryCard
            icon={<Icon name="plane" />}
            tint="var(--cat-flight)"
            label="Flights"
            value={fmt(totals.fl)}
            share={pct(totals.fl)}
          />
          <SummaryCard
            icon={<Icon name="car" />}
            tint="var(--cat-drive)"
            label="Transports"
            value={fmt(totals.tr)}
            share={pct(totals.tr)}
          />
          <SummaryCard
            icon={<Icon name="pin" />}
            tint="var(--cat-activity)"
            label="Activities"
            value={fmt(totals.act)}
            share={pct(totals.act)}
          />
          <SummaryCard
            icon={<Icon name="wallet" />}
            label={`TOTAL (${cur})`}
            value={fmt(totals.total)}
            highlight
            perPerson={fmt(totals.total / participants)}
            className="col-span-2 sm:col-span-1"
          />
        </div>
      </div>

      {/* Per-person split (flights assigned to individual travelers) */}
      {perPerson.users.length > 0 && (
        <Reveal>
          <div className="glass flex flex-col gap-2 rounded-2xl p-4">
            <h2 className="font-display text-lg font-bold">Per person</h2>
            <p className="text-xs text-muted">
              Items assigned to no one are shared by all participants — that base
              is <strong>{fmt(perPerson.base)}</strong> per person. Costs assigned
              to a specific person are added on top.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {perPerson.users.map((u) => (
                <div
                  key={u.userId}
                  className="flex items-center gap-2.5 rounded-xl bg-foreground/5 px-3 py-2"
                >
                  {u.avatarUrl ? (
                    <AssetImage src={u.avatarUrl} alt="" width={32} height={32} className="size-8 rounded-full object-cover ring-1 ring-foreground/15" />
                  ) : (
                    <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-xs font-bold text-accent">
                      {u.fullName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-sm font-semibold">{u.fullName}</span>
                    {u.assigned > 0 && (
                      <span className="text-xs text-muted">
                        + {fmt(u.assigned)} assigned
                      </span>
                    )}
                  </span>
                  <span className="font-display text-base font-bold">{fmt(u.total)}</span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      )}

      {/* Settle up — Splitwise-style balances between users */}
      {settle && (
        <Reveal>
          <div className="glass flex flex-col gap-3 rounded-2xl p-4">
            <h2 className="font-display text-lg font-bold">Settle up</h2>
            {!settle.hasPayments ? (
              <p className="text-xs text-muted">
                Record <strong>Paid by</strong> on your items (edit any card) to
                see who has to pay whom. Balances below already show what each
                person owes.
              </p>
            ) : settle.transfers.length === 0 ? (
              <p className="text-xs text-muted">
                <Icon name="check" className="mr-1.5" />
                Everyone is settled up — no transfers needed.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Suggested transfers
                </p>
                <div className="flex flex-wrap gap-2">
                  {settle.transfers.map((t, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-2 rounded-lg border border-border/70 bg-surface px-3 py-1.5 text-sm shadow-sm"
                    >
                      <span className="font-semibold">{t.from.fullName}</span>
                      <span aria-hidden className="text-muted">→</span>
                      <span className="font-semibold">{t.to.fullName}</span>
                      <span className="font-mono font-bold tabular-nums text-accent">
                        {fmt(t.amount)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {settle.rows.map((r) => (
                <div
                  key={r.user.id}
                  className="flex items-center gap-2.5 rounded-xl bg-foreground/5 px-3 py-2"
                >
                  {r.user.avatarUrl ? (
                    <AssetImage src={r.user.avatarUrl} alt="" width={32} height={32} className="size-8 rounded-full object-cover ring-1 ring-foreground/15" />
                  ) : (
                    <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-xs font-bold text-accent">
                      {r.user.fullName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col leading-tight gap-1">
                    <span className="truncate text-sm font-semibold">{r.user.fullName}</span>
                    <span className="text-xs text-muted">
                      paid {fmt(r.paid)} · owes {fmt(r.owed)}
                    </span>
                    {/* Paid vs owes at a glance — both bars share one scale
                        (the larger of the two) so lengths are comparable. */}
                    <span className="flex flex-col gap-0.5" aria-hidden>
                      <span className="h-1 w-full overflow-hidden rounded-full bg-foreground/8">
                        <span
                          className="block h-full rounded-full bg-[oklch(0.6_0.15_150)]"
                          style={{ width: `${Math.min(100, (r.paid / Math.max(r.paid, r.owed, 1)) * 100)}%` }}
                        />
                      </span>
                      <span className="h-1 w-full overflow-hidden rounded-full bg-foreground/8">
                        <span
                          className="block h-full rounded-full bg-[var(--cat-drive)]"
                          style={{ width: `${Math.min(100, (r.owed / Math.max(r.paid, r.owed, 1)) * 100)}%` }}
                        />
                      </span>
                    </span>
                  </span>
                  <span
                    className={`font-display text-sm font-bold ${
                      r.net > 0.5
                        ? "text-[oklch(0.6_0.15_150)]"
                        : r.net < -0.5
                          ? "text-danger"
                          : "text-muted"
                    }`}
                  >
                    {r.net > 0.5 ? `+${fmt(r.net)}` : r.net < -0.5 ? `−${fmt(-r.net)}` : "±0"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      )}

      {isDesktop ? (
        /* Desktop: one tab per cost kind — the panels reuse the exact grids
           the mobile accordions render (kindTabs above). */
        <SharedElementTransition>
        <Tabs
          selectedKey={activeKind}
          onSelectionChange={(key) => setActiveKind(String(key) as Kind)}
        >
          <Tabs.ListContainer className="overflow-x-auto">
            <Tabs.List>
              {kindTabs.map((t) => (
                <Tabs.Tab
                  key={t.kind}
                  id={t.kind}
                  className="whitespace-nowrap"
                  // Selected tab: rounded capsule tinted with this kind's
                  // icon colour, so the active section keeps its identity.
                  style={
                    activeKind === t.kind
                      ? {
                          backgroundColor: `${t.color}26`,
                          color: t.color,
                          borderRadius: "0.75rem",
                          boxShadow: `inset 0 0 0 1px ${t.color}40`,
                        }
                      : undefined
                  }
                >
                  <span className="mr-1.5" style={{ color: t.color }}>
                    {t.icon}
                  </span>
                  {t.title}
                  <span
                    className={`ml-2 rounded-sm px-2 py-0.5 text-xs ${
                      activeKind === t.kind ? "" : "bg-foreground/8 text-muted"
                    }`}
                    style={
                      activeKind === t.kind
                        ? { backgroundColor: `${t.color}1f`, color: t.color }
                        : undefined
                    }
                  >
                    {t.count}
                  </span>
                </Tabs.Tab>
              ))}
              <Tabs.Indicator />
            </Tabs.List>
          </Tabs.ListContainer>
          {kindTabs.map((t) => (
            <Tabs.Panel key={t.kind} id={t.kind} className="mt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span
                  className="font-display text-lg font-semibold"
                  style={{ color: t.color }}
                >
                  {t.icon} {t.title}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-display text-base font-bold">{t.total}</span>
                  {editable && (
                    <Button size="sm" variant="secondary" onPress={t.onAdd}>
                      + Add
                    </Button>
                  )}
                </span>
              </div>
              {t.count === 0 ? (
                emptyStateFor(t)
              ) : (
                /* Chronological left-to-right grid (replaces vertical CSS columns) */
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                  {t.grid}
                </div>
              )}
            </Tabs.Panel>
          ))}
        </Tabs>
        </SharedElementTransition>
      ) : (
        <div className="flex flex-col gap-4">
      {/* Accommodations (open by default on mobile so cards are visible immediately) */}
      <Section
        defaultOpen
        canEdit={editable}
        title="Accommodations"
        color={TIMELINE_STYLE.checkin.color}
        icon={<Icon name="bed" />}
        count={visAccommodations.length}
        total={fmt(totals.acc)}
        onAdd={() => openAdd("accommodations")}
      >
        {visAccommodations.length === 0 ? emptyFor("accommodations") : staysGrid}
      </Section>

      {/* Flights */}
      <Section
        canEdit={editable}
        title="Flights"
        color={TIMELINE_STYLE.flight.color}
        icon={<Icon name="plane" />}
        count={visFlights.length}
        total={fmt(totals.fl)}
        onAdd={() => openAdd("flights")}
      >
        {visFlights.length === 0 ? emptyFor("flights") : flightsGrid}
      </Section>

      {/* Transports (car rental, taxis, ferries, trains…) */}
      <Section
        canEdit={editable}
        title="Transports"
        color={TIMELINE_STYLE.transport.color}
        icon={<Icon name="car" />}
        count={visTransports.length}
        total={fmt(totals.tr)}
        onAdd={() => openAdd("transports")}
      >
        {visTransports.length === 0 ? emptyFor("transports") : transportsGrid}
      </Section>

      {/* Activities */}
      <Section
        canEdit={editable}
        title="Activities & extras"
        color={TIMELINE_STYLE.activity.color}
        icon={<Icon name="pin" />}
        count={visActivities.length}
        total={fmt(totals.act)}
        onAdd={() => openAdd("activities")}
      >
        {visActivities.length === 0 ? emptyFor("activities") : activitiesGrid}
      </Section>
        </div>
      )}

      <EditorModal
        state={modalState}
        kind={kind}
        item={editing}
        slugRef={slug}
        memberUsers={trip?.assigned_users ?? []}
        tripCurrency={cur}
        rates={rates?.rates ?? null}
        onSaved={refresh}
        onDelete={deleteFromModal}
      />

      {/* Booking assistant — available on the costs page too. */}
      <ChatAssistant onChanged={refresh} />

      {/* Delete confirmation — every delete (list swipe or editor button)
          lands here first. */}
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
                  This will permanently remove the item from the trip and its
                  costs. This action cannot be undone.
                </p>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="ghost" onPress={deleteState.close}>
                  Cancel
                </Button>
                <Button variant="danger" onPress={confirmDelete}>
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

function SummaryCard({
  icon,
  tint,
  label,
  value,
  share,
  highlight,
  hint,
  perPerson,
  className = "",
}: {
  icon: ReactNode;
  tint?: string;
  label: string;
  value: string;
  share?: string | null;
  highlight?: boolean;
  hint?: string;
  perPerson?: string;
  className?: string;
}) {
  if (highlight) {
    return (
      <div
        className={`card-lift relative overflow-hidden rounded-2xl border border-accent/25 bg-accent-soft p-3.5 shadow-2xs ${className}`}
      >
        <div className="flex h-full flex-col gap-0.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
            {icon} {label}
          </span>
          <span className="font-mono text-lg font-bold tabular-nums text-accent">{value}</span>
          {perPerson && (
            <span className="font-mono text-xs font-medium tabular-nums text-accent/90">
              {perPerson} / person
            </span>
          )}
          {hint && <span className="text-xs text-muted">{hint}</span>}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`card-lift flex flex-col gap-0.5 rounded-2xl border border-border/75 bg-surface p-3.5 shadow-2xs ${className}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
          <span style={tint ? { color: tint } : undefined}>{icon}</span> {label}
        </span>
        {share && (
          <span className="rounded-sm bg-foreground/6 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted">
            {share}
          </span>
        )}
      </div>
      <span className="font-mono text-lg font-bold tabular-nums text-foreground">{value}</span>
      {perPerson && <span className="text-xs text-muted">{perPerson} / person</span>}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

function Section({
  title,
  icon,
  count,
  total,
  color,
  onAdd,
  canEdit,
  defaultOpen = false,
  children,
}: {
  title: string;
  icon: ReactNode;
  count: number;
  total: string;
  color?: string;
  onAdd: () => void;
  canEdit?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-2xs">
      <div className="flex items-center justify-between gap-2 px-3.5 py-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
        >
          <span
            aria-hidden
            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs text-muted transition-all duration-300 ${
              open ? "rotate-180 bg-accent/12 text-accent" : "hover:bg-foreground/8"
            }`}
          >
            <Icon name="chevronDown" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex flex-wrap items-center gap-2">
              <span
                className="font-display text-xl leading-tight"
                style={color ? { color } : undefined}
              >
                {icon} {title}
              </span>
              <span className="shrink-0 rounded-sm bg-foreground/8 px-2 py-0.5 font-mono text-xs text-muted">
                {count}
              </span>
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-muted sm:text-sm sm:font-bold sm:text-foreground">
              {total}
            </span>
          </span>
        </button>
        {canEdit && (
          <Button size="sm" variant="secondary" className="min-h-9 shrink-0" onPress={onAdd}>
            + Add
          </Button>
        )}
      </div>
      <div className={`acc-panel ${open ? "open" : ""}`}>
        <div className="overflow-hidden">
          <div className="grid grid-cols-1 gap-3 border-t border-border/70 p-3 md:grid-cols-2 xl:grid-cols-3">
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Per-person amount adjusted to the assigned users (or all participants). */
const ppLabel = (
  cost: number | string | null,
  assignments: ItemAssignment[] | undefined,
  participants: number,
  cur: string
): string | null => {
  const c = Number(cost || 0);
  if (!c) return null;
  const div = assignments?.length || participants;
  return `${money(c / div, cur)} pp`;
};

/** Card line for who paid: "💳 Vlad (1,600 RON)". */
const paidLine = (payers: ItemPayer[] | undefined, cur: string): ReactNode | null =>
  payers && payers.length ? (
    <span className="inline-flex items-center gap-1.5">
      <Icon name="card" /> Paid:{" "}
      {payers.map((p) => `${p.fullName} (${money(p.paid_ron, cur)})`).join(" · ")}
    </span>
  ) : null;

/** Card info line for assignments: "Vlad (1,480 RON) · Diana (1,480 RON)". */
const assignmentLine = (
  assignments: ItemAssignment[] | undefined,
  icon: IconName,
  cur: string
): ReactNode | null =>
  assignments && assignments.length ? (
    <span className="inline-flex items-center gap-1.5">
      <Icon name={icon} />
      {assignments.map((a) => `${a.fullName} (${money(a.cost_ron, cur)})`).join(" · ")}
    </span>
  ) : null;

/** Original-entry line: "100 EUR" (with a transfer icon) when recorded in
 *  another currency. */
const originalLine = (
  item: { cost_currency?: string | null; cost_original?: number | string | null },
  tripCur: string
): ReactNode | null =>
  item.cost_currency &&
  item.cost_currency !== tripCur &&
  item.cost_original != null &&
  Number(item.cost_original) > 0 ? (
    <span className="inline-flex items-center gap-1.5">
      <Icon name="transfer" /> {money(item.cost_original, item.cost_currency)}
    </span>
  ) : null;

/** One cost item as a glass card: title + subtitle, then a meta footer with the price. */
const updatedLabel = (by?: string | null, at?: string | null) =>
  by && at
    ? `Updated by ${by} · ${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
    : null;

function ItemCard({ title, subtitle, meta, badge, cost, perPerson, updated, info, paidInfo, original, image, photoSlot, planStatus, onStatusChange, onOpen, onSwipeLeft }: {
  title: string;
  /** Draft/confirmed workflow state, always shown as a chip. */
  planStatus?: string | null;
  /** Editors: clicking the chip opens a select to switch draft ⇄ confirmed. */
  onStatusChange?: (s: PlanStatus) => void;
  /** Main image of the entry (booking photo / activity photo), if any. */
  image?: string | null;
  /** Editors: click/drop upload placeholder shown where the photo would be
   *  when there is none (stays & activities only). */
  photoSlot?: ReactNode;
  subtitle?: string | null;
  meta?: ReactNode;
  badge?: string | null;
  cost: string;
  /** Adjusted per-person amount based on the assigned users. */
  perPerson?: string | null;
  updated?: string | null;
  /** Extra line (e.g. assigned passengers with their shares). */
  info?: ReactNode | null;
  /** Who actually paid for this item. */
  paidInfo?: ReactNode | null;
  /** Original entry in its own currency ("100 EUR" with a transfer icon). */
  original?: ReactNode | null;
  /** Open the editor (tap). Editors only. */
  onOpen?: (() => void) | false;
  /** Swipe-left shortcut (delete, with confirm). Editors only. */
  onSwipeLeft?: (() => void) | false;
}) {
  // Touch gestures: tap = edit, swipe right = edit, swipe left = delete.
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const swiped = useRef(false);

  const touchProps = onOpen || onSwipeLeft
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          const t = e.touches[0];
          start.current = { x: t.clientX, y: t.clientY };
          swiped.current = false;
        },
        onTouchMove: (e: React.TouchEvent) => {
          if (!start.current) return;
          const t = e.touches[0];
          const ddx = t.clientX - start.current.x;
          const ddy = t.clientY - start.current.y;
          if (Math.abs(ddy) > 60) {
            // Vertical scroll takes priority — abandon the gesture.
            start.current = null;
            setDx(0);
            return;
          }
          if (Math.abs(ddx) > 10) swiped.current = true;
          setDx(Math.max(-96, Math.min(96, ddx)));
        },
        onTouchEnd: (e: React.TouchEvent) => {
          const s = start.current;
          start.current = null;
          setDx(0);
          if (!s || !swiped.current) return;
          const endX = e.changedTouches[0].clientX;
          const ddx = endX - s.x;
          if (ddx > 70 && onOpen) onOpen();
          else if (ddx < -70 && onSwipeLeft) onSwipeLeft();
        },
        onClick: () => {
          // A completed swipe must not also trigger the tap action.
          if (swiped.current) {
            swiped.current = false;
            return;
          }
          if (onOpen) onOpen();
        },
      }
    : {};

  // Swipe progress (0..1) against the 70px trigger threshold — drives the
  // fade-in of the action hints revealed behind the card.
  const editP = Math.max(0, Math.min(1, dx / 70));
  const delP = Math.max(0, Math.min(1, -dx / 70));

  return (
    <div className="relative h-full">
      {/* Action hints behind the card: revealed while dragging. Swipe right
          exposes Edit (tonal accent), swipe left exposes Delete (danger). */}
      {onOpen && (
        <div
          aria-hidden
          className="absolute inset-0 flex items-center gap-2 overflow-hidden rounded-2xl bg-accent-soft px-5 text-sm font-semibold text-accent"
          style={{ opacity: editP }}
        >
          <Icon name="edit" /> Edit
        </div>
      )}
      {onSwipeLeft && (
        <div
          aria-hidden
          className="absolute inset-0 flex items-center justify-end gap-2 overflow-hidden rounded-2xl bg-danger/15 px-5 text-sm font-semibold text-danger"
          style={{ opacity: delP }}
        >
          Delete <Icon name="trash" />
        </div>
      )}
      <div
        {...touchProps}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        className={`group card-lift relative flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-2xs ${
          onOpen ? "cursor-pointer select-none" : ""
        } ${dx ? "" : "transition-transform duration-200"}`}
      >
      {image ? (
        <AssetImage
          src={image}
          alt=""
          width={800}
          height={500}
          sizes="(max-width: 640px) 100vw, 400px"
          className="h-44 w-full shrink-0 object-cover"
        />
      ) : (
        photoSlot && <div className="h-32 w-full shrink-0">{photoSlot}</div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold leading-snug text-foreground">{title}</div>
            {subtitle && <div className="mt-0.5 truncate text-xs text-muted">{subtitle}</div>}
          </div>
          {onOpen && (
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-xs text-muted/60 transition-colors group-hover:bg-accent/10 group-hover:text-accent"
            >
              <Icon name="edit" />
            </span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-2.5">
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="flex flex-wrap items-center gap-1.5">
              {badge && (
                <span className="w-fit rounded-sm bg-accent/10 px-2 py-0.5 text-xs font-medium capitalize text-accent">
                  {badge}
                </span>
              )}
              {planStatus !== undefined && (
                <StatusSelect
                  status={planStatus}
                  onChange={onStatusChange}
                  ariaLabel={`Status of ${title}`}
                />
              )}
            </span>
            {meta && <span className="text-sm leading-snug text-muted">{meta}</span>}
          </div>
          <span className="flex shrink-0 flex-col items-end text-right leading-tight">
            <span className="font-mono text-base font-bold tabular-nums text-foreground">{cost}</span>
            {perPerson && <span className="font-mono text-[11px] tabular-nums text-muted">{perPerson}</span>}
          </span>
        </div>
        {(original || info || paidInfo || updated) && (
          <div className="flex flex-col gap-0.5 text-[11px] text-muted/80">
            {original && <div>{original}</div>}
            {info && <div>{info}</div>}
            {paidInfo && <div>{paidInfo}</div>}
            {updated && <div>{updated}</div>}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

const CATEGORIES = ["activity", "sight", "nature", "transport", "food", "other"];

const TRANSPORT_CATEGORIES = ["car", "taxi", "ferry", "train", "bus", "other"];
const TRANSPORT_ICONS: Record<string, IconName> = {
  car: "car",
  taxi: "taxi",
  ferry: "ship",
  train: "train",
  bus: "bus",
  other: "compass",
};

type PaxDraft = { userId: string; cost: string };

/** Heading of the first (item details) section, per cost kind. */
/** Friendly singular names for modal titles ("Add stay", "Edit activity"…). */
const KIND_NAMES: Record<Kind, string> = {
  accommodations: "stay",
  flights: "flight",
  activities: "activity",
  transports: "transport",
};

/** Capitalize a category key for display (values stored lowercase). */
/** Flight route shown with resolved full airport names when possible. */
function FlightRouteText({ route }: { route: string | null }) {
  const resolved = useResolvedRoute(route);
  return <>{resolved ?? route}</>;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const SECTION_TITLES: Record<Kind, ReactNode> = {
  accommodations: (
    <>
      <Icon name="bed" className="mr-1" /> Stay details
    </>
  ),
  flights: (
    <>
      <Icon name="plane" className="mr-1" /> Flight details
    </>
  ),
  transports: (
    <>
      <Icon name="car" className="mr-1" /> Transport details
    </>
  ),
  activities: (
    <>
      <Icon name="pin" className="mr-1" /> Activity details
    </>
  ),
};

/** A labelled block inside the editor modal. `accent` renders it as a tinted
 *  panel so the cost fields visually stand out from the rest of the form. */
function EditorSection({ title, accent = false, children }: {
  title: ReactNode;
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={
        accent
          ? "flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent/[0.06] p-4"
          : "flex flex-col gap-3"
      }
    >
      <h3
        className={`text-xs font-bold uppercase tracking-[0.14em] ${
          accent ? "text-accent" : "text-muted"
        }`}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function EditorModal({ state, kind, item, slugRef, memberUsers, tripCurrency, rates, onSaved, onDelete }: {
  state: ReturnType<typeof useOverlayState>;
  kind: Kind;
  item: Item | null;
  slugRef: string | null;
  /** Trip members available for per-user assignment. */
  memberUsers: AssignedUser[];
  /** Currency all amounts are stored in. */
  tripCurrency: string;
  rates: Record<string, number> | null;
  onSaved: () => void;
  /** Delete the item being edited (existing items only). */
  onDelete?: () => void;
}) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [pax, setPax] = useState<PaxDraft[]>([]);
  const [paid, setPaid] = useState<PaxDraft[]>([]);
  const [currency, setCurrency] = useState(tripCurrency);
  const [saving, setSaving] = useState(false);
  const [lastKind, setLastKind] = useState(kind);
  const [lastId, setLastId] = useState<number | null>(item?.id ?? null);

  // Re-initialize form when a different item (or add mode) is opened.
  if ((kind !== lastKind || (item?.id ?? null) !== lastId) && state.isOpen) {
    setLastKind(kind);
    setLastId(item?.id ?? null);
    const initForm = blankForm(kind, item);
    if (
      item &&
      (item as { cost_currency?: string | null }).cost_currency &&
      (item as { cost_currency?: string | null }).cost_currency !== tripCurrency &&
      (item as { cost_original?: number | string | null }).cost_original != null
    ) {
      initForm.cost_ron = String((item as { cost_original: number | string }).cost_original);
    }
    setForm(initForm);
    // The currency the item was originally recorded in — what the "Amounts
    // in" selector shows. Pax/payer amounts are stored in the trip currency,
    // so convert them back into the entry currency for display; save() then
    // converts them forward again (without this they'd be converted twice).
    const entryCur =
      (item as { cost_currency?: string | null })?.cost_currency || tripCurrency;
    setCurrency(entryCur);
    const back = (v: number | string | null | undefined) =>
      v == null || v === ""
        ? ""
        : String(
            Math.round(convert(Number(v), tripCurrency, entryCur, rates) * 100) /
              100
          );
    setPax(
      item && Array.isArray((item as { assignments?: ItemAssignment[] }).assignments)
        ? ((item as { assignments: ItemAssignment[] }).assignments ?? []).map((a) => ({
            userId: String(a.userId),
            cost: back(a.cost_ron),
          }))
        : []
    );
    setPaid(
      item && Array.isArray((item as { payers?: ItemPayer[] }).payers)
        ? ((item as { payers: ItemPayer[] }).payers ?? []).map((pp) => ({
            userId: String(pp.userId),
            cost: back(pp.paid_ron),
          }))
        : []
    );
  }

  const setValue = (k: string) => (v: unknown) =>
    setForm((f) => ({ ...f, [k]: v == null ? "" : String(v) }));

  /**
   * The route is stored as one free text field, but the map's flight arcs
   * need two distinct airports — so the flight form edits DEPARTURE and
   * DESTINATION separately and joins them back into `route` on every keystroke.
   * Splits on the first arrow/dash, tolerating legacy values like
   * "OTP-LHR" or "Departure → Edinburgh (EDI)".
   */
  const splitRoute = (r: string): [string, string] => {
    const sep = r.match(/\s*(?:→|->|<-|–|—|-)\s*/);
    if (!sep || sep.index == null) return [r, ""];
    return [r.slice(0, sep.index), r.slice(sep.index + sep[0].length)];
  };
  const [routeDep, routeArr] = splitRoute(String(form.route ?? ""));
  const setRouteHalf = (dep: string, arr: string) =>
    setValue("route")(dep && arr ? `${dep} → ${arr}` : dep || arr);

  const save = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { ...form };
      // Amounts entered in `currency` are converted into the trip currency.
      const toTrip = (v: unknown) =>
        convert(Number(v) || 0, currency, tripCurrency, rates);
      if (payload.cost_ron !== undefined && payload.cost_ron !== "") {
        payload.cost_original = Number(payload.cost_ron);
        payload.cost_ron = toTrip(payload.cost_ron);
        payload.cost_currency = currency;
      } else {
        delete payload.cost_currency;
        delete payload.cost_original;
      }
      if (kind === "flights") {
        // datetime-local gives "YYYY-MM-DDTHH:MM"; the API stores "YYYY-MM-DD HH:MM".
        for (const f of ["dep_sched", "arr_sched"]) {
          if (payload[f]) payload[f] = String(payload[f]).slice(0, 16).replace("T", " ");
        }
        // Departs/Arrives carry the full date+time — split them back into
        // the stored columns so the timeline (which groups by flight_date
        // and shows dep_time/arr_time) stays in sync.
        const depD = String(payload.dep_sched ?? "");
        if (depD) {
          payload.flight_date = depD.slice(0, 10);
          const t = depD.slice(11, 16);
          if (t) payload.dep_time = t;
        }
        const arrD = String(payload.arr_sched ?? "");
        if (arrD) {
          payload.arr_date = arrD.slice(0, 10);
          const t = arrD.slice(11, 16);
          if (t) payload.arr_time = t;
        }
        payload.sched_manual = payload.sched_manual === "true";
        // "hh:mm" duration -> minutes (UI-only key, never sent as-is).
        const hm = String(payload.duration_hm ?? "").trim();
        delete payload.duration_hm;
        const m = hm.match(/^(\d{1,2}):([0-5]\d)$/);
        payload.duration_min = m ? Number(m[1]) * 60 + Number(m[2]) : null;
      }
      for (const k of ["lat", "lng", "cost_ron", "nights", "sort_order"]) {
        if (payload[k] === "" || payload[k] === undefined) delete payload[k];
        else payload[k] = Number(payload[k]);
      }
      let savedId = item?.id ?? null;
      if (item) await api.update(`/trips/${slugRef}/${kind}`, item.id, payload);
      else {
        const created = await api.create<{ id: number }>(`/trips/${slugRef}/${kind}`, payload);
        savedId = created?.id ?? null;
      }
      // Persist the per-user assignment split for every cost entity.
      if (savedId != null) {
        await api.put(`/trips/${slugRef}/${kind}/${savedId}/assignments`, {
          assignments: pax
            .filter((p) => p.userId)
            .map((p) => ({ userId: Number(p.userId), costRon: toTrip(p.cost) })),
        });
        // And who actually paid (settlement / Splitwise-style).
        await api.put(`/trips/${slugRef}/${kind}/${savedId}/payers`, {
          payers: paid
            .filter((p) => p.userId)
            .map((p) => ({ userId: Number(p.userId), paidRon: toTrip(p.cost) })),
        });
      }
      onSaved();
      state.close();
      toast(item ? "Changes saved" : "Item added", { variant: "success" });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", { variant: "danger" });
    } finally {
      setSaving(false);
    }
  };

  // Derive the picker's LatLng from the string form values.
  const pickerValue =
    form.lat && form.lng && form.lat !== "" && form.lng !== ""
      ? { lat: Number(form.lat), lng: Number(form.lng) }
      : null;
  const setPicker = (point: { lat: number; lng: number } | null) =>
    setForm((f) => ({
      ...f,
      lat: point ? String(point.lat) : "",
      lng: point ? String(point.lng) : "",
    }));
  // The position as saved in the DB when this editor opened — MapPicker keeps
  // it as a muted "saved" pin and offers one-click revert, so an accidental
  // map click can never lose the original spot.
  const initialPicker = (() => {
    const it = item as Record<string, unknown> | null;
    const lat = it?.lat;
    const lng = it?.lng;
    return lat != null && lng != null && lat !== "" && lng !== ""
      ? { lat: Number(lat), lng: Number(lng) }
      : null;
  })();

  /** Form field. When `suffix` is given (e.g. a currency code) the input
   *  renders as a HeroUI InputGroup with the suffix inside the field edge. */
  const field = (name: string, label: string, type = "text", suffix?: string) => {
    // Date/datetime fields use the HeroUI calendar popover + time field —
    // the native browser pickers looked nothing like the rest of the form.
    if (type === "date")
      return (
        <DateTimeField label={label} value={form[name] ?? ""} onChange={setValue(name)} />
      );
    if (type === "datetime-local")
      return (
        <DateTimeField
          label={label}
          withTime
          value={form[name] ?? ""}
          onChange={setValue(name)}
        />
      );
    return (
      <TextField value={form[name] ?? ""} onChange={setValue(name)}>
        <Label>{label}</Label>
        {suffix ? (
          <InputGroup>
            <InputGroup.Input type={type} inputMode={type === "number" ? "decimal" : undefined} />
            <InputGroup.Suffix>{suffix}</InputGroup.Suffix>
          </InputGroup>
        ) : (
          <Input type={type} />
        )}
      </TextField>
    );
  };

  return (
    <Modal state={state}>
      <Modal.Backdrop>
        {/* Mobile: full-screen sheet (no padding, no rounded corners).
            Desktop (sm+): a wide, roomy dialog. HeroUI's size classes live in
            the `components` layer, so these utility overrides win. */}
        <Modal.Container size="lg" scroll="inside" className="max-sm:p-0">
          <Modal.Dialog className="max-sm:h-full max-sm:min-h-full max-sm:rounded-none max-sm:shadow-none sm:max-w-4xl">
            <Modal.Header>
              <Modal.Heading>
                {item ? "Edit" : "Add"} {KIND_NAMES[kind]}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <div className="flex flex-col gap-5">
                {/* ---------- Item details (kind-specific) ---------- */}
                <EditorSection title={SECTION_TITLES[kind]}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {kind === "accommodations" && (
                      <>
                        {field("name", "Property name")}
                        {field("location", "Location")}
                        {field("address", "Address")}
                        <TextField value={form.booking_url ?? ""} onChange={setValue("booking_url")}>
                          <Label>Booking link</Label>
                          <Input type="url" />
                        </TextField>
                        {field("check_in", "Check-in", "date")}
                        <TimeOnlyField
                          label="Check-in time"
                          value={form.check_in_time ?? ""}
                          onChange={setValue("check_in_time")}
                        />
                        {field("check_out", "Check-out", "date")}
                        <TimeOnlyField
                          label="Check-out time"
                          value={form.check_out_time ?? ""}
                          onChange={setValue("check_out_time")}
                        />
                        {field("nights", "Nights", "number")}
                      </>
                    )}
                    {kind === "flights" && (
                      <>
                        {field("code", "Flight number")}
                        {field("airline", "Airline")}
                        {field("aircraft", "Aircraft (e.g. Boeing 737-800)")}
                        {field("booking_ref", "Booking reference")}
                        {/* Departure / destination share one row (the map
                            draws its flight arc from both ends) — a paired
                            wrapper keeps them side by side instead of
                            falling onto a diagonal of the outer grid. */}
                        <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
                          <TextField
                            value={routeDep}
                            onChange={(v) => setRouteHalf(String(v ?? ""), routeArr)}
                          >
                            <Label>Departure (airport or code)</Label>
                            <Input />
                          </TextField>
                          <TextField
                            value={routeArr}
                            onChange={(v) => setRouteHalf(routeDep, String(v ?? ""))}
                          >
                            <Label>Destination (airport or code)</Label>
                            <Input />
                          </TextField>
                        </div>
                        {/* Departs and Arrives pair up on wide screens and
                            stack on narrow ones; Duration gets its own row —
                            date+time controls are wide and a three-across
                            row squeezed them on small screens. */}
                        <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
                          <DateTimeField
                            label="Departs"
                            withTime
                            value={form.dep_sched ?? ""}
                            onChange={setValue("dep_sched")}
                          />
                          <DateTimeField
                            label="Arrives"
                            withTime
                            value={form.arr_sched ?? ""}
                            onChange={setValue("arr_sched")}
                          />
                        </div>
                        <div className="sm:col-span-2 sm:max-w-56">
                          <TextField value={form.duration_hm ?? ""} onChange={setValue("duration_hm")}>
                            <Label>Duration</Label>
                            <Input inputMode="numeric" placeholder="03:45" />
                          </TextField>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-muted sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={form.sched_manual === "true"}
                            onChange={(e) =>
                              setValue("sched_manual")(e.target.checked ? "true" : "false")
                            }
                          />
                          I set these times myself — don&apos;t auto-update from the airline
                        </label>
                      </>
                    )}
                    {kind === "transports" && (
                      <>
                        {field("title", "Title")}
                        <Select
                          selectedKey={form.category || "car"}
                          onSelectionChange={(key) => {
                            let value = "car";
                            if (key != null && key !== "all") {
                              const first =
                                typeof key === "object"
                                  ? Array.from(key)[0]
                                  : key;
                              if (first != null) value = String(first);
                            }
                            setForm((f) => ({ ...f, category: value }));
                          }}
                        >
                          <Label>Type</Label>
                          <Select.Trigger>
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Popover>
                            <ListBox>
                              {TRANSPORT_CATEGORIES.map((c) => (
                                <ListBoxItem key={c} id={c} textValue={c}>
                                  <Icon name={TRANSPORT_ICONS[c] || "compass"} className="mr-1" /> {cap(c)}
                                </ListBoxItem>
                              ))}
                            </ListBox>
                          </Select.Popover>
                        </Select>
                        {field("transport_date", "Date", "date")}
                      </>
                    )}
                    {kind === "activities" && (
                      <>
                        {field("title", "Title")}
                        <Select
                          selectedKey={form.category || "activity"}
                          onSelectionChange={(key) => {
                            let value = "activity";
                            if (key != null && key !== "all") {
                              const first =
                                typeof key === "object"
                                  ? Array.from(key)[0]
                                  : key;
                              if (first != null) value = String(first);
                            }
                            setForm((f) => ({ ...f, category: value }));
                          }}
                        >
                          <Label>Category</Label>
                          <Select.Trigger>
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Popover>
                            <ListBox>
                              {CATEGORIES.map((c) => (
                                <ListBoxItem key={c} id={c} textValue={c}>
                                  {cap(c)}
                                </ListBoxItem>
                              ))}
                            </ListBox>
                          </Select.Popover>
                        </Select>
                        {field("activity_date", "Date", "date")}
                        <TimeOnlyField
                          label="Time"
                          value={form.activity_time ?? ""}
                          onChange={setValue("activity_time")}
                        />
                      </>
                    )}
                  </div>
                </EditorSection>

                {/* ---------- Cost & split — emphasised section ---------- */}
                <EditorSection
                  title={
                    <>
                      <Icon name="wallet" className="mr-1" /> Cost &amp; split
                    </>
                  }
                  accent
                >
                  {/* Amounts entered here are converted to the trip currency */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      selectedKey={currency}
                      onSelectionChange={(key) => setCurrency(String(key ?? currency))}
                      aria-label="Amount currency"
                    >
                      <Label className="shrink-0">Amounts in</Label>
                      <Select.Trigger className="cursor-pointer rounded-xl border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-sm text-foreground hover:border-accent/40">
                        <Select.Value />
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          {Object.keys(rates ?? { RON: 1 }).map((c) => (
                            <ListBoxItem key={c} id={c} textValue={c}>
                              {c}
                            </ListBoxItem>
                          ))}
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    {currency !== tripCurrency && form.cost_ron && (
                      <span className="text-xs text-muted">
                        ≈ {money(convert(Number(form.cost_ron) || 0, currency, tripCurrency, rates), tripCurrency)}
                      </span>
                    )}
                  </div>
                  {field("cost_ron", "Total price", "number", currencySymbol(currency))}
                    <div className="flex flex-col gap-2 sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label>Split between (default: everyone)</Label>
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() =>
                            setPax((prev) => [...prev, { userId: "", cost: "" }])
                          }
                        >
                          + Add
                        </Button>
                      </div>
                      {pax.length === 0 && (
                        <p className="text-xs text-muted">
                          No assignment — this item is shared by all
                          participants (the default).
                        </p>
                      )}
                      {pax.map((row, idx) => {
                        const taken = new Set(
                          pax.filter((_, i) => i !== idx).map((r) => r.userId)
                        );
                        return (
                          <div key={idx} className="flex flex-wrap items-center gap-2">
                            <Select
                              selectedKey={row.userId || null}
                              onSelectionChange={(key) =>
                                setPax((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, userId: String(key ?? "") } : r
                                  )
                                )
                              }
                              aria-label="Person this share is assigned to"
                              className="min-w-40 flex-1"
                            >
                              <Select.Trigger className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-left text-sm hover:border-accent/40">
                                {row.userId ? (
                                  <Select.Value />
                                ) : (
                                  <span className="text-muted/70">Select person…</span>
                                )}
                                <Select.Indicator className="ml-auto shrink-0" />
                              </Select.Trigger>
                              <Select.Popover>
                                <ListBox>
                                  {memberUsers
                                    .filter((u) => !taken.has(String(u.id)))
                                    .map((u) => (
                                      <ListBoxItem key={String(u.id)} id={String(u.id)} textValue={u.fullName}>
                                        {u.fullName}
                                      </ListBoxItem>
                                    ))}
                                </ListBox>
                              </Select.Popover>
                            </Select>
                            <InputGroup className="w-40 shrink-0">
                              <InputGroup.Input
                                type="number"
                                inputMode="decimal"
                                placeholder="Amount"
                                value={row.cost}
                                onChange={(e) =>
                                  setPax((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, cost: e.target.value } : r
                                    )
                                  )
                                }
                              />
                              <InputGroup.Suffix>{currencySymbol(currency)}</InputGroup.Suffix>
                            </InputGroup>
                            <button
                              type="button"
                              className="text-sm text-danger underline-offset-2 hover:underline"
                              onClick={() =>
                                setPax((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })}
                    </div>
                <div className="flex flex-col gap-2 sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label>Paid by</Label>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setPaid((prev) => [...prev, { userId: "", cost: "" }])}
                    >
                      + Add
                    </Button>
                  </div>
                  {paid.length === 0 && (
                    <p className="text-xs text-muted">
                      No payer recorded — this item is skipped in the settle-up
                      calculation.
                    </p>
                  )}
                  {paid.map((row, idx) => {
                    const taken = new Set(
                      paid.filter((_, i) => i !== idx).map((r) => r.userId)
                    );
                    return (
                      <div key={idx} className="flex flex-wrap items-center gap-2">
                        <Select
                          selectedKey={row.userId || null}
                          onSelectionChange={(key) =>
                            setPaid((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, userId: String(key ?? "") } : r
                              )
                            )
                          }
                          aria-label="Person who paid this item"
                          className="min-w-40 flex-1"
                        >
                          <Select.Trigger className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-left text-sm hover:border-accent/40">
                            {row.userId ? (
                              <Select.Value />
                            ) : (
                              <span className="text-muted/70">Select person…</span>
                            )}
                            <Select.Indicator className="ml-auto shrink-0" />
                          </Select.Trigger>
                          <Select.Popover>
                            <ListBox>
                              {memberUsers
                                .filter((u) => !taken.has(String(u.id)))
                                .map((u) => (
                                  <ListBoxItem key={String(u.id)} id={String(u.id)} textValue={u.fullName}>
                                    {u.fullName}
                                  </ListBoxItem>
                                ))}
                            </ListBox>
                          </Select.Popover>
                        </Select>
                        <InputGroup className="w-40 shrink-0">
                          <InputGroup.Input
                            type="number"
                            inputMode="decimal"
                            placeholder="Amount paid"
                            value={row.cost}
                            onChange={(e) =>
                              setPaid((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, cost: e.target.value } : r
                                )
                              )
                            }
                          />
                          <InputGroup.Suffix>{currencySymbol(currency)}</InputGroup.Suffix>
                        </InputGroup>
                        <button
                          type="button"
                          className="text-sm text-danger underline-offset-2 hover:underline"
                          onClick={() =>
                            setPaid((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
                </EditorSection>

                {/* ---------- Location, photo & notes (kind-specific) ---------- */}
                {kind !== "flights" && (
                  <EditorSection
                    title={
                      <>
                        <Icon name="pin" className="mr-1" /> Location &amp; photo
                      </>
                    }
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {kind === "accommodations" && (
                        <>
                          <div className="sm:col-span-2">
                            <MapPicker
                              key={`acc-${item?.id ?? "new"}`}
                              value={pickerValue}
                              onChange={setPicker}
                              initialValue={initialPicker}
                              label="Location — click the map or search"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <PhotoField
                              value={form.image_url ?? null}
                              onChange={setValue("image_url")}
                              label="Photo"
                              hint="Paste an image link, or upload / drop a picture from your device."
                            />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label>Details</Label>
                            <TextArea
                              value={form.details ?? ""}
                              onChange={setValue("details")}
                              rows={2}
                            />
                          </div>
                        </>
                      )}
                      {kind === "transports" && (
                        <>
                          <div className="sm:col-span-2">
                            <MapPicker
                              key={`tr-${item?.id ?? "new"}`}
                              value={pickerValue}
                              onChange={setPicker}
                              initialValue={initialPicker}
                              label="Pickup point — click the map or search"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <PhotoField
                              value={form.image_url ?? null}
                              onChange={setValue("image_url")}
                              label="Photo"
                              hint="Paste an image link, or upload / drop a picture from your device."
                            />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label>Description</Label>
                            <TextArea
                              value={form.description ?? ""}
                              onChange={setValue("description")}
                              rows={2}
                            />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label>Details</Label>
                            <TextArea
                              value={form.details ?? ""}
                              onChange={setValue("details")}
                              rows={2}
                            />
                          </div>
                        </>
                      )}
                      {kind === "activities" && (
                        <>
                          <div className="sm:col-span-2">
                            <MapPicker
                              key={`act-${item?.id ?? "new"}`}
                              value={pickerValue}
                              onChange={setPicker}
                              initialValue={initialPicker}
                              label="Location — click the map or search"
                            />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label>Description</Label>
                            <TextArea
                              value={form.description ?? ""}
                              onChange={setValue("description")}
                              rows={3}
                            />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label>Details</Label>
                            <TextArea
                              value={form.details ?? ""}
                              onChange={setValue("details")}
                              rows={3}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <PhotoField
                              value={form.image_url ?? null}
                              onChange={setValue("image_url")}
                              label="Photo"
                              hint="Paste an image link, or upload / drop a picture from your device."
                            />
                          </div>
                          {field("source_url", "Source link")}
                        </>
                      )}
                    </div>
                  </EditorSection>
                )}
              </div>
            </Modal.Body>
            <Modal.Footer>
              {onDelete && item && (
                <Button
                  isIconOnly
                  variant="danger-soft"
                  className="mr-auto"
                  aria-label="Delete item"
                  // The parent shows the HeroUI confirmation modal.
                  onPress={() => onDelete()}
                >
                  <Icon name="trash" />
                </Button>
              )}
              <Button variant="ghost" onPress={() => state.close()}>Cancel</Button>
              <Button variant="primary" isPending={saving} onPress={save}>Save</Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

function blankForm(kind: string, item: Item | null): Record<string, string> {
  const base: Record<string, string> = {};
  if (!item) {
    if (kind === "accommodations") Object.assign(base, { nights: "1", cost_ron: "", sort_order: "99" });
    if (kind === "flights") Object.assign(base, { cost_ron: "", sort_order: "99", sched_manual: "false" });
    if (kind === "activities") Object.assign(base, { cost_ron: "0", category: "activity", sort_order: "99" });
    if (kind === "transports") Object.assign(base, { cost_ron: "", category: "car", sort_order: "99" });
    return base;
  }
  for (const [k, v] of Object.entries(item as unknown as Record<string, unknown>)) {
    base[k] = v == null ? "" : String(v);
  }
  if (kind === "flights") {
    // datetime-local inputs want "YYYY-MM-DDTHH:MM"; the DB stores a space.
    for (const f of ["dep_sched", "arr_sched"]) {
      if (base[f]) base[f] = base[f].slice(0, 16).replace(" ", "T");
    }
    // Departs/Arrives are the form's single source for date+time: when the
    // sched columns are empty, build them from the stored date/time parts.
    if (!base.dep_sched && base.flight_date && base.dep_time && base.dep_time !== "-")
      base.dep_sched = `${base.flight_date}T${base.dep_time}`;
    if (!base.arr_sched) {
      const ad = base.arr_date || base.flight_date;
      if (ad && base.arr_time && base.arr_time !== "-") base.arr_sched = `${ad}T${base.arr_time}`;
    }
    // Prefill the hh:mm duration input from the stored minutes.
    const dm = Number((item as unknown as Record<string, unknown>)?.duration_min);
    if (Number.isFinite(dm) && dm > 0) {
      base.duration_hm = `${String(Math.floor(dm / 60)).padStart(2, "0")}:${String(dm % 60).padStart(2, "0")}`;
    }
    base.sched_manual = (item as Flight).sched_manual ? "true" : "false";
  }
  return base;
}