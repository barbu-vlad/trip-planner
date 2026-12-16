"use client";

import { useMemo } from "react";
import { useShare, type ShareItem } from "@/lib/shareContext";
import { fmtDate, money } from "@/lib/types";
import { StatusSelect } from "@/components/StatusSelect";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { TIMELINE_STYLE } from "@/components/TimelineBullet";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import { Icon, type IconName } from "@/components/Icon";

/**
 * Read-only costs of a shared trip: the same summary cards, per-person split
 * and settlement picture as the app's costs page — all following the global
 * draft/confirmed filter. Per-person data only appears when the link owner
 * chose not to hide sensitive information (the server strips it otherwise).
 */

const num = (v: unknown) => Number(v || 0);

const sum = (list: ShareItem[]) => list.reduce((s, x) => s + num(x.cost_ron), 0);

function Section({
  title,
  icon,
  color,
  items,
  cur,
  hideSensitive,
}: {
  title: string;
  icon: IconName;
  /** Feature tint (same palette as the timeline bullets) for the header. */
  color?: string;
  items: ShareItem[];
  cur: string;
  hideSensitive: boolean;
}) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2
        className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted"
        style={color ? { color } : undefined}
      >
        <Icon name={icon} /> {title} · {money(sum(items), cur)}
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((it) => {
          const people: string[] = [];
          if (!hideSensitive) {
            if (it.assignments?.length)
              people.push(
                "for " + it.assignments.map((a) => `${a.fullName} (${money(a.cost_ron, cur)})`).join(" · ")
              );
            if (it.payers?.length)
              people.push(
                "paid by " + it.payers.map((p) => `${p.fullName} (${money(p.paid_ron, cur)})`).join(" · ")
              );
          }
          const meta =
            it.activity_date || it.transport_date || it.flight_date
              ? fmtDate(it.activity_date || it.transport_date || it.flight_date || null)
              : it.check_in && it.check_out
                ? `${fmtDate(it.check_in)} → ${fmtDate(it.check_out)}`
                : it.location || it.route || null;
          return (
            <div key={it.id} className="glass flex flex-col gap-1 rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <span className="font-medium leading-snug">{it.title || it.name}</span>
                <span className="shrink-0 text-sm font-bold">{money(it.cost_ron, cur)}</span>
              </div>
              {meta && <span className="text-xs text-muted">{meta}</span>}
              {it.description && (
                <span className="line-clamp-2 text-xs text-muted">{it.description}</span>
              )}
              <div className="mt-1 flex items-center gap-1.5">
                <StatusSelect status={it.plan_status} />
                {it.cost_original != null && it.cost_currency && (
                  <span className="text-[11px] text-muted">
                    {it.cost_original} {it.cost_currency}
                  </span>
                )}
              </div>
              {people.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  <Icon name="users" /> {people.join(" · ")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function ShareCostsPage() {
  const { data } = useShare();
  const statusFilter = useStatusFilter();
  const cur = data.trip.currency || "RON";
  const hide = data.hideSensitive;

  const { acc, fl, tr, act } = useMemo(() => {
    const f = <T extends ShareItem>(list: T[]) =>
      list.filter((x) => passesStatusFilter(x.plan_status, statusFilter));
    return {
      acc: f(data.accommodations),
      fl: f(data.flights),
      tr: f(data.transports),
      act: f(data.activities),
    };
  }, [data, statusFilter]);

  const totals = {
    acc: sum(acc),
    fl: sum(fl),
    tr: sum(tr),
    act: sum(act),
  };
  const total = totals.acc + totals.fl + totals.tr + totals.act;

  // Per-person split + settlement — only meaningful (and only present) when
  // the link shows sensitive data.
  const crew = data.trip.assigned_users ?? [];
  const settlement = useMemo(() => {
    if (hide || !crew.length) return null;
    const paid = new Map<string, number>();
    const bears = new Map<string, number>();
    let unassigned = 0;
    const all = [...acc, ...fl, ...tr, ...act];
    for (const item of all) {
      const c = num(item.cost_ron);
      if (item.payers?.length)
        for (const p of item.payers)
          paid.set(p.fullName, (paid.get(p.fullName) || 0) + num(p.paid_ron));
      if (item.assignments?.length)
        for (const a of item.assignments)
          bears.set(a.fullName, (bears.get(a.fullName) || 0) + num(a.cost_ron));
      else unassigned += c;
    }
    const share = crew.length ? unassigned / crew.length : 0;
    return crew.map((u) => ({
      name: u.fullName,
      paid: paid.get(u.fullName) || 0,
      bears: (bears.get(u.fullName) || 0) + share,
    }));
  }, [hide, crew, acc, fl, tr, act]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold">
          Costs <span className="text-gradient">in {cur}</span>
        </h1>
        <p className="text-sm text-muted">
          {hide
            ? "Per-person costs and settlements are hidden on this shared link."
            : `Per-person split for ${crew.length} traveller${crew.length === 1 ? "" : "s"}.`}
        </p>
      </header>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Stays", value: totals.acc },
          { label: "Flights", value: totals.fl },
          { label: "Transports", value: totals.tr },
          { label: "Activities", value: totals.act },
          { label: "Total", value: total },
        ].map((s, i) => (
          <div
            key={s.label}
            className={`rounded-2xl p-3 text-center ${
              i === 4 ? "bg-accent-soft" : "glass"
            }`}
          >
            <div className="font-display text-lg font-bold">{money(s.value, cur)}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {s.label}
            </div>
          </div>
        ))}
      </div>

      {/* Global draft/confirmed filter — totals follow it, like the app. */}
      <div className="flex flex-col gap-1">
        <StatusFilterChips />
        {statusFilter !== "all" && (
          <p className="text-xs text-muted">
            Totals and items below reflect{" "}
            {statusFilter === "draft" ? "draft items" : "confirmed items"} only.
          </p>
        )}
      </div>

      <Section title="Accommodations" icon="bed" color={TIMELINE_STYLE.checkin.color} items={acc} cur={cur} hideSensitive={hide} />
      <Section title="Flights" icon="plane" color={TIMELINE_STYLE.flight.color} items={fl} cur={cur} hideSensitive={hide} />
      <Section title="Transports" icon="car" color={TIMELINE_STYLE.transport.color} items={tr} cur={cur} hideSensitive={hide} />
      <Section title="Activities & extras" icon="pin" color={TIMELINE_STYLE.activity.color} items={act} cur={cur} hideSensitive={hide} />

      {/* Settlement — only when the owner allowed sensitive data */}
      {settlement && settlement.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
            <Icon name="euro" /> Settlement
          </h2>
          <div className="glass flex flex-col gap-2 rounded-2xl p-4">
            {settlement.map((s) => {
              const net = s.paid - s.bears;
              return (
                <div key={s.name} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-xs text-muted">
                    paid {money(s.paid, cur)} · bears {money(s.bears, cur)} ·{" "}
                    <span className={net >= 0 ? "text-emerald-600" : "text-amber-600"}>
                      {net >= 0 ? "gets back" : "owes"} {money(Math.abs(net), cur)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}